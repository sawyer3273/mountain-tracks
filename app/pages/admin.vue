<script setup>
// Админка: пользователи и их тарифы, все виджеты клиентов и показы за период —
// по этим числам выставляются счета. Доступ проверяет сервер: users.is_admin
// или логин из ADMIN_LOGINS
// Виджет с «*» в списке доменов работает на любом сайте: в таблице это видно
// словом, а не звёздочкой, чтобы админ понимал, что ограничения нет
import { allowsAnyDomain } from '#shared/utils/widgetDomains'

usePageSeo({
  title: 'Админка — Трекаем.ру',
  description: 'Админка Трекаем.ру: пользователи, тарифы, виджеты клиентов и показы по дням.'
})

const { data: sessionData } = await useFetch('/api/auth/me', { key: 'auth-session' })
const user = computed(() => sessionData.value?.user ?? null)
const isAdmin = computed(() => user.value?.isAdmin === true)

const users = ref([])
const widgets = ref([])
const stats = ref(null)
const pageError = ref('')
const isLoading = ref(false)
const savingId = ref('')

// Черновики строк: правка идёт на месте, отправляем только изменённую строку
const drafts = reactive({})
const messages = reactive({})

const range = ref({ from: '', to: '' })

function planUntilInput(value) {
  return value ? String(value).slice(0, 10) : ''
}

function formatDate(value) {
  if (!value) return ''

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU')
}

function draftOf(userRow) {
  if (!drafts[userRow.id]) {
    drafts[userRow.id] = {
      plan: userRow.plan,
      planUntil: planUntilInput(userRow.planUntil),
      isAdmin: userRow.isAdmin,
      blocked: userRow.blocked === true
    }
    messages[userRow.id] = ''
  }

  return drafts[userRow.id]
}

async function loadStats() {
  try {
    const query = {}

    if (range.value.from) query.from = range.value.from
    if (range.value.to) query.to = range.value.to

    stats.value = await $fetch('/api/admin/stats', { query })
  } catch (error) {
    pageError.value = error?.data?.message || 'Не удалось загрузить показы'
  }
}

async function loadAll() {
  isLoading.value = true
  pageError.value = ''

  try {
    const [usersResponse, widgetsResponse] = await Promise.all([
      $fetch('/api/admin/users'),
      $fetch('/api/admin/widgets')
    ])

    users.value = usersResponse.users ?? []
    widgets.value = widgetsResponse.widgets ?? []
    await loadStats()
  } catch (error) {
    pageError.value = error?.data?.message || 'Не удалось загрузить данные админки'
  } finally {
    isLoading.value = false
  }
}

async function saveUser(userRow) {
  if (savingId.value) return

  const draft = draftOf(userRow)

  savingId.value = userRow.id
  messages[userRow.id] = ''

  try {
    // Пустая дата — план без срока; сервер поймёт null как «бессрочно»
    const response = await $fetch(`/api/admin/users/${userRow.id}`, {
      method: 'PATCH',
      body: {
        plan: draft.plan,
        planUntil: draft.planUntil || null,
        isAdmin: draft.isAdmin,
        blocked: draft.blocked
      }
    })

    const index = users.value.findIndex((item) => item.id === userRow.id)

    if (index >= 0) {
      users.value[index] = {
        ...users.value[index],
        plan: response.user.plan,
        planUntil: response.user.planUntil,
        isAdmin: response.user.isAdmin,
        blocked: response.user.blocked === true,
        // Платный план с прошедшей датой сервер считает истёкшим
        paid: response.user.plan === 'paid' && (!response.user.planUntil || Date.parse(response.user.planUntil) > Date.now())
      }
    }

    messages[userRow.id] = 'Сохранено'
  } catch (error) {
    messages[userRow.id] = error?.data?.message || 'Не удалось сохранить'
  } finally {
    savingId.value = ''
  }
}

onMounted(async () => {
  if (isAdmin.value) await loadAll()
})
</script>

<template>
  <main class="admin-page">
    <AuthBar />

    <header class="admin-page__header">
      <div>
        <h1 class="admin-page__title">Админка</h1>
        <p class="admin-page__subtitle">
          Пользователи и тарифы, виджеты клиентов и показы по дням — основа для счетов.
        </p>
      </div>
      <NuxtLink class="admin-page__back" to="/map">← К карте</NuxtLink>
    </header>

    <p v-if="pageError" class="admin-page__error" role="alert">{{ pageError }}</p>

    <p v-if="!isAdmin" class="admin-page__notice">
      Нужны права администратора: их выдают в базе (users.is_admin) или переменной
      окружения ADMIN_LOGINS.
    </p>

    <template v-else>
      <p v-if="isLoading" class="admin-page__hint">Загружаем данные…</p>

      <template v-else>
        <!-- Пользователи: тариф, срок и флажок админа -->
        <section class="admin-page__card">
          <h2 class="admin-page__card-title">Пользователи</h2>
          <div class="admin-page__table-wrap">
            <table class="admin-page__table">
              <thead>
                <tr>
                  <th>Логин</th>
                  <th>Email</th>
                  <th>Треки</th>
                  <th>Виджеты</th>
                  <th>План</th>
                  <th>Оплачен до</th>
                  <th>Админ</th>
                  <th>Блок комментариев</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in users" :key="row.id">
                  <td>{{ row.username }}</td>
                  <td>{{ row.email || '—' }}</td>
                  <td>{{ row.tracksCount }}</td>
                  <td>{{ row.widgetsCount }}</td>
                  <td>
                    <select v-model="draftOf(row).plan" class="admin-page__input">
                      <option value="free">Бесплатный</option>
                      <option value="paid">Платный</option>
                    </select>
                  </td>
                  <td>
                    <input v-model="draftOf(row).planUntil" class="admin-page__input" type="date">
                  </td>
                  <td>
                    <input v-model="draftOf(row).isAdmin" type="checkbox">
                  </td>
                  <td>
                    <input
                      v-model="draftOf(row).blocked"
                      type="checkbox"
                      :aria-label="`Заблокировать комментарии пользователя ${row.username}`"
                    >
                  </td>
                  <td class="admin-page__cell-actions">
                    <button
                      type="button"
                      class="admin-page__button"
                      :disabled="savingId === row.id"
                      @click="saveUser(row)"
                    >
                      Сохранить
                    </button>
                    <span v-if="messages[row.id]" class="admin-page__message">{{ messages[row.id] }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="admin-page__hint">
            Пустая дата — план без срока. Платный план с прошедшей датой сервер считает
            истёкшим: виджеты клиента при этом перестают открываться до продления.
          </p>
        </section>


        <!-- Показы: по клиентам и дням за период -->
        <section class="admin-page__card">
          <h2 class="admin-page__card-title">Показы виджетов</h2>
          <div class="admin-page__range">
            <label class="admin-page__range-field">
              <span>с</span>
              <input v-model="range.from" class="admin-page__input" type="date">
            </label>
            <label class="admin-page__range-field">
              <span>по</span>
              <input v-model="range.to" class="admin-page__input" type="date">
            </label>
            <button type="button" class="admin-page__button" @click="loadStats">Показать</button>
            <span v-if="stats" class="admin-page__total">Всего показов: {{ stats.total }}</span>
          </div>

          <div v-if="stats?.clients?.length" class="admin-page__table-wrap">
            <table class="admin-page__table">
              <thead>
                <tr>
                  <th>Клиент</th>
                  <th>Владелец</th>
                  <th>Показов</th>
                  <th>По дням</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="client in stats.clients" :key="client.clientId">
                  <td>{{ client.clientName }}</td>
                  <td>{{ client.ownerLogin || '—' }}</td>
                  <td>{{ client.total }}</td>
                  <td class="admin-page__days">
                    <span v-for="day in client.days" :key="day.date" class="admin-page__day">
                      {{ day.date }}: {{ day.count }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="admin-page__hint">За этот период показов нет.</p>
        </section>

        <!-- Все виджеты: кто, где и сколько -->
        <section class="admin-page__card">
          <h2 class="admin-page__card-title">Виджеты клиентов</h2>

          <p v-if="!widgets.length" class="admin-page__hint">Виджетов пока нет.</p>

          <div v-else class="admin-page__table-wrap">
            <table class="admin-page__table">
              <thead>
                <tr>
                  <th>Название</th>
                  <th>Владелец</th>
                  <th>Домены</th>
                  <th>Статус</th>
                  <th>Показов</th>
                  <th>Создан</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="widget in widgets" :key="widget.id">
                  <td>{{ widget.name }}</td>
                  <td>{{ widget.ownerLogin }}</td>
                  <td>
                    {{ allowsAnyDomain(widget.allowedDomains) ? 'любой домен' : widget.allowedDomains.join(', ') || '—' }}
                  </td>
                  <td>{{ widget.active ? 'включён' : 'выключен' }}</td>
                  <td>{{ widget.views }}</td>
                  <td>{{ formatDate(widget.createdAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>
  </main>
</template>


<style scoped>
/* Табличная админка: светлый фон, широкие карточки, прокрутка таблиц
   на узких экранах вместо сжатия колонок */
.admin-page {
  box-sizing: border-box;
  min-height: 100dvh;
  padding: 12px 16px 40px;
  background: #f7fafc;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  color: #1a202c;
}

.admin-page__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  max-width: 1100px;
  margin: 0 auto 14px;
}

.admin-page__title {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
}

.admin-page__subtitle {
  max-width: 620px;
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: #4a5568;
}

.admin-page__back {
  font-size: 13px;
  color: #2b6cb0;
  text-decoration: none;
}

.admin-page__back:hover {
  text-decoration: underline;
}

.admin-page__card {
  box-sizing: border-box;
  max-width: 1100px;
  margin: 0 auto 14px;
  padding: 16px;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 6px 18px rgba(26, 32, 44, 0.08);
}

.admin-page__card-title {
  margin: 0 0 10px;
  font-size: 16px;
  font-weight: 600;
}

.admin-page__hint {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: #718096;
}

.admin-page__table-wrap {
  overflow-x: auto;
}

.admin-page__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.admin-page__table th,
.admin-page__table td {
  padding: 7px 8px;
  border-bottom: 1px solid #edf2f7;
  text-align: left;
  vertical-align: middle;
}

.admin-page__table th {
  font-size: 12px;
  font-weight: 600;
  color: #4a5568;
  white-space: nowrap;
}

.admin-page__input {
  box-sizing: border-box;
  width: 100%;
  min-width: 110px;
  padding: 6px 8px;
  border: 1px solid #cbd5e0;
  border-radius: 7px;
  background: #fff;
  font: inherit;
  font-size: 13px;
  color: #1a202c;
}

.admin-page__input:focus-visible {
  outline: 2px solid #2b6cb0;
  outline-offset: 1px;
}

.admin-page__button {
  padding: 7px 12px;
  border: none;
  border-radius: 8px;
  background: #2b6cb0;
  color: #fff;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.admin-page__button:hover:not(:disabled) {
  background: #2c5282;
}

.admin-page__button:disabled {
  cursor: progress;
  opacity: 0.7;
}

.admin-page__cell-actions {
  white-space: nowrap;
}

.admin-page__message {
  display: inline-block;
  margin-left: 8px;
  font-size: 12px;
  color: #276749;
}

.admin-page__range {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.admin-page__range-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #4a5568;
}

.admin-page__range-field .admin-page__input {
  width: auto;
  min-width: 130px;
}

.admin-page__total {
  font-size: 13px;
  font-weight: 600;
  color: #2d3748;
}

.admin-page__days {
  max-width: 420px;
}

.admin-page__day {
  display: inline-block;
  margin: 0 8px 4px 0;
  padding: 1px 6px;
  border-radius: 6px;
  background: #edf2f7;
  font-size: 11px;
  color: #2d3748;
}

.admin-page__error {
  max-width: 1100px;
  margin: 0 auto 14px;
  font-size: 13px;
  color: #c53030;
}

.admin-page__notice {
  max-width: 1100px;
  margin: 0 auto 14px;
  font-size: 13px;
  line-height: 1.5;
  color: #4a5568;
}
</style>

