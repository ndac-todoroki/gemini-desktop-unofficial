import { createSignal, createEffect, onMount, onCleanup, Show } from "solid-js";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import styles from "./Titlebar.module.css";

// アニメーション時間の定数（ms）
const TIMINGS = {
    ANIM_IN_TOTAL: 550, // 背景フェードイン開始〜文字スライドイン完了までの合計時間
    DISPLAY: 1000,      // 通知を完全に表示しておく時間
    FADE_OUT: 300,      // 全体のフェードアウト時間
};

type NotifType = "success" | "failure" | "info";
interface AppNotification {
    id: string;
    type: NotifType;
    message: string;
}

type AnimState = "idle" | "visible" | "exiting";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function Titlebar() {
    const appWindow = getCurrentWindow();
    const [pageTitle, setPageTitle] = createSignal("");
    const [isAlwaysOnTop, setIsAlwaysOnTop] = createSignal(false);

    // 通知キューとアニメーション状態
    const [notifications, setNotifications] = createSignal<AppNotification[]>([]);
    const [activeNotif, setActiveNotif] = createSignal<AppNotification | null>(null);
    const [animState, setAnimState] = createSignal<AnimState>("idle");
    const [isProcessing, setIsProcessing] = createSignal(false);
    const [_, setTheme] = createSignal("light");

    // 通知キューを順番に処理
    const processQueue = async () => {
        if (isProcessing()) return;
        setIsProcessing(true);

        while (notifications().length > 0) {
            const current = notifications()[0];
            setAnimState("idle");
            setActiveNotif(current);
            // ブラウザが初期状態を描画するための隙間を空ける
            await sleep(10);

            // 1. 表示アニメーション開始
            // （CSS側の transition-delay により、背景と文字が時間差でアニメーションします）
            setAnimState("visible");

            // アニメーション完了までの時間 + 表示しておきたい時間を待機
            await sleep(TIMINGS.ANIM_IN_TOTAL + TIMINGS.DISPLAY);

            // 2. 消失アニメーション開始
            setAnimState("exiting");
            await sleep(TIMINGS.FADE_OUT);

            // キューから先頭を削除
            setNotifications((prev) => prev.slice(1));

            // 次の通知がある場合は、少しだけ間を開ける（連続時の視認性向上）
            if (notifications().length > 0) {
                await sleep(100);
            }
        }

        // 全ての通知が完了
        setActiveNotif(null);
        setAnimState("idle");
        setIsProcessing(false); // タイトルがフェードインして再表示されます
    };

    createEffect(() => {
        if (notifications().length > 0 && !isProcessing()) {
            processQueue();
        }
    });

    onMount(async () => {
        // Tauri内部（lib.rsからのインジェクションなど）から送られてくるテーマ変更イベントをリッスン
        const unlistenTheme = await listen<string>("theme-changed", (event) => {
            setTheme(event.payload);
            document.documentElement.setAttribute('data-theme', event.payload);
        });

        // 会話タイトルの変更を受信
        const unlistenTitle = await listen<string>("title-changed", (event) => {
            setPageTitle(event.payload);
        });

        // アプリケーション通知の受信
        const unlistenNotif = await listen<AppNotification>("app-notification", (event) => {
            const { id: _, ...rest } = event.payload;
            setNotifications((prev) => [
                ...prev,
                { id: crypto.randomUUID(), ...rest }
            ]);
        });

        onCleanup(() => {
            unlistenTheme();
            unlistenTitle();
            unlistenNotif();
        });
    });

    // ウィンドウコントロール
    const handleTitlebarMouseDown = () => appWindow.startDragging();
    const toggleAlwaysOnTop = async () => {
        const nextState = !isAlwaysOnTop();
        await appWindow.setAlwaysOnTop(nextState);
        setIsAlwaysOnTop(nextState);
    };
    const minimize = () => appWindow.minimize();
    const toggleMaximize = () => appWindow.toggleMaximize();
    const close = () => appWindow.close();

    const renderIcon = (type: NotifType) => {
        switch (type) {
            case "success": return <span class={styles.notifIcon}>✅</span>;
            case "failure": return <span class={styles.notifIcon}>❌</span>;
            case "info": return <span class={styles.notifIcon}>ℹ️</span>;
            default: return null;
        }
    };

    return (
        <div class={styles.titlebar}>
            {/* ドラッグ可能な領域とタイトル */}
            <div data-tauri-drag-region class={styles.dragRegion} onMouseDown={handleTitlebarMouseDown}>
                <div classList={{
                    [styles.titleText]: true,
                    [styles.titleHidden]: isProcessing()
                }}>
                    Gemini{pageTitle() ? ` : ${pageTitle()}` : ""}
                </div>
            </div>

            {/* 通知レイヤー */}
            <Show when={activeNotif()}>
                {(notif) => (
                    <div class={styles.notificationLayer}>
                        {/* 背景グラデーション */}
                        <div classList={{
                            [styles.notificationBg]: true,
                            [styles.bgSuccess]: notif().type === "success",
                            [styles.bgFailure]: notif().type === "failure",
                            [styles.bgInfo]: notif().type === "info",
                            [styles.bgVisible]: animState() === "visible",
                            [styles.bgExiting]: animState() === "exiting",
                        }}></div>

                        {/* アイコンとテキスト */}
                        <div classList={{
                            [styles.notificationContent]: true,
                            [styles.contentVisible]: animState() === "visible",
                            [styles.contentExiting]: animState() === "exiting",
                        }}>
                            {renderIcon(notif().type)}
                            <span class={styles.notificationMessage}>{notif().message}</span>
                        </div>
                    </div>
                )}
            </Show>

            {/* コントロールボタン群 */}
            <div class={styles.titlebarControls}>
                <button
                    type="button"
                    classList={{
                        [styles.titlebarButton]: true,
                        [styles.activePin]: isAlwaysOnTop()
                    }}
                    onClick={toggleAlwaysOnTop}
                    title={isAlwaysOnTop() ? "常に最前面: オン" : "常に最前面: オフ"}
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="12" y1="17" x2="12" y2="22"></line>
                        <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"></path>
                    </svg>
                </button>
                <button type="button" class={styles.titlebarButton} onClick={minimize} title="最小化">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="5" y1="12" x2="19" y2="12"></line>
                    </svg>
                </button>
                <button type="button" class={styles.titlebarButton} onClick={toggleMaximize} title="最大化">
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    </svg>
                </button>
                <button type="button" classList={{ [styles.titlebarButton]: true, [styles.closeButton]: true }} onClick={close} title="閉じる">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
        </div>
    );
}
