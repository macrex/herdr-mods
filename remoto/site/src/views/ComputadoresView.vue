<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { Computador } from "../../../protocolo";
import { useComputadoresStore } from "../stores/computadores";

const store = useComputadoresStore();
const agora = ref(Date.now());
let relogio: ReturnType<typeof setInterval>;

onMounted(() => {
  void store.carregar();
  relogio = setInterval(() => (agora.value = Date.now()), 1000);
});
onBeforeUnmount(() => clearInterval(relogio));

function duracao(ms: number) {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "menos de 1 min";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

function situacao(c: Computador) {
  if (!c.online) return c.vistoEm ? `fora do ar há ${duracao(agora.value - c.vistoEm)}` : "fora do ar";
  return c.appAberto ? "conectado" : "herdr-app fechado no PC";
}

const classe = (c: Computador) => (!c.online ? "fora" : c.appAberto ? "ok" : "aviso");

const restante = computed(() => {
  if (!store.codigo) return 0;
  return Math.max(0, Math.ceil((store.codigo.expiraEm - agora.value) / 1000));
});
const tempo = computed(() => `${Math.floor(restante.value / 60)}:${String(restante.value % 60).padStart(2, "0")}`);

function revogar(c: Computador) {
  if (confirm(`Revogar o computador "${c.nome}"? A ponte dele será desconectada.`)) void store.revogar(c.id);
}
</script>

<template>
  <main class="computadores">
    <header>
      <h1>Computadores</h1>
      <button class="primario" @click="store.novoCodigo()">Adicionar computador</button>
    </header>

    <section v-if="store.codigo" class="codigo">
      <template v-if="restante > 0">
        <p>Digite este código no mod Conexão do herdr-app:</p>
        <strong class="numero">{{ store.codigo.codigo }}</strong>
        <p class="dim">Expira em {{ tempo }}</p>
      </template>
      <p v-else class="dim">Código expirado. Gere outro em "Adicionar computador".</p>
    </section>

    <p v-if="store.erro" class="erro">{{ store.erro }}</p>
    <p v-if="store.carregado && !store.lista.length" class="dim">Nenhum computador pareado ainda.</p>

    <ul>
      <li v-for="c in store.lista" :key="c.id" :data-computador="c.id">
        <span class="bolinha" :class="classe(c)" />
        <RouterLink v-if="c.online" :to="`/c/${c.id}`" class="nome">{{ c.nome }}</RouterLink>
        <span v-else class="nome">{{ c.nome }}</span>
        <span class="situacao">{{ situacao(c) }}</span>
        <button @click="revogar(c)">Revogar</button>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.computadores {
  max-width: 640px;
  margin: 0 auto;
  padding: 24px 16px;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
h1 {
  font-size: 18px;
  margin: 0;
}
button {
  background: var(--raised);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 6px 12px;
  cursor: pointer;
}
button:hover {
  background: var(--hover);
}
button.primario {
  background: var(--solid);
  color: var(--solid-foreground);
}
.codigo {
  margin: 16px 0;
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  text-align: center;
}
.numero {
  display: block;
  font-family: var(--font-mono);
  font-size: 32px;
  letter-spacing: 0.2em;
}
ul {
  list-style: none;
  padding: 0;
  margin: 16px 0;
}
li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  margin-bottom: 8px;
}
.nome {
  flex: 1;
  color: var(--foreground);
  font-weight: 600;
}
.situacao,
.dim {
  color: var(--muted);
}
.erro {
  color: var(--blocked);
}
.bolinha {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--unknown);
}
.bolinha.ok {
  background: var(--done);
}
.bolinha.aviso {
  background: var(--working);
}
</style>
