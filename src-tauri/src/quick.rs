use tauri::{AppHandle, Emitter, LogicalSize, Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

fn reveal(window: &WebviewWindow) -> tauri::Result<()> {
    window.show()?;
    if window.is_minimized()? { window.unminimize()?; }
    window.set_focus()
}

#[tauri::command]
pub async fn quick_show(app: AppHandle) -> Result<(), ()> {
    let window = app.get_webview_window("quick").ok_or(())?;
    if !window.is_visible().map_err(|_| ())? {
        let _ = window.center();
        let _ = window.emit_to("quick", "quick-opening", ());
    }
    reveal(&window).map_err(|_| ())
}

#[tauri::command]
pub async fn quick_hide(app: AppHandle, library: bool) -> Result<(), ()> {
    app.get_webview_window("quick").ok_or(())?.hide().map_err(|_| ())?;
    if library { reveal(&app.get_webview_window("main").ok_or(())?).map_err(|_| ())?; }
    Ok(())
}

#[tauri::command]
pub async fn quick_resize(app: AppHandle, height: u32) -> Result<(), ()> {
    let window = app.get_webview_window("quick").ok_or(())?;
    window.set_size(LogicalSize::new(706, height.clamp(100, 680))).map_err(|_| ())
}

fn parse(value: &str) -> Option<Shortcut> {
    let key = value.rsplit('+').next()?;
    let function = key.strip_prefix('F').and_then(|n| n.parse::<u8>().ok()).is_some_and(|n| (1..=24).contains(&n));
    if !function && !value.split('+').any(|token| matches!(token, "Ctrl" | "Alt" | "Win")) { return None; }
    value.replace("Win+", "Super+").parse().ok()
}

#[tauri::command]
pub async fn quick_shortcut(app: AppHandle, shortcut: String) -> &'static str {
    let keys = app.global_shortcut();
    if keys.unregister_all().is_err() {return "error"}
    if shortcut.is_empty() {return "ready"}
    let Some(key) = parse(&shortcut) else {return "invalid"};
    match keys.on_shortcut(key, |app, _, event| {
        if event.state == ShortcutState::Pressed {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(window) = handle.get_webview_window("quick") {
                    if window.is_focused().unwrap_or(false) && window.is_visible().unwrap_or(false) {
                        let _ = window.hide();
                    } else {
                        let _ = quick_show(handle).await;
                    }
                }
            });
        }
    }) {
        Ok(()) => "ready",
        Err(_) => "conflict",
    }
}

#[test]
fn shortcuts() {
    for key in ["Ctrl+Shift+Space","Ctrl+Alt+Q","Win+Shift+7","Alt+ArrowDown","F8"] {
        assert!(parse(key).is_some(),"{key}");
    }
    for key in ["A","Shift+Space","Ctrl+Unknown","Ctrl+"] {assert!(parse(key).is_none(),"{key}");}
}
