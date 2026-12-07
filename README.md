# Nuxt Minimal Starter

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install dependencies:

```bash
# npm
npm install

# pnpm
pnpm install

# yarn
yarn install

# bun
bun install
```

## Development Server

Start the development server on `http://localhost:3000`:

```bash
# npm
npm run dev

# pnpm
pnpm dev

# yarn
yarn dev

# bun
bun run dev
```

## Production

Build the application for production:

```bash
# npm
npm run build

# pnpm
pnpm build

# yarn
yarn build

# bun
bun run build
```

Locally preview production build:

```bash
# npm
npm run preview

# pnpm
pnpm preview

# yarn
yarn preview

# bun
bun run preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

### `.env` и запуск собранного сервера

`npm run dev` и `npm run preview` читают `.env` из корня проекта сами. А вот прямой
запуск сборки — нет: Nitro берёт переменные из окружения процесса, файл `.env` рядом
с `.output` он не читает.

```bash
# .env в этом случае нужно передать Node самому (Node 20.6+)
node --env-file=.env .output/server/index.mjs

# альтернатива: экспортировать переменные (systemd, pm2, Docker, CI)
export SESSION_SECRET=...
node .output/server/index.mjs
```

Симптом, если `SESSION_SECRET` в окружение не попал: `/api/auth/*` отвечает `500`
с сообщением «Переменная окружения SESSION_SECRET не задана или короче 32 символов»,
даже когда `.env` лежит в корне проекта — сервер этот файл просто не видит.

Запуск через `pm2` — через `ecosystem.config.cjs`: он сам передаёт `.env` серверу
флагом `--env-file` (значения из окружения pm2 приоритетнее файла, так что секрет
можно держать и в pm2). После правки `.env` нужен перезапуск:

```bash
pm2 start ecosystem.config.cjs                 # первый запуск
pm2 reload ecosystem.config.cjs --update-env   # после смены .env или пересборки
pm2 save                                       # сохранить список процессов
```

## Авторизация

Пользователи хранятся в `data/users.json`: пароль — только scrypt-хеш с солью
(файл в `.gitignore`, создаётся при первой регистрации).

Перед запуском задайте `SESSION_SECRET` (минимум 32 символа) — им подписывается
сессионная cookie (`httpOnly`, `sameSite=lax`). Шаблон — в `.env.example`.
`npm run dev` и `npm run preview` читают `.env` сами; при прямом запуске `.output`
переменные нужно передать в окружение (см. раздел `.env` и запуск собранного сервера).

```bash
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"  # значение для SESSION_SECRET
```

Регистрация открыта всегда: аккаунтов может быть сколько угодно, новые создаются на
странице `/login` (переключатель «Регистрация / Вход»). Логин уникален без учёта
регистра: повторная регистрация с занятым логином получает `409`.

API:

| Метод | Путь                 | Назначение                                  |
| ----- | -------------------- | ------------------------------------------- |
| POST  | `/api/auth/register` | создать пользователя и войти                |
| POST  | `/api/auth/login`    | войти по логину и паролю                    |
| POST  | `/api/auth/logout`   | выйти (удаляет cookie сессии)               |
| GET   | `/api/auth/me`       | текущий пользователь или `user: null`       |

## Хранение треков

Базы данных нет: треки лежат на диске, каждый пользователь — в своём каталоге.

```
data/tracks/<userId>/index.json   # метаданные: id, name, createdAt, lengthKm, ascentM
data/tracks/<userId>/<trackId>.gpx # исходный файл как есть
```

Каталог `data/` целиком в `.gitignore`. Путь можно переопределить переменной
окружения `TRACKS_DIR` (по умолчанию `<cwd>/data/tracks`).

Правила:

- имя файла собирается только из сгенерированного uuid — имя трека от пользователя
  в путь не попадает, выйти за пределы каталога (`../`) нельзя;
- `index.json` пишется атомарно (временный файл + `rename`), записи сериализуются,
  поэтому параллельные загрузки не теряют метаданные;
- размер GPX — не больше 10 МБ (проверяется по `content-length` и по факту);

API (все методы требуют сессию; чужие треки доступны только на чтение):

| Метод  | Путь                              | Назначение                                      |
| ------ | --------------------------------- | ----------------------------------------------- |
| GET    | `/api/tracks`                     | список своих треков (метаданные, новые первыми) |
| POST   | `/api/tracks`                     | загрузить трек: `{ name, gpx, lengthKm, ascentM }` |
| GET    | `/api/tracks/:id`                 | исходный GPX (`application/gpx+xml`)            |
| DELETE | `/api/tracks/:id`                 | удалить трек (файл и запись в индексе)          |
| GET    | `/api/users`                      | пользователи и число треков у каждого           |
| GET    | `/api/users/:id/tracks`           | треки другого пользователя (метаданные)         |
| GET    | `/api/users/:id/tracks/:trackId`  | GPX трека другого пользователя (только чтение)  |

Чужой трек удалить нельзя: `DELETE` и `POST` работают только со своим каталогом,
поэтому в `/api/users/:id/tracks` нет методов записи.

### Интерфейс

`app/composables/useTracks.js` работает только с API: при открытии страницы список
загружается с сервера, каждый трек дополнительно скачивается как GPX и разбирается
на клиенте (`app/utils/gpx.js`) — из сегментов рисуются линии и тепловая карта.

Карта открывается в режиме **Heatmap**: точки треков (своих и выбранного пользователя)
идут в тепловой слой `leaflet.heat` через `app/utils/heatPoints.js`, между соседними
точками GPX досчитываются промежуточные с шагом около 25 м. Переключатель «Треки /
Heatmap» над картой меняет режим, выбор запоминается в `localStorage`; в режиме линий
рисуется только выбранный трек. Выбор трека в списке и клик по пользователю приближают
карту к его точкам в обоих режимах.

Если в браузере остались треки прошлой версии (они лежали в `localStorage`), над
списком появляется кнопка «Загрузить на сервер»: треки собираются обратно в GPX и
сохраняются через `POST /api/tracks`, после успеха записи из `localStorage` удаляются.
Незалогиненному пользователю вместо кнопок показывается приглашение войти.

Справа от карты — блок «Пользователи» (`app/components/UsersPanel.vue`, состояние в
`app/composables/useUsers.js`). Клик по имени загружает все треки этого пользователя
через `/api/users/:id/tracks` (GPX — по одному, пачками по три) и рисует их синими
линиями поверх карты; свои треки остаются оранжевыми. Повторный клик по имени или
кнопка «Скрыть» убирают чужие треки с карты. В режиме Heatmap треки пользователя
добавляются точками в тепловой слой, а карта приближается к ним, поэтому режим
переключать не нужно.
На узких экранах блок переносится под карту.
