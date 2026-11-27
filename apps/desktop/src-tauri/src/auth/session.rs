use std::{future::Future, time::Duration};

use cookie::Cookie;
use keyring::{Entry, Error::NoEntry};
#[cfg(target_os = "linux")]
use keyring_core as keyring;
use reqwest::{
    header::{HeaderMap, HeaderValue, COOKIE, ORIGIN, SET_COOKIE},
    Client, RequestBuilder, Response, StatusCode, Url,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use url::Host;

use super::AuthError;

const SERVICE: &str = "com.kipivo.desktop.session";
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;
const SETTINGS_PATH: &str = "/api/v1/accounts/me/settings";

#[derive(Deserialize, Serialize)]
pub struct Account {
    id: String,
    name: String,
    email: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MenuLabel {
    Name,
    Email,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    menu_label: MenuLabel,
}

#[derive(Deserialize)]
struct UpdateProfileResponse {
    status: bool,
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
    cookie: CachedCookie,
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
        Ok(Self {
            url,
            origin,
            http,
            cookie: CachedCookie::Unread,
        })
    }

    pub fn endpoint(&self, path: &str) -> Url {
        let mut url = self.url.clone();
        url.set_path(path);
        url
    }

    pub async fn restore(&mut self) -> Result<Option<Account>, AuthError> {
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

    pub async fn exchange(&mut self, code: &str, verifier: &str) -> Result<Account, AuthError> {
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

    pub async fn sign_out(&mut self) -> Result<(), AuthError> {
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

    pub async fn update_profile(&mut self, name: &str) -> Result<Account, AuthError> {
        let request = self
            .http
            .post(self.endpoint("/api/auth/update-user"))
            .json(&serde_json::json!({ "name": display_name(name)? }));
        let updated: UpdateProfileResponse = self.settings_request(request).await?;
        if !updated.status {
            return Err(AuthError::SettingsFailed);
        }
        // Better Auth acknowledges the update without returning a user.
        self.restore().await?.ok_or(AuthError::SessionMissing)
    }

    pub async fn get_preferences(&mut self) -> Result<Preferences, AuthError> {
        self.settings_request(self.http.get(self.endpoint(SETTINGS_PATH)))
            .await
    }

    pub async fn update_preferences(
        &mut self,
        menu_label: MenuLabel,
    ) -> Result<Preferences, AuthError> {
        self.settings_request(
            self.http
                .put(self.endpoint(SETTINGS_PATH))
                .json(&Preferences { menu_label }),
        )
        .await
    }

    async fn settings_request<T: DeserializeOwned>(
        &mut self,
        request: RequestBuilder,
    ) -> Result<T, AuthError> {
        let cookie = self
            .stored_cookie()
            .await?
            .ok_or(AuthError::SessionMissing)?;
        let secure = self.url.scheme() == "https";
        let response = request
            .header(ORIGIN, &self.origin)
            .header(COOKIE, cookie_header(&cookie, secure)?)
            .send()
            .await
            .map_err(|_| AuthError::NetworkUnavailable)?;
        if response.status() == StatusCode::UNAUTHORIZED {
            self.forget().await?;
            return Err(AuthError::SessionMissing);
        }
        if !response.status().is_success() {
            return Err(AuthError::SettingsFailed);
        }
        if let Some(refreshed) = session_cookie(response.headers(), secure).filter(|s| s != &cookie)
        {
            self.store(refreshed).await?;
        }
        read_json(response, AuthError::SettingsFailed).await
    }

    async fn read_account(
        &self,
        cookie: &str,
    ) -> Result<(Option<Account>, Option<String>), AuthError> {
        let response = self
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
        let session: Option<SessionResponse> =
            read_json(response, AuthError::SessionInvalid).await?;
        if session
            .as_ref()
            .is_some_and(|session| session.user.id.is_empty())
        {
            return Err(AuthError::SessionInvalid);
        }
        Ok((session.map(|session| session.user), refreshed))
    }

    async fn stored_cookie(&mut self) -> Result<Option<String>, AuthError> {
        let load = async {
            let cookie = credential(&self.origin, |entry| match entry.get_password() {
                Ok(cookie) => Ok(Some(cookie)),
                Err(NoEntry) => Ok(None),
                Err(error) => Err(error),
            })
            .await?;
            if let Some(value) = &cookie {
                cookie_header(value, self.url.scheme() == "https")?;
            }
            Ok(cookie)
        };
        self.cookie
            .read(load, delete_credential(&self.origin))
            .await
    }

    async fn store(&mut self, cookie: String) -> Result<(), AuthError> {
        let value = cookie.clone();
        self.cookie
            .write(
                cookie,
                credential(&self.origin, move |entry| entry.set_password(&value)),
            )
            .await
    }

    async fn forget(&mut self) -> Result<(), AuthError> {
        self.cookie.clear(delete_credential(&self.origin)).await
    }
}

// One instance per origin, shared by all windows under BrowserAuth's session lock.
enum CachedCookie {
    Unread,
    Loaded(Option<String>),
    PendingRemoval,
}

impl CachedCookie {
    async fn read(
        &mut self,
        load: impl Future<Output = Result<Option<String>, AuthError>>,
        remove: impl Future<Output = Result<(), AuthError>>,
    ) -> Result<Option<String>, AuthError> {
        match self {
            Self::Loaded(cookie) => Ok(cookie.clone()),
            Self::Unread => {
                let cookie = load.await?;
                *self = Self::Loaded(cookie.clone());
                Ok(cookie)
            }
            Self::PendingRemoval => {
                self.clear(remove).await?;
                Ok(None)
            }
        }
    }

    async fn write(
        &mut self,
        cookie: String,
        persist: impl Future<Output = Result<(), AuthError>>,
    ) -> Result<(), AuthError> {
        if matches!(self, Self::Loaded(_)) {
            *self = Self::Unread;
        }
        persist.await?;
        *self = Self::Loaded(Some(cookie));
        Ok(())
    }

    async fn clear(
        &mut self,
        remove: impl Future<Output = Result<(), AuthError>>,
    ) -> Result<(), AuthError> {
        // A failed keychain deletion must be retried before serving another window.
        *self = Self::PendingRemoval;
        remove.await?;
        *self = Self::Loaded(None);
        Ok(())
    }
}

async fn delete_credential(origin: &str) -> Result<(), AuthError> {
    credential(origin, |entry| match entry.delete_credential() {
        Ok(()) | Err(NoEntry) => Ok(()),
        Err(error) => Err(error),
    })
    .await
}

async fn credential<T: Send + 'static>(
    origin: &str,
    action: impl FnOnce(Entry) -> keyring::Result<T> + Send + 'static,
) -> Result<T, AuthError> {
    let origin = origin.to_owned();
    tauri::async_runtime::spawn_blocking(move || action(credential_entry(&origin)?))
        .await
        .map_err(|_| AuthError::StorageUnavailable)?
        .map_err(|_| AuthError::StorageUnavailable)
}

async fn read_json<T: DeserializeOwned>(
    mut response: Response,
    invalid: AuthError,
) -> Result<T, AuthError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| invalid)? {
        if chunk.len() > MAX_RESPONSE_BYTES - body.len() {
            return Err(invalid);
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| invalid)
}

fn display_name(name: &str) -> Result<&str, AuthError> {
    let name = name.trim();
    // Match the Web and desktop forms' UTF-16 maxlength.
    if name.is_empty() || name.encode_utf16().count() > 128 {
        return Err(AuthError::InvalidName);
    }
    Ok(name)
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

    async fn unexpected<T>() -> Result<T, AuthError> {
        panic!("unexpected credential store access")
    }

    #[test]
    fn windows_share_persisted_credentials_and_rotations() {
        tauri::async_runtime::block_on(async {
            let mut cache = CachedCookie::Unread;
            let load = async { Ok(Some("first".to_owned())) };
            assert_eq!(
                cache.read(load, unexpected()).await.ok(),
                Some(Some("first".into()))
            );
            assert_eq!(
                cache.read(unexpected(), unexpected()).await.ok(),
                Some(Some("first".into()))
            );
            assert!(cache.write("second".into(), async { Ok(()) }).await.is_ok());
            assert_eq!(
                cache.read(unexpected(), unexpected()).await.ok(),
                Some(Some("second".into()))
            );
        });
    }

    #[test]
    fn keychain_errors_allow_retry_without_exposing_an_uncommitted_cookie() {
        tauri::async_runtime::block_on(async {
            let mut cache = CachedCookie::Unread;
            assert!(matches!(
                cache
                    .read(async { Err(AuthError::StorageUnavailable) }, unexpected())
                    .await,
                Err(AuthError::StorageUnavailable)
            ));
            let load = async { Ok(Some("persisted".into())) };
            assert_eq!(
                cache.read(load, unexpected()).await.ok(),
                Some(Some("persisted".into()))
            );
            assert!(matches!(
                cache
                    .write("uncommitted".into(), async {
                        Err(AuthError::StorageUnavailable)
                    })
                    .await,
                Err(AuthError::StorageUnavailable)
            ));
            let reload = async { Ok(Some("persisted".into())) };
            assert_eq!(
                cache.read(reload, unexpected()).await.ok(),
                Some(Some("persisted".into()))
            );
        });
    }

    #[test]
    fn logout_or_expiry_discards_cached_cookie_even_when_deletion_needs_retry() {
        tauri::async_runtime::block_on(async {
            let mut cache = CachedCookie::Loaded(Some("revoked".into()));
            assert!(matches!(
                cache
                    .clear(async { Err(AuthError::StorageUnavailable) })
                    .await,
                Err(AuthError::StorageUnavailable)
            ));
            assert!(matches!(
                cache
                    .read(unexpected(), async { Err(AuthError::StorageUnavailable) })
                    .await,
                Err(AuthError::StorageUnavailable)
            ));
            assert_eq!(
                cache.read(unexpected(), async { Ok(()) }).await.ok(),
                Some(None)
            );
            assert_eq!(
                cache.read(unexpected(), unexpected()).await.ok(),
                Some(None)
            );
        });
    }

    #[test]
    fn forwards_the_session_account_id_to_the_webview() {
        let user = serde_json::json!({
            "id": "account-a",
            "name": "Alice",
            "email": "alice@example.test",
        });
        let session: SessionResponse =
            serde_json::from_value(serde_json::json!({ "user": user })).unwrap();
        assert_eq!(serde_json::to_value(session.user).unwrap(), user);
        assert!(
            serde_json::from_value::<SessionResponse>(serde_json::json!({
                "user": { "name": "Alice", "email": "alice@example.test" },
            }))
            .is_err()
        );
    }

    #[test]
    fn profile_names_use_the_forms_utf16_length_limit() {
        assert_eq!(display_name("  李 明  ").ok(), Some("李 明"));
        assert!(display_name("  ").is_err());
        assert!(display_name(&"🌱".repeat(64)).is_ok());
        assert!(display_name(&"🌱".repeat(65)).is_err());
    }

    #[test]
    fn menu_label_round_trips_through_the_personal_settings_contract() {
        for label in ["name", "email"] {
            let expected = serde_json::json!({ "menuLabel": label });
            let settings: Preferences = serde_json::from_value(expected.clone()).unwrap();
            assert_eq!(serde_json::to_value(settings).unwrap(), expected);
        }
        assert!(serde_json::from_str::<Preferences>(r#"{"menuLabel":"other"}"#).is_err());
    }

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
