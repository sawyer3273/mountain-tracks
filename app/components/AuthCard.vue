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
  background: #f7fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #1a202c;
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
  font-size: 22px;
  font-weight: 600;
}

.auth__page-subtitle {
  max-width: 620px;
  margin: 6px 0 0;
  font-size: 14px;
  color: #4a5568;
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
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 10px 30px rgba(26, 32, 44, 0.12);
}

.auth__title {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
}

.auth__subtitle {
  margin: 6px 0 18px;
  font-size: 14px;
  color: #4a5568;
}

.auth__back {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  color: #2b6cb0;
  text-decoration: none;
}

.auth__back:hover {
  text-decoration: underline;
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
  gap: 6px;
}

.auth__card :deep(.auth-form__label) {
  font-size: 13px;
  color: #4a5568;
}

.auth__card :deep(.auth-form__input) {
  padding: 9px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  font: inherit;
  font-size: 15px;
  color: #1a202c;
  background: #fff;
}

.auth__card :deep(.auth-form__input:focus-visible) {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.auth__card :deep(.auth-form__input:disabled) {
  background: #f7fafc;
  color: #a0aec0;
}

/* Поле с ошибкой подсвечиваем, но текст ошибки всё равно пишем словами */
.auth__card :deep(.auth-form__input--invalid) {
  border-color: #e53e3e;
}

.auth__card :deep(.auth-form__input--invalid:focus-visible) {
  outline-color: #e53e3e;
}

.auth__card :deep(.auth-form__rule) {
  font-size: 12px;
  line-height: 1.4;
  color: #718096;
}

.auth__card :deep(.auth-form__error) {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: #c53030;
}

.auth__card :deep(.auth-form__message) {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #f0fff4;
  color: #276749;
  font-size: 13px;
  line-height: 1.4;
}

.auth__card :deep(.auth-form__submit) {
  padding: 10px 16px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 15px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.auth__card :deep(.auth-form__submit:hover:not(:disabled)) {
  background: #2c5282;
}

.auth__card :deep(.auth-form__submit:disabled) {
  cursor: progress;
  opacity: 0.7;
}

.auth__card :deep(.auth-form__hint) {
  margin: 14px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: #718096;
}

.auth__card :deep(.auth-form__link) {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  color: #2b6cb0;
  text-decoration: none;
}

.auth__card :deep(.auth-form__link:hover) {
  text-decoration: underline;
}
</style>
