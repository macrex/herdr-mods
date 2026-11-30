<script setup lang="ts">
import { computed } from "vue";
import type { Espaco } from "../stores/computador";
import { avatarDoEspaco, corDoAvatar } from "./avatar";
import { svgDe } from "./icones";

// `minima`: a barra minimizada, como no mod spaces-icones — só o avatar, com a bolinha de "precisa de você".
const props = defineProps<{ espacos: Espaco[]; ativo: string; precisam: string[]; minima?: boolean }>();
defineEmits<{ escolher: [id: string]; minimizar: [] }>();

const nomeDaMaquina = (m: string | null | undefined) => (m ? m[0].toUpperCase() + m.slice(1) : "Este computador");

const grupos = computed(() => {
  const mapa = new Map<string, Espaco[]>();
  for (const e of props.espacos) {
    const chave = e.machine ?? "";
    mapa.set(chave, [...(mapa.get(chave) ?? []), e]);
  }
  return [...mapa].map(([maquina, lista]) => ({ maquina, lista }));
});
</script>

<template>
  <section class="espacos" :class="{ minima }">
    <h2>
      <span v-if="!minima">Spaces</span>
      <button
        class="minimizar"
        data-minimizar-lateral
        :title="minima ? 'Expandir a barra lateral' : 'Minimizar a barra lateral'"
        :aria-label="minima ? 'Expandir a barra lateral' : 'Minimizar a barra lateral'"
        @click="$emit('minimizar')"
        v-html="svgDe('panel-left')"
      ></button>
    </h2>
    <div v-for="g in grupos" :key="g.maquina" class="grupo">
      <h3 v-if="grupos.length > 1 || g.maquina" :title="minima ? nomeDaMaquina(g.maquina) : undefined">
        <span class="icone-maquina" v-html="svgDe(g.maquina ? 'server' : 'monitor')"></span>
        <span v-if="!minima">{{ nomeDaMaquina(g.maquina) }}</span>
      </h3>
      <button
        v-for="e in g.lista"
        :key="e.id"
        class="espaco"
        :class="{ ativo: e.id === ativo }"
        :data-espaco="e.id"
        :data-ativo="String(e.id === ativo)"
        :title="minima ? e.name : undefined"
        @click="$emit('escolher', e.id)"
      >
        <span class="avatar" :style="{ background: corDoAvatar(e.id, e.cor) }">
          {{ avatarDoEspaco(e.name) }}
          <span v-if="minima && precisam.includes(e.id)" class="canto" data-precisa-de-voce title="Precisa de você"></span>
        </span>
        <template v-if="!minima">
          <span class="nome">{{ e.name }}</span>
          <span v-if="e.branch" class="branch">{{ e.branch }}</span>
          <span v-else class="espaco-vazio"></span>
          <span v-if="precisam.includes(e.id)" class="alerta" data-precisa-de-voce title="Precisa de você">●</span>
        </template>
      </button>
    </div>
  </section>
</template>

<style scoped>
/* Medidas do mod spaces-icones do herdr-app: texto 13, linha 30, avatar 18 com raio 5, cabeçalhos 11.5 e 11. */
.espacos { font-size: 13px; }
h2 { margin: 0; height: 31px; padding: 0 10px 0 16px; display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; font-weight: 400; color: var(--dim); }
.minimizar { width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 6px; background: none; color: var(--dim); cursor: pointer; padding: 0; }
.minimizar:hover { background: var(--hover); color: var(--foreground); }
.minimizar :deep(svg) { width: 15px; height: 15px; }
.grupo { padding: 0 8px; }
h3 { margin: 0; height: 26px; padding: 0 8px; display: flex; align-items: center; gap: 7px; font-size: 11px; font-weight: 400; color: var(--dim); }
.icone-maquina { width: 13px; height: 13px; display: grid; flex: none; }
.icone-maquina :deep(svg) { width: 13px; height: 13px; }
.espaco { display: flex; align-items: center; gap: 9px; width: 100%; height: 30px; padding: 0 8px; border: 0; border-radius: 8px; background: none; text-align: left; cursor: pointer; font: inherit; color: var(--foreground); }
.espaco:hover { background: var(--hover); }
.espaco.ativo { background: var(--selected); }
.avatar { position: relative; flex: none; width: 18px; height: 18px; border-radius: 5px; display: grid; place-items: center; font-size: 10.5px; font-weight: 700; color: #fff; }
/* O nome não encolhe antes do branch: o que se corta é o branch, como no app. */
.nome { flex: 0 0 auto; max-width: calc(100% - 27px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--foreground); }
.branch { flex: 1 1 0; min-width: 0; text-align: right; font-size: 11.5px; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.espaco-vazio { flex: 1; }
.alerta { color: var(--blocked); font-size: 10px; }
/* Minimizada: células de 32 px centradas, como o compact() do mod. */
.minima h2 { padding: 0; justify-content: center; }
.minima .grupo { padding: 0 4px; }
.minima h3 { padding: 0; justify-content: center; margin-top: 4px; }
.minima .espaco { height: 26px; padding: 0; justify-content: center; border-radius: 6px; }
.canto { position: absolute; top: -3px; right: -3px; width: 8px; height: 8px; border-radius: 4px; border: 1px solid var(--chrome); background: var(--blocked); }
</style>
