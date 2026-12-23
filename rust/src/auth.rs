// Connexions Riot / Epic dans une fenêtre web de l'app (comme Auth de android/MainActivity.kt), cookies Riot par compte.
use serde_json::{json, Map, Value};
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::{Cookie, PageLoadEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;
use url::Url;

pub const RIOT_URL: &str = "https://auth.riotgames.com/authorize?redirect_uri=https%3A%2F%2Fplayvalorant.com%2Fopt_in\
&client_id=play-valorant-web-prod&response_type=token%20id_token&nonce=1&scope=account%20openid";
const EPIC_URL: &str = "https://www.epicgames.com/id/login?redirectUrl=\
https%3A%2F%2Fwww.epicgames.com%2Fid%2Fapi%2Fredirect%3FclientId%3D3f69e56c7649492c8cc29f1af08a8a12%26responseType%3Dcode";
// Steam : OpenID officiel (steamcommunity.com) ; il renvoie vers notre adresse avec openid.claimed_id = …/openid/id/<SteamID64>.
const STEAM_URL: &str = "https://steamcommunity.com/openid/login?openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0&openid.mode=checkid_setup\
&openid.return_to=https%3A%2F%2Ftrackanything.invalid%2Fsteam&openid.realm=https%3A%2F%2Ftrackanything.invalid\
&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select";
const RIOT_HOSTS: [&str; 2] = ["https://auth.riotgames.com", "https://authenticate.riotgames.com"];
// Epic : la page de redirection affiche {"authorizationCode": …} ; ce script le renvoie vers une adresse que l'app intercepte.
const EPIC_SCRIPT: &str = "if (location.pathname.includes('/id/api/redirect')) addEventListener('DOMContentLoaded', () => {
  try { const c = JSON.parse(document.body.innerText).authorizationCode;
        location.href = 'https://trackanything.invalid/epic?code=' + encodeURIComponent(c || ''); } catch {} });";

type Done = Result<Value, String>;
static PENDING: Mutex<Option<oneshot::Sender<Done>>> = Mutex::new(None);
// Une seule ouverture à la fois : deux connexions simultanées créeraient deux fenêtres "auth".
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn finish(app: &AppHandle, r: Done) {
    if let Some(tx) = PENDING.lock().unwrap().take() {
        _ = tx.send(r);
    }
    if let Some(w) = app.get_webview_window("auth") {
        _ = w.destroy();
    }
}

/// Riot renvoie vers playvalorant.com/opt_in#access_token=…&id_token=… ; Epic vers notre adresse ?code=…
/// Vrai = adresse traitée (la fenêtre ne la charge pas).
fn inspect(app: &AppHandle, u: &Url) -> bool {
    if u.as_str().starts_with("https://playvalorant.com/opt_in") {
        let p: Map<String, Value> = url::form_urlencoded::parse(u.fragment().unwrap_or_default().as_bytes())
            .map(|(k, v)| (k.into_owned(), Value::from(v.into_owned())))
            .collect();
        match (p.get("access_token"), p.get("id_token")) {
            (Some(a), Some(i)) => {
                let exp = p.get("expires_in").and_then(Value::as_str).and_then(|x| x.parse::<u64>().ok()).unwrap_or(3600);
                finish(app, Ok(json!({ "access_token": a, "id_token": i, "expires_in": exp })))
            }
            _ => finish(app, Err("login".into())),
        }
        return true;
    }
    if u.host_str() == Some("trackanything.invalid") {
        // Epic : ?code=… ; Steam : ?openid.claimed_id=https://steamcommunity.com/openid/id/<SteamID64>.
        let p = |key: &str| u.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v.into_owned());
        let code = p("code").or_else(|| p("openid.claimed_id").and_then(|c| c.rsplit('/').next().map(str::to_owned))).unwrap_or_default();
        finish(app, if code.is_empty() { Err("login".into()) } else { Ok(json!(code)) });
        return true;
    }
    false
}

/// kind : "riot", "epic" ou "steam".
pub async fn login(app: &AppHandle, kind: &str, silent: bool) -> Done {
    let opening = OPENING.lock().await;
    finish(app, Err("cancel".into()));
    // destroy() est asynchrone : le nom "auth" n'est libre qu'une fois la fenêtre vraiment détruite (5 s au plus).
    for _ in 0..250 {
        if app.get_webview_window("auth").is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let (tx, rx) = oneshot::channel();
    *PENDING.lock().unwrap() = Some(tx);
    let (a, b, c) = (app.clone(), app.clone(), app.clone());
    let w = WebviewWindowBuilder::new(app, "auth", WebviewUrl::External(Url::parse(match kind { "riot" => RIOT_URL, "steam" => STEAM_URL, _ => EPIC_URL }).unwrap()))
        .title(match kind { "riot" => "Connexion Riot", "steam" => "Connexion Steam", _ => "Connexion Epic Games" })
        .inner_size(480.0, 720.0)
        .visible(!silent)
        .initialization_script(EPIC_SCRIPT)
        .on_navigation(move |u| !inspect(&a, u))
        .on_page_load(move |_, p| {
            if p.event() != PageLoadEvent::Finished || inspect(&b, p.url()) {
                return;
            }
            // Silencieux et tombé sur la page de connexion : il faut se connecter à la main.
            if silent && p.url().as_str().contains("authenticate.riotgames.com") {
                finish(&b, Err("login".into()));
            }
        })
        .build()
        .map_err(|e| e.to_string())?;
    drop(opening);
    // Pas Destroyed : il arrive en retard et annulerait la connexion suivante.
    w.on_window_event(move |e| {
        if matches!(e, tauri::WindowEvent::CloseRequested { .. }) {
            finish(&c, Err("cancel".into()));
        }
    });
    let wait = if silent { Duration::from_secs(15) } else { Duration::from_secs(600) };
    match tokio::time::timeout(wait, rx).await {
        Ok(Ok(r)) => r,
        _ => {
            finish(app, Err("login".into()));
            Err("login".into())
        }
    }
}

fn main_view(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    app.get_webview_window("main").ok_or_else(|| "fenêtre absente".to_string())
}

/// Cookies Riot actuels : {hôte: "nom=valeur; …"} (même forme que l'APK, gardée par le JS pour chaque compte).
pub async fn riot_cookies(app: &AppHandle) -> Done {
    let w = main_view(app)?;
    let mut out = Map::new();
    for h in RIOT_HOSTS {
        let list = w.cookies_for_url(Url::parse(h).unwrap()).map_err(|e| e.to_string())?;
        let s: Vec<String> = list.iter().map(|c| format!("{}={}", c.name(), c.value())).collect();
        out.insert(h.into(), json!(s.join("; ")));
    }
    Ok(Value::String(Value::Object(out).to_string()))
}

/// Remplace les cookies Riot par ceux d'un compte (None = aucun compte : déconnecté).
pub async fn set_riot_cookies(app: &AppHandle, saved: Option<&str>) -> Done {
    let w = main_view(app)?;
    for h in RIOT_HOSTS {
        for c in w.cookies_for_url(Url::parse(h).unwrap()).map_err(|e| e.to_string())? {
            _ = w.delete_cookie(c);
        }
    }
    let list: Map<String, Value> = saved.and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    for h in RIOT_HOSTS {
        let domain = h.trim_start_matches("https://").to_owned();
        for kv in list.get(h).and_then(Value::as_str).unwrap_or_default().split("; ") {
            if let Some((k, v)) = kv.split_once('=') {
                let c = Cookie::build((k.to_owned(), v.to_owned())).domain(domain.clone()).path("/").secure(true).permanent();
                w.set_cookie(c.build()).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(json!(true))
}

/// Déconnexion Epic : efface les cookies epicgames.com (les comptes Riot restent).
pub async fn logout_epic(app: &AppHandle) -> Done {
    let w = main_view(app)?;
    for c in w.cookies().map_err(|e| e.to_string())? {
        if c.domain().is_some_and(|d| d.contains("epicgames")) {
            _ = w.delete_cookie(c);
        }
    }
    Ok(json!(true))
}
