<script setup>
// Свитчер географических меток на карте: включён — вершины рядом с треком видны
// (коралловая точка и подпись названия), выключен — скрыты. Состояние общее
// (composables/useMapSummits.js), поэтому выбор действует сразу и на карте трека,
// и на /map, и в 3D-видах, и запоминается между визитами. Вид и поведение —
// как у свитчера «Фото» (PhotoVisibilitySwitch.vue)
defineProps({
  // floating — «таблеткой» поверх карты, plain — в панели над картой
  variant: { type: String, default: 'plain' }
})

const { summitsVisible, toggleSummits } = useMapSummits()
</script>

<template>
  <label
    class="summit-switch"
    :class="`summit-switch--${variant}`"
    :title="summitsVisible ? 'Скрыть вершины на карте' : 'Показать вершины на карте'"
  >
    <!-- Настоящий чекбокс прячем, но оставляем доступным с клавиатуры и читалкам -->
    <input
      class="summit-switch__input"
      type="checkbox"
      :checked="summitsVisible"
      @change="toggleSummits"
    >
    <span class="summit-switch__track" aria-hidden="true">
      <span class="summit-switch__thumb" />
    </span>
    <span class="summit-switch__label">Вершины</span>
  </label>
</template>

<style scoped>
.summit-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  color: var(--night);
  font: inherit;
  font-family: var(--f);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.summit-switch__input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  border: 0;
  clip-path: inset(50%);
  white-space: nowrap;
}

.summit-switch__track {
  position: relative;
  display: block;
  flex: none;
  width: 34px;
  height: 20px;
  border-radius: 999px;
  background: var(--topo);
  transition: background 0.15s ease;
}

.summit-switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--night) 30%, transparent);
  transition: transform 0.15s ease, background 0.15s ease;
}

.summit-switch__input:checked + .summit-switch__track {
  background: var(--lime);
}

.summit-switch__input:checked + .summit-switch__track .summit-switch__thumb {
  background: var(--night);
  transform: translateX(14px);
}

/* Клавиатурный фокус виден на самой «дорожке»: чекбокс спрятан */
.summit-switch__input:focus-visible + .summit-switch__track {
  outline: var(--focus-ring);
  outline-offset: 3px;
}

/* Плашка поверх карты: тот же вид, что у свитчера «Фото» на /map */
.summit-switch--floating {
  padding: 7px 13px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow: var(--shadow-floating);
}

.summit-switch--floating:hover {
  background: var(--surface);
}

/* В панели над картой: сосед свитчера «Фото» */
.summit-switch--plain {
  padding: 7px 13px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
}
</style>
