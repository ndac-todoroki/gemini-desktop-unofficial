import { createSignal, createEffect, on, Show } from "solid-js";
import styles from "./Titlebar.module.css";
import { AppNotification, NotifType } from "../types";

type AnimState = "idle" | "visible" | "exiting";

// Appから受け取るPropsの定義
interface TitlebarProps {
    pageTitle: string;
    isAlwaysOnTop: boolean;
    newNotification?: AppNotification | null; // Appから降ってくる新しい通知
    onToggleAlwaysOnTop: () => void;
    onMinimize: () => void;
    onMaximize: () => void;
    onClose: () => void;
    onDragStart: (e: MouseEvent) => void;
}

const TIMINGS = { ANIM_IN_TOTAL: 550, DISPLAY: 1000, FADE_OUT: 300 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function Titlebar(props: TitlebarProps) {
    // Titlebar内部に閉じたアニメーション・キューの状態
    const [queue, setQueue] = createSignal<AppNotification[]>([]);
    const [activeNotif, setActiveNotif] = createSignal<AppNotification | null>(null);
    const [animState, setAnimState] = createSignal<AnimState>("idle");
    const [isProcessing, setIsProcessing] = createSignal(false);

    // 【重要】親から新しい通知が渡されたら、内部のキューに追加する
    createEffect(
        on(
            () => props.newNotification,
            (notif) => {
                if (notif) {
                    setQueue((prev) => [...prev, notif]);
                }
            },
            { defer: true } // 初期レンダリング時は実行しない
        )
    );

    const processQueue = async () => {
        if (isProcessing()) return;
        setIsProcessing(true);

        while (queue().length > 0) {
            const current = queue()[0];
            setAnimState("idle");
            setActiveNotif(current);

            await sleep(10);

            setAnimState("visible");
            await sleep(TIMINGS.ANIM_IN_TOTAL + TIMINGS.DISPLAY);

            setAnimState("exiting");
            await sleep(TIMINGS.FADE_OUT);

            setQueue((prev) => prev.slice(1));

            if (queue().length > 0) {
                await sleep(100);
            }
        }

        setActiveNotif(null);
        setAnimState("idle");
        setIsProcessing(false);
    };

    createEffect(() => {
        if (queue().length > 0 && !isProcessing()) {
            processQueue();
        }
    });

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
            <div data-tauri-drag-region class={styles.dragRegion} onMouseDown={props.onDragStart}>
                <div classList={{
                    [styles.titleText]: true,
                    [styles.titleHidden]: isProcessing()
                }}>
                    Gemini{props.pageTitle ? ` : ${props.pageTitle}` : ""}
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
                    classList={{ [styles.titlebarButton]: true, [styles.activePin]: props.isAlwaysOnTop }}
                    onClick={props.onToggleAlwaysOnTop}
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="12" y1="17" x2="12" y2="22"></line>
                        <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"></path>
                    </svg>
                </button>
                <button type="button" class={styles.titlebarButton} onClick={props.onMinimize} title="最小化">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="5" y1="12" x2="19" y2="12"></line>
                    </svg>
                </button>
                <button type="button" class={styles.titlebarButton} onClick={props.onMaximize} title="最大化">
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    </svg>
                </button>
                <button type="button" classList={{ [styles.titlebarButton]: true, [styles.closeButton]: true }} onClick={props.onClose} title="閉じる">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
        </div>
    );
}
