// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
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

// （不要な WebviewBuilder インポートを削除）
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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

            let injection_script = r#"
                (function() {
                    function init() {
                        // DOMContentLoaded後はURLが確定しているため、メインフレームのみ処理
                        const url = window.location.href;
                        if (!url.startsWith('https://gemini.google.com') || url.includes('/_/')) return;

                        try {
                            // リンク制御
                            window.addEventListener('click', (e) => {
                                const a = e.target.closest('a');
                                if (!a || !a.href) return;
                                const isInternal = a.href.startsWith('https://gemini.google.com') || 
                                                   a.href.startsWith('https://accounts.google.com') ||
                                                   a.href.startsWith('https://myaccount.google.com') ||
                                                   a.href.startsWith('tauri://');
                                if (!isInternal) {
                                    e.preventDefault();
                                    window.__TAURI_INTERNALS__.invoke("open_in_browser", { url: a.href });
                                }
                            }, { capture: true });

                            // テーマ監視
                            const getTheme = () => {
                                const body = document.body;
                                if (body && body.classList.contains('dark-theme')) return 'dark';
                                if (body && body.classList.contains('light-theme')) return 'light';
                                // フォールバック: 従来の方法
                                const isDark = !!(document.documentElement && document.documentElement.className.includes('dark')) ||
                                               !!(body && body.className.includes('dark'));
                                return isDark ? 'dark' : 'light';
                            };
                            const observer = new MutationObserver(() => {
                                const theme = getTheme();
                                if (window.__lastTheme !== theme) {
                                    window.__lastTheme = theme;
                                    window.__TAURI_INTERNALS__.invoke("emit_theme_changed", { theme: theme });
                                }
                            });
                            if (document.documentElement) {
                                observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
                            }
                            if (document.body) {
                                observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
                            }

                            // 会話タイトル監視
                            let lastTitle = "Gemini";
                            setInterval(() => {
                                const selectedEl = document.querySelector('conversations-list > .conversations-container > .conversation-items-container > .selected');
                                const titleEl = selectedEl ? selectedEl.parentElement?.querySelector(".conversation > .conversation-title") : null;
                                const currentTitle = (titleEl && titleEl.textContent) ? titleEl.textContent.trim() : "";
                                if (currentTitle !== lastTitle) {
                                    lastTitle = currentTitle;
                                    window.__TAURI_INTERNALS__.invoke("emit_title_changed", { title: currentTitle });
                                }
                            }, 200);

                            // 初回送信（MutationObserverがまだ送信していない場合のみ）
                            setTimeout(() => {
                                const theme = getTheme();
                                if (!window.__lastTheme) {
                                    window.__lastTheme = theme;
                                    window.__TAURI_INTERNALS__.invoke("emit_theme_changed", { theme });
                                }
                                const titleEl = document.querySelector('conversations-list > .conversations-container > .conversation-items-container > a.selected > .conversation-title');
                                if (titleEl && titleEl.innerText) {
                                    window.__TAURI_INTERNALS__.invoke("emit_title_changed", { title: titleEl.innerText.trim() });
                                }
                            }, 1500);

                        } catch(err) {
                            console.error("[Tauri] injection error:", err);
                        }
                    }

                    if (document.readyState === 'loading') {
                        document.addEventListener('DOMContentLoaded', init);
                    } else {
                        init();
                    }
                })();
            "#;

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
        .invoke_handler(tauri::generate_handler![greet, open_in_browser, emit_title_changed, emit_theme_changed])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
