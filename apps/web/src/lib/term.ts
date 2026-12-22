// Ce qui part au terminal quand on lance une commande proposée au fil.

/** Une commande du fil, telle qu'elle part au terminal : chaque ligne validée, les lignes vides de la fin ôtées. */
export function commandKeys(command: string): string {
  const lines = command.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  return lines.split("\n").join("\r") + "\r";
}

/**
 * Le shell pour lequel un bloc de code est écrit, d'après sa langue ; `null` : ce
 * n'est pas une commande à lancer telle quelle. « console » et « terminal »
 * mêlent d'habitude invites et sorties (`$ npm test`, puis `> ok`, qui serait une
 * redirection) : jamais lancés. « Lancer » ne s'offre que si le shell du terminal
 * est celui du bloc : un bloc bash ne part pas dans PowerShell.
 */
export function commandFamily(className: string): "powershell" | "cmd" | "posix" | null {
  const lang = /\blanguage-([a-z0-9]+)\b/i.exec(className)?.[1]?.toLowerCase();
  if (!lang) return null;
  if (["powershell", "ps1", "pwsh", "ps"].includes(lang)) return "powershell";
  if (["cmd", "bat", "batch"].includes(lang)) return "cmd";
  if (["bash", "sh", "shell", "zsh"].includes(lang)) return "posix";
  return null;
}

/** Les seize couleurs du terminal, dans l'ordre des noms que leur donne le terminal web. */
export const ANSI_NAMES = [
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
] as const;
export type Ansi = Record<(typeof ANSI_NAMES)[number], string>;

/**
 * Les couleurs que les programmes écrivent (git, PowerShell, les tests…). En
 * sombre : celles du terminal de l'app Claude, relevées au pixel sur une capture
 * de l'humain le 10/12/2026 (fond #191919) ; l'app donne presque la même teinte à
 * une couleur et à sa variante claire, et son cyan est lavande. Le noir n'y
 * était pas : il reste le nôtre. En clair : pas encore relevé, nos teintes.
 */
const ANSI_DARK: Ansi = {
  black: "#3a3a37", red: "#ff3a30", green: "#32d74b", yellow: "#ffd014", blue: "#0099ff", magenta: "#ff2c56", cyan: "#b796ff", white: "#eaecf0",
  brightBlack: "#828282", brightRed: "#ff5047", brightGreen: "#32d74b", brightYellow: "#ffd014", brightBlue: "#0087ee", brightMagenta: "#ff2c56", brightCyan: "#b796ff", brightWhite: "#ededed",
};
const ANSI_LIGHT: Ansi = {
  black: "#2b2b29", red: "#b03f2a", green: "#3a7247", yellow: "#87600c", blue: "#2c5fb3", magenta: "#7d4b99", cyan: "#1f6f6b", white: "#6b6a65",
  brightBlack: "#6b6a65", brightRed: "#b5412b", brightGreen: "#3d7649", brightYellow: "#8a630e", brightBlue: "#3769bf", brightMagenta: "#8a56a6", brightCyan: "#21726e", brightWhite: "#3a3a37",
};

export function ansiPalette(dark: boolean): Ansi {
  return dark ? ANSI_DARK : ANSI_LIGHT;
}
