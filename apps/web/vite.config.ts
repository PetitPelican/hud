import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";

/** Compresse une fois, au build, ce que le service enverra : au téléphone, l'écran pèse trois fois moins. */
const compresser = (): Plugin => ({
  name: "compresser",
  apply: "build",
  writeBundle({ dir }) {
    for (const f of readdirSync(dir!, { recursive: true, encoding: "utf8" })) {
      if (!/\.(js|css|html|svg|webmanifest|json)$/.test(f)) continue;
      const brut = readFileSync(join(dir!, f));
      if (brut.length < 1024) continue;
      writeFileSync(join(dir!, `${f}.br`), brotliCompressSync(brut, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: brut.length } }));
      writeFileSync(join(dir!, `${f}.gz`), gzipSync(brut, { level: 9 }));
    }
  },
});

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

// En développement, l'écran tourne à part et relaie l'API et le fil vers le service.
export default defineConfig({
  plugins: [react(), tailwindcss(), compresser()],
  define: { __HUD_VERSION__: JSON.stringify(version) },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:4400", "/ws": { target: "ws://127.0.0.1:4400", ws: true } },
  },
  build: { outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 1200 },
});
