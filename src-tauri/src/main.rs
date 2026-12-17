#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;
mod quick;
mod icons;
mod browser;
mod downloads;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(downloads::Downloads::default())
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } if window.label() == "quick" => {
                api.prevent_close();
                let _ = window.hide();
            }
            tauri::WindowEvent::Destroyed if window.label() == "main" => window.app_handle().exit(0),
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            icons::site_icon, icons::site_preview, browser::open_site,
            quick::quick_shortcut, quick::quick_show, quick::quick_resize, quick::quick_hide,
            downloads::download_folder, downloads::choose_download_folder,
            downloads::start_download, downloads::download_chunk, downloads::end_download
        ])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Folder");
}
