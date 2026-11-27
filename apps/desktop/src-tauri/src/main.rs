#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod auth;
mod files;
mod runs;
mod settings;
mod tray;

use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

fn main() {
    tauri::Builder::default()
        // Windows and Linux forward the browser callback to the running instance.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .manage(auth::BrowserAuth::new())
        .manage(files::LocalFileVault::from_env())
        .manage(kipivo_runner::RunnerHistory::from_env())
        .setup(|app| {
            if let Err(error) = tray::install(app) {
                eprintln!("Unable to initialize the Kipivo tray: {error}");
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let auth = handle.state::<auth::BrowserAuth>();
                for url in event.urls() {
                    if auth.receive_callback(&url) {
                        tray::show_main_window(&handle);
                        break;
                    }
                }
            });
            Ok(())
        })
        .on_window_event(tray::hide_on_close)
        .invoke_handler(tauri::generate_handler![
            auth::auth_session,
            auth::auth_sign_in,
            auth::auth_cancel_sign_in,
            auth::auth_sign_out,
            auth::auth_update_profile,
            auth::auth_get_preferences,
            auth::auth_update_preferences,
            files::list_local_files,
            files::import_local_file,
            files::delete_local_file,
            runs::list_runs,
            runs::get_run,
            settings::open_settings_window,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Kipivo Desktop")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = _event
            {
                tray::show_main_window(_app);
            }
        });
}
