// Ícones do herdr-app (pasta icons/ e mods/workspace-chrome/ dele), embutidos como SVG para seguirem a cor do tema
// quando usam currentColor. As licenças estão em assets/agentes/LICENSES.md.
const SVGS = import.meta.glob("../assets/agentes/*.svg", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const PORNOME: Record<string, string> = {};
for (const [caminho, svg] of Object.entries(SVGS)) PORNOME[caminho.replace(/^.*\/|\.svg$/g, "")] = svg;

/** O SVG de um ícone pelo nome do arquivo ("spinner", "monitor"). */
export const svgDe = (nome: string): string => PORNOME[nome] ?? "";

/** O nome do ícone do programa de um agente: o id do app ("claude-code" vira "claude"), ou o genérico "agent". */
export function iconeDoApp(app: string | null | undefined): string {
  const id = (app ?? "").toLowerCase();
  if (PORNOME[id]) return id;
  const base = id.split(/[-_ ]/)[0];
  return PORNOME[base] && !["spinner", "monitor", "server"].includes(base) ? base : "agent";
}
