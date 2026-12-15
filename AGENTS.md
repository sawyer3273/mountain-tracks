# AGENTS.md — Mountain Tracks

Правила для ИИ-агента (Cline, мини-агент и др.). Читай этот файл перед любой задачей. Подробности по функциям — в `README.md`.

## О проекте
Карта GPX-треков горных походов. Регистрация и вход, загрузка и ручное создание треков, карта (линии и Heatmap), профиль высоты, 3D-вид трека и всех треков (MapLibre), редактор точек, фото с EXIF-привязкой к трекам, оценка калорий, поиск и просмотр треков других пользователей, сброс пароля по email, платные виджеты для встраивания на чужие сайты (с админкой и счётом показов).

## Стек
- Nuxt + Vue 3, исходники в каталоге `app/` (Composition API, `<script setup>`)
- Карты: Leaflet (2D, `leaflet.heat` для Heatmap), MapLibre GL JS (3D, только на клиенте)
- Nitro: `server/api`, `server/utils`, `server/plugins`, `server/middleware`
- БД: SQLite, Drizzle (схема `server/db/schema.ts`, миграции `server/db/migrations`)
- Письма: `nodemailer`
- Файлы: GPX на диске в `data/tracks/<userId>/<trackId>.gpx`
- Прод: PM2 через `ecosystem.config.cjs`, Nginx, Ubuntu 20.04, Node 22.21+

## Структура
- `app/pages/` — страницы (`/`, `/login`, `/profile`, `/photos`, `/widgets`, `/admin`, `/forgot-password`, `/reset-password`, `/embed/track/[id]`)
- `app/components/` — компоненты (`TrackList`, `TrackStats`, `TrackPhotos`, `ElevationProfile`, `Track3D`, `AllTracks3D`, `TrackEditor`, `TrackDrafts`, `PhotoEditor`, `UsersPanel`, `MapViewModes`, `EmbedTrack3D`)
- `app/composables/` — состояние и логика (`useTracks`, `useUsers`, `useTrackEditor`, `useTrackUpload`)
- `app/utils/` — клиентские утилиты (`trackApi`, `elevationProfile`, `heatPoints`, `trackPoints`, `map3d`)
- `shared/utils/` — код, общий для сервера и клиента (`trackDate.js`, `trackCalories.js`, `brokenPoints.js`). Менять осторожно: правка влияет на обе стороны.
- `server/api/` — API: `auth/*`, `profile/*`, `tracks/*`, `users/*`, `photos/*`, `track-name`, `embed/*`, `widgets*`, `admin/*`
- `server/utils/` — серверная логика (`trackMetrics.js`, `gpxPoints.js`, `trackEdit.js`, `placeName.js`, `payloadResponse.js`, `photos.ts`, `db.ts`)
- `server/db/` — `schema.ts` и `migrations/`
- `server/plugins/migrate.ts` — автоприменение миграций при старте
- `server/middleware/embedHeaders.ts` — заголовки CSP и X-Frame-Options
- `public/widget.js` — скрипт виджета для чужих сайтов, без зависимостей
- `tests/` — тесты (`node --test`)
- `data/` — база, GPX, фото. В `.gitignore`, не коммитить и не править вручную.

## Команды
- Установка: `npm install`
- Разработка: `npm run dev` (читает `.env` сам, порт 3000)
- Сборка: `npm run build`
- Превью сборки: `npm run preview`
- Тесты: `npm test`
- Миграции: `npm run db:generate` (после правки `schema.ts`), `npm run db:migrate`, `npm run db:import`
- Запуск `.output` напрямую не читает `.env`: `node --env-file=.env .output/server/index.mjs`
- Прод: `pm2 reload ecosystem.config.cjs --update-env`, затем `pm2 save`
- Перед завершением задачи запусти `npm test` и `npm run build`, приведи результат.

## Переменные окружения
Шаблон — `.env.example`. Значения не читай и не выводи.
`SESSION_SECRET`, `DATABASE_PATH`, `TRACKS_DIR`, `SITE_URL`, `SMTP_*`, `MAIL_FROM`, `NOMINATIM_CONTACT`, `WIDGET_SECRET`, `ADMIN_LOGINS`, `EMBED_*`, `NUXT_PUBLIC_ELEVATION_TILES_URL`, `NUXT_PUBLIC_TRACK_POINT_STEP`.
Новая переменная: добавь в `.env.example` и `runtimeConfig`, опиши в README. Публичные переменные только с префиксом `NUXT_PUBLIC_`.

## Соглашения по коду
- Стиль как в соседних файлах, новый не вводи.
- Метрики трека (длина, набор, время, калории) считает только сервер при загрузке. Клиент своих чисел не присылает.
- Путь к GPX собирается из сгенерированного uuid. Имя от пользователя в путь не попадает.
- Серверные проверки обязательны, даже если есть клиентские: сервер клиенту не доверяет.
- Запись только по сессии и только в свой каталог: трек ищется по паре `id + userId`.
- Ошибки API — через `createError` с понятным statusCode.
- Браузерные API (`window`, `ResizeObserver`) и библиотеки карт (Leaflet, MapLibre) — только на клиенте: `<ClientOnly>` и динамический импорт в `onMounted`.
- Освобождай карты, таймеры и `requestAnimationFrame` в `onBeforeUnmount`.
- Новая зависимость только после согласования: сначала объясни зачем. Проект сознательно обходится без лишних (GPX парсится регулярным выражением, график — SVG).
- Изменил поведение — обнови соответствующий раздел README.

## Границы: чего не делать
- Не читай и не выводи `.env`, секреты, SMTP-пароли, `WIDGET_SECRET`, `SESSION_SECRET`.
- Не коммить в `main`, работай в ветке `feature/<кратко>`.
- Не меняй применённые миграции: добавляй новую (`0005_…`).
- Не трогай `ecosystem.config.cjs`, Nginx и деплой без прямой просьбы.
- Не удаляй и не переписывай файлы в `data/`.
- Не ослабляй проверки доступа: чужие треки только для чтения, `401` без сессии где это заложено.
- Не ослабляй CSP и `frame-ancestors` в `embedHeaders.ts`, не делай логи с токенами и паролями.
- Не делай крупный рефакторинг в рамках небольшой задачи.

## Известные ограничения и ловушки
- better-sqlite3 — нативный модуль: собирай под ту же версию Node, что на проде. На сервере glibc 2.31.
- Лимиты запросов и счётчики сброса пароля живут в памяти процесса: перезапуск их обнуляет.
- Публичный Nominatim: не чаще 1 запроса в секунду, `User-Agent` только в ASCII.
- Регистр русских названий в SQLite сравнивай через `mt_lower`, а не `lower()`.
- Общий код клиента и сервера лежит в `shared/utils/`: не дублируй формулы.

## Порядок работы над задачей
1. Кратко опиши план из 3–5 шагов. Если задача неочевидна, жди подтверждения.
2. Меняй минимум файлов, diff должен быть небольшим.
3. Запусти `npm test` и `npm run build`.
4. В конце выведи: что изменено, что проверено, что не проверено, риски.

## Определение «готово»
- Тесты и сборка проходят.
- Функция работает в браузере на реальном GPX-файле, в том числе на узком экране, если менялся интерфейс.
- Нет лишних изменений и отладочного кода.
- README обновлён, если менялось поведение.
