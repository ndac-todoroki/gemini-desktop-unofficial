import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { execSync } from "child_process";
import path from "path";

const host = process.env.TAURI_DEV_HOST;

function compileInjectionScript() {
  try {
    execSync(`bun run build:inject`, { stdio: "inherit" });
    console.log("✅ Injection script compiled successfully");
  } catch (error) {
    console.error("❌ Failed to compile injection script:", error);
  }
}

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [
    solid(),
    {
      name: "watch-injection-script",
      configureServer(server) {
        server.watcher.add(path.resolve(__dirname, "src/injection-script.ts"));
        server.watcher.on("change", (file) => {
          if (file.endsWith("injection-script.ts")) {
            console.log("🔄 Injection script changed, recompiling...");
            compileInjectionScript();
          }
        });
      }
    },
  ],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
