use std::time::Duration;

use cookie::Cookie;
use keyring::{Entry, Error::NoEntry};
#[cfg(target_os = "linux")]
use keyring_core as keyring;
use reqwest::{
    header::{HeaderMap, HeaderValue, COOKIE, ORIGIN, SET_COOKIE},
    Client, StatusCode, Url,
};
use serde::{Deserialize, Serialize};
use url::Host;

use super::AuthError;

const SERVICE: &str = "com.kipivo.desktop.session";
const MAX_SESSION_BYTES: usize = 1024 * 1024;

#[derive(Deserialize, Serialize)]
pub struct Account {
    name: String,
    email: String,
}

#[derive(Deserialize)]
struct SessionResponse {
    user: Account,
}

#[derive(Serialize)]
struct ExchangeRequest<'a> {
    client_id: &'static str,
    code: &'a str,
    code_verifier: &'a str,
}

pub struct SessionClient {
    url: Url,
    origin: String,
    http: Client,
}

impl SessionClient {
    pub fn new(web_origin: &str) -> Result<Self, AuthError> {
        let url = web_url(web_origin).ok_or(AuthError::WebOriginInvalid)?;
        let origin = url.origin().ascii_serialization();
        let http = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|_| AuthError::ConnectionUnavailable)?;
        Ok(Self { url, origin, http })
    }

    pub fn endpoint(&self, path: &str) -> Url {
        let mut url = self.url.clone();
        url.set_path(path);
        url
    }

    pub async fn restore(&self) -> Result<Option<Account>, AuthError> {
        let Some(cookie) = self.stored_cookie().await? else {
            return Ok(None);
        };
        let (account, refreshed) = self.read_account(&cookie).await?;
        if account.is_none() {
            self.forget().await?;
        } else if let Some(refreshed) = refreshed.filter(|value| *value != cookie) {
            self.store(refreshed).await?;
        }
        Ok(account)
    }

    pub async fn exchange(&self, code: &str, verifier: &str) -> Result<Account, AuthError> {
        let response = self
            .http
            .post(self.endpoint("/api/auth/native/exchange"))
            .json(&ExchangeRequest {
                client_id: "desktop",
                code,
                code_verifier: verifier,
            })
            .send()
            .await
            .map_err(|_| AuthError::NetworkUnavailable)?;
        if response.status() == StatusCode::BAD_REQUEST {
            return Err(AuthError::LinkExpired);
        }
        if !response.status().is_success() {
            return Err(AuthError::ExchangeFailed);
        }
        let cookie = session_cookie(response.headers(), self.url.scheme() == "https")
            .ok_or(AuthError::SessionMissing)?;
        let (account, refreshed) = self.read_account(&cookie).await?;
        let account = account.ok_or(AuthError::SessionUnverified)?;
        self.store(refreshed.unwrap_or(cookie)).await?;
        Ok(account)
    }

    pub async fn sign_out(&self) -> Result<(), AuthError> {
        if let Some(cookie) = self.stored_cookie().await? {
            let response = self
                .http
                .post(self.endpoint("/api/auth/sign-out"))
                .header(ORIGIN, &self.origin)
                .header(
                    COOKIE,
                    cookie_header(&cookie, self.url.scheme() == "https")?,
                )
                .json(&serde_json::json!({}))
                .send()
                .await
                .map_err(|_| AuthError::NetworkUnavailable)?;
            if !response.status().is_success() && response.status() != StatusCode::UNAUTHORIZED {
                return Err(AuthError::SignOutFailed);
            }
            self.forget().await?;
        }
        Ok(())
    }

    async fn read_account(
        &self,
        cookie: &str,
    ) -> Result<(Option<Account>, Option<String>), AuthError> {
        let mut response = self
            .http
            .get(self.endpoint("/api/auth/get-session"))
            .header(COOKIE, cookie_header(cookie, self.url.scheme() == "https")?)
            .send()
            .await
            .map_err(|_| AuthError::NetworkUnavailable)?;
        if response.status() == StatusCode::UNAUTHORIZED {
            return Ok((None, None));
        }
        if !response.status().is_success() {
            return Err(AuthError::SessionReadFailed);
        }
        let refreshed = session_cookie(response.headers(), self.url.scheme() == "https");
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| AuthError::SessionInvalid)?
        {
            if chunk.len() > MAX_SESSION_BYTES - body.len() {
                return Err(AuthError::SessionInvalid);
            }
            body.extend_from_slice(&chunk);
        }
        let session: Option<SessionResponse> =
            serde_json::from_slice(&body).map_err(|_| AuthError::SessionInvalid)?;
        Ok((session.map(|session| session.user), refreshed))
    }

    async fn stored_cookie(&self) -> Result<Option<String>, AuthError> {
        self.credential(|entry| match entry.get_password() {
            Ok(cookie) => Ok(Some(cookie)),
            Err(NoEntry) => Ok(None),
            Err(error) => Err(error),
        })
        .await
    }

    async fn store(&self, cookie: String) -> Result<(), AuthError> {
        self.credential(move |entry| entry.set_password(&cookie))
            .await
    }

    async fn forget(&self) -> Result<(), AuthError> {
        self.credential(|entry| match entry.delete_credential() {
            Ok(()) | Err(NoEntry) => Ok(()),
            Err(error) => Err(error),
        })
        .await
    }

    async fn credential<T: Send + 'static>(
        &self,
        action: impl FnOnce(Entry) -> keyring::Result<T> + Send + 'static,
    ) -> Result<T, AuthError> {
        let origin = self.origin.clone();
        tauri::async_runtime::spawn_blocking(move || action(credential_entry(&origin)?))
            .await
            .map_err(|_| AuthError::StorageUnavailable)?
            .map_err(|_| AuthError::StorageUnavailable)
    }
}

#[cfg(not(target_os = "linux"))]
fn credential_entry(origin: &str) -> keyring::Result<Entry> {
    Entry::new(SERVICE, origin)
}

#[cfg(target_os = "linux")]
fn credential_entry(origin: &str) -> keyring::Result<Entry> {
    use keyring::api::CredentialStoreApi;
    use std::collections::HashMap;
    use zbus_secret_service_keyring_store::Store;

    // Retain keyring 3's target and reconnect if Secret Service was unavailable earlier.
    Store::new()?.build(
        SERVICE,
        origin,
        Some(&HashMap::from([("target", "default")])),
    )
}

fn web_url(origin: &str) -> Option<Url> {
    let url = Url::parse(origin).ok()?;
    let loopback = match url.host()? {
        Host::Domain(host) => host == "localhost",
        Host::Ipv4(ip) => ip.is_loopback(),
        Host::Ipv6(ip) => ip.is_loopback(),
    };
    ((url.scheme() == "https" || url.scheme() == "http" && loopback)
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none())
    .then_some(url)
}

fn valid_cookie(name: &str, value: &str, secure: bool) -> bool {
    let expected = if secure {
        matches!(
            name,
            "__Secure-kipivo.session_token" | "__Secure-kipivo.shared.session_token"
        )
    } else {
        matches!(name, "kipivo.session_token" | "kipivo.shared.session_token")
    };
    expected
        && !value.is_empty()
        && value
            .bytes()
            .all(|byte| byte.is_ascii_graphic() && !matches!(byte, b'"' | b',' | b';' | b'\\'))
}

fn cookie_header(cookie: &str, secure: bool) -> Result<HeaderValue, AuthError> {
    let (name, value) = cookie.split_once('=').ok_or(AuthError::SessionInvalid)?;
    if !valid_cookie(name, value, secure) {
        return Err(AuthError::SessionInvalid);
    }
    let mut header = HeaderValue::from_str(cookie).map_err(|_| AuthError::SessionInvalid)?;
    header.set_sensitive(true);
    Ok(header)
}

// Keep only Kipivo's Better Auth session cookie. All requests stay on the issuing origin.
fn session_cookie(headers: &HeaderMap, secure: bool) -> Option<String> {
    headers.get_all(SET_COOKIE).iter().find_map(|header| {
        let cookie = Cookie::parse(header.to_str().ok()?).ok()?;
        let (name, value) = cookie.name_value();
        (valid_cookie(name, value, secure)
            && cookie.http_only() == Some(true)
            && cookie.secure().unwrap_or(false) == secure
            && cookie.path() == Some("/")
            && cookie.max_age().is_none_or(|age| age.is_positive()))
        .then(|| format!("{name}={value}"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_only_one_origin_scoped_session_cookie_from_the_keyring() {
        assert!(cookie_header("__Secure-kipivo.session_token=signed%2Fvalue", true).is_ok());
        for candidate in [
            "kipivo.session_token=signed%2Fvalue",
            "__Secure-kipivo.session_token=",
            "__Secure-kipivo.shared.session_token=signed; other=unrelated",
        ] {
            assert!(cookie_header(candidate, true).is_err());
        }
    }

    #[test]
    fn reads_only_the_kipivo_session_cookie_for_the_origin_scheme() {
        let mut headers = HeaderMap::new();
        for cookie in [
            "__Secure-kipivo.session_data=ignored; Path=/; HttpOnly; Secure",
            "__Secure-kipivo.session_token=; Path=/; HttpOnly; Secure; Max-Age=0",
            "kipivo.session_token=insecure; Path=/; HttpOnly",
            "__Secure-kipivo.shared.session_token=signed%2Fvalue; Path=/; HttpOnly; Secure",
        ] {
            headers.append(SET_COOKIE, HeaderValue::from_static(cookie));
        }
        assert_eq!(
            session_cookie(&headers, true).as_deref(),
            Some("__Secure-kipivo.shared.session_token=signed%2Fvalue")
        );
        assert_eq!(
            session_cookie(&headers, false).as_deref(),
            Some("kipivo.session_token=insecure")
        );
    }

    #[test]
    fn only_accepts_http_for_loopback_web_origins() {
        for valid in [
            "https://kipivo.example",
            "http://localhost:3000",
            "http://[::1]:3000",
        ] {
            assert!(web_url(valid).is_some());
        }
        for invalid in [
            "http://kipivo.example",
            "https://kipivo.example/path",
            "https://user@kipivo.example",
            "https://kipivo.example?client_id=desktop",
            "https://kipivo.example#authorize",
        ] {
            assert!(web_url(invalid).is_none());
        }
    }
}
