//! Counter-Strike 2 : Game State Integration, fonction officielle de Valve. Le fichier gamestate_integration_trackanything.cfg,
//! posé dans le dossier cfg du jeu (lu au lancement de CS2), lui fait envoyer son état en JSON à http://127.0.0.1:PORT/.
//! Gardé : l'état en direct (cs2.live) et le résumé de chaque partie finie (cs2.matches), dans le cache de l'app.
//! Joueurs de la partie : GSI ne les donne qu'aux spectateurs. autoexec.cfg fait taper à Tab, en plus du tableau des scores,
//! status et status_json (liste des joueurs avec leur SteamID) puis condump (console écrite dans csgo/condumpNNN.txt) ;
//! l'app lit ce fichier, l'efface et garde les joueurs jusqu'à la fin de la partie.
use crate::binds;
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const PORT: u16 = 27531;
const CFG: &str = "\"Track Anything\"\r\n{\r\n\t\"uri\"\t\"http://127.0.0.1:27531/\"\r\n\t\"timeout\"\t\"1.0\"\r\n\t\"buffer\"\t\"0.5\"\r\n\t\"throttle\"\t\"1.0\"\r\n\t\"heartbeat\"\t\"30\"\r\n\t\"data\"\r\n\t{\r\n\t\t\"provider\"\t\"1\"\r\n\t\t\"map\"\t\"1\"\r\n\t\t\"round\"\t\"1\"\r\n\t\t\"player_id\"\t\"1\"\r\n\t\t\"player_state\"\t\"1\"\r\n\t\t\"player_match_stats\"\t\"1\"\r\n\t\t\"player_weapons\"\t\"1\"\r\n\t\t\"allplayers_id\"\t\"1\"\r\n\t\t\"allplayers_state\"\t\"1\"\r\n\t\t\"allplayers_match_stats\"\t\"1\"\r\n\t}\r\n}\r\n";

const AUTOEXEC: &str = "\r\n// Track Anything : Tab montre le tableau des scores et donne la liste des joueurs au Tracker Live.\r\nalias \"+ta_scores\" \"+showscores; status; status_json; condump\"\r\nalias \"-ta_scores\" \"-showscores\"\r\nbind \"TAB\" \"+ta_scores\"\r\n";
static CSGO: OnceLock<PathBuf> = OnceLock::new(); // dossier game\csgo

#[derive(Default)]
struct State {
    at: Option<Instant>,
    last: Value,
    mine: Value, // dernier état du joueur lui-même (mort, le jeu envoie celui du joueur regardé)
    recorded: bool,
    players: Vec<(String, String)>, // (SteamID64, pseudo) lus au dernier Tab de la partie
}
static STATE: Mutex<State> = Mutex::new(State { at: None, last: Value::Null, mine: Value::Null, recorded: false, players: Vec::new() });

fn cache_file() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join(r"ManageEverything\cache\cs2-matches.json")
}

/// Pose le fichier GSI dans CS2 (s'il est installé) et écoute ses envois.
pub fn start() {
    let Some(game) = binds::steam_game("Counter-Strike Global Offensive") else { return };
    let cfg = game.join(r"game\csgo\cfg\gamestate_integration_trackanything.cfg");
    if fs::read_to_string(&cfg).ok().as_deref() != Some(CFG) {
        _ = fs::write(&cfg, CFG);
    }
    // Ajouté à la fin de l'autoexec du joueur (lu par CS2 à chaque lancement), sans toucher au reste.
    let auto = game.join(r"game\csgo\cfg\autoexec.cfg");
    let old = fs::read_to_string(&auto).unwrap_or_default();
    if !old.contains("ta_scores") {
        _ = fs::write(&auto, old + AUTOEXEC);
    }
    let csgo = CSGO.get_or_init(|| game.join(r"game\csgo"));
    take_dumps(csgo); // vieux fichiers d'une partie passée
    thread::spawn(|| {
        let Ok(l) = TcpListener::bind(("127.0.0.1", PORT)) else { return };
        for s in l.incoming().flatten() {
            _ = handle(s);
        }
    });
}

fn handle(s: TcpStream) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_secs(2)))?;
    let mut r = BufReader::new(&s);
    let (mut len, mut line) = (0usize, String::new());
    loop {
        line.clear();
        if r.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                len = v.trim().parse().unwrap_or(0);
            }
        }
    }
    let mut body = vec![0; len.min(1 << 20)];
    r.read_exact(&mut body)?;
    (&s).write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
    if let Ok(v) = serde_json::from_slice::<Value>(&body) {
        let done = step(&mut STATE.lock().unwrap(), v);
        if let Some(m) = done {
            record(m);
        }
    }
    Ok(())
}

/// Nouvel état du jeu ; renvoie le résumé de la partie quand elle se termine (une seule fois par partie).
fn step(st: &mut State, v: Value) -> Option<Value> {
    if v["provider"]["appid"] != 730 {
        return None;
    }
    if v["map"].is_null() {
        st.mine = Value::Null; // menu : la partie précédente est finie
        st.players.clear();
    } else if v["player"]["steamid"] == v["provider"]["steamid"] && v["player"]["match_stats"].is_object() {
        st.mine = v["player"].clone();
    }
    let over = v["map"]["phase"] == "gameover";
    let mut done = None;
    if over && !st.recorded && st.mine.is_object() {
        let (map, me) = (&v["map"], &st.mine);
        done = Some(json!({
            "date": SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64),
            "mode": map["mode"], "map": map["name"], "team": me["team"],
            "ct": map["team_ct"]["score"], "t": map["team_t"]["score"],
            "kills": me["match_stats"]["kills"], "assists": me["match_stats"]["assists"], "deaths": me["match_stats"]["deaths"],
            "mvps": me["match_stats"]["mvps"], "score": me["match_stats"]["score"],
        }));
        st.recorded = true;
    }
    st.recorded &= over;
    st.at = Some(Instant::now());
    st.last = v;
    done
}

fn record(m: Value) {
    let f = cache_file();
    let mut list: Vec<Value> = fs::read_to_string(&f).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    list.insert(0, m);
    list.truncate(200);
    if let Some(d) = f.parent() {
        _ = fs::create_dir_all(d);
    }
    _ = fs::write(&f, serde_json::to_string(&list).unwrap_or_default());
}

/// Partie en cours (carte, manche, joueur, et tous les joueurs si le jeu les envoie : allplayers_*, peut-être seulement en spectateur) ; null hors partie ou sans nouvelles du jeu depuis 40 s (il en envoie au moins toutes les 30 s).
pub fn live() -> Value {
    let found = CSGO.get().map(|d| take_dumps(d)).unwrap_or_default();
    let mut st = STATE.lock().unwrap();
    if !found.is_empty() {
        st.players = found;
    }
    match st.at {
        Some(t) if t.elapsed() < Duration::from_secs(40) && !st.last["map"].is_null() => {
            let players: Vec<Value> = st.players.iter().map(|(id, name)| json!({ "id": id, "name": name })).collect();
            json!({ "map": st.last["map"], "round": st.last["round"], "player": st.mine, "allplayers": st.last["allplayers"], "players": players })
        }
        _ => Value::Null,
    }
}

/// Lit le plus récent condumpNNN.txt de CS2, efface tous les condump (CS2 en refuse de nouveaux au-delà d'un millier)
/// et renvoie les joueurs de son dernier status. Le texte lu est gardé dans le cache (cs2-condump.txt) pour vérifier le format.
fn take_dumps(dir: &PathBuf) -> Vec<(String, String)> {
    let Ok(rd) = fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<PathBuf> = rd.flatten().map(|e| e.path())
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("condump") && (n.ends_with(".txt") || n.ends_with(".log"))))
        .collect();
    files.sort_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).ok());
    let text = files.last().and_then(|p| fs::read(p).ok()).map(|b| String::from_utf8_lossy(&b).into_owned());
    for f in &files {
        _ = fs::remove_file(f);
    }
    let Some(text) = text else { return Vec::new() };
    let found = parse_players(&text);
    let keep = cache_file().with_file_name("cs2-condump.txt");
    _ = fs::write(keep, &text[text.len().saturating_sub(200_000)..].trim_start_matches(|c: char| !c.is_ascii()));
    found
}

const STEAM64: u64 = 76561197960265728;

/// Joueurs du dernier status de la console (la console garde aussi ceux des parties d'avant) :
/// lignes de status avec [U:1:N] ou STEAM_X:Y:Z et le pseudo entre guillemets, objets de status_json avec "steamid64" et "name".
fn parse_players(text: &str) -> Vec<(String, String)> {
    // Tab tape status puis status_json : le dernier en-tête de status ouvre la liste actuelle (sinon tout le texte).
    let start = text.rfind("---------players--------").unwrap_or(0);
    let (mut out, mut name, mut id): (Vec<(String, String)>, Option<String>, Option<u64>) = (Vec::new(), None, None);
    let quoted = |l: &str| -> Option<String> {
        let q = if l.contains('\'') && !l.contains('"') { '\'' } else { '"' };
        let a = l.find(q)?;
        let b = l.rfind(q)?;
        (b > a + 1).then(|| l[a + 1..b].to_string())
    };
    let push = |out: &mut Vec<(String, String)>, id: u64, name: String| {
        let id = id.to_string();
        if id.starts_with("7656119") && !out.iter().any(|(i, _)| *i == id) {
            out.push((id, name));
        }
    };
    for l in text[start..].lines() {
        if let Some(i) = l.find("[U:1:") {
            let n: String = l[i + 5..].chars().take_while(char::is_ascii_digit).collect();
            if let Ok(n) = n.parse::<u64>() {
                let rest = &l[i..];
                push(&mut out, STEAM64 + n, quoted(rest).or_else(|| quoted(l)).unwrap_or_default());
            }
            continue;
        }
        if let Some(i) = l.find("STEAM_") {
            let p: Vec<u64> = l[i + 6..].split(|c: char| !c.is_ascii_digit()).filter(|s| !s.is_empty()).take(3).filter_map(|s| s.parse().ok()).collect();
            if p.len() == 3 {
                push(&mut out, STEAM64 + p[2] * 2 + p[1], quoted(l).unwrap_or_default());
            }
            continue;
        }
        // status_json : une clé par ligne ; le joueur est complet quand son id et son nom sont lus.
        let val = |k: &str| l.find(k).map(|i| l[i + k.len()..].trim_start_matches([' ', ':', '"']).trim_end_matches([' ', ',', '"']).to_string());
        if let Some(v) = val("\"steamid64\"") {
            id = v.parse().ok();
        } else if let Some(v) = val("\"name\"") {
            name = Some(v);
        } else if l.contains('}') {
            (id, name) = (None, None);
        }
        if let (Some(i), Some(n)) = (id, &name) {
            push(&mut out, i, n.clone());
            (id, name) = (None, None);
        }
    }
    out
}

/// Parties finies sur ce PC, la plus récente d'abord.
pub fn matches() -> Value {
    fs::read_to_string(cache_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!([]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(me: &str, player: &str, phase: &str, kills: u32) -> Value {
        json!({ "provider": { "appid": 730, "steamid": me },
            "map": { "mode": "competitive", "name": "de_dust2", "phase": phase, "team_ct": { "score": 13 }, "team_t": { "score": 9 } },
            "player": { "steamid": player, "team": "CT", "match_stats": { "kills": kills, "assists": 1, "deaths": 2, "mvps": 3, "score": 40 } } })
    }

    #[test]
    fn records_own_stats_once_per_game() {
        let mut st = State::default();
        assert!(step(&mut st, msg("1", "1", "live", 20)).is_none());
        // Mort, le jeu envoie le joueur regardé : ses stats ne remplacent pas les siennes.
        assert!(step(&mut st, msg("1", "2", "live", 5)).is_none());
        let m = step(&mut st, msg("1", "2", "gameover", 5)).unwrap();
        assert_eq!((m["kills"].as_u64(), m["ct"].as_u64(), m["team"].as_str()), (Some(20), Some(13), Some("CT")));
        assert!(step(&mut st, msg("1", "1", "gameover", 20)).is_none());
        // Partie suivante : enregistrée de nouveau.
        step(&mut st, msg("1", "1", "warmup", 0));
        assert!(step(&mut st, msg("1", "1", "gameover", 7)).is_some());
    }

    #[test]
    fn reads_players_from_last_status() {
        let old = "---------players--------\n  id     time ping loss      state   rate adr name\n 2 00:10 30 0 active 786432 x 'Vieux' [U:1:1]\n#end\n";
        let text = "---------players--------\n  id     time ping loss      state   rate adr name\n   0 BOT 0 0 active 0 'Bot Joe'\n   2   05:12   34    0     active 786432 1.2.3.4:27005 'lexium' [U:1:1346716638]\n   3   05:12   40    0     active 786432 1.2.3.5:27005 'AP' STEAM_1:0:87179104\n#end\n";
        let json = "{\n  \"clients\": [\n    {\n      \"name\": \"Kyo\",\n      \"steamid64\": \"76561198000000001\",\n      \"bot\": false\n    },\n    {\n      \"steamid64\": \"0\",\n      \"name\": \"Bot\"\n    }\n  ]\n}\n";
        let p = parse_players(&format!("{old}bla\n{text}{json}"));
        assert_eq!(p, vec![
            ("76561199306982366".into(), "lexium".into()),
            ("76561198134623936".into(), "AP".into()),
            ("76561198000000001".into(), "Kyo".into()),
        ]);
    }

    #[test]
    fn ignores_other_games_and_menu() {
        let mut st = State::default();
        assert!(step(&mut st, json!({ "provider": { "appid": 570 } })).is_none());
        let menu = json!({ "provider": { "appid": 730, "steamid": "1" }, "player": { "steamid": "1", "activity": "menu" } });
        assert!(step(&mut st, menu).is_none());
        assert!(st.mine.is_null());
    }
}
