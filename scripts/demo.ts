// Le service en mode démonstration (le décor est dans demo-env.ts).
import { prepareDemo } from "./demo-env.ts";

prepareDemo();
await import("../apps/daemon/src/main.ts");
