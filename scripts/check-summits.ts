// Диагностика блока «Вершины рядом»: что сервер видит в треке и что реально
// отвечает Overpass по его квадратам. База только читается: скрипт ничего не
// пересчитывает и не сохраняет. Запуск: npm run summits:check -- [id или slug]
// (без аргумента — последний загруженный трек)

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { desc } from 'drizzle-orm'

// .env читаем сами: скрипт запускается обычным node, а DATABASE_PATH нужен тот же,
// что у сервера. Уже заданные переменные окружения остаются в приоритете
const envFile = resolve(process.cwd(), '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { db, tracks: tracksTable } = await import('../server/utils/db.ts')
const { inspectOverpassForSegments } = await import('../server/utils/summitOsm.js')
const { listTrackSummits, loadTrackSummitSegments } = await import(
  '../server/utils/trackSummits.js'
)
const { pickTrackSummitsWithFallback } = await import('#shared/utils/summits')

const target = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? ''
const rows = db
  .select({
    id: tracksTable.id,
    name: tracksTable.name,
    slug: tracksTable.slug,
    gpxPath: tracksTable.gpxPath,
    createdAt: tracksTable.createdAt
  })
  .from(tracksTable)
  .orderBy(desc(tracksTable.createdAt))
  .all()
// Ищем по id или slug: в адресе /track/<slug> пользователь видит именно slug
const track = target ? rows.find((row) => row.id === target || row.slug === target) : rows[0]

if (!track) {
  console.log(target ? `Трек не найден: ${target}` : 'В базе нет треков')

  process.exit(1)
}

console.log(`Трек: ${track.name} (${track.id})`)
console.log(`Адрес: /track/${track.slug ?? '—'}, загружен ${track.createdAt}`)
console.log(`GPX: ${track.gpxPath}`)

const segments = await loadTrackSummitSegments(track.gpxPath)

if (!segments) {
  console.log('GPX не прочитан — файла нет или он недоступен')

  process.exit(1)
}

const points = segments.reduce((sum, segment) => sum + segment.length, 0)
console.log(`Точек для расчёта: ${points} в ${segments.length} сегментах`)

const reports = await inspectOverpassForSegments(segments)

if (!reports.length) console.log('Трек не попал ни в один квадрат Overpass — координат нет')

for (const report of reports) {
  if (report.error) {
    console.log(
      `\nКвадрат ${report.cell} (bbox ${report.bbox}): ошибка — ${report.host}: ${report.error}`
    )
  } else {
    console.log(
      `\nКвадрат ${report.cell} (bbox ${report.bbox}): ${report.host} ответил ${report.status} за ` +
        `${report.spentMs} мс, элементов ${report.elements}, ` +
        `вершин с названием и высотой ${report.peaks.length}`
    )
  }

  for (const sample of report.samples) {
    const text = JSON.stringify(sample)
    console.log(`  пример: ${text.length > 220 ? `${text.slice(0, 220)}…` : text}`)
  }

  for (const peak of report.peaks.slice(0, 5)) {
    console.log(`  вершина: ${peak.name} — ${peak.elevationM} м (${peak.lat}, ${peak.lon})`)
  }
}

const peaks = reports.flatMap((report) => report.peaks)
const picked = pickTrackSummitsWithFallback(peaks, segments)

console.log(`\nВершин из Overpass всего: ${peaks.length}`)
console.log(`Подошло бы под блок «Вершины рядом»: ${picked.length}`)
console.log('(радиус километр, а если там пусто — три километра)')
for (const summit of picked) {
  console.log(`  ${summit.name} — ${summit.elevationM} м, ${summit.distanceM} м от трека`)
}

const stored = listTrackSummits(track.id)
console.log(`\nВ базе (track_summits) сейчас: ${stored.length}`)
for (const summit of stored) {
  console.log(`  ${summit.name} — ${summit.elevationM} м, ${summit.distanceM} м от трека`)
}
