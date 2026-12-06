import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings, nextCommand, focused, hc, checking, appHome, readTextFile, writeTextFile, layoutOptions } from "herdr";

// Ctrl+V de terminal (keys.json: "ctrl-v": "tabs-conversas.colar"). Com texto no clipboard, ou
// num terminal de outra máquina, faz o mesmo que o terminal.paste_image do Herdr. Num terminal
// local com só uma imagem no clipboard, o terminal.paste_image do Windows não faz nada: aí manda
// Alt+V ao programa, a tecla com que o Claude Code no Windows lê a imagem do clipboard.
// Mora aqui porque um <mod>.<comando> só chega a mods na tela, e a barra de abas sempre está.
async function colar(cx) {
  const t = focused()?.terminal;
  if (!t || t.includes("/") || cx.read_from_clipboard() !== undefined) return run("terminal.paste_image");
  await hc(["keys", t, "alt+v"]);
}

// Conexão (mod conexao), copia mínima de conexao/boot.js (um mod não importa de fora da própria pasta).
// Com pareamento válido (token, sem erro) e a ponte fora do ar, liga de novo; um terminal terminado sai antes.
// "desligado" no ponte.json: o usuário clicou "Desconectar" no painel; fica desligada até "Conectar".
async function religarSePareado() {
  let c = null;
  try { c = JSON.parse((await readTextFile(`${appHome()}/data/conexao/ponte.json`)) ?? "null"); } catch { /* sem pareamento */ }
  if (!c?.token || c.erro || c.desligado) return;
  const r = await hc(["get", "herdr-ponte", "--json"]).catch(() => null);
  let antigo = null;
  try { antigo = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { /* ilegível: como se não existisse */ }
  if (antigo?.state === "live") return;
  if (antigo?.state) await hc(["rm", "herdr-ponte"]);
  const e = await hc(["run", "--bg", "--no-parent", "--name", "herdr-ponte", "--label", "herdr.ponte=1", "node", `${appHome()}/mods/conexao/ponte/principal.ts`]);
  if (e.code !== 0) throw new Error(e.stderr.trim() || e.stdout.trim() || `hc run saiu com ${e.code}`);
}

// Todas as cores do app mais a fonte, em JSON: o que a ponte repassa à página como `tema`.
const textoTema = () => JSON.stringify({ ...theme(), fonte: Object.fromEntries(Object.entries(settings()).filter(([k]) => k.includes("font"))) });

async function gravarTema(texto) {
  const arquivo = `${appHome()}/data/conexao/tema.json`;
  const atual = await readTextFile(arquivo);
  if (atual !== texto) await writeTextFile(arquivo, texto, atual);
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    if (!checking()) cx.spawn(async (cx) => { for (;;) { if ((await nextCommand()) === "colar") await colar(cx); } });
    // Conexão (mod conexao): ao abrir o app e a cada 30 s, religa a ponte se o computador está pareado
    // (ela é um terminal sem --keep: cai junto com o herdr-core) e grava o tema para a página. Mora aqui,
    // e não no painel, porque o painel só começa quando é mostrado pela primeira vez, e a ponte precisa
    // voltar sozinha, com o app aberto, sem ninguém abrir o painel.
    if (!checking()) {
      this.religando = false;
      const religar = () => {
        if (this.religando) return;
        this.religando = true;
        religarSePareado()
          .catch((e) => console.log(`conexao: ${e?.message ?? e}`))
          .finally(() => { this.religando = false; });
      };
      religar();
      cx.timer.every(30000, religar);
      this.temaGravado = null;
      cx.timer.every(4000, () => this.gravarTema());
      this.gravarTema();
    }
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
  }

  // Grava o tema quando mudou desde a última gravação (comparação em memória: não toca no disco à toa).
  gravarTema() {
    const texto = textoTema();
    if (texto === this.temaGravado) return;
    this.temaGravado = texto;
    gravarTema(texto).catch((e) => { this.temaGravado = null; console.log(`conexao: tema: ${e?.message ?? e}`); });
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // Conversas (mod conversas) e Conexão (mod conexao) entram sempre; Files e Changes seguem a escolha da pessoa.
    // Cada botão some com a opção dele (id com _ no lugar de -) desligada em Settings > Look.
    const opcoes = layoutOptions();
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "conversas", "conexao"].filter((p) => opcoes[p.replace(/-/g, "_")] !== false);
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .when(enabled.includes("conversas"), el => el.child(panelButton("conversas", "Conversas", "mods/conversas/conversas.svg")))
      .when(enabled.includes("conexao"), el => el.child(panelButton("conexao", "Conexão", "mods/conexao/conexao.svg")))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs-conversas/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs-conversas/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs-conversas/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
