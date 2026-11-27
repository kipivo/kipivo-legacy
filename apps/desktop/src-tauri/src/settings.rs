use tauri::{AppHandle, Manager, WebviewWindowBuilder};
use tokio::sync::Mutex;

pub const LABEL: &str = "settings";
static WINDOW_OPERATION: Mutex<()> = Mutex::const_new(());

#[tauri::command]
pub async fn open_settings_window(app: AppHandle) -> tauri::Result<()> {
    let _operation = WINDOW_OPERATION.lock().await;
    if let Some(window) = app.get_webview_window(LABEL) {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == LABEL)
        .ok_or(tauri::Error::WindowNotFound)?;
    WebviewWindowBuilder::from_config(&app, config)?.build()?;
    Ok(())
}

pub async fn close(app: &AppHandle) {
    let _operation = WINDOW_OPERATION.lock().await;
    if let Some(window) = app.get_webview_window(LABEL) {
        if let Err(error) = window.destroy() {
            eprintln!("Unable to close the settings window: {error}");
        }
    }
}
