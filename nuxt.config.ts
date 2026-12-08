// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  runtimeConfig: {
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
    },
    // Настройки, которые нужны браузеру: попадают в клиентский бандл
    public: {
      // Сколько точек трека брать на карту: 1 — все, 5 — каждая пятая.
      // Пустая строка — значение по умолчанию из app/utils/trackPoints.js,
      // переопределяется переменной окружения NUXT_PUBLIC_TRACK_POINT_STEP
      trackPointStep: '',
      // Плитки высот для 3D-вида трека (raster-dem, Terrarium): tileSize 256,
      // encoding "terrarium", maxzoom 14 — см. app/components/Track3D.vue.
      // Переопределяется переменной окружения NUXT_PUBLIC_ELEVATION_TILES_URL
      elevationTilesUrl: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
    }
  }
})
