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

## Авторизация

Пользователи хранятся в `data/users.json`: пароль — только scrypt-хеш с солью
(файл в `.gitignore`, создаётся при первой регистрации).

Перед запуском задайте `SESSION_SECRET` (минимум 32 символа) — им подписывается
сессионная cookie (`httpOnly`, `sameSite=lax`). Шаблон — в `.env.example`.

```bash
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"  # значение для SESSION_SECRET
```

Регистрация открыта, пока в базе нет ни одного пользователя: первый аккаунт создаётся
на странице `/login`. Дальше форма регистрации скрыта, сервер отвечает `403`.

API:

| Метод | Путь                 | Назначение                                  |
| ----- | -------------------- | ------------------------------------------- |
| POST  | `/api/auth/register` | создать первого пользователя и войти        |
| POST  | `/api/auth/login`    | войти по логину и паролю                    |
| POST  | `/api/auth/logout`   | выйти (удаляет cookie сессии)               |
| GET   | `/api/auth/me`       | текущий пользователь и `registrationOpen`   |
