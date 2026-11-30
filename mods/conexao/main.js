// Conexão com a página remota: pareia este computador com o servidor, liga e desliga a ponte
// (o node de ponte/ roda como terminal do herdr-core, "herdr-ponte") e mostra o estado e o log dela.
// Só a tela mora aqui: religar a ponte e gravar o tema ao abrir o app é do tabs-conversas (sempre na
// tela), porque este painel só começa quando é mostrado pela primeira vez. A lógica está em boot.js.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, hc, theme, checking, window, appHome, readTextFile, writeTextFile } from "herdr";
import { TERMINAL, PONTE, lerConfig, terminal, ligar, desligar } from "./boot.js";

const PLATAFORMA = { windows: "Windows", macos: "Mac", linux: "Linux" };
const SERVIDOR_PADRAO = "http://127.0.0.1:7878";

const msg = (e) => String(e?.message ?? e);

export default class Conexao extends View {
  init(_props, cx) {
    this.config = null; // ponte.json
    this.term = null; // terminal herdr-ponte
    this.log = ""; // últimas linhas dele
    this.erro = null; // falha de uma ação (parear, conectar)
    this.ocupado = null; // texto do que está rodando agora
    this.visto = 0; // quando o painel foi desenhado pela última vez: escondido, o log não é lido
    this.ultima = 0; // quando o estado foi relido pela última vez
    let guardado = {};
    try { guardado = JSON.parse(localStorage.getItem("estado") ?? "{}") ?? {}; } catch { guardado = {}; }
    this.servidor = InputState.new({ placeholder: SERVIDOR_PADRAO });
    this.servidor.set_value(guardado.servidor || SERVIDOR_PADRAO);
    this.nome = InputState.new({ placeholder: "Nome do computador" });
    this.nome.set_value(guardado.nome || PLATAFORMA[window()?.platform] || "Computador");
    this.codigo = InputState.new({ placeholder: "Código de 6 dígitos" });
    this.codigo.on("submit", (_e, cx) => this.parear(cx));
    // Contrasenha do acesso remoto: só o hash fica no ponte.json; a página a pede para liberar o computador.
    this.contrasenha = InputState.new({ placeholder: "Pelo menos 8 caracteres" });
    this.contrasenha.set_masked(true);
    this.confirmar = InputState.new({ placeholder: "Repita a contrasenha" });
    this.confirmar.set_masked(true);
    this.confirmar.on("submit", (_e, cx) => this.definirContrasenha(cx));
    this.aviso = null; // resultado de uma ação que deu certo
    if (checking()) return;
    this.atualizar(cx);
    // Escondido, o painel confere só o estado (a cada 15 s); visível, também o log (a cada 4 s).
    cx.timer.every(4000, (cx) => { if (Date.now() - this.visto < 6000 || Date.now() - this.ultima >= 15000) this.atualizar(cx); });
  }

  // Relê o estado (ponte.json e terminal) e, com o painel à vista, o log.
  atualizar(cx) {
    this.ultima = Date.now();
    cx.spawn(async (cx) => {
      try {
        this.config = await lerConfig();
        this.term = await terminal();
        const aVista = Date.now() - this.visto < 6000;
        const r = this.term && aVista ? await hc(["read", TERMINAL, "--lines", "15"]).catch(() => null) : null;
        if (!this.term) this.log = "";
        else if (aVista) this.log = r?.code === 0 ? r.stdout.trimEnd() : "";
      } catch (e) {
        this.erro = msg(e);
      }
      cx.notify();
    });
  }

  salvar() {
    localStorage.setItem("estado", JSON.stringify({ servidor: this.servidor.value(), nome: this.nome.value() }));
  }

  // Roda uma ação assíncrona com o texto "ocupado" na tela e relê o estado no fim.
  acao(texto, fazer, cx) {
    if (this.ocupado) return;
    this.ocupado = texto;
    this.erro = null;
    this.aviso = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await fazer(); } catch (e) { this.erro = msg(e); }
      this.ocupado = null;
      this.atualizar(cx);
      cx.notify();
    });
  }

  parear(cx) {
    const servidor = this.servidor.value().trim() || SERVIDOR_PADRAO;
    const nome = this.nome.value().trim();
    const codigo = this.codigo.value().trim();
    if (!nome || !codigo) { this.erro = "Informe o nome do computador e o código."; return cx.notify(); }
    this.salvar();
    this.acao("Pareando…", async () => {
      const r = await exec("node", [PONTE(), "parear", "--servidor", servidor, "--codigo", codigo, "--nome", nome], { timeout: 30000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || `parear saiu com ${r.code}`);
      this.codigo.set_value("");
      // A ponte só lê o ponte.json ao iniciar: uma que já rodava seguiria no servidor antigo.
      if ((await terminal())?.state === "live") {
        await desligar();
        await ligar();
      }
    }, cx);
  }

  // A senha vai à ponte num arquivo temporário (nunca em argumento nem no log); a ponte o apaga sempre.
  definirContrasenha(cx) {
    const senha = this.contrasenha.value();
    if (senha.length < 8) { this.erro = "A contrasenha precisa de pelo menos 8 caracteres."; return cx.notify(); }
    if (senha !== this.confirmar.value()) { this.erro = "As contrasenhas não conferem."; return cx.notify(); }
    this.acao("Definindo a contrasenha…", async () => {
      const tmp = `${appHome()}/data/conexao/contrasenha.tmp`;
      await writeTextFile(tmp, senha, await readTextFile(tmp));
      const r = await exec("node", [PONTE(), "contrasenha", "--arquivo", tmp], { timeout: 30000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || `contrasenha saiu com ${r.code}`);
      this.contrasenha.set_value("");
      this.confirmar.set_value("");
      this.aviso = "Contrasenha definida. As liberações abertas na página foram encerradas.";
    }, cx);
  }

  conectar(cx) {
    this.acao("Conectando…", ligar, cx);
  }

  desconectar(cx) {
    this.acao("Desconectando…", desligar, cx);
  }

  // [texto do estado, cor, ponte viva?]
  estado(t) {
    const viva = this.term?.state === "live";
    const ultimas = this.log.split("\n").filter((l) => /Ponte conectada|Conectando em|caiu|Nova tentativa/.test(l));
    const conectada = viva && /Ponte conectada/.test(ultimas.at(-1) ?? "");
    if (this.erro) return [`Erro: ${this.erro}`, t.blocked, viva];
    if (this.ocupado) return [this.ocupado, t.working, viva];
    if (this.config?.erro && !viva) return [`Erro: ${this.config.erro}`, t.blocked, false];
    if (viva) return conectada ? ["Conectado", t.done, true] : ["Conectando…", t.working, true];
    if (!this.config?.token) return ["Sem pareamento: peça um código na página e informe abaixo.", t.dim, false];
    return ["Desconectado", t.dim, false];
  }

  campo(t, rotulo, estado) {
    return v_flex().gap(3)
      .child(div().text_size(11).text_color(t.dim).child(rotulo))
      .child(Input.new(estado).h(28).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5));
  }

  botao(t, id, texto, ativo, fazer) {
    return div().id(id).h(28).px(12).flex().items_center().justify_center().rounded(6).border_1().border_color(t.border).text_size(12)
      .bg(t.raised).text_color(ativo ? t.foreground : t.dim)
      .when(ativo, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => fazer(cx)))
      .child(texto);
  }

  render(cx) {
    const t = theme();
    this.visto = Date.now();
    const [texto, cor, viva] = this.estado(t);
    const pareado = Boolean(this.config?.token);
    const livre = !this.ocupado;
    return v_flex()
      .id("conexao")
      .size_full()
      .min_h(0)
      .rounded(10)
      .overflow_hidden()
      .bg(t.background)
      .border_1()
      .border_color(t.border)
      .text_color(t.foreground)
      .text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Conexão"))
        .child(div().flex_1())
        .child(div().size(8).rounded(4).bg(cor)))
      .child(v_flex().id("cx-corpo").flex_1().min_h(0).p(12).gap(10).overflow_y_scrollbar()
        .child(div().text_size(12.5).whitespace_normal().text_color(cor).child(texto))
        .when(Boolean(this.aviso), (el) => el.child(div().text_size(12).whitespace_normal().text_color(t.done).child(this.aviso)))
        .child(this.campo(t, "Servidor", this.servidor))
        .child(this.campo(t, "Nome do computador", this.nome))
        .child(this.campo(t, "Código de pareamento", this.codigo))
        .child(h_flex().gap(6)
          .child(this.botao(t, "cx-parear", "Parear", livre, (cx) => this.parear(cx)))
          .child(this.botao(t, "cx-conectar", "Conectar", livre && pareado && !viva, (cx) => this.conectar(cx)))
          .child(this.botao(t, "cx-desconectar", "Desconectar", livre && Boolean(this.term), (cx) => this.desconectar(cx))))
        .when(pareado, (el) => el
          .child(div().mt(4).text_size(12).text_color(this.config?.contrasenha ? t.muted : t.blocked)
            .child(this.config?.contrasenha ? "Contrasenha: definida" : "Contrasenha: não definida (a página não abre este computador sem ela)"))
          .child(this.campo(t, "Contrasenha", this.contrasenha))
          .child(this.campo(t, "Confirmar", this.confirmar))
          .child(h_flex().child(this.botao(t, "cx-contrasenha", "Definir", livre, (cx) => this.definirContrasenha(cx)))))
        .when(Boolean(this.log), (el) => el.child(v_flex().gap(3)
          .child(div().text_size(11).text_color(t.dim).child("Últimas linhas da ponte"))
          .child(div().p(8).rounded(6).border_1().border_color(t.border).bg(t.raised).text_size(11).whitespace_normal().text_color(t.muted).child(this.log)))));
  }
}
