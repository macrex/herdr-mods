// Avatar de um espaço: emoji do começo do nome ou a inicial, sobre uma cor estável pelo id.
// A paleta é a MARK dos mods spaces-icones/agents-icones do herdr-app; a cor escolhida lá (space.colors) chega em `espaco.cor`.
const MARK = ["#22a99a", "#e3814f", "#5b8def", "#8b7cf6", "#3fae6a", "#d9649a"];
const MARK_POR_NOME: Record<string, string> = { ansi6: MARK[0], ansi3: MARK[1], ansi4: MARK[2], ansi5: MARK[3], ansi2: MARK[4], ansi1: MARK[5] };

const EMOJI =
  /^(?:[#*0-9]️?⃣|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=️)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))️?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:‍\p{Extended_Pictographic}️?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}‍])/u;

export function avatarDoEspaco(nome: string): string {
  return EMOJI.exec(nome)?.[0] ?? ([...nome][0]?.toUpperCase() ?? "?");
}

export function corDoEspaco(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return MARK[h % MARK.length];
}

/** Cor do avatar: a escolhida no PC (`cor`) ou, sem ela, a derivada do id. */
export function corDoAvatar(id: string, cor?: unknown): string {
  if (typeof cor !== "string") return corDoEspaco(id);
  if (/^#[0-9a-f]{3,8}$/i.test(cor)) return cor;
  if (!/^[a-z][a-z0-9_-]*$/i.test(cor)) return corDoEspaco(id);
  return MARK_POR_NOME[cor] ?? `var(--${cor.replace(/_/g, "-")})`;
}

/** "<1m", "5m", "2h", "3d", como no mod agents. */
export function duracao(ms: number): string {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
