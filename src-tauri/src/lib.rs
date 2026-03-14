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

                            // --- Markdown Copy Feature ---
                            function createCopyButton() {
                                const btn = document.createElement('button');
                                btn.className = 'markdown-copy-btn mat-icon';
                                btn.title = 'Copy as Markdown';
                                btn.setAttribute('aria-label', 'Copy as Markdown');
                                btn.style.cssText = 'background:transparent;border:none;cursor:pointer;padding:8px;display:flex;align-items:center;justify-content:center;border-radius:50%;color:var(--gemini-color-on-surface-variant, #444746);';
                                btn.onmouseenter = () => btn.style.backgroundColor = 'var(--gemini-color-surface-variant, rgba(0,0,0,0.05))';
                                btn.onmouseleave = () => btn.style.backgroundColor = 'transparent';
                                
                                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                                svg.setAttribute("width", "24");
                                svg.setAttribute("height", "24");
                                svg.setAttribute("fill", "currentColor");
                                svg.setAttribute("viewBox", "0 0 16 16");
                                const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                                path.setAttribute("d", "M14.85 3H1.15C.52 3 0 3.52 0 4.15v7.7c0 .63.52 1.15 1.15 1.15h13.7c.63 0 1.15-.52 1.15-1.15v-7.7C16 3.52 15.48 3 14.85 3zM9 11H7V5.8L5.5 8.2 4 5.8V11H2V5h2l1.5 2.3L7 5h2v6zm2.99.5L9.5 8H11V5h2v3h1.5l-2.51 3.5z");
                                svg.appendChild(path);
                                btn.appendChild(svg);
                                
                                return btn;
                            }
                            
                            async function handleCopy(e) {
                                const btn = e.currentTarget;
                                const container = btn.closest('model-response') || btn.closest('.response-container');
                                if (!container) return;
                                const msgContent = container.querySelector('message-content');
                                if (!msgContent) return;
                                try {
                                    // Make button visually distinct as it's computing
                                    btn.style.opacity = '0.5';
                                    await window.__TAURI_INTERNALS__.invoke('copy_markdown_to_clipboard', { html: msgContent.innerHTML });
                                    // Make sure we bring the opacity back (user requested no toast feedback locally)
                                    btn.style.opacity = '1';
                                } catch(err) {
                                    console.error("Markdown copy error:", err);
                                    btn.style.opacity = '1';
                                }
                            }
                            function processNode(node) {
                                if (node.nodeType === 1) { // ELEMENT_NODE
                                    const actionBars = (node.matches && node.matches('message-actions')) ? [node] : Array.from(node.querySelectorAll('message-actions'));
                                    actionBars.forEach(bar => {
                                        if (bar.querySelector('.markdown-copy-btn')) return;
                                        const btn = createCopyButton();
                                        btn.addEventListener('click', handleCopy);
                                        // Geminiの場合、user-feedbackの中に直接追加するか、既存のボタンコンテナを探す
                                        const container = bar.querySelector('.buttons-container') || bar;
                                        container.querySelector(".actions-container-v2 > .buttons-container-v2").appendChild(btn);
                                    });
                                }
                            }
                            const copyObserver = new MutationObserver(mutations => mutations.forEach(m => m.addedNodes.forEach(processNode)));
                            processNode(document.body);
                            copyObserver.observe(document.body, { childList: true, subtree: true });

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
        .invoke_handler(tauri::generate_handler![open_in_browser, emit_title_changed, emit_theme_changed, copy_markdown_to_clipboard])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
