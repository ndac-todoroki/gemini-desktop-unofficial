// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use serde::Serialize;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

#[derive(Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AppNotificationType {
    Success,
    Failure,
    Info,
}

#[derive(Clone, Serialize)]
pub struct AppNotification {
    pub id: String,
    #[serde(rename = "type")]
    pub notif_type: AppNotificationType,
    pub message: String,
}

pub trait NotifiableEvent {
    fn to_app_notification(&self) -> AppNotification;
}
#[tauri::command]
fn open_in_browser(app_handle: tauri::AppHandle, url: String) {
    let _ = app_handle.opener().open_url(url, None::<&str>);
}

#[tauri::command]
fn emit_title_changed(app_handle: tauri::AppHandle, title: String) {
    use tauri::Emitter;
    let _ = app_handle.emit("title-changed", title);
}

#[tauri::command]
fn emit_theme_changed(app_handle: tauri::AppHandle, theme: String) {
    use tauri::Emitter;
    let _ = app_handle.emit("theme-changed", theme);
}

pub fn notify_event(app_handle: tauri::AppHandle, event: &dyn NotifiableEvent) {
    use tauri::Emitter;
    let payload = event.to_app_notification();
    let _ = app_handle.emit("app-notification", payload);
}

#[derive(Clone, serde::Serialize)]
#[serde(tag = "status")]
enum MarkdownCopyEvent {
    Success,
    Error(String),
}

impl NotifiableEvent for MarkdownCopyEvent {
    fn to_app_notification(&self) -> AppNotification {
        match self {
            MarkdownCopyEvent::Success => AppNotification {
                id: "".to_string(), // フロント側でUUIDを振るため空でOK
                notif_type: AppNotificationType::Success,
                message: "コピーしました".to_string(),
            },
            MarkdownCopyEvent::Error(message) => AppNotification {
                id: "".to_string(),
                notif_type: AppNotificationType::Failure,
                message: format!("コピーに失敗しました: {}", message),
            },
        }
    }
}

#[tauri::command]
fn copy_markdown_to_clipboard(app_handle: tauri::AppHandle, html: String) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;

    match html_to_markdown_rs::convert(&html, Default::default()) {
        Ok(markdown) => {
            if let Err(e) = app_handle.clipboard().write_text(markdown) {
                notify_event(app_handle, &MarkdownCopyEvent::Error(e.to_string()));
                return Err(e.to_string());
            }
            notify_event(app_handle, &MarkdownCopyEvent::Success);
            Ok(())
        }
        Err(e) => {
            notify_event(app_handle, &MarkdownCopyEvent::Error(e.to_string()));
            Err(e.to_string())
        }
    }
}

// （不要な WebviewBuilder インポートを削除）
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_handle = app.handle();
            let main_window = app_handle.get_window("main").unwrap();

            // window-state プラグイン等による状態復元を上書きするため、明示的にOSタイトルバーをオフにする
            let _ = main_window.set_decorations(false);

            // 開発時のみ：起動時にDevToolsを自動表示
            #[cfg(debug_assertions)]
            if let Some(wv) = app_handle.get_webview_window("main") {
                wv.open_devtools();
            }

            // インジェクションスクリプトを外部ファイルから読み込み
            let injection_script = include_str!("../../src/injection-script.js").to_string();

            // 子Webviewの作成とアタッチ (tauri v2: window.add_child)
            use tauri::webview::{WebviewBuilder};
            use tauri::{PhysicalPosition, PhysicalSize};

            let scale_factor = main_window.scale_factor().unwrap_or(1.0);
            let titlebar_height_px = (40.0 * scale_factor) as u32;
            let size = main_window.inner_size().unwrap();
            let height = if size.height > titlebar_height_px { size.height - titlebar_height_px } else { 0 };

            let gemini_webview = main_window.add_child(
                WebviewBuilder::new("gemini_view", tauri::WebviewUrl::External("https://gemini.google.com".parse().unwrap()))
                    .initialization_script(injection_script),
                PhysicalPosition::new(0, titlebar_height_px as i32),
                PhysicalSize::new(size.width, height)
            ).expect("failed to create child webview");

            // リサイズ時に子Webviewも追従させる
            let webview_clone = gemini_webview.clone();
            let mw_clone = main_window.clone();
            main_window.on_window_event(move |event| {
                if let tauri::WindowEvent::Resized(size) = event {
                    let scale_factor = mw_clone.scale_factor().unwrap_or(1.0);
                    let titlebar_height_px = (40.0 * scale_factor) as u32;
                    let height = if size.height > titlebar_height_px { size.height - titlebar_height_px } else { 0 };

                    let _ = webview_clone.set_bounds(tauri::Rect {
                        position: tauri::Position::Physical(PhysicalPosition::new(0, titlebar_height_px as i32)),
                        size: tauri::Size::Physical(PhysicalSize::new(size.width, height)),
                    });
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![open_in_browser, emit_title_changed, emit_theme_changed, copy_markdown_to_clipboard])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
