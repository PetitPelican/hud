import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

// En développement, l'écran tourne à part et relaie l'API et le fil vers le service.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __HUD_VERSION__: JSON.stringify(version) },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:4400", "/ws": { target: "ws://127.0.0.1:4400", ws: true } },
  },
  build: { outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 1200 },
});
