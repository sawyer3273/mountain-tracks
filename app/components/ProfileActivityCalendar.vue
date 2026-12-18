<script setup>
// Календарь активности: тепловая сетка по неделям за период с сервера.
// Недели разбиты по месяцам: у каждого месяца свой заголовок и небольшой отступ.
// День с походом — кнопка, по клику показываем список треков этого дня
const props = defineProps({
  username: { type: String, required: true },
  activity: {
    type: Object,
    default: () => ({ start: '', end: '', days: [], totalTracks: 0, activeDays: 0 })
  }
})

const DAY_MS = 86400000

function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''))
  if (!match) return null

  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
}

function dayKey(date) {
  return date.toISOString().slice(0, 10)
}

const dayMap = computed(() => {
  const map = new Map()
  for (const day of props.activity?.days ?? []) map.set(day.date, day)
  return map
})

function weekdayOf(date) {
  return (date.getUTCDay() + 6) % 7
}

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'short', timeZone: 'UTC' })
const dayFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC'
})

function monthLabel(date) {
  const name = monthFormat.format(date).replace(/\.$/, '')
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${date.getUTCFullYear()}`
}

const months = computed(() => {
  const start = parseDay(props.activity?.start)
  const end = parseDay(props.activity?.end)
  if (!start || !end) return []

  const result = []
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))

  while (cursor <= end) {
    const year = cursor.getUTCFullYear()
    const month = cursor.getUTCMonth()
    const firstOfMonth = new Date(Date.UTC(year, month, 1))
    const lastOfMonth = new Date(Date.UTC(year, month + 1, 0))
    // Каждый месяц начинается с недели, где есть его дни, и кончается неделей
    // с его последним днём; дни соседних месяцев в этих неделях — скрытые распорки
    const monthStart = firstOfMonth < start ? start : firstOfMonth
    const monthEnd = lastOfMonth > end ? end : lastOfMonth
    const gridStart = new Date(monthStart.getTime() - weekdayOf(monthStart) * DAY_MS)
    const gridEnd = new Date(monthEnd.getTime() + (6 - weekdayOf(monthEnd)) * DAY_MS)
    const weeks = []

    for (let weekStart = new Date(gridStart); weekStart <= gridEnd; weekStart.setTime(weekStart.getTime() + 7 * DAY_MS)) {
      const week = []
      for (let index = 0; index < 7; index += 1) {
        const date = new Date(weekStart.getTime() + index * DAY_MS)
        const key = dayKey(date)
        const placeholder = date.getUTCFullYear() !== year || date.getUTCMonth() !== month
        const inRange = !placeholder && date >= start && date <= end
        const data = inRange ? dayMap.value.get(key) : null
        week.push({
          key,
          placeholder,
          inRange,
          count: data?.count ?? 0,
          distanceKm: data?.distanceKm ?? 0,
          tracks: data?.tracks ?? [],
          label: dayFormat.format(date)
        })
      }
      weeks.push(week)
    }

    result.push({
      key: `${year}-${String(month + 1).padStart(2, '0')}`,
      label: monthLabel(firstOfMonth),
      weeks
    })
    cursor.setUTCMonth(month + 1)
  }

  return result
})

const selectedDay = ref('')
const selected = computed(() => (selectedDay.value ? dayMap.value.get(selectedDay.value) ?? null : null))

const distanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function distanceText(value) {
  return `${distanceFormat.format(Number(value) || 0)} км`
}

// Цвет клетки — по километрам за день: одна длинная покатушка заметнее
// нескольких коротких, поэтому пороги фиксированные
function levelForDistance(distanceKm) {
  const km = Number(distanceKm) || 0
  if (km <= 0) return 0
  if (km <= 5) return 1
  if (km <= 10) return 2
  if (km <= 20) return 3
  return 4
}

const summaryText = computed(() => {
  const total = Number(props.activity?.totalTracks) || 0
  const active = Number(props.activity?.activeDays) || 0
  return ''//`Календарь активности за год: походов — ${total}, дней с походами — ${active}`
})

function selectDay(cell) {
  if (!cell.tracks.length) return
  selectedDay.value = selectedDay.value === cell.key ? '' : cell.key
}

function trackLink(track) {
  if (track.slug) return `/track/${encodeURIComponent(track.slug)}`

  return { path: '/map', query: { user: props.username, track: track.id } }
}
</script>

<template>
  <section class="profile-calendar" aria-labelledby="profile-calendar-title">
    <div class="profile-calendar__head">
      <h2 id="profile-calendar-title" class="profile-calendar__title">Календарь активности</h2>
      <span class="profile-calendar__total">{{ activity.totalTracks }} походов за год</span>
    </div>
    <p class="profile-calendar__desc">{{ summaryText }}</p>

    <div class="profile-calendar__scroll">
      <div class="profile-calendar__grid" role="group" :aria-label="summaryText">
        <div v-for="month in months" :key="month.key" class="profile-calendar__month">
          <span class="profile-calendar__month-label">{{ month.label }}</span>
          <div class="profile-calendar__weeks">
            <div v-for="(week, weekIndex) in month.weeks" :key="weekIndex" class="profile-calendar__week">
              <template v-for="cell in week" :key="cell.key">
                <span
                  v-if="cell.placeholder"
                  class="profile-calendar__cell profile-calendar__cell--placeholder"
                  aria-hidden="true"
                />
                <component
                  :is="cell.tracks.length ? 'button' : 'span'"
                  v-else
                  :type="cell.tracks.length ? 'button' : undefined"
                  class="profile-calendar__cell"
                  :class="[
                    `profile-calendar__cell--level-${levelForDistance(cell.distanceKm)}`,
                    { 'profile-calendar__cell--outside': !cell.inRange, 'profile-calendar__cell--selected': selectedDay === cell.key }
                  ]"
                  :aria-label="cell.tracks.length ? `${cell.label}: ${distanceText(cell.distanceKm)}, ${cell.count} походов` : undefined"
                  :aria-pressed="cell.tracks.length ? selectedDay === cell.key : undefined"
                  :title="cell.tracks.length ? `${cell.label}: ${distanceText(cell.distanceKm)}` : cell.label"
                  @click="selectDay(cell)"
                />
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="profile-calendar__legend" aria-hidden="true">
      <span class="profile-calendar__legend-note">Км за день:</span>
      <span>Меньше</span>
      <span class="profile-calendar__legend-cell profile-calendar__cell--level-0" />
      <span class="profile-calendar__legend-cell profile-calendar__cell--level-1" />
      <span class="profile-calendar__legend-cell profile-calendar__cell--level-2" />
      <span class="profile-calendar__legend-cell profile-calendar__cell--level-3" />
      <span class="profile-calendar__legend-cell profile-calendar__cell--level-4" />
      <span>Больше</span>
    </div>

    <div v-if="selected" class="profile-calendar__selected" role="status">
      <p class="profile-calendar__selected-date">
        {{ new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' }).format(new Date(selected.date)) }}:
        {{ selected.count }} походов · {{ distanceText(selected.distanceKm) }}
      </p>
      <ul class="profile-calendar__tracks">
        <li v-for="track in selected.tracks" :key="track.id">
          <NuxtLink class="profile-calendar__track" :to="trackLink(track)">
            {{ track.name || 'Без названия' }}
          </NuxtLink>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.profile-calendar {
  padding: 16px;
  border: 1px solid var(--line-soft);
  border-radius: var(--r);
  background: var(--surface);
  box-shadow: var(--shadow-panel);
}

.profile-calendar__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 12px;
}

.profile-calendar__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.profile-calendar__total {
  color: var(--stone);
  font-size: 13px;
}

.profile-calendar__desc {
  margin: 4px 0 12px;
  color: var(--stone);
  font-size: 13px;
}

.profile-calendar__scroll {
  overflow-x: auto;
  padding-bottom: 4px;
}

.profile-calendar__grid {
  display: flex;
  gap: 4px;
  width: max-content;
}

.profile-calendar__month {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 5px;
}

.profile-calendar__month-label {
  color: var(--stone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
}

.profile-calendar__weeks {
  display: flex;
  gap: 3px;
}

.profile-calendar__week {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.profile-calendar__cell {
  display: block;
  width: 13px;
  height: 13px;
  padding: 0;
  border: 1px solid var(--line-soft);
  border-radius: 3px;
  background: var(--surface-soft);
  cursor: default;
}

button.profile-calendar__cell {
  cursor: pointer;
}

.profile-calendar__cell--level-0 {
  background: var(--surface-soft);
}

.profile-calendar__cell--level-1 {
  background: color-mix(in srgb, var(--lime) 42%, var(--surface));
  border-color: color-mix(in srgb, var(--lime) 70%, var(--topo));
}

.profile-calendar__cell--level-2 {
  background: var(--lime);
  border-color: var(--lime);
}

.profile-calendar__cell--level-3 {
  background: color-mix(in srgb, var(--lime) 52%, var(--coral));
  border-color: var(--coral);
}

.profile-calendar__cell--level-4 {
  background: var(--coral);
  border-color: var(--coral);
}

.profile-calendar__cell--outside {
  opacity: 0.25;
}

.profile-calendar__cell--placeholder {
  visibility: hidden;
}

.profile-calendar__cell--selected {
  outline: 2px solid var(--night);
  outline-offset: 1px;
}

button.profile-calendar__cell:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.profile-calendar__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  color: var(--stone);
  font-size: 11px;
}

.profile-calendar__legend-note {
  color: var(--night);
  font-weight: 600;
}

.profile-calendar__legend-cell {
  width: 11px;
  height: 11px;
  border: 1px solid var(--line-soft);
  border-radius: 3px;
}

.profile-calendar__selected {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: var(--surface-soft);
}

.profile-calendar__selected-date {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 700;
}

.profile-calendar__tracks {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile-calendar__track {
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
}

.profile-calendar__track:hover {
  text-decoration: underline;
}

.profile-calendar__track:focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
  border-radius: 4px;
}
</style>

