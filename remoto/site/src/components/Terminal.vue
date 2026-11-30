<script setup lang="ts">
// Um terminal do PC ao vivo. O tamanho (cols × rows) é sempre o do PC: a página nunca redimensiona
// o terminal de lá; para caber na largura disponível, muda o tamanho da fonte do xterm (não um CSS
// transform, que desencontraria o mouse e a seleção das células), com zoom por cima.
import { Terminal as Xterm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { conexao } from "../api/conexao";
import type { Tema } from "../stores/tema";
import { binarioParaBytes } from "../terminal/bytes";
import { calarConsultas, ehRelatorioDeFoco } from "../terminal/consultas";
import { abrirSessao, type Sessao } from "../terminal/sessao";
import { bytesDaTecla, type Tecla } from "../terminal/teclas";
import { fonteParaXterm, temaParaXterm } from "../terminal/tema-xterm";
import TecladoExtra from "./TecladoExtra.vue";

const props = defineProps<{ computador: string; terminal: string; titulo?: string; tema?: Tema | null }>();

const PASSO = 1.25;
const PASSO_MIN = -3;
const PASSO_MAX = 5;
const FONTE_MIN = 4;
const FONTE_MAX = 72;

const caixa = ref<HTMLElement>();
const tela = ref<HTMLElement>();
const situacao = ref<"abrindo" | "aberto" | "encerrado" | "erro">("abrindo");
const erro = ref("");
const passo = ref(0);
const escala = ref(1);
const mensagem = computed(() =>
  situacao.value === "encerrado" ? "terminal encerrado" : situacao.value === "erro" ? erro.value : "Abrindo terminal...",
);
// Telas de toque ganham a fileira de teclas especiais.
const toque = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

const variavel = (nome: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${nome}`);

let term: Xterm | null = null;
let sessao: Sessao | null = null;
let observador: ResizeObserver | null = null;
let quadro = 0;
let fonteBase = 14;
let tentativas = 0;

/**
 * Fonte = base × ajuste × zoom, com o ajuste (≤ 1, nunca amplia sozinho) tirado da largura medida
 * da grade. A largura da grade é quase proporcional à fonte, mas o xterm arredonda as células:
 * mede de novo depois de trocar a fonte, até 3 vezes por mudança, e para quando a diferença é mínima.
 */
function ajustar() {
  cancelAnimationFrame(quadro);
  if (!term || !tela.value || !caixa.value) return;
  const grade = (tela.value.querySelector(".xterm-screen") as HTMLElement | null) ?? tela.value;
  const atual = Number(term.options.fontSize) || fonteBase;
  const largura = grade.offsetWidth;
  const disponivel = caixa.value.clientWidth;
  const ajuste = largura > 0 && disponivel > 0 ? Math.min(1, disponivel / ((largura * fonteBase) / atual)) : 1;
  const alvo = Math.min(FONTE_MAX, Math.max(FONTE_MIN, Math.floor(fonteBase * ajuste * PASSO ** passo.value * 4) / 4));
  escala.value = alvo / fonteBase;
  if (Math.abs(alvo - atual) >= 0.25 && tentativas++ < 3) {
    term.options.fontSize = alvo;
    quadro = requestAnimationFrame(ajustar);
  }
}
/** Algo mudou por fora (caixa, tamanho do PC, zoom, tema, fontes): reajusta no próximo quadro. */
const reajustar = () => {
  tentativas = 0;
  cancelAnimationFrame(quadro);
  quadro = requestAnimationFrame(ajustar);
};

function mudarZoom(delta: number) {
  passo.value = Math.min(PASSO_MAX, Math.max(PASSO_MIN, passo.value + delta));
  tentativas = 0;
  ajustar();
}

function tecla(t: Tecla) {
  sessao?.digitar(bytesDaTecla(t, term?.modes.applicationCursorKeysMode ?? false));
}

onMounted(() => {
  const fonte = fonteParaXterm(props.tema, variavel);
  fonteBase = fonte.fontSize;
  const t = new Xterm({ cols: 80, rows: 24, cursorBlink: true, scrollback: 5000, theme: temaParaXterm(props.tema, variavel), ...fonte });
  term = t;
  t.open(tela.value!);
  // Só o que o usuário digita vai ao PC: as consultas do programa (DA, DSR, cores...) não têm
  // resposta daqui, e o relatório de foco do navegador é descartado.
  calarConsultas(t.parser);
  // Ruling G: cada evento é um terminal.digitar próprio, nunca juntado ao seguinte.
  t.onData((d) => {
    if (!ehRelatorioDeFoco(d)) sessao?.digitar(d);
  });
  t.onBinary((b) => sessao?.digitar(binarioParaBytes(b)));
  t.onResize(reajustar);
  sessao = abrirSessao(conexao, props.computador, props.terminal, {
    aberto(cols, rows) {
      // Fluxo novo repinta a tela e o histórico do zero. O reset vai como RIS pela fila do write,
      // depois de qualquer byte do fluxo antigo que ainda esteja nela (t.reset() limparia antes).
      t.write("\x1bc");
      t.resize(cols, rows);
      situacao.value = "aberto";
      erro.value = "";
      reajustar();
    },
    saida: (bytes) => t.write(bytes),
    tamanho: (cols, rows) => t.resize(cols, rows),
    fim: () => (situacao.value = "encerrado"),
    erro(m) {
      situacao.value = "erro";
      erro.value = m;
    },
  });
  if (typeof ResizeObserver !== "undefined") {
    observador = new ResizeObserver(reajustar);
    observador.observe(caixa.value!);
  }
  void document.fonts?.ready.then(reajustar);
});

onUnmounted(() => {
  cancelAnimationFrame(quadro);
  observador?.disconnect();
  sessao?.fechar();
  term?.dispose();
  sessao = null;
  term = null;
});

// Cada aviso `estado` traz um objeto de tema novo; só reaplica quando as cores ou a fonte mudam.
watch(
  () => JSON.stringify(props.tema ?? null),
  () => {
    if (!term) return;
    const tema = props.tema;
    const fonte = fonteParaXterm(tema, variavel);
    fonteBase = fonte.fontSize;
    term.options.theme = temaParaXterm(tema, variavel);
    term.options.fontFamily = fonte.fontFamily;
    reajustar();
  },
);
</script>

<template>
  <div class="terminal" :data-terminal="terminal">
    <div class="controles">
      <span class="titulo">{{ titulo }}</span>
      <button data-zoom-menos title="Diminuir" aria-label="Diminuir o zoom" :disabled="passo <= PASSO_MIN" @click="mudarZoom(-1)">−</button>
      <span class="zoom">{{ Math.round(escala * 100) }}%</span>
      <button data-zoom-mais title="Aumentar" aria-label="Aumentar o zoom" :disabled="passo >= PASSO_MAX" @click="mudarZoom(1)">+</button>
    </div>
    <div ref="caixa" class="caixa">
      <div ref="tela" class="tela" data-tela></div>
      <p v-if="situacao !== 'aberto'" class="situacao" :class="situacao" data-situacao>{{ mensagem }}</p>
    </div>
    <TecladoExtra v-if="toque" @tecla="tecla" />
  </div>
</template>

<style scoped>
.terminal { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--background); }
.controles { display: flex; align-items: center; gap: 4px; padding: 2px 8px; color: var(--muted); border-bottom: 1px solid var(--border); }
.titulo { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.controles button { border: 0; background: none; cursor: pointer; padding: 2px 8px; border-radius: 6px; }
.controles button:hover:not(:disabled) { background: var(--hover); }
.controles button:disabled { color: var(--dim); cursor: default; }
.zoom { min-width: 40px; text-align: center; font-variant-numeric: tabular-nums; }
/* gutter estável: a barra de rolagem aparecendo não muda a largura e não realimenta o ajuste. */
.caixa { position: relative; flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
.tela { width: max-content; }
.situacao { position: absolute; left: 8px; bottom: 8px; margin: 0; padding: 4px 10px; border-radius: 6px; background: var(--popover); color: var(--muted); }
.situacao.encerrado, .situacao.erro { color: var(--blocked); }
</style>
