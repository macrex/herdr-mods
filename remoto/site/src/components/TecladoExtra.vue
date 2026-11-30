<script setup lang="ts">
// Fileira de teclas que o teclado do celular não tem; cada toque vira uma tecla só.
import { FILEIRA, type Tecla } from "../terminal/teclas";

defineEmits<{ tecla: [tecla: Tecla] }>();
</script>

<template>
  <div class="teclado-extra" role="toolbar" aria-label="Teclas especiais">
    <!-- mousedown.prevent: o foco fica no xterm e o teclado do celular não fecha. -->
    <button
      v-for="t in FILEIRA"
      :key="t.tecla"
      type="button"
      :data-tecla="t.tecla"
      :title="t.titulo"
      :aria-label="t.titulo"
      @mousedown.prevent
      @click="$emit('tecla', t.tecla)"
    >
      {{ t.rotulo }}
    </button>
  </div>
</template>

<style scoped>
.teclado-extra { display: flex; gap: 4px; padding: 4px; overflow-x: auto; background: var(--chrome); border-top: 1px solid var(--border); }
button {
  flex: none;
  min-width: 40px;
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--raised);
  font-family: var(--font-mono);
  cursor: pointer;
  touch-action: manipulation;
}
button:active { background: var(--selected); }
</style>
