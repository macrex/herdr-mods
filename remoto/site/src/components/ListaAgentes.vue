<script setup lang="ts">
// A lista de Agents igual ao mod agents-icones do herdr-app em "Priority": seções Needs you / Done / Working / Idle
// com a contagem, e cada linha com ícone do programa, "espaço · detalhe", máquina, tempo e o indicador de status.
import { computed } from "vue";
import { PRIORIDADE, type Agente, type Status } from "../stores/computador";
import { duracao } from "./avatar";
import { iconeDoApp, svgDe } from "./icones";

// `minima`: a barra minimizada — só o ícone e o status, com o resto na dica (como o mod agents-icones).
const props = defineProps<{ agentes: Agente[]; agora: number; minima?: boolean }>();
const dica = (a: Agente) => [a.maquina, [a.espacoNome, a.detalhe].filter(Boolean).join(" · ")].filter(Boolean).join(" - ");
defineEmits<{ escolher: [agente: Agente] }>();

const SECAO: Record<Status, string> = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };
// A cor da máquina remota: o padrão do mod (ansi5) quando o PC não escolheu outra.
const COR_MAQUINA = "#8b7cf6";

const secoes = computed(() => {
  const grupos: Array<{ status: Status; membros: Agente[] }> = [];
  for (const a of props.agentes) {
    const g = grupos.at(-1);
    if (g?.status === a.status) g.membros.push(a);
    else grupos.push({ status: a.status, membros: [a] });
  }
  return grupos.sort((x, y) => PRIORIDADE[y.status] - PRIORIDADE[x.status]);
});
</script>

<template>
  <section class="agentes" :class="{ minima }">
    <h2 v-if="!minima">Agents</h2>
    <p v-if="!agentes.length" class="vazio">Nenhum agente.</p>
    <div class="lista">
      <template v-for="g in secoes" :key="g.status">
        <div v-if="!minima" class="secao" :data-secao="g.status">
          <span :class="`cor-${g.status}`">{{ SECAO[g.status] }}</span>
          <span class="contagem">{{ g.membros.length }}</span>
        </div>
        <button
          v-for="a in g.membros"
          :key="a.terminal"
          class="agente"
          :data-agente="a.terminal"
          :data-status="a.status"
          :title="minima ? dica(a) : undefined"
          @click="$emit('escolher', a)"
        >
          <span v-if="a.maquina" class="faixa" :style="{ background: COR_MAQUINA }"></span>
          <span class="icone" :data-icone="iconeDoApp(a.app)" v-html="svgDe(iconeDoApp(a.app))"></span>
          <span v-if="!minima" class="textos">
            <span class="nome" :class="{ ocioso: a.status === 'idle' }">{{ a.espacoNome }}</span>
            <span v-if="a.detalhe" class="detalhe">· {{ a.detalhe }}</span>
          </span>
          <span v-if="a.maquina && !minima" class="maquina" :style="{ color: COR_MAQUINA }">{{ a.maquina }}</span>
          <span v-if="!minima" class="tempo">{{ duracao(Math.max(0, agora - a.desde)) }}</span>
          <span v-if="a.status === 'working'" class="indicador girando" data-indicador="working" title="Working" v-html="svgDe('spinner')"></span>
          <span v-else-if="a.status === 'blocked'" class="indicador pilula" :class="{ curta: minima }" data-indicador="blocked">{{ minima ? "!" : "Needs you" }}</span>
          <span v-else class="indicador bolinha" :class="a.status" :data-indicador="a.status" :title="SECAO[a.status]"></span>
        </button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.agentes { font-size: 13px; border-top: 1px solid var(--border); }
h2 { margin: 0; padding: 14px 16px 5px; height: 41px; box-sizing: border-box; font-size: 11.5px; font-weight: 500; color: var(--dim); }
.vazio { margin: 4px 16px; font-size: 12px; color: var(--dim); }
.lista { padding: 0 8px 8px; }
.secao { display: flex; align-items: center; gap: 6px; height: 30px; box-sizing: border-box; padding: 8px 8px 0; font-size: 11px; font-weight: 500; color: var(--dim); }
.contagem { color: var(--dim); }
.cor-blocked { color: var(--blocked); }
.cor-done { color: var(--done); }
.cor-working { color: var(--working); }
.cor-idle { color: var(--dim); }
.agente { position: relative; display: flex; align-items: center; gap: 9px; width: 100%; height: 30px; padding: 0 8px; border: 0; border-radius: 8px; background: none; text-align: left; cursor: pointer; font: inherit; color: var(--foreground); }
.agente:hover { background: var(--hover); }
.faixa { position: absolute; left: 0; top: 5px; bottom: 5px; width: 3px; border-radius: 2px; }
.icone { flex: none; width: 16px; height: 16px; display: grid; place-items: center; color: var(--foreground); }
.icone :deep(svg) { width: 16px; height: 16px; }
.textos { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; }
/* O nome do espaço não encolhe antes do detalhe: o que se corta é o "· detalhe", como no app. */
.nome { flex: 0 0 auto; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--foreground); }
.nome.ocioso { color: var(--muted); }
.detalhe { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dim); }
.maquina { flex: none; font-size: 10px; }
.tempo { flex: none; font-size: 11px; color: var(--dim); }
.indicador { flex: none; }
.girando { width: 12px; height: 12px; margin: 0 1px; color: var(--working); animation: girar 0.9s linear infinite; display: grid; }
.girando :deep(svg) { width: 12px; height: 12px; }
.pilula { height: 18px; padding: 0 6px; border-radius: 5px; display: flex; align-items: center; font-size: 10.5px; font-weight: 600; color: var(--blocked); background: color-mix(in srgb, var(--blocked) 15%, transparent); }
.bolinha { width: 7px; height: 7px; margin: 0 3px; border-radius: 4px; box-sizing: border-box; }
.bolinha.idle { border: 1.5px solid var(--idle, var(--dim)); }
.bolinha.done { background: var(--done); }
@keyframes girar { to { transform: rotate(360deg); } }
/* Minimizada: ícone e status centrados numa célula estreita, a faixa da máquina encostada na borda. */
.minima { border-top: 1px solid var(--border); padding-top: 8px; }
.minima .lista { padding: 0 4px 8px; }
.minima .agente { height: 26px; padding: 0 2px; gap: 2px; justify-content: center; border-radius: 6px; }
.minima .faixa { left: -4px; }
.pilula.curta { width: 14px; height: 14px; padding: 0; border-radius: 4px; justify-content: center; }
</style>
