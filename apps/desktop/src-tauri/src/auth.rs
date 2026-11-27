mod session;

use std::{sync::Mutex, time::Duration};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::Url;
use serde::Serialize;
use session::{Account, MenuLabel, Preferences, SessionClient};
use sha2::{Digest, Sha256};
use tauri::{ipc::Channel, AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, Mutex as AsyncMutex};

const WEB_ORIGIN: &str = match option_env!("KIPIVO_DESKTOP_WEB_ORIGIN") {
    Some(origin) => origin,
    None => "https://kipivo.com",
};
const CALLBACK: &str = "kipivo-desktop://auth/callback?";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(10 * 60);

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthError {
    RandomUnavailable,
    Busy,
    #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
    CallbackUnavailable,
    BrowserUnavailable,
    TimedOut,
    WebOriginInvalid,
    ConnectionUnavailable,
    NetworkUnavailable,
    StorageUnavailable,
    LinkExpired,
    ExchangeFailed,
    SessionMissing,
    SessionUnverified,
    SignOutFailed,
    InvalidName,
    SettingsFailed,
    SessionReadFailed,
    SessionInvalid,
}

pub struct BrowserAuth {
    session: Result<AsyncMutex<SessionClient>, AuthError>,
    pending: Mutex<Option<PendingCallback>>,
}

struct PendingCallback {
    state: String,
    send: oneshot::Sender<String>,
}

impl BrowserAuth {
    pub fn new() -> Self {
        let origin =
            std::env::var("KIPIVO_DESKTOP_WEB_ORIGIN").unwrap_or_else(|_| WEB_ORIGIN.to_owned());
        Self {
            session: SessionClient::new(&origin).map(AsyncMutex::new),
            pending: Mutex::new(None),
        }
    }

    fn session(&self) -> Result<&AsyncMutex<SessionClient>, AuthError> {
        self.session.as_ref().map_err(|&error| error)
    }

    pub fn receive_callback(&self, url: &Url) -> bool {
        let mut pending = self.pending.lock().expect("pending sign-in lock");
        let Some(code) = pending
            .as_ref()
            .and_then(|request| callback_code(url, &request.state))
        else {
            return false;
        };
        pending
            .take()
            .is_some_and(|request| request.send.send(code).is_ok())
    }

    fn clear_pending(&self) {
        self.pending.lock().expect("pending sign-in lock").take();
    }
}

fn callback_code(url: &Url, state: &str) -> Option<String> {
    if !url.as_str().starts_with(CALLBACK)
        || url.fragment().is_some()
        || url.query()?.bytes().filter(|byte| *byte == b'&').count() != 1
    {
        return None;
    }
    let mut params = url.query_pairs();
    let (first, second) = (params.next()?, params.next()?);
    let ((code_key, code), (state_key, value)) = if first.0 == "code" {
        (first, second)
    } else {
        (second, first)
    };
    (params.next().is_none()
        && code_key == "code"
        && state_key == "state"
        && value == state
        && code.len() == 43
        && code
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_')))
    .then(|| code.into_owned())
}

fn random_token() -> Result<String, AuthError> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| AuthError::RandomUnavailable)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

async fn session_expired(app: &AppHandle) {
    let _ = app.emit_to("main", "desktop-session-expired", ());
    crate::settings::close(app).await;
}

async fn check_settings_session<T>(
    app: &AppHandle,
    result: Result<T, AuthError>,
) -> Result<T, AuthError> {
    if matches!(result, Err(AuthError::SessionMissing)) {
        session_expired(app).await;
    }
    result
}

#[tauri::command]
pub async fn auth_session(
    window: WebviewWindow,
    auth: State<'_, BrowserAuth>,
) -> Result<Option<Account>, AuthError> {
    let mut session = auth.session()?.lock().await;
    let account = session.restore().await?;
    if account.is_none()
        && (window.label() == crate::settings::LABEL
            || window.get_webview_window(crate::settings::LABEL).is_some())
    {
        session_expired(window.app_handle()).await;
    }
    Ok(account)
}

#[tauri::command]
pub async fn auth_sign_in(
    auth: State<'_, BrowserAuth>,
    app: AppHandle,
    progress: Channel<&'static str>,
) -> Result<Option<Account>, AuthError> {
    let mut session = auth.session()?.try_lock().map_err(|_| AuthError::Busy)?;

    // When run directly (including an AppImage), there may be no installer to register the scheme.
    #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
    {
        use tauri_plugin_deep_link::DeepLinkExt;
        if !app
            .deep_link()
            .is_registered("kipivo-desktop")
            .unwrap_or(false)
        {
            app.deep_link()
                .register_all()
                .map_err(|_| AuthError::CallbackUnavailable)?;
        }
    }

    let verifier = random_token()?;
    let state = random_token()?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut authorize = session.endpoint("/authorize");
    authorize.query_pairs_mut().extend_pairs([
        ("client_id", "desktop"),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);

    let (send, receive) = oneshot::channel();
    *auth.pending.lock().expect("pending sign-in lock") = Some(PendingCallback { state, send });
    if app
        .opener()
        .open_url(authorize.as_str(), None::<&str>)
        .is_err()
    {
        auth.clear_pending();
        return Err(AuthError::BrowserUnavailable);
    }

    let _ = progress.send("waiting");
    let result = tokio::time::timeout(SIGN_IN_TIMEOUT, receive).await;
    auth.clear_pending();
    let code = match result {
        Ok(Ok(code)) => code,
        Ok(Err(_)) => return Ok(None),
        Err(_) => return Err(AuthError::TimedOut),
    };

    let _ = progress.send("finishing");
    session.exchange(&code, &verifier).await.map(Some)
}

#[tauri::command]
pub fn auth_cancel_sign_in(auth: State<'_, BrowserAuth>) {
    auth.clear_pending();
}

#[tauri::command]
pub async fn auth_sign_out(app: AppHandle, auth: State<'_, BrowserAuth>) -> Result<(), AuthError> {
    let mut session = auth.session()?.lock().await;
    session.sign_out().await?;
    crate::settings::close(&app).await;
    Ok(())
}

#[tauri::command]
pub async fn auth_update_profile(
    app: AppHandle,
    auth: State<'_, BrowserAuth>,
    name: String,
) -> Result<Account, AuthError> {
    let mut session = auth.session()?.lock().await;
    let account = check_settings_session(&app, session.update_profile(&name).await).await?;
    let _ = app.emit_to("main", "desktop-profile-changed", &account);
    Ok(account)
}

#[tauri::command]
pub async fn auth_get_preferences(
    app: AppHandle,
    auth: State<'_, BrowserAuth>,
) -> Result<Preferences, AuthError> {
    let mut session = auth.session()?.lock().await;
    check_settings_session(&app, session.get_preferences().await).await
}

#[tauri::command]
pub async fn auth_update_preferences(
    app: AppHandle,
    auth: State<'_, BrowserAuth>,
    menu_label: MenuLabel,
) -> Result<Preferences, AuthError> {
    let mut session = auth.session()?.lock().await;
    let preferences =
        check_settings_session(&app, session.update_preferences(menu_label).await).await?;
    let _ = app.emit_to("main", "desktop-preferences-changed", &preferences);
    Ok(preferences)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accepts_the_desktop_callback_for_the_pending_request() {
        let state = "pending-state";
        let code = "a".repeat(43);
        let valid = format!("{CALLBACK}state={state}&code={code}");
        assert_eq!(
            callback_code(&Url::parse(&valid).unwrap(), state),
            Some(code.clone())
        );
        for invalid in [
            valid.replace("kipivo-desktop:", "kipivo:"),
            valid.replace("//auth/", "//other/"),
            valid.replace("callback?", "callback/other?"),
            valid.replace(state, "stale-state"),
            valid.replace(&code, "invalid-code"),
            format!("{valid}&code={code}"),
            format!("{valid}&"),
            format!("{valid}#fragment"),
        ] {
            assert_eq!(callback_code(&Url::parse(&invalid).unwrap(), state), None);
        }
    }

    #[test]
    fn callback_can_only_complete_the_active_request_once() {
        let auth = BrowserAuth::new();
        let code = "a".repeat(43);
        let url = Url::parse(&format!("{CALLBACK}code={code}&state=pending-state")).unwrap();
        assert!(!auth.receive_callback(&url));

        let (send, mut receive) = oneshot::channel();
        *auth.pending.lock().unwrap() = Some(PendingCallback {
            state: "pending-state".into(),
            send,
        });
        assert!(auth.receive_callback(&url));
        assert_eq!(receive.try_recv().unwrap(), code);
        assert!(!auth.receive_callback(&url));
    }
}
