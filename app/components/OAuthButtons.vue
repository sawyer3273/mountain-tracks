<script setup>
import { OAUTH_PROVIDERS, OAUTH_PROVIDER_NAMES } from '#shared/utils/oauth'

// Кнопки входа через VK ID и Яндекс ID. Показываем только настроенных на
// сервере провайдеров; редирект на провайдера делает серверный /api/auth/…/start,
// поэтому секреты и client_id в браузер не попадают
const props = defineProps({
  providers: { type: Object, default: () => ({}) },
  nextPath: { type: String, default: '/map' }
})

const visibleProviders = computed(() =>
  OAUTH_PROVIDERS.filter((provider) => Boolean(props.providers?.[provider]))
)

function startUrl(provider) {
  return `/api/auth/${provider}/start?next=${encodeURIComponent(props.nextPath)}`
}
</script>

<template>
  <div v-if="visibleProviders.length" class="oauth">
    <div class="oauth__buttons">
      <a
        v-for="provider in visibleProviders"
        :key="provider"
        class="oauth__button"
        :class="`oauth__button--${provider}`"
        :href="startUrl(provider)"
        :aria-label="`Войти через ${OAUTH_PROVIDER_NAMES[provider]}`"
      >
        <img
          class="oauth__logo"
          :src="provider === 'vk' ? '/auth/vk-id.svg' : '/auth/yandex-id.svg'"
          alt=""
          width="24"
          height="24"
          aria-hidden="true"
        />
        <span>Войти через {{ OAUTH_PROVIDER_NAMES[provider] }}</span>
      </a>
    </div>

    <p class="oauth__consent">
      Входя, вы принимаете
      <NuxtLink to="/terms">условия сервиса</NuxtLink>
      и
      <NuxtLink to="/privacy">политику обработки персональных данных</NuxtLink>.
    </p>

    <p class="oauth__divider" role="separator" aria-label="или по паролю">
      <span>или по паролю</span>
    </p>
  </div>
</template>

<style scoped>
.oauth {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
}

.oauth__buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* Фирменные кнопки провайдеров: VK ID — синяя #0077ff, Яндекс ID — чёрная */
.oauth__button {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border: 1px solid transparent;
  border-radius: 12px;
  color: #ffffff;
  font: 700 14px/1.2 var(--f);
  text-decoration: none;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.15s ease;
}

.oauth__button--vk {
  background: #0077ff;
}

.oauth__button--vk:hover {
  background: #006be6;
}

.oauth__button--yandex {
  background: #000000;
}

.oauth__button--yandex:hover {
  background: #262633;
}

.oauth__button:active {
  transform: translateY(1px);
}

.oauth__button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.oauth__logo {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
}

.oauth__consent {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  line-height: 1.45;
}

.oauth__consent a {
  color: var(--accent-ink);
  font-weight: 600;
  text-decoration: underline;
}

.oauth__consent a:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
  border-radius: 3px;
}

.oauth__divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  color: var(--stone);
  font-size: 12px;
  white-space: nowrap;
}

.oauth__divider::before,
.oauth__divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
}
</style>
