import { core } from '@tauri-apps/api';

(function() {
    // テーマ状態を追跡するための局部変数
    type Theme = 'dark' | 'light';
    let currentTheme: Theme;

    function init() {
        // DOMContentLoaded後はURLが確定しているため、メインフレームのみ処理
        const url = window.location.href;
        if (!url.startsWith('https://gemini.google.com') || url.includes('/_/')) return;

        try {
            // リンク制御
            window.addEventListener('click', (e) => {
                // EventTargetがElementであることを確認してからキャストする
                if (!(e.target instanceof Element)) return;

                const a = e.target.closest('a');
                if (!a?.href) return;

                const INTERNAL_PREFIXES = [
                    'https://gemini.google.com',
                    'https://accounts.google.com',
                    'https://myaccount.google.com',
                    'tauri://'
                ];
                const isInternal = INTERNAL_PREFIXES.some(prefix => a.href.startsWith(prefix));
                if (!isInternal) {
                    e.preventDefault();
                    core.invoke("open_in_browser", { url: a.href });
                }
            }, { capture: true });

            // テーマ監視
            const getTheme = (): Theme => {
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
                if (currentTheme !== theme) {
                    currentTheme = theme;
                    core.invoke("emit_theme_changed", { theme: theme });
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
                    core.invoke("emit_title_changed", { title: currentTitle });
                }
            }, 200);

            // 初回送信（MutationObserverがまだ送信していない場合のみ）
            setTimeout(() => {
                const theme = getTheme();
                currentTheme = theme;
                core.invoke("emit_theme_changed", { theme });
                const titleEl = document.querySelector('conversations-list > .conversations-container > .conversation-items-container > a.selected > .conversation-title') as HTMLElement;
                if (titleEl && titleEl.innerText) {
                    core.invoke("emit_title_changed", { title: titleEl.innerText.trim() });
                }
            }, 1500);

            // --- Markdown Copy Feature ---
            function createCopyButton() {
                const btn = document.createElement('button');
                const div1 = document.createElement('div');
                const span1 = document.createElement('span');
                const span2 = document.createElement('span');

                div1.appendChild(btn);
                div1.appendChild(span1);
                div1.appendChild(span2);

                span1.className = 'mat-mdc-button-persistent-ripple mdc-button__ripple';
                span2.className = 'mat-ripple mat-mdc-button-ripple';

                // btn.className = 'markdown-copy-btn mdc-button mat-mdc-button-base mat-mdc-menu-trigger mat-mdc-tooltip-trigger mat-mdc-button mat-unthemed icon-button mat-mdc-button mat-mdc-button-touch-target';
                btn.className = [
                    'markdown-copy-btn',
                    'mdc-button',
                    'mat-mdc-button-base',
                    'mat-mdc-tooltip-trigger',
                    'icon-button',
                    'mat-mdc-button',
                    'mat-unthemed',
                ].join(' ');
                btn.title = 'Copy as Markdown';
                btn.setAttribute('mat-button', '');
                btn.setAttribute('mattooltip', 'Markdown');
                btn.setAttribute('aria-label', 'Copy as Markdown');
                btn.setAttribute('mat-ripple-loader-class-name', 'mat-mdc-button-ripple');

                Object.assign(btn.style, {
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '50%',
                    color: 'var(--gemini-color-on-surface-variant)'
                });

                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("width", "24");
                svg.setAttribute("height", "24");
                svg.setAttribute("fill", "currentColor");
                svg.setAttribute("viewBox", "0 0 16 16");
                const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                path.setAttribute("d", "M14.85 3H1.15C.52 3 0 3.52 0 4.15v7.7c0 .63.52 1.15 1.15 1.15h13.7c.63 0 1.15-.52 1.15-1.15v-7.7C16 3.52 15.48 3 14.85 3zM9 11H7V5.8L5.5 8.2 4 5.8V11H2V5h2l1.5 2.3L7 5h2v6zm2.99.5L9.5 8H11V5h2v3h1.5l-2.51 3.5z");
                svg.appendChild(path);
                btn.appendChild(svg);

                btn.onmouseenter = () => btn.style.backgroundColor = 'var(--gemini-color-surface-variant, rgba(0,0,0,0.05))';
                btn.onmouseleave = () => btn.style.backgroundColor = 'transparent';
                
                return div1;
            }
            
            async function handleCopy(e: MouseEvent) {
                const btn = e.currentTarget as HTMLButtonElement;
                const container = btn.closest('model-response') || btn.closest('.response-container');
                if (!container) return;
                const msgContent = container.querySelector('message-content');
                if (!msgContent) return;
                try {
                    // Make button visually distinct as it's computing
                    btn.style.opacity = '0.5';
                    await core.invoke('copy_markdown_to_clipboard', { html: msgContent.innerHTML });
                    // Make sure we bring the opacity back (user requested no toast feedback locally)
                    btn.style.opacity = '1';
                } catch(err) {
                    console.error("Markdown copy error:", err);
                    btn.style.opacity = '1';
                }
            }

            // 型ガード関数の定義
            function isElement(node: Node): node is Element {
                return node.nodeType === Node.ELEMENT_NODE;
            }

            function processNode(node: Node) {
                if (!isElement(node)) return;
                
                const actionBars = node.matches('message-actions') ? [node] : Array.from(node.querySelectorAll('message-actions'));
                actionBars.forEach(bar => {
                    if (bar.querySelector('.markdown-copy-btn')) return;
                    const btn = createCopyButton();
                    btn.addEventListener('click', handleCopy);
                    // Geminiの場合、user-feedbackの中に直接追加するか、既存のボタンコンテナを探す
                    const container = bar.querySelector('.buttons-container') || bar;
                    const buttonsContainer = container.querySelector(".actions-container-v2 > .buttons-container-v2");
                    if (buttonsContainer) {
                        buttonsContainer.appendChild(btn);
                    }
                });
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
