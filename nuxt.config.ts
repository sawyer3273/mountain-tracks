// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  runtimeConfig: {
    // Публичных настроек у приложения нет: весь блок читается только на сервере.
    // Значения по умолчанию пустые, реальные приходят из переменных окружения
    // (SITE_URL, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM) или из
    // их NUXT_*-двойников — см. server/utils/mailer.js
    siteUrl: '',
    smtp: {
      host: '',
      port: '',
      user: '',
      pass: '',
      from: ''
    }
  }
})
