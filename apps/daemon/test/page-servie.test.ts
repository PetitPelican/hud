// Une construction n'est pas un serveur : prise pour une « page servie », elle sortait l'agent de « À suivre ».
import { test } from "node:test";
import assert from "node:assert/strict";
import { sertUnePage } from "../src/taches.ts";

test("seul un serveur est une page servie, pas une construction qui nomme le même outil", () => {
  for (const cmd of ["vite", "npx vite", "npx --no-install vite --port 5173", "cd apps/web && vite preview", "node_modules/.bin/vite", "vite dev --host", "echo ok\nvite", "npm run dev", "python -m http.server"])
    assert.equal(sertUnePage(cmd), true, cmd);
  for (const cmd of ["vite build", "cd apps/web && npx --no-install vite build > vite.log 2>&1 && bash suite.sh", "pnpm vite build --mode prod", "cat vite.config.ts", "npm install vite", "grep -rn vite src"])
    assert.equal(sertUnePage(cmd), false, cmd);
});
