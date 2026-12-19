<script setup>
import { badgeRankColor } from '#shared/utils/badges'

const route = useRoute()
const requestEvent = useRequestEvent()
const requestFetch = useRequestFetch()
const username = computed(() => String(route.params.username ?? '').trim().toLowerCase())
const baseUrl = computed(() => `/api/users/${encodeURIComponent(username.value)}`)

async function fetchJson(url) {
  try {
    // На SSR пробрасываем cookie, чтобы владелец видел свои достижения,
    // даже если скрыл статистику в настройках приватности
    return await requestFetch(url)
  } catch (error) {
    return {
      __failed: true,
      statusCode: error?.statusCode || error?.status || 500,
      ...(error?.data ?? {})
    }
  }
}

const { data: pageData } = await useAsyncData(
  `public-profile-badges:${username.value}`,
  async () => {
    const profileResponse = await fetchJson(baseUrl.value)

    if (profileResponse.redirectTo) return { redirectTo: `${profileResponse.redirectTo}/badges` }
    if (profileResponse.__failed || profileResponse.ok === false) {
      return {
        failure: {
          statusCode: profileResponse.statusCode || 404,
          hidden: Boolean(profileResponse.hidden),
          membersOnly: Boolean(profileResponse.membersOnly),
          message: profileResponse.message || 'Пользователь не найден'
        }
      }
    }

    const profile = profileResponse.profile
    if (!profile.blocks?.stats) {
      return { profile, badges: null, blockHidden: true, message: '' }
    }

    const badgesResponse = await fetchJson(`${baseUrl.value}/badges`)
    if (badgesResponse.__failed) {
      return {
        profile,
        badges: null,
        blockHidden: Boolean(badgesResponse.blockHidden),
        message: badgesResponse.message || ''
      }
    }

    return { profile, badges: badgesResponse, blockHidden: false, message: '' }
  },
  { watch: [username] }
)

if (pageData.value?.redirectTo) {
  await navigateTo(pageData.value.redirectTo, { redirectCode: 301, replace: true })
}

const failure = computed(() => pageData.value?.failure ?? null)
const profile = computed(() => pageData.value?.profile ?? null)
const badges = computed(() => pageData.value?.badges ?? null)
const blockHidden = computed(() => pageData.value?.blockHidden === true)
const blockMessage = computed(
  () => pageData.value?.message || 'Владелец профиля скрыл достижения.'
)

if (import.meta.server && failure.value && requestEvent) {
  setResponseStatus(requestEvent, failure.value.statusCode || 404)
}

const currentRankKey = computed(() => badges.value?.summary?.rank?.key || '')
const rankColor = computed(() => badgeRankColor(currentRankKey.value))
const profileLink = computed(
  () => `/u/${encodeURIComponent(profile.value?.username || username.value)}`
)

const origin = useRequestURL().origin
const canonicalUrl = computed(() => `${origin}${profileLink.value}/badges`)
const isPublicIndexable = computed(() =>
  Boolean(profile.value?.visibility === 'public' && badges.value)
)
const seoTitle = computed(() =>
  profile.value
    ? `Достижения и ранг ${profile.value.name} (@${profile.value.username}) — Трекаем`
    : 'Достижения и ранг — Трекаем'
)
const seoDescription = computed(() =>
  profile.value
    ? `Достижения и ранг @${profile.value.username} на Трекаем: ступени, очки и прогресс за походы.`
    : 'Достижения и ранг на Трекаем.'
)

useSeoMeta({
  title: () => seoTitle.value,
  description: () => seoDescription.value,
  ogTitle: () => seoTitle.value,
  ogDescription: () => seoDescription.value,
  ogType: 'profile',
  ogUrl: () => canonicalUrl.value,
  twitterTitle: () => seoTitle.value,
  twitterDescription: () => seoDescription.value,
  robots: () => (isPublicIndexable.value ? 'index, follow' : 'noindex, nofollow')
})

useHead(() => ({
  link: profile.value ? [{ rel: 'canonical', href: canonicalUrl.value }] : []
}))
</script>

<template>
  <main class="badges-page">
    <AuthBar />

    <section v-if="failure" class="badges-panel badges-panel--state">
      <h1 class="badges-panel__title">
        {{
          failure.hidden
            ? 'Профиль скрыт'
            : failure.membersOnly
              ? 'Профиль доступен только вошедшим'
              : 'Пользователь не найден'
        }}
      </h1>
      <p class="badges-panel__hint">
        {{
          failure.hidden
            ? 'Владелец закрыл публичный доступ к своему профилю.'
            : failure.membersOnly
              ? 'Войдите в аккаунт, чтобы посмотреть достижения этого профиля.'
              : 'Проверьте адрес или найдите пользователя на карте.'
        }}
      </p>
      <div class="badges-state__actions">
        <NuxtLink
          v-if="failure.membersOnly"
          class="badges-button"
          :to="{ path: '/login', query: { redirect: route.fullPath } }"
        >
          Войти
        </NuxtLink>
        <NuxtLink class="badges-button" to="/map">К карте</NuxtLink>
      </div>
    </section>

    <template v-else-if="profile">
      <header class="badges-page__header">
        <div class="badges-owner">
          <UserAvatar
            :name="profile.name"
            :username="profile.username"
            :avatar-url="profile.avatarUrl"
            :size="56"
            :rank-color="rankColor"
          />
          <div class="badges-owner__main">
            <p class="badges-page__eyebrow">Профиль</p>
            <h1 class="badges-page__title">Достижения и ранг</h1>
            <p class="badges-owner__name">
              <NuxtLink class="badges-owner__link" :to="profileLink">
                {{ profile.name }}
              </NuxtLink>
              <span class="badges-owner__username">@{{ profile.username }}</span>
            </p>
          </div>
          <NuxtLink class="badges-owner__back" :to="profileLink">← К профилю</NuxtLink>
        </div>
        <p class="badges-page__lead">
          Достижения открываются за походы: длина, набор высоты, серии недель и месяцев,
          рассветы и ночи в горах. Каждая ступень приносит очки, а сумма очков
          определяет ранг.
        </p>
      </header>

      <section v-if="blockHidden" class="badges-panel badges-panel--state">
        <h2 class="badges-panel__title">Достижения скрыты</h2>
        <p class="badges-panel__hint">{{ blockMessage }}</p>
      </section>

      <section v-else-if="badges" class="badges-panel" aria-label="Достижения и ранг">
        <BadgeGrid :badges="badges.badges" :summary="badges.summary" />
      </section>

      <section v-else class="badges-panel badges-panel--state">
        <h2 class="badges-panel__title">Не удалось загрузить достижения</h2>
        <p class="badges-panel__hint">Попробуйте обновить страницу чуть позже.</p>
      </section>

      <section v-if="badges" class="badges-panel" aria-labelledby="badges-ranks-title">
        <h2 id="badges-ranks-title" class="badges-panel__title">Все ранги</h2>
        <p class="badges-panel__hint">
          Ранг определяется суммой очков за полученные ступени достижений. Вместе с рангом
          меняется цвет рамки аватара: от бронзовой до алмазной.
        </p>
        <BadgeRanks :current-rank-key="currentRankKey" />
      </section>
    </template>
  </main>
</template>

<style scoped>
.badges-page {
  box-sizing: border-box;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 16px 40px;
  background: var(--paper);
  color: var(--night);
  font-family: var(--f);
  -webkit-font-smoothing: antialiased;
}

.badges-page > * {
  box-sizing: border-box;
  width: 100%;
  max-width: 1180px;
  margin-right: auto;
  margin-left: auto;
}

.badges-page :deep(.auth-bar) {
  width: 100%;
}

.badges-page__header {
  padding: 18px 20px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.badges-owner {
  display: flex;
  align-items: center;
  gap: 12px;
}

.badges-owner__main {
  flex: 1;
  min-width: 0;
}

.badges-page__eyebrow {
  margin: 0;
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.badges-page__title {
  margin: 4px 0 0;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

.badges-owner__name {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  margin: 4px 0 0;
  font-size: 14px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.badges-owner__link {
  color: var(--night);
  text-decoration: none;
}

.badges-owner__link:hover {
  color: var(--accent-ink);
  text-decoration: underline;
}

.badges-owner__username {
  color: var(--stone);
  font-size: 13px;
  font-weight: 600;
}

.badges-owner__back {
  align-self: flex-start;
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.badges-owner__back:hover {
  text-decoration: underline;
}

.badges-owner__link:focus-visible,
.badges-owner__back:focus-visible,
.badges-button:focus-visible {
  border-radius: 999px;
  outline: var(--focus-ring);
  outline-offset: 3px;
}

.badges-page__lead {
  max-width: 640px;
  margin: 12px 0 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.55;
}

.badges-panel {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.badges-panel--state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.badges-panel__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.badges-panel__hint {
  margin: 0;
  color: var(--stone);
  font-size: 13px;
  line-height: 1.5;
}

.badges-state__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}

.badges-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 18px;
  border: 1px solid var(--coral);
  border-radius: 999px;
  background: transparent;
  color: var(--night);
  font: 700 13px/1.2 var(--f);
  text-decoration: none;
}

.badges-button:hover {
  background: color-mix(in srgb, var(--coral) 10%, transparent);
}

@media (max-width: 600px) {
  .badges-page__header {
    padding: 14px;
  }

  .badges-page__title {
    font-size: 22px;
  }

  .badges-owner {
    flex-wrap: wrap;
  }

  .badges-owner__back {
    order: 3;
    flex-basis: 100%;
  }

  .badges-panel {
    padding: 12px;
  }
}
</style>
