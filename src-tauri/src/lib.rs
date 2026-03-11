// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use tauri::{menu::{Menu, CheckMenuItem}, Manager};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
fn open_in_browser(app_handle: tauri::AppHandle, url: String) {
    let _ = app_handle.opener().open_url(url, None::<&str>);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // 1. メニュー項目の作成
            let toggle_top = CheckMenuItem::with_id(
                app,
                "always_on_top",
                "常に最前面に表示",
                true,
                false,
                None::<&str>
            )?;

            // 2. メニューバーに登録
            let menu = Menu::with_items(app, &[&toggle_top])?;
            app.set_menu(menu)?;

            // 3. クリックイベントのハンドル
            app.on_menu_event(move |app_handle, event| {
                if event.id == "always_on_top" {
                    if let Some(window) = app_handle.get_webview_window("main") {
                        let is_top = window.is_always_on_top().unwrap_or(false);
                        let _ = window.set_always_on_top(!is_top);
                    }
                }
            });

            // 4. 外部リンク制御用スクリプトの注入
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.eval(r#"
                    window.addEventListener('click', (e) => {
                        const a = e.target.closest('a');
                        if (!a || !a.href) return;
                        
                        // アプリ内で開くURLの条件（Gemini、Googleログイン、ローカルホスト等）
                        const isInternal = a.href.startsWith('https://gemini.google.com') || 
                                           a.href.startsWith('https://accounts.google.com') ||
                                           a.href.startsWith('https://myaccount.google.com') ||
                                           a.href.startsWith(window.location.origin) || 
                                           a.href.startsWith('tauri://');
                                           
                        if (!isInternal) {
                            e.preventDefault();
                            window.__TAURI_INTERNALS__.invoke("open_in_browser", { url: a.href });
                        }
                    }, { capture: true });
                "#);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![greet, open_in_browser])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
