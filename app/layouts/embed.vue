<script setup>
// Раскладка страницы виджета: ни шапки, ни подвала — только сам 3D-трек на всю
// высоту iframe. Страница /embed/track/[id] оборачивает себя в неё сама
// (<NuxtLayout name="embed">): сайт живёт без общих раскладок, и подключать
// эту ему незачем
</script>

<template>
  <div class="embed-layout">
    <slot />
  </div>
</template>

<style scoped>
/* Рамку iframe держим на своём элементе, а не на html/body: Nuxt отдаёт браузеру
   стили всех страниц сразу, поэтому `:global(body) { overflow: hidden }` из этой
   раскладки выключал прокрутку на чужих страницах — в кабинете /widgets список
   виджетов уезжал за нижний край экрана, и до него было не добраться.
   position: fixed занимает весь экран iframe независимо от отступов body */
.embed-layout {
  position: fixed;
  inset: 0;
  box-sizing: border-box;
  overflow: hidden;
  background: #ffffff;
}
</style>
