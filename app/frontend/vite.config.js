import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const host = process.env.TAURI_DEV_HOST;
const configDir = path.dirname(fileURLToPath(import.meta.url));

// Ships the MediaPipe vision WASM runtime with the app (served from /mediapipe/wasm)
// so offline face detection never needs a CDN.
const MEDIAPIPE_WASM_FILES = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];
const mediapipeWasmDir = path.resolve(configDir, "node_modules/@mediapipe/tasks-vision/wasm");

function mediapipeWasmPlugin() {
  return {
    name: "ai-studio-mediapipe-wasm",
    configureServer(server) {
      server.middlewares.use("/mediapipe/wasm", (req, res, next) => {
        const name = path.basename((req.url || "").split("?")[0]);
        if (!MEDIAPIPE_WASM_FILES.includes(name)) return next();
        res.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" : "application/javascript");
        fs.createReadStream(path.join(mediapipeWasmDir, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const name of MEDIAPIPE_WASM_FILES) {
        this.emitFile({
          type: "asset",
          fileName: `mediapipe/wasm/${name}`,
          source: fs.readFileSync(path.join(mediapipeWasmDir, name)),
        });
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), mediapipeWasmPlugin()],

  build: {
    // Output to app/dist/ so serve.cjs can find it
    outDir: "../dist",
    emptyOutDir: true,
  },

  clearScreen: false,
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
      ignored: ["**/src-tauri/**"],
    },
    proxy: {
      "/txt2img": { target: "http://127.0.0.1:8080", changeOrigin: true },
      "/img2img":  { target: "http://127.0.0.1:8080", changeOrigin: true },
      "/v1":       { target: "http://127.0.0.1:8080", changeOrigin: true },
      "/api":      { target: "http://127.0.0.1:1422", changeOrigin: true },
    }
  },
}));
