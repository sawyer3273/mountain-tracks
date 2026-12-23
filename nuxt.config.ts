// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  // Общие цветовые токены (палитра Трекаем) и шрифт Inter с осью opsz.
  // Google Fonts отдаёт кириллицу отдельным блоком @font-face с unicode-range,
  // поэтому русский текст набирается тем же Inter, что и латиница
  // map-photos.css — общие стили маркеров фото и попапа для обеих карт Leaflet
  // (/map и страницы трека), map-summits.css — подписи вершин на них же
  css: ['~/assets/css/tokens.css', '~/assets/css/map-photos.css', '~/assets/css/map-summits.css'],
  app: {
    head: {
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..800&display=swap'
        }
      ]
    }
  },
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
    // Приватный бакет Timeweb Cloud для фотографий (см. server/utils/s3.ts).
    // Ключи лежат только в серверной части runtimeConfig: в public их нет,
    // в клиентский бандл они не попадают. Пустые значения — хранилище не настроено
    s3: {
      endpoint: 'https://s3.twcstorage.ru',
      region: 'ru-1',
      bucket: '',
      accessKey: '',
      secretKey: ''
    },
    // Вход через VK ID и Яндекс ID (server/utils/oauth/config.js). Секреты
    // серверные, в public их нет. Основные имена переменных — VK_CLIENT_ID,
    // VK_REDIRECT_URI, YANDEX_CLIENT_ID, YANDEX_CLIENT_SECRET,
    // YANDEX_REDIRECT_URI; пустые значения отключают соответствующую кнопку
    oauth: {
      vkClientId: '',
      vkRedirectUri: '',
      vkScope: 'vkid.personal_info email',
      yandexClientId: '',
      yandexClientSecret: '',
      yandexRedirectUri: ''
    },
    // Автопривязка фото к трекам и группам (server/utils/photoLinking.ts).
    // Радиусы в метрах, минимальный размер группы считается вместе с новым фото,
    // разрыв по времени — сколько часов допускается между снимками одной группы
    photos: {
      trackRadiusM: 150,
      groupRadiusM: 500,
      groupMinSize: 3,
      groupMaxGapHours: 12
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
