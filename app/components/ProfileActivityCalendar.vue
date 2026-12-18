<script setup>
// Календарь активности: тепловая сетка по неделям за период с сервера.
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

const weeks = computed(() => {
  const start = parseDay(props.activity?.start)
  const end = parseDay(props.activity?.end)
  if (!start || !end) return []

  const weekday = (start.getUTCDay() + 6) % 7
  const cursor = new Date(start.getTime() - weekday * DAY_MS)
  const result = []

  while (cursor <= end) {
    const week = []
    for (let index = 0; index < 7; index += 1) {
      const date = new Date(cursor.getTime() + index * DAY_MS)
      const key = dayKey(date)
      const data = dayMap.value.get(key)
      const inRange = date >= start && date <= end
      week.push({
        key,
        inRange,
        count: inRange ? data?.count ?? 0 : 0,
        tracks: inRange ? data?.tracks ?? [] : [],
        label: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
      })
    }
    result.push(week)
    cursor.setTime(cursor.getTime() + 7 * DAY_MS)
    if (result.length > 60) break
  }

  return result
})

const selectedDay = ref('')
const selected = computed(() => (selectedDay.value ? dayMap.value.get(selectedDay.value) ?? null : null))

function levelFor(count) {
  if (count <= 0) return 0
  if (count === 1) return 1
  if (count === 2) return 2
  if (count === 3) return 3
  return 4
}

const summaryText = computed(() => {
  const total = Number(props.activity?.totalTracks) || 0
  const active = Number(props.activity?.activeDays) || 0
  return `Календарь активности за год: походов — ${total}, дней с походами — ${active}`
})

function selectDay(cell) {
  if (!cell.tracks.length) return
  selectedDay.value = selectedDay.value === cell.key ? '' : cell.key
}

function trackLink(track) {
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
        <div v-for="(week, weekIndex) in weeks" :key="weekIndex" class="profile-calendar__week">
          <component
            :is="cell.tracks.length ? 'button' : 'span'"
            v-for="cell in week"
            :key="cell.key"
            :type="cell.tracks.length ? 'button' : undefined"
            class="profile-calendar__cell"
            :class="[
              `profile-calendar__cell--level-${levelFor(cell.count)}`,
              { 'profile-calendar__cell--outside': !cell.inRange, 'profile-calendar__cell--selected': selectedDay === cell.key }
            ]"
            :aria-label="cell.tracks.length ? `${cell.label}: ${cell.count} походов` : undefined"
            :aria-pressed="cell.tracks.length ? selectedDay === cell.key : undefined"
            :title="cell.tracks.length ? `${cell.label}: ${cell.count}` : cell.label"
            @click="selectDay(cell)"
          />
        </div>
      </div>
    </div>

    <div class="profile-calendar__legend" aria-hidden="true">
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
        {{ selected.count }} походов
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
  gap: 3px;
  width: max-content;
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
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  color: var(--stone);
  font-size: 11px;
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

