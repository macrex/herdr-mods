<script setup lang="ts">
// Pede a contrasenha do computador: quem a confere é a ponte, no PC. Errou, a mensagem é a da ponte.
import { ref } from "vue";

defineProps<{ erro: string; ocupado?: boolean }>();
const emit = defineEmits<{ enviar: [senha: string] }>();
const senha = ref("");

function enviar() {
  if (!senha.value) return;
  emit("enviar", senha.value);
  senha.value = "";
}
</script>

<template>
  <main class="contrasenha" data-contrasenha>
    <form @submit.prevent="enviar">
      <h2>Computador bloqueado</h2>
      <p>Digite a contrasenha deste computador. A liberação vale até 30 minutos sem uso.</p>
      <input v-model="senha" type="password" autocomplete="current-password" placeholder="Contrasenha" aria-label="Contrasenha" autofocus />
      <button type="submit" :disabled="ocupado || !senha">Liberar</button>
      <p v-if="erro" class="erro" role="alert">{{ erro }}</p>
    </form>
  </main>
</template>

<style scoped>
.contrasenha { flex: 1; display: grid; place-items: center; padding: 16px; }
form { width: min(100%, 340px); display: flex; flex-direction: column; gap: 10px; }
h2 { margin: 0; font-size: 15px; font-weight: 600; }
p { margin: 0; color: var(--muted); }
input { height: 34px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--input, var(--border)); background: var(--background); color: var(--foreground); font: inherit; }
button { height: 34px; border-radius: 8px; border: 1px solid var(--border); background: var(--raised, var(--selected)); color: var(--foreground); cursor: pointer; font: inherit; }
button:disabled { opacity: 0.5; cursor: default; }
.erro { color: var(--blocked); }
</style>
