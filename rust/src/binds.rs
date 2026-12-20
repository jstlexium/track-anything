// Touches et sensi des jeux qui les gardent dans des fichiers sur ce PC : lecture et réécriture (page web/pc-binds.js).
// Valorant et Fortnite les gardent en ligne, dans le compte : la page s'en charge elle-même.
use crate::{gamecfg::{self, env, quoted, read_text, steam, write_text}, reg};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

/// Exécutables du jeu (jeu ouvert = on n'écrit pas : il réécrit ses réglages en quittant).
fn exes(id: &str) -> Option<&'static [&'static str]> {
    match id {
        "cs2" => Some(&["cs2.exe"]),
        "kovaak" => Some(&["FPSAimTrainer-Win64-Shipping.exe", "FPSAimTrainer.exe"]),
        "apex" | "ase" | "asa" => gamecfg::game(id).map(|g| g.0),
        _ => None,
    }
}

/// Compte Steam ouvert : (numéro de son dossier userdata, pseudo).
fn steam_user() -> Option<(u64, String)> {
    let id: u64 = reg::read(reg::HKEY_CURRENT_USER, r"Software\Valve\Steam\ActiveProcess", "ActiveUser")?.parse().ok().filter(|&i| i != 0)?;
    let users = fs::read_to_string(steam().join(r"config\loginusers.vdf")).unwrap_or_default();
    Some((id, persona(&users, id).unwrap_or_else(|| id.to_string())))
}

/// Pseudo d'un compte dans loginusers.vdf, où il est rangé sous son SteamID64.
fn persona(users: &str, id: u64) -> Option<String> {
    let block = users.split(&format!("\"{}\"", id + 76_561_197_960_265_728)).nth(1)?.split('}').next()?;
    block.lines().find(|l| l.trim().starts_with("\"PersonaName\"")).and_then(|l| l.split('"').nth(3)).map(str::to_string)
}

/// Jeu dans une des bibliothèques Steam.
pub(crate) fn steam_game(dir: &str) -> Option<PathBuf> {
    let libs = fs::read_to_string(steam().join(r"steamapps\libraryfolders.vdf")).unwrap_or_default();
    quoted(&libs, "path").into_iter().map(|l| l.join(r"steamapps\common").join(dir)).find(|d| d.is_dir())
}

/// Compte concerné (None = réglages communs à tout le PC) et fichiers du jeu ; None = jeu absent.
fn files(id: &str) -> Result<Option<(Option<String>, Vec<PathBuf>)>, String> {
    let beside = |p: PathBuf| vec![p.with_file_name("Input.ini"), p];
    Ok(match id {
        "cs2" => {
            if steam_game("Counter-Strike Global Offensive").is_none() {
                return Ok(None);
            }
            let (user, name) = steam_user().ok_or("Ouvre Steam et connecte-toi, puis réessaie.")?;
            let cfg = steam().join("userdata").join(user.to_string()).join(r"730\local\cfg");
            Some((Some(name), vec![cfg.join("cs2_user_keys_0_slot0.vcfg"), cfg.join("cs2_user_convars_0_slot0.vcfg")]))
        }
        "apex" => {
            let dir = env("USERPROFILE").join(r"Saved Games\Respawn\Apex");
            dir.is_dir().then(|| (None, vec![dir.join(r"local\settings.cfg"), dir.join(r"profile\profile.cfg")]))
        }
        "kovaak" => steam_game("FPSAimTrainer").map(|d| (None, vec![d.join(r"FPSAimTrainer\Saved\SaveGames\PrimaryUserSettings.json"),
            env("LOCALAPPDATA").join(r"FPSAimTrainer\Saved\Config\WindowsNoEditor\Input.ini")])),
        "ase" | "asa" => gamecfg::locate(id).map(|p| (None, beside(p))),
        _ => return Err("jeu non pris en charge".into()),
    })
}

/// État pour la page : jeu présent, lancé, compte, et texte de chaque fichier (null = le jeu ne l'a pas encore créé).
pub fn read(id: &str) -> Result<Value, String> {
    let Some((account, list)) = files(id)? else { return Ok(Value::Null) };
    let mut data = serde_json::Map::new();
    for p in &list {
        let text = if p.is_file() { Some(read_text(p).map_err(|e| format!("{} : {e}", p.display()))?.0) } else { None };
        data.insert(p.file_name().unwrap().to_string_lossy().into(), json!(text));
    }
    Ok(json!({ "account": account, "running": exes(id).is_some_and(gamecfg::running), "files": data }))
}

/// Remet des fichiers lus par `read`. `account` = compte affiché par la page : refusé s'il a changé entre-temps.
pub fn write(id: &str, account: Option<&str>, data: &Value) -> Result<Value, String> {
    let (now, list) = files(id)?.ok_or("Jeu introuvable sur ce PC.")?;
    if now.as_deref() != account {
        return Err("Le compte ouvert a changé : actualise la page.".into());
    }
    if exes(id).is_some_and(gamecfg::running) {
        return Err("Ferme le jeu d'abord : il réécrit ses réglages en quittant.".into());
    }
    if list.iter().any(|p| !p.parent().is_some_and(|d| d.is_dir())) {
        return Err("Lance le jeu une fois avec ce compte, ferme-le, puis réessaie.".into());
    }
    put(id, &list, data).map(|_| json!(true))
}

fn put(id: &str, list: &[PathBuf], data: &Value) -> Result<(), String> {
    for p in list {
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        let Some(text) = data.get(&name).and_then(Value::as_str) else { continue };
        // ARK Evolved écrit en UTF-16 dès qu'il y a un accent ; sinon on garde l'encodage du fichier en place.
        let utf16 = read_text(p).is_ok_and(|t| t.1) || (id == "ase" && !text.is_ascii());
        write_text(p, text, utf16).map_err(|e| format!("{name} : {e} (fichier en lecture seule ?)"))?;
        if id == "cs2" {
            // Copie du Steam Cloud (mêmes lignes, fins de ligne Unix) : sinon l'ancienne peut reprendre le dessus au lancement.
            let cloud = p.ancestors().nth(3).unwrap().join("remote").join(name.replace("_0_slot0", ""));
            if cloud.is_file() {
                fs::write(&cloud, text.replace("\r\n", "\n")).map_err(|e| format!("Steam Cloud : {e}"))?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_persona() {
        let t = "\"users\"\n{\n\t\"76561197960265729\"\n\t{\n\t\t\"AccountName\"\t\t\"x\"\n\t\t\"PersonaName\"\t\t\"un\"\n\t}\n\t\"76561197960265730\"\n\t{\n\t\t\"PersonaName\"\t\t\"deux\"\n\t}\n}\n";
        assert_eq!(persona(t, 1).as_deref(), Some("un"));
        assert_eq!(persona(t, 2).as_deref(), Some("deux"));
        assert_eq!(persona(t, 3), None);
    }

    // CS2 : fichier local et copie du Steam Cloud remplacés ensemble ; un fichier absent de la sauvegarde n'est pas touché.
    #[test]
    fn cs2_cloud_copy() {
        let dir = std::env::temp_dir().join("ta-binds-730");
        let (cfg, remote) = (dir.join(r"local\cfg"), dir.join("remote"));
        fs::create_dir_all(&cfg).unwrap();
        fs::create_dir_all(&remote).unwrap();
        let (keys, vars) = (cfg.join("cs2_user_keys_0_slot0.vcfg"), cfg.join("cs2_user_convars_0_slot0.vcfg"));
        for p in [&keys, &vars, &remote.join("cs2_user_keys.vcfg")] {
            fs::write(p, "vieux").unwrap();
        }
        put("cs2", &[keys.clone(), vars.clone()], &json!({ "cs2_user_keys_0_slot0.vcfg": "a\r\nb\r\n" })).unwrap();
        assert_eq!(fs::read_to_string(&keys).unwrap(), "a\r\nb\r\n");
        assert_eq!(fs::read_to_string(remote.join("cs2_user_keys.vcfg")).unwrap(), "a\nb\n");
        assert_eq!(fs::read_to_string(&vars).unwrap(), "vieux");
        fs::remove_dir_all(dir).unwrap();
    }

    /// Lecture seule sur ce PC : `cargo test --lib binds -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn this_pc() {
        for id in ["cs2", "apex", "kovaak", "ase", "asa"] {
            let v = read(id);
            let sizes: Vec<_> = v.iter().flat_map(|v| v["files"].as_object().into_iter().flatten()).map(|(k, t)| format!("{k}={:?}", t.as_str().map(str::len))).collect();
            println!("{id} {:?} {sizes:?}", v.as_ref().map(|v| (v["account"].clone(), v["running"].clone())));
        }
    }
}
