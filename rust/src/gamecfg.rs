// Réglages en jeu : trouve le fichier de config d'un jeu sur ce PC, le sauvegarde, y écrit un profil, le restaure.
// On ne touche qu'aux fichiers que le jeu lit au lancement (jamais au jeu en marche) : rien que l'anti-triche voie.
use serde_json::{json, Value};
use std::{fs, path::{Path, PathBuf}};

pub(crate) fn env(k: &str) -> PathBuf {
    PathBuf::from(std::env::var(k).unwrap_or_default())
}

/// (exécutables du jeu, format) ; format "ini" = [section] clé=valeur, "kv" = "clé" "valeur" (Valve).
pub(crate) fn game(id: &str) -> Option<(&'static [&'static str], &'static str)> {
    Some(match id {
        "valorant" => (&["VALORANT-Win64-Shipping.exe", "VALORANT.exe"], "ini"),
        "fortnite" => (&["FortniteClient-Win64-Shipping.exe", "FortniteLauncher.exe"], "ini"),
        "apex" => (&["r5apex.exe", "r5apex_dx12.exe"], "kv"),
        // ARK : deux fichiers par jeu, les réglages du menu et l'ini moteur (« -ini »), chacun avec sa sauvegarde.
        "ase" | "ase-ini" => (&["ShooterGame.exe", "ShooterGame_BE.exe"], "ini"),
        "asa" | "asa-ini" => (&["ArkAscended.exe", "ArkAscended_BE.exe"], "ini"),
        _ => return None,
    })
}

/// Valeurs d'une clé dans un texte `"clé" "valeur"` (vdf Steam) ou `"clé": "valeur"` (JSON Epic), doubles barres obliques inverses décodées.
pub(crate) fn quoted(text: &str, key: &str) -> Vec<PathBuf> {
    text.lines().filter(|l| kv_key(l) == Some(key))
        .filter_map(|l| l.split('"').nth(3).map(|v| PathBuf::from(v.replace(r"\\", r"\")))).collect()
}

/// Dossier de Steam.
pub(crate) fn steam() -> PathBuf {
    use crate::reg;
    reg::read(reg::HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath").map(PathBuf::from)
        .unwrap_or_else(|| env("ProgramFiles(x86)").join("Steam"))
}

/// Dossier d'un jeu installé par Steam (toutes les bibliothèques) ou Epic, reconnu à son exécutable.
fn installed(steam_dir: &str, exe: &str) -> Option<PathBuf> {
    let libs = fs::read_to_string(steam().join(r"steamapps\libraryfolders.vdf")).unwrap_or_default();
    let epic = fs::read_dir(env("ProgramData").join(r"Epic\EpicGamesLauncher\Data\Manifests")).into_iter().flatten().flatten()
        .filter_map(|f| fs::read_to_string(f.path()).ok()).flat_map(|t| quoted(&t, "InstallLocation"));
    quoted(&libs, "path").into_iter().map(|l| l.join(r"steamapps\common").join(steam_dir)).chain(epic)
        .find(|d| d.join(r"ShooterGame\Binaries\Win64").join(exe).is_file())
}

/// Fichier de config du jeu sur ce PC (chemins standard, valables sur tout PC Windows).
pub(crate) fn locate(id: &str) -> Option<PathBuf> {
    let p = match id {
        // Un dossier par compte (<puuid>-<région>) ; le dernier compte connecté est dans RiotLocalMachine.ini.
        "valorant" => {
            let cfg = env("LOCALAPPDATA").join(r"VALORANT\Saved\Config");
            let last = fs::read_to_string(cfg.join(r"WindowsClient\RiotLocalMachine.ini")).ok()
                .and_then(|t| t.lines().find_map(|l| l.trim().strip_prefix("LastKnownUser=").map(|v| v.trim().to_lowercase())))
                .filter(|v| !v.is_empty());
            let files: Vec<PathBuf> = fs::read_dir(&cfg).ok()?.flatten()
                .map(|d| d.path().join(r"Windows\RiotUserSettings.ini")).filter(|f| f.is_file()).collect();
            let mine = last.and_then(|u| files.iter().find(|f| f.to_string_lossy().to_lowercase().contains(&format!("\\{u}-"))).cloned());
            mine.or_else(|| files.into_iter().max_by_key(|f| fs::metadata(f).and_then(|m| m.modified()).ok()))?
        }
        "fortnite" => env("LOCALAPPDATA").join(r"FortniteGame\Saved\Config\WindowsClient\GameUserSettings.ini"),
        "apex" => env("USERPROFILE").join(r"Saved Games\Respawn\Apex\local\videoconfig.txt"),
        "ase" => installed("ARK", "ShooterGame.exe")?.join(r"ShooterGame\Saved\Config\WindowsNoEditor\GameUserSettings.ini"),
        "ase-ini" => installed("ARK", "ShooterGame.exe")?.join(r"Engine\Config\BaseDeviceProfiles.ini"),
        "asa" => installed("ARK Survival Ascended", "ArkAscended.exe")?.join(r"ShooterGame\Saved\Config\Windows\GameUserSettings.ini"),
        "asa-ini" => installed("ARK Survival Ascended", "ArkAscended.exe")?.join(r"ShooterGame\Saved\Config\Windows\Engine.ini"),
        _ => return None,
    };
    p.is_file().then_some(p)
}

fn backup_path(id: &str) -> PathBuf {
    env("LOCALAPPDATA").join(r"ManageEverything\game-settings").join(format!("{id}.orig"))
}

/// Texte du fichier et true s'il est en UTF-16 : ARK Evolved l'écrit ainsi dès qu'un nom contient un accent.
pub(crate) fn read_text(p: &Path) -> std::io::Result<(String, bool)> {
    let b = fs::read(p)?;
    if let Some(b) = b.strip_prefix(&[0xFF, 0xFE]) {
        let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return Ok((String::from_utf16(&u).map_err(std::io::Error::other)?, true));
    }
    Ok((String::from_utf8(b).map_err(std::io::Error::other)?, false))
}

pub(crate) fn write_text(p: &Path, text: &str, utf16: bool) -> std::io::Result<()> {
    if !utf16 {
        return fs::write(p, text);
    }
    fs::write(p, "\u{feff}".encode_utf16().chain(text.encode_utf16()).flat_map(u16::to_le_bytes).collect::<Vec<u8>>())
}

pub(crate) fn running(exes: &[&str]) -> bool {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("tasklist").args(["/NH", "/FO", "CSV"]).creation_flags(0x0800_0000).output();
    let list = out.map(|o| String::from_utf8_lossy(&o.stdout).to_lowercase()).unwrap_or_default();
    exes.iter().any(|e| list.contains(&format!("\"{}\"", e.to_lowercase())))
}

/// État pour la page : fichier trouvé, jeu lancé, sauvegarde d'origine, valeurs actuelles des clés demandées.
pub fn find(id: &str, keys: &[(String, String)]) -> Result<Value, String> {
    let (exes, fmt) = game(id).ok_or("jeu non pris en charge")?;
    let path = locate(id);
    let text = path.as_ref().and_then(|p| read_text(p).ok()).unwrap_or_default().0;
    let values: serde_json::Map<String, Value> = keys.iter()
        .filter_map(|(sec, k)| get(&text, fmt, sec, k).map(|v| (k.clone(), json!(v)))).collect();
    let bak = fs::metadata(backup_path(id)).and_then(|m| m.modified()).ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64);
    Ok(json!({ "path": path, "running": running(exes), "backup": bak, "values": values }))
}

/// Écrit chaque [section, clé, valeur] (valeur vide = ligne retirée, format ini) ; garde d'abord une copie du fichier d'origine (une seule fois).
pub fn apply(id: &str, set: &[(String, String, String)]) -> Result<Value, String> {
    let (exes, fmt) = game(id).ok_or("jeu non pris en charge")?;
    if running(exes) {
        return Err("Ferme le jeu d'abord : il réécrit ses réglages en quittant.".into());
    }
    let path = locate(id).ok_or("Fichier de réglages introuvable : lance le jeu une fois, puis réessaie.")?;
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "_.:/ +=".contains(c));
    if set.iter().any(|(s, k, v)| !(s.is_empty() || ok(s)) || !ok(k) || v.contains(['\r', '\n', '"'])) {
        return Err("réglage refusé".into());
    }
    let (mut text, utf16) = read_text(&path).map_err(|e| e.to_string())?;
    let bak = backup_path(id);
    if !bak.exists() {
        fs::create_dir_all(bak.parent().unwrap()).map_err(|e| e.to_string())?;
        fs::copy(&path, &bak).map_err(|e| e.to_string())?;
    }
    // Apex, tout à vide = réglages de base : le jeu recrée son fichier vidéo quand il manque.
    if fmt == "kv" && set.iter().all(|s| s.2.is_empty()) {
        fs::remove_file(&path).map_err(|e| format!("{e} (fichier en lecture seule ?)"))?;
        return Ok(json!(set.len()));
    }
    for (sec, k, v) in set {
        text = if v.is_empty() { del(&text, sec, k) } else { put(&text, fmt, sec, k, v) };
    }
    write_text(&path, &text, utf16).map_err(|e| format!("{e} (fichier en lecture seule ?)"))?;
    Ok(json!(set.len()))
}

pub fn restore(id: &str) -> Result<Value, String> {
    let (exes, _) = game(id).ok_or("jeu non pris en charge")?;
    if running(exes) {
        return Err("Ferme le jeu d'abord : il réécrit ses réglages en quittant.".into());
    }
    let path = locate(id).ok_or("Fichier de réglages introuvable.")?;
    fs::copy(backup_path(id), &path).map_err(|_| "Aucune sauvegarde pour ce jeu.")?;
    Ok(json!(true))
}

/// Sensi souris lue sur ce PC, pour le convertisseur (web/sens.js). Fortnite la garde dans le cloud Epic : absente.
pub fn sens() -> Value {
    let val = locate("valorant").and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| get(&t, "ini", "Settings", "EAresFloatSettingName::MouseSensitivity"));
    // Apex local\settings.cfg : clé sans guillemets, `mouse_sensitivity "0.518499"`.
    let apex = fs::read_to_string(env("USERPROFILE").join(r"Saved Games\Respawn\Apex\local\settings.cfg")).ok()
        .and_then(|t| t.lines().find_map(|l| l.trim().strip_prefix("mouse_sensitivity ")?.split('"').nth(1).map(str::to_string)));
    json!({"valorant": val, "apex": apex})
}

fn nl(text: &str) -> &'static str {
    if text.contains("\r\n") { "\r\n" } else { "\n" }
}

/// Plage de lignes [début, fin) de la section `sec` (en-tête exclu) ; None si absente.
fn section(lines: &[&str], sec: &str) -> Option<(usize, usize)> {
    let head = format!("[{sec}]");
    let start = lines.iter().position(|l| l.trim() == head)? + 1;
    let end = lines[start..].iter().position(|l| l.trim_start().starts_with('[')).map_or(lines.len(), |i| start + i);
    Some((start, end))
}

fn kv_key(line: &str) -> Option<&str> {
    line.trim().strip_prefix('"')?.split('"').next()
}

fn get(text: &str, fmt: &str, sec: &str, key: &str) -> Option<String> {
    let lines: Vec<&str> = text.lines().collect();
    if fmt == "kv" {
        let l = lines.iter().find(|l| kv_key(l) == Some(key))?;
        return l.trim().rsplit('"').nth(1).map(str::to_string);
    }
    let (a, b) = section(&lines, sec)?;
    lines[a..b].iter().find_map(|l| l.strip_prefix(key)?.strip_prefix('=').map(|v| v.trim().to_string()))
}

fn put(text: &str, fmt: &str, sec: &str, key: &str, val: &str) -> String {
    let eol = nl(text);
    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    if fmt == "kv" {
        let line = format!("\t\"{key}\"\t\t\"{val}\"");
        match lines.iter().position(|l| kv_key(l) == Some(key)) {
            Some(i) => lines[i] = line,
            None => {
                let end = lines.iter().rposition(|l| l.trim() == "}").unwrap_or(lines.len());
                lines.insert(end, line);
            }
        }
    } else {
        let line = format!("{key}={val}");
        let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
        match section(&refs, sec) {
            Some((a, b)) => match (a..b).find(|&i| lines[i].strip_prefix(key).is_some_and(|r| r.starts_with('='))) {
                Some(i) => lines[i] = line,
                None => {
                    // Après la dernière ligne non vide de la section.
                    let at = (a..b).rev().find(|&i| !lines[i].trim().is_empty()).map_or(a, |i| i + 1);
                    lines.insert(at, line);
                }
            },
            None => {
                lines.push(format!("[{sec}]"));
                lines.push(line);
            }
        }
    }
    lines.join(eol) + eol
}

/// Retire la ligne `clé=…` d'une section ini.
fn del(text: &str, sec: &str, key: &str) -> String {
    let eol = nl(text);
    let mut lines: Vec<&str> = text.lines().collect();
    if let Some((a, b)) = section(&lines, sec) {
        if let Some(i) = (a..b).find(|&i| lines[i].strip_prefix(key).is_some_and(|r| r.starts_with('='))) {
            lines.remove(i);
        }
    }
    lines.join(eol) + eol
}

#[cfg(test)]
mod tests {
    use super::*;

    // ARK Evolved : lignes « +CVars=nom=valeur », ajoutées puis retirées sans toucher au reste.
    #[test]
    fn ark_cvars() {
        let t = "[Windows DeviceProfile]\r\nDeviceType=Windows\r\nBaseProfileName=\r\n\r\n[IOS DeviceProfile]\r\n+CVars=r.BloomQuality=0\r\n";
        let (s, k) = ("Windows DeviceProfile", "+CVars=r.BloomQuality");
        let p = put(t, "ini", s, k, "0");
        assert!(p.contains("BaseProfileName=\r\n+CVars=r.BloomQuality=0\r\n\r\n[IOS"), "{p}");
        assert_eq!(get(&p, "ini", s, k).as_deref(), Some("0"));
        assert_eq!(del(&p, s, k), t);
        assert_eq!(del(t, s, k), t);
    }

    // Réglages de base d'Apex : fichier supprimé, copie d'origine gardée.
    #[test]
    fn apex_reset() {
        let tmp = std::env::temp_dir().join("ta-gamecfg-apex");
        std::env::set_var("USERPROFILE", &tmp);
        std::env::set_var("LOCALAPPDATA", &tmp);
        let p = locate("apex").unwrap_or_else(|| tmp.join(r"Saved Games\Respawn\Apex\local\videoconfig.txt"));
        assert!(p.starts_with(&tmp));
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, "\"setting.a\"\t\t\"1\"\n").unwrap();
        apply("apex", &[(String::new(), "setting.a".into(), String::new())]).unwrap();
        assert!(!p.exists() && backup_path("apex").is_file());
        fs::remove_dir_all(tmp).unwrap();
    }

    #[test]
    fn utf16_kept() {
        let p = std::env::temp_dir().join("ta-gamecfg-utf16.ini");
        for utf16 in [true, false] {
            write_text(&p, "[A]\r\nnom=Évolué\r\n", utf16).unwrap();
            assert_eq!(read_text(&p).unwrap(), ("[A]\r\nnom=Évolué\r\n".to_string(), utf16));
        }
        fs::remove_file(p).unwrap();
    }

    #[test]
    fn install_paths() {
        assert_eq!(quoted("\t\t\"path\"\t\t\"D:\\\\Jeux\\\\Steam\"\n", "path"), [PathBuf::from(r"D:\Jeux\Steam")]);
        assert_eq!(quoted("\t\"InstallLocation\": \"C:\\\\Epic Games\\\\ARK\",\n", "InstallLocation"), [PathBuf::from(r"C:\Epic Games\ARK")]);
    }

    // Fichiers réels de ce PC (Valorant et Apex installés) : la sensi doit se lire.
    #[test]
    #[ignore]
    fn real_sens() {
        let v = sens();
        println!("{v}");
        assert!(v["valorant"].as_str().and_then(|s| s.parse::<f64>().ok()).is_some());
        assert!(v["apex"].as_str().and_then(|s| s.parse::<f64>().ok()).is_some());
    }

    #[test]
    fn ini_edit() {
        let t = "[A]\r\nx=1\r\n\r\n[B]\r\ny=2\r\n";
        let t = put(t, "ini", "A", "x", "5");
        let t = put(&t, "ini", "A", "z", "6");
        let t = put(&t, "ini", "C", "w", "7");
        assert_eq!(t, "[A]\r\nx=5\r\nz=6\r\n\r\n[B]\r\ny=2\r\n[C]\r\nw=7\r\n");
        assert_eq!(get(&t, "ini", "B", "y").as_deref(), Some("2"));
        assert_eq!(get(&t, "ini", "A", "y"), None);
        // Préfixe : « x » ne doit pas toucher « xy ».
        assert_eq!(put("[A]\nxy=1\n", "ini", "A", "x", "2"), "[A]\nxy=1\nx=2\n");
    }

    /// Lecture seule sur ce PC : `cargo test --lib this_pc -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn this_pc() {
        let k = |a: &str, b: &str| (a.to_string(), b.to_string());
        println!("{}", find("valorant", &[k("Settings", "EAresIntSettingName::MaterialQuality"), k("Settings", "EAresBoolSettingName::DisableDistortion")]).unwrap());
        println!("{}", find("fortnite", &[k("ScalabilityGroups", "sg.ShadowQuality"), k("D3DRHIPreference", "PreferredFeatureLevel")]).unwrap());
        println!("{}", find("apex", &[k("", "setting.mat_antialias_mode"), k("", "setting.shadow_enable")]).unwrap());
    }

    #[test]
    fn kv_edit() {
        let t = "\"VideoConfig\"\n{\n\t\"setting.a\"\t\t\"1\"\n}\n";
        let t = put(t, "kv", "", "setting.a", "0");
        let t = put(&t, "kv", "", "setting.b", "2");
        assert_eq!(t, "\"VideoConfig\"\n{\n\t\"setting.a\"\t\t\"0\"\n\t\"setting.b\"\t\t\"2\"\n}\n");
        assert_eq!(get(&t, "kv", "", "setting.b").as_deref(), Some("2"));
    }
}
