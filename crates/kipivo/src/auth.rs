use crate::{ensure_private_home, write_private_json};
use chrono::{SecondsFormat, TimeDelta, Utc};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, time::Duration};
use url::Url;

pub const DEFAULT_ORIGIN: &str = "https://kipivo.com";
pub const CLI_CLIENT_ID: &str = "kipivo-cli";
pub const DEVICE_GRANT_TYPE: &str = "urn:ietf:params:oauth:grant-type:device_code";
const CREDENTIALS_FILE: &str = "credentials.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredCredentials {
    pub origin: String,
    pub access_token: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionUser {
    pub id: String,
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionInfo {
    pub origin: String,
    pub user: SessionUser,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DeviceCodeResponse {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub verification_uri_complete: Option<String>,
    pub expires_in: Option<u64>,
    pub interval: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DeviceTokenPayload {
    pub access_token: Option<String>,
    pub expires_in: Option<u64>,
    pub error: Option<String>,
    pub error_description: Option<String>,
}

/// Validates and normalizes a Kipivo origin URL.
/// HTTPS is required except for explicit loopback hosts during local development.
pub fn normalize_origin(input: Option<&str>) -> Result<String, String> {
    let fallback = std::env::var("KIPIVO_ORIGIN").unwrap_or_else(|_| DEFAULT_ORIGIN.to_string());
    let raw = input.unwrap_or(&fallback).trim();
    let parsed = Url::parse(raw).map_err(|_| "Invalid origin URL.".to_owned())?;

    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("Origin must not include credentials, query, or fragment.".into());
    }
    if parsed.path() != "/" && !parsed.path().is_empty() {
        return Err("Origin must not include a path.".into());
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "Invalid origin URL.".to_owned())?
        .to_ascii_lowercase();
    let is_loopback = matches!(host.as_str(), "localhost" | "127.0.0.1" | "::1" | "[::1]");
    if parsed.scheme() != "https" && !(parsed.scheme() == "http" && is_loopback) {
        return Err(
            "Origin must use HTTPS (HTTP is only allowed for localhost/loopback).".to_string(),
        );
    }

    Ok(parsed.origin().ascii_serialization())
}

/// Persists CLI credentials atomically with 0700 directory and 0600 file permissions on Unix.
pub fn save_credentials(home: &Path, creds: &StoredCredentials) -> Result<(), String> {
    ensure_private_home(home)?;
    write_private_json(home, "credentials", creds)
}

pub fn read_credentials(home: &Path) -> Option<StoredCredentials> {
    let raw = fs::read_to_string(home.join(CREDENTIALS_FILE)).ok()?;
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct CredentialsFile {
        origin: String,
        access_token: String,
        expires_at: Option<serde_json::Value>,
    }
    let parsed: CredentialsFile = serde_json::from_str(&raw).ok()?;
    if parsed.access_token.trim().is_empty() {
        return None;
    }
    let origin = normalize_origin(Some(&parsed.origin)).ok()?;
    Some(StoredCredentials {
        origin,
        access_token: parsed.access_token,
        expires_at: parsed
            .expires_at
            .and_then(|v| v.as_str().map(str::to_owned)),
    })
}

pub fn clear_credentials(home: &Path) -> bool {
    fs::remove_file(home.join(CREDENTIALS_FILE)).is_ok()
}

pub fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|err| format!("failed to initialize HTTP client: {err}"))
}

pub async fn start_device_flow(
    client: &reqwest::Client,
    origin: &str,
) -> Result<DeviceCodeResponse, String> {
    let response = client
        .post(format!("{origin}/api/auth/device/code"))
        .json(&serde_json::json!({ "client_id": CLI_CLIENT_ID }))
        .send()
        .await
        .map_err(|err| format!("Could not reach Kipivo server: {err}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "Could not start device login ({}).",
            response.status().as_u16()
        ));
    }
    response
        .json::<DeviceCodeResponse>()
        .await
        .map_err(|_| "Server returned an unexpected device authorization response.".to_string())
}

pub async fn poll_device_token(
    client: &reqwest::Client,
    origin: &str,
    device_code: &str,
) -> Result<(u16, DeviceTokenPayload), String> {
    let response = client
        .post(format!("{origin}/api/auth/device/token"))
        .json(&serde_json::json!({
            "grant_type": DEVICE_GRANT_TYPE,
            "device_code": device_code,
            "client_id": CLI_CLIENT_ID,
        }))
        .send()
        .await
        .map_err(|err| format!("Device login polling failed: {err}"))?;

    let status = response.status().as_u16();
    let payload = response
        .json::<DeviceTokenPayload>()
        .await
        .unwrap_or(DeviceTokenPayload {
            access_token: None,
            expires_in: None,
            error: None,
            error_description: None,
        });
    Ok((status, payload))
}

/// Poll at the server's interval and respect the device grant deadline and backoff.
pub async fn await_device_grant(
    client: &reqwest::Client,
    origin: &str,
    code: &DeviceCodeResponse,
) -> Result<StoredCredentials, String> {
    let started = tokio::time::Instant::now();
    let lifetime = Duration::from_secs(code.expires_in.filter(|n| *n > 0).unwrap_or(1800));
    let mut interval = Duration::from_secs(code.interval.filter(|n| *n > 0).unwrap_or(5));
    let expired = "Device code expired. Run `kipivo login` again.";
    loop {
        let remaining = lifetime.saturating_sub(started.elapsed());
        tokio::time::sleep(interval.min(remaining)).await;
        if started.elapsed() >= lifetime {
            return Err(expired.into());
        }
        let (status, payload) = poll_device_token(client, origin, &code.device_code).await?;
        if (200..300).contains(&status) {
            if let Some(token) = payload
                .access_token
                .filter(|token| !token.trim().is_empty())
            {
                let expires_at = payload
                    .expires_in
                    .filter(|n| *n > 0)
                    .and_then(|n| i64::try_from(n).ok())
                    .and_then(TimeDelta::try_seconds)
                    .and_then(|d| Utc::now().checked_add_signed(d))
                    .map(|t| t.to_rfc3339_opts(SecondsFormat::Millis, true));
                return Ok(StoredCredentials {
                    origin: origin.to_owned(),
                    access_token: token,
                    expires_at,
                });
            }
        }
        match payload.error.as_deref() {
            Some("authorization_pending") => (),
            Some("slow_down") => interval = interval.saturating_add(Duration::from_secs(5)),
            Some("access_denied") => return Err("Device authorization was denied.".into()),
            Some("expired_token") => return Err(expired.into()),
            _ => {
                return Err(format!(
                    "Device login failed ({status}): {}",
                    payload
                        .error_description
                        .as_deref()
                        .unwrap_or("unexpected error")
                ))
            }
        }
    }
}

impl DeviceCodeResponse {
    pub fn approval_url(&self) -> Result<String, String> {
        if let Some(url) = &self.verification_uri_complete {
            return Ok(url.to_owned());
        }
        let mut url =
            Url::parse(&self.verification_uri).map_err(|_| "Invalid verification URI.")?;
        url.query_pairs_mut()
            .append_pair("user_code", &self.user_code);
        Ok(url.into())
    }
}

pub async fn fetch_session(
    client: &reqwest::Client,
    origin: &str,
    access_token: &str,
) -> Result<Option<SessionInfo>, String> {
    let response = client
        .get(format!("{origin}/api/auth/get-session"))
        .header("Authorization", format!("Bearer {access_token}"))
        .send()
        .await
        .map_err(|err| format!("Session check failed: {err}"))?;

    if response.status().as_u16() == 401 {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(format!(
            "Session check failed ({}).",
            response.status().as_u16()
        ));
    }

    #[derive(Deserialize)]
    struct SessionPayload {
        user: Option<SessionUser>,
    }
    let parsed: Option<SessionPayload> = response.json().await.ok();
    Ok(parsed.and_then(|item| {
        item.user.map(|user| SessionInfo {
            origin: origin.to_string(),
            user,
        })
    }))
}

pub async fn sign_out(client: &reqwest::Client, origin: &str, access_token: &str) {
    let _ = client
        .post(format!("{origin}/api/auth/sign-out"))
        .header("Authorization", format!("Bearer {access_token}"))
        .json(&serde_json::json!({}))
        .send()
        .await;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::PermissionsExt;
    use tempfile::tempdir;

    #[test]
    fn normalizes_origins_and_rejects_unsafe_urls() {
        assert_eq!(
            normalize_origin(Some("https://kipivo.example/")).unwrap(),
            "https://kipivo.example"
        );
        assert_eq!(
            normalize_origin(Some("http://127.0.0.1:3000")).unwrap(),
            "http://127.0.0.1:3000"
        );
        assert!(normalize_origin(Some("http://kipivo.example")).is_err());
        assert!(normalize_origin(Some("https://kipivo.example/path")).is_err());
        assert!(normalize_origin(Some("https://user:pass@kipivo.example")).is_err());
    }

    #[test]
    fn ignores_optional_expiry_metadata_and_rejects_invalid_stored_origins_or_tokens() {
        let dir = tempdir().unwrap();
        let path = dir.path().join(CREDENTIALS_FILE);
        fs::write(
            &path,
            r#"{"origin":"https://kipivo.example","accessToken":"legacy","expiresAt":12}"#,
        )
        .unwrap();
        assert_eq!(read_credentials(dir.path()).unwrap().expires_at, None);
        for body in [
            r#"{"origin":"https://evil:secret@kipivo.example","accessToken":"token"}"#,
            r#"{"origin":"https://kipivo.example","accessToken":" "}"#,
            "{",
        ] {
            fs::write(&path, body).unwrap();
            assert!(read_credentials(dir.path()).is_none());
        }
        assert!(
            !normalize_origin(Some("https://evil:secret@kipivo.example"))
                .unwrap_err()
                .contains("secret")
        );
    }

    #[test]
    fn persists_reads_and_clears_credentials_with_restricted_permissions() {
        let dir = tempdir().unwrap();
        let home = dir.path().join("kipivo");
        let creds = StoredCredentials {
            origin: "https://kipivo.example".to_string(),
            access_token: "tok_rust_123".to_string(),
            expires_at: Some("2026-12-01T00:00:00Z".to_string()),
        };

        save_credentials(&home, &creds).unwrap();
        assert_eq!(read_credentials(&home), Some(creds));

        #[cfg(unix)]
        {
            let mode = fs::metadata(home.join(CREDENTIALS_FILE))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        assert!(clear_credentials(&home));
        assert_eq!(read_credentials(&home), None);
    }
}
