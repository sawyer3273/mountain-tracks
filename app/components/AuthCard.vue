<script setup>
// Общая карточка страниц авторизации: заголовок, подзаголовок, слот с формой
// и ссылка назад на карту. Классы полей описаны здесь, чтобы стили не дублировались
// в каждой странице — внутри карточки они достаются через :deep()
defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  // Страница в общей шапке сайта: заголовок и «К карте» выносятся в хедер,
  // а карточки остаются под ним (профиль)
  withHeader: { type: Boolean, default: false },
  // Дополнительный блок auth__card справа от основного (например, заявки в профиле)
  withAside: { type: Boolean, default: false }
})
</script>

<template>
  <main class="auth" :class="{ 'auth--page': withHeader }">
    <div v-if="withHeader" class="auth__page">
      <AuthBar />

      <header class="auth__page-header">
        <div>
          <h1 class="auth__page-title">{{ title }}</h1>
          <p v-if="subtitle" class="auth__page-subtitle">{{ subtitle }}</p>
        </div>
        <NuxtLink class="auth__back" to="/map">← К карте</NuxtLink>
      </header>

      <div class="auth__layout" :class="{ 'auth__layout--wide': withAside }">
        <section class="auth__card">
          <slot />
        </section>

        <section v-if="withAside" class="auth__card auth__card--aside">
          <slot name="aside" />
        </section>
      </div>
    </div>

    <template v-else>
      <div class="auth__layout" :class="{ 'auth__layout--wide': withAside }">
        <section class="auth__card">
          <h1 class="auth__title">{{ title }}</h1>
          <p v-if="subtitle" class="auth__subtitle">{{ subtitle }}</p>

          <slot />

          <NuxtLink class="auth__back" to="/map">← К карте</NuxtLink>
        </section>

        <section v-if="withAside" class="auth__card auth__card--aside">
          <slot name="aside" />
        </section>
      </div>
    </template>
  </main>
</template>

<style scoped>
.auth {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: var(--paper);
  font-family: var(--f);
  color: var(--night);
  -webkit-font-smoothing: antialiased;
}

/* Страница с общей шапкой сайта: контент сверху, карточки под хедером */
.auth--page {
  align-items: flex-start;
  justify-content: center;
  padding: 12px 16px 40px;
}

.auth__page {
  width: 100%;
  max-width: 780px;
}

.auth__page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin: 14px 0;
}

.auth__page-title {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.auth__page-subtitle {
  max-width: 620px;
  margin: 6px 0 0;
  font-size: 14px;
  color: var(--stone);
}

.auth__page-header .auth__back {
  margin-top: 0;
  font-size: 14px;
  white-space: nowrap;
}

.auth__layout {
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: center;
  gap: 20px;
  width: 100%;
}

/* Два блока рядом: на узком экране второй переносится под первый */
.auth__layout--wide .auth__card {
  flex: 1 1 320px;
}

.auth__card {
  box-sizing: border-box;
  width: 100%;
  max-width: 380px;
  padding: 24px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.auth__title {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.auth__subtitle {
  margin: 6px 0 18px;
  font-size: 14px;
  color: var(--stone);
}

.auth__back {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--accent-ink);
  text-decoration: none;
}

.auth__back:hover {
  text-decoration: underline;
}

.auth__back:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Классы формы: разметку пишут страницы, стили держим в одном месте */
.auth__card :deep(.auth-form) {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.auth__card :deep(.auth-form__field) {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.auth__card :deep(.auth-form__label) {
  font-size: 13px;
  font-weight: 700;
  color: var(--night);
}

.auth__card :deep(.auth-form__input) {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  font: 400 15px/1.4 var(--f);
  color: var(--night);
  background: var(--surface);
}

.auth__card :deep(.auth-form__input:focus-visible),
.auth__card :deep(.auth-form__submit:focus-visible),
.auth__card :deep(.auth-form__link:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.auth__card :deep(.auth-form__input:disabled) {
  background: var(--surface-soft);
  color: var(--stone);
  opacity: 0.6;
}

/* Поле с ошибкой подсвечиваем, но текст ошибки всё равно пишем словами */
.auth__card :deep(.auth-form__input--invalid) {
  border-color: var(--danger);
}

.auth__card :deep(.auth-form__rule) {
  font-size: 12px;
  line-height: 1.4;
  color: var(--stone);
}

.auth__card :deep(.auth-form__error) {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--danger);
}

.auth__card :deep(.auth-form__message) {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--lime);
  border-radius: 12px;
  background: var(--lime-soft);
  color: var(--night);
  font-size: 13px;
  line-height: 1.4;
}

.auth__card :deep(.auth-form__submit) {
  padding: 10px 18px;
  border: 2px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.2s ease;
}

.auth__card :deep(.auth-form__submit:hover:not(:disabled)) {
  background: var(--coral-soft);
  transform: translateY(-2px);
}

.auth__card :deep(.auth-form__submit:disabled) {
  cursor: progress;
  opacity: 0.55;
}

.auth__card :deep(.auth-form__hint) {
  margin: 14px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--stone);
}

.auth__card :deep(.auth-form__link) {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--accent-ink);
  text-decoration: none;
}

.auth__card :deep(.auth-form__link:hover) {
  text-decoration: underline;
}
</style>
