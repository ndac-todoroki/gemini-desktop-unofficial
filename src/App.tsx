import { createSignal, onMount, onCleanup } from "solid-js";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import "./App.css";
import Titlebar from "./components/Titlebar";
import { AppNotification } from "./types";

const appWindow = getCurrentWindow();

function App() {
  // 全体の状態シリーズ
  const [_, setTheme] = createSignal("light");
  const [pageTitle, setPageTitle] = createSignal("");
  const [isAlwaysOnTop, setIsAlwaysOnTop] = createSignal(false);
  const [isRolledUp, setIsRolledUp] = createSignal(false);
  // Titlebarに渡すための最新の通知データ
  const [latestNotification, setLatestNotification] = createSignal<AppNotification | null>(null);

  let savedHeight = 0;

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
      setLatestNotification({ id: crypto.randomUUID(), ...rest });
    });

    onCleanup(() => {
      unlistenTheme();
      unlistenTitle();
      unlistenNotif();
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
      <Titlebar
        pageTitle={pageTitle()}
        isAlwaysOnTop={isAlwaysOnTop()}
        newNotification={latestNotification()}
        onToggleAlwaysOnTop={toggleAlwaysOnTop}
        onMinimize={minimize}
        onMaximize={toggleMaximize}
        onClose={close}
        onDragStart={handleTitlebarMouseDown}
      />

      {/* メインコンテンツ（Rust側から子のWebviewとして注入される領域） */}
      <div id="webview-container" class="webview-container">
        {/* Tauriのバックエンド側から、この部分に重なるようにWebviewが生成されます */}
      </div>
    </div>
  );
}

export default App;
