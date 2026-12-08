import nodemailer from 'nodemailer'
import { getRequestURL } from 'h3'

// Настройки берём из runtimeConfig, а если там пусто — из переменных окружения:
// собранный сервер читает env при старте, nuxt.config — при сборке.
// Секреты (SMTP_PASS) живут только в .env на сервере и в Git не попадают
function firstFilled(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() ?? ''
}

export function resolveMailConfig(event) {
  const runtime = useRuntimeConfig(event)
  const smtp = runtime.smtp ?? {}

  // Без SITE_URL ссылка в письме остаётся рабочей за счёт адреса запроса
  const siteUrl = firstFilled(runtime.siteUrl, process.env.SITE_URL) || getRequestURL(event).origin

  return {
    siteUrl: siteUrl.replace(/\/+$/, ''),
    host: firstFilled(smtp.host, process.env.SMTP_HOST),
    port: Number(firstFilled(smtp.port, process.env.SMTP_PORT) || 587),
    user: firstFilled(smtp.user, process.env.SMTP_USER),
    pass: firstFilled(smtp.pass, process.env.SMTP_PASS),
    from: firstFilled(smtp.from, process.env.MAIL_FROM, smtp.user, process.env.SMTP_USER)
  }
}

export function isMailConfigured(config) {
  return Boolean(config.host && config.from)
}

// Транспорт создаём один раз на набор настроек: nodemailer держит соединения пулом
let cachedTransport = null
let cachedKey = ''

// Без таймаутов недоступный SMTP (провайдер блокирует 465/587, сервер не отвечает)
// держал бы сокет бесконечно и запрос к API висел бы вместе с ним
const CONNECTION_TIMEOUT_MS = 10_000
const SOCKET_TIMEOUT_MS = 20_000

function getTransport({ host, port, user, pass }) {
  const key = `${host}:${port}:${user}`
  if (cachedTransport && cachedKey === key) return cachedTransport

  cachedTransport = nodemailer.createTransport({
    host,
    port,
    // 465 — TLS сразу, на 587 соединение открывается открытым текстом и переходит на TLS
    secure: port === 465,
    auth: user ? { user, pass } : undefined,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: CONNECTION_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS
  })
  cachedKey = key

  return cachedTransport
}

// Письмо со ссылкой на сброс. Токен живёт только в ссылке — в лог он попадать не должен
export async function sendPasswordResetEmail(config, { to, username, resetUrl }) {
  console.log('config',config)
  let result = await getTransport(config).sendMail({
    from: config.from,
    to,
    subject: 'Сброс пароля — Mountain Tracks',
    text: [
      username ? `Здравствуйте, ${username}!` : 'Здравствуйте!',
      '',
      'Мы получили запрос на сброс пароля в Mountain Tracks.',
      'Чтобы задать новый пароль, перейдите по ссылке (она действует 30 минут):',
      resetUrl,
      '',
      'Если вы не запрашивали сброс, просто проигнорируйте письмо: пароль останется прежним.'
    ].join('\n')
  })
  console.log('result',result)
}
