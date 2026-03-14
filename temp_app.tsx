import { createSignal, onMount, onCleanup } from "solid-js";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { Toaster, toaster } from "./components/ui/toast";
import "./App.css";

const appWindow = getCurrentWindow();

function App() {
  const [isAlwaysOnTop, setIsAlwaysOnTop] = createSignal(false);
  const [_, setTheme] = createSignal("light");
  const [pageTitle, setPageTitle] = createSignal("");
  const [isRolledUp, setIsRolledUp] = createSignal(false);
  let savedHeight = 0;

  const showToast = (title: string, description?: string, type: "info" | "error" | "success" = "success") => {
    toaster.create({
      title,
      description,
      type,
    });
  };

  onMount(async () => {
    // 起動時の「常に最前面」状態を取得
    const alwaysOnTop = await appWindow.isAlwaysOnTop();
    setIsAlwaysOnTop(alwaysOnTop);

    // Tauri内部（lib.rsからのインジェクションなど）から送られてくるテーマ変更イベントをリッスン
    const unlistenTheme = await listen<string>("theme-changed", (event) => {
      setTheme(event.payload);
      document.documentElement.setAttribute('data-theme', event.payload);
    });

    // 会話タイトルの変更を受信
    const unlistenTitle = await listen<string>("title-changed", (event) => {
      setPageTitle(event.payload);
    });

    // Markdownコピーツールの通知を受信
    const unlistenCopy = await listen("markdown-copied", () => {
      showToast("Copied as Markdown");
    });
    const unlistenCopyFailed = await listen<string>("markdown-copy-failed", (event) => {
      showToast("Copy Failed", event.payload, "error");
    });

    onCleanup(() => {
      unlistenTheme();
      unlistenTitle();
      unlistenCopy();
      unlistenCopyFailed();
    });
  });

  const toggleAlwaysOnTop = async () => {
    const newState = !isAlwaysOnTop();
    await appWindow.setAlwaysOnTop(newState);
    setIsAlwaysOnTop(newState);
  };

  const minimize = () => appWindow.minimize();
  const toggleMaximize = () => appWindow.toggleMaximize();
  const close = () => appWindow.close();

  const toggleRollUp = async () => {
    const size = await appWindow.innerSize();
    if (!isRolledUp()) {
      savedHeight = size.height;
      await appWindow.setSize(new LogicalSize(size.width / window.devicePixelRatio, 40));
      await appWindow.setResizable(false);
      setIsRolledUp(true);
    } else {
      await appWindow.setResizable(true);
      await appWindow.setSize(new LogicalSize(size.width / window.devicePixelRatio, savedHeight / window.devicePixelRatio));
      setIsRolledUp(false);
    }
  };

  const handleTitlebarMouseDown = (e: MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      toggleRollUp();
    } else if (e.button === 0) {
      appWindow.startDragging();
    }
  };

  return (
    <div id="app-container" class="theme-windows">
      <div class="titlebar">
        {/* ドラッグ可能な領域 */}
        <div data-tauri-drag-region class="drag-region" onMouseDown={handleTitlebarMouseDown}>
          Gemini{pageTitle() ? ` : ${pageTitle()}` : ""}
        </div>

        {/* コントロールボタン群（右寄せ） */}
        <div class="titlebar-controls">
          <button
            type="button"
            class={`titlebar-button ${isAlwaysOnTop() ? 'active-pin' : ''}`}
            onClick={toggleAlwaysOnTop}
            title={isAlwaysOnTop() ? "常に最前面: オン" : "常に最前面: オフ"}
          >
            {/* ピンのアイコン */}
            <svg xmlns="http://www.w3.org/-w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="17" x2="12" y2="22"></line>
              <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"></path>
            </svg>
          </button>
          <button type="button" class="titlebar-button" onClick={minimize} title="最小化">
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>
          <button type="button" class="titlebar-button" onClick={toggleMaximize} title="最大化">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
            </svg>
          </button>
          <button type="button" class="titlebar-button close" onClick={close} title="閉じる">
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      </div>

      {/* メインコンテンツ（Rust側から子のWebviewとして注入される領域） */}
      <div id="webview-container" class="webview-container">
        {/* Tauriのバックエンド側から、この部分に重なるようにWebviewが生成されます */}
      </div>

      {/* 通知トースト (Park UI) */}
      <Toaster />
    </div>
  );
}

export default App;
