use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Emitter};

const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Hardcoded official Studio Umbrella repository & release branch (zero user configuration).
pub const OFFICIAL_GITHUB_REPO: &str = "studio-umbrella/umbrella-island";
pub const OFFICIAL_RELEASE_BRANCH: &str = "release";
pub const PORTABLE_ASSET_NAME: &str = "Umbrella-Island-Portable.exe";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub download_url: Option<String>,
    pub release_notes: Option<String>,
    pub html_url: Option<String>,
    pub repo: String,
    pub branch: String,
    pub error: Option<String>,
}

fn parse_semver_tuple(v: &str) -> (u64, u64, u64) {
    let clean = v
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()
        .unwrap_or("");
    let mut nums = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        nums.next().unwrap_or(0),
        nums.next().unwrap_or(0),
        nums.next().unwrap_or(0),
    )
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    parse_semver_tuple(candidate) > parse_semver_tuple(current)
}

#[derive(Deserialize)]
struct ManifestJson {
    version: String,
    #[serde(default, alias = "downloadUrl")]
    download_url: Option<String>,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default, alias = "htmlUrl")]
    html_url: Option<String>,
}

pub async fn check_github_update(client: &reqwest::Client) -> UpdateCheckResult {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let repo = OFFICIAL_GITHUB_REPO.to_string();
    let branch = OFFICIAL_RELEASE_BRANCH.to_string();

    // Strategy 1: Direct manifest on the `release` branch (`release/latest.json` or `latest.json`)
    let manifest_candidates = [
        format!("https://raw.githubusercontent.com/{repo}/{branch}/release/latest.json"),
        format!("https://raw.githubusercontent.com/{repo}/{branch}/latest.json"),
    ];

    for m_url in &manifest_candidates {
        if let Ok(resp) = client.get(m_url).send().await {
            if resp.status().is_success() {
                if let Ok(manifest) = resp.json::<ManifestJson>().await {
                    let tag = format!("v{}", manifest.version.trim_start_matches(['v', 'V']));
                    let dl = manifest
                        .download_url
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| {
                            format!("https://github.com/{repo}/releases/download/{tag}/{PORTABLE_ASSET_NAME}")
                        });
                    let newer = is_newer_version(&current_version, &manifest.version);
                    return UpdateCheckResult {
                        current_version,
                        latest_version: Some(manifest.version),
                        update_available: newer,
                        download_url: Some(dl),
                        release_notes: manifest.notes,
                        html_url: manifest
                            .html_url
                            .or_else(|| Some(format!("https://github.com/{repo}/releases"))),
                        repo,
                        branch,
                        error: None,
                    };
                }
            }
        }
    }

    // Strategy 2: GitHub Releases API (preferring releases targeting `release` branch, or latest release)
    let api_url = format!("https://api.github.com/repos/{repo}/releases?per_page=10");
    match client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(releases) = resp.json::<Vec<Value>>().await {
                let chosen = releases
                    .iter()
                    .filter(|r| !r["draft"].as_bool().unwrap_or(false))
                    .find(|r| {
                        r["target_commitish"]
                            .as_str()
                            .map(|t| t.eq_ignore_ascii_case(&branch))
                            .unwrap_or(false)
                    })
                    .or_else(|| {
                        releases
                            .iter()
                            .find(|r| !r["draft"].as_bool().unwrap_or(false))
                    });

                if let Some(rel) = chosen {
                    let tag = rel["tag_name"].as_str().unwrap_or("").trim();
                    let ver = tag.trim_start_matches(['v', 'V']).to_string();
                    let exe_asset = rel["assets"].as_array().and_then(|arr| {
                        arr.iter()
                            .find(|a| {
                                a["name"]
                                    .as_str()
                                    .map(|n| {
                                        let lower = n.to_ascii_lowercase();
                                        lower.ends_with(".exe") && lower.contains("portable")
                                    })
                                    .unwrap_or(false)
                            })
                            .or_else(|| {
                                arr.iter().find(|a| {
                                    a["name"]
                                        .as_str()
                                        .map(|n| n.to_ascii_lowercase().ends_with(".exe"))
                                        .unwrap_or(false)
                                })
                            })
                    });

                    let dl = exe_asset
                        .and_then(|a| a["browser_download_url"].as_str())
                        .map(|s| s.to_string())
                        .or_else(|| {
                            Some(format!(
                                "https://github.com/{repo}/releases/download/{tag}/{PORTABLE_ASSET_NAME}"
                            ))
                        });

                    let newer = !ver.is_empty() && is_newer_version(&current_version, &ver);
                    return UpdateCheckResult {
                        current_version,
                        latest_version: if ver.is_empty() { None } else { Some(ver) },
                        update_available: newer,
                        download_url: dl,
                        release_notes: rel["body"].as_str().map(|s| s.to_string()),
                        html_url: rel["html_url"].as_str().map(|s| s.to_string()),
                        repo,
                        branch,
                        error: None,
                    };
                }
            }
        }
        Err(e) => {
            return UpdateCheckResult {
                current_version,
                latest_version: None,
                update_available: false,
                download_url: None,
                release_notes: None,
                html_url: Some(format!("https://github.com/{repo}")),
                repo,
                branch,
                error: Some(format!("Нет связи с сервером обновлений GitHub: {e}")),
            };
        }
        _ => {}
    }

    // Strategy 3: Fallback check `src-tauri/tauri.conf.json` directly on the `release` branch
    let conf_url = format!("https://raw.githubusercontent.com/{repo}/{branch}/src-tauri/tauri.conf.json");
    if let Ok(resp) = client.get(&conf_url).send().await {
        if resp.status().is_success() {
            if let Ok(conf_val) = resp.json::<Value>().await {
                if let Some(ver) = conf_val["version"].as_str() {
                    let newer = is_newer_version(&current_version, ver);
                    let tag = format!("v{}", ver.trim_start_matches(['v', 'V']));
                    return UpdateCheckResult {
                        current_version,
                        latest_version: Some(ver.to_string()),
                        update_available: newer,
                        download_url: Some(format!(
                            "https://github.com/{repo}/releases/download/{tag}/{PORTABLE_ASSET_NAME}"
                        )),
                        release_notes: Some(format!("Сборка Studio Umbrella ({branch})")),
                        html_url: Some(format!("https://github.com/{repo}/releases")),
                        repo,
                        branch,
                        error: None,
                    };
                }
            }
        }
    }

    UpdateCheckResult {
        current_version: current_version.clone(),
        latest_version: Some(current_version),
        update_available: false,
        download_url: None,
        release_notes: None,
        html_url: Some(format!("https://github.com/{repo}")),
        repo,
        branch,
        error: None,
    }
}

/// Downloads the updated portable `.exe`, verifies PE `"MZ"` signature, swaps the currently running
/// executable safely on Windows, and relaunches Umbrella Island seamlessly!
pub async fn download_and_install_update(
    app: AppHandle,
    client: reqwest::Client,
    download_url: String,
    target_version: String,
) -> Result<(), String> {
    if !download_url.starts_with("https://") {
        return Err("URL обновления должен начинаться с https://".into());
    }

    let _ = app.emit(
        "island:update-progress",
        json!({ "stage": "downloading", "percent": 2, "version": target_version }),
    );

    let resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Не удалось скачать обновление: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Сервер GitHub вернул HTTP {}", resp.status().as_u16()));
    }

    let total_bytes = resp.content_length().unwrap_or(14_500_000).max(1);
    let update_dir = std::env::temp_dir().join("UmbrellaIsland").join("updates");
    std::fs::create_dir_all(&update_dir).map_err(|e| format!("temp dir: {e}"))?;
    let staged_exe: PathBuf = update_dir.join(format!("Umbrella-Island-Update-{target_version}.exe"));

    let mut downloaded: u64 = 0;
    let mut data: Vec<u8> = Vec::with_capacity(total_bytes as usize);
    let mut stream = resp.bytes_stream();
    let mut last_emitted_pct = 0u64;

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Обрыв загрузки: {e}"))?;
        downloaded += chunk.len() as u64;
        data.extend_from_slice(&chunk);

        let pct = ((downloaded * 95) / total_bytes).clamp(3, 96);
        if pct >= last_emitted_pct + 4 {
            last_emitted_pct = pct;
            let _ = app.emit(
                "island:update-progress",
                json!({ "stage": "downloading", "percent": pct, "version": target_version }),
            );
        }
    }

    // Integrity check: valid Windows PE executable ("MZ" header & realistic portable binary size > 1 MB)
    if data.len() < 1_048_576 || &data[0..2] != b"MZ" {
        return Err("Скачанный файл не является корректным Windows .exe".into());
    }

    std::fs::write(&staged_exe, &data).map_err(|e| format!("Ошибка записи обновления: {e}"))?;

    let current_exe = std::env::current_exe().map_err(|e| format!("current_exe: {e}"))?;
    let pid = std::process::id();

    let _ = app.emit(
        "island:update-progress",
        json!({ "stage": "restarting", "percent": 100, "version": target_version }),
    );

    let bat_path = update_dir.join("apply_umbrella_update.cmd");
    let staged_str = staged_exe.to_string_lossy();
    let target_str = current_exe.to_string_lossy();

    let bat_script = format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set /a tries=0\r\n\
         :waitloop\r\n\
         tasklist /FI \"PID eq {pid}\" 2>NUL | find /I \"{pid}\" >NUL\r\n\
         if \"%ERRORLEVEL%\"==\"0\" (\r\n\
           set /a tries+=1\r\n\
           if %tries% LSS 40 (\r\n\
             ping 127.0.0.1 -n 2 >NUL\r\n\
             goto waitloop\r\n\
           )\r\n\
         )\r\n\
         move /Y \"{staged_str}\" \"{target_str}\" >NUL 2>&1\r\n\
         if exist \"{staged_str}\" copy /Y \"{staged_str}\" \"{target_str}\" >NUL 2>&1\r\n\
         start \"\" \"{target_str}\"\r\n\
         del \"%~f0\" >NUL 2>&1\r\n"
    );

    std::fs::write(&bat_path, bat_script).map_err(|e| format!("Ошибка создания скрипта обновления: {e}"))?;

    Command::new("cmd.exe")
        .args(["/C", &bat_path.to_string_lossy()])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Не удалось запустить установщик обновления: {e}"))?;

    let app_c = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        app_c.exit(0);
    });

    Ok(())
}
