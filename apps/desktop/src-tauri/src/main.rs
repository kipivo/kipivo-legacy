#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod auth;

use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

fn main() {
    tauri::Builder::default()
        // Windows and Linux forward the browser callback to the running instance.
        .plugin(tauri_plugin_single_instance::init(|_, _, _| {}))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .manage(auth::BrowserAuth::new())
        .setup(|app| {
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let auth = handle.state::<auth::BrowserAuth>();
                for url in event.urls() {
                    if auth.receive_callback(&url) {
                        if let Some(window) = handle.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                        break;
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::auth_session,
            auth::auth_sign_in,
            auth::auth_cancel_sign_in,
            auth::auth_sign_out,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Kipivo Desktop");
}
