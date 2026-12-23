import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn
} from 'drizzle-orm/sqlite-core'

// Схема базы SQLite (файл из DATABASE_PATH, по умолчанию data/app.db).
// Даты храним текстом ISO в UTC: строки такого вида можно сравнивать и сортировать
// без преобразований, поэтому API отдаёт их фронтенду один в один.
// Связи — через внешние ключи с ON DELETE CASCADE: удалили пользователя (или его
// запись) — сессии, токены и треки уходят вместе с ним.

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    // Логин хранится так, как его ввели при регистрации; уникальность — без учёта
    // регистра, поэтому индекс по lower(login)
    login: text('login').notNull(),
    // Соль и хеш scrypt одной строкой: scrypt$<salt>$<hash>
    passwordHash: text('password_hash').notNull(),
    // Email необязателен. Пустая строка хранится как NULL: уникальный индекс в SQLite
    // разрешает сколько угодно NULL, но не две одинаковые строки
    email: text('email'),
    weightKg: real('weight_kg'),
    // Оформление линий треков на карте: цвет выбранного трека, цвет остальных
    // треков (hex #rrggbb) и ширина линии в px. null — значения по умолчанию из
    // shared/utils/mapTrackStyle.js
    mapSelectedColor: text('map_selected_color'),
    mapOtherColor: text('map_other_color'),
    mapTrackWidth: integer('map_track_width'),
    // Тариф: free — виджеты недоступны, paid — можно создавать виджеты для
    // встраивания на сайты туроператоров. planUntil — до какого момента действует
    // платный план (ISO UTC); null — бессрочно, пока админ не снимет
    plan: text('plan').notNull().default('free'),
    planUntil: text('plan_until'),
    // Админ открывает /admin: пользователи, планы, виджеты и счётчик показов.
    // Bootstrap-админов можно задать и переменной окружения ADMIN_LOGINS
    isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
    // Публичный профиль: username отдельно от логина входа, чтобы старые логины
    // с точками и длиннее 24 символов продолжали работать. null — ещё не назначен
    // (для существующих пользователей его заполняет миграция/бэкфилл при старте)
    username: text('username'),
    displayName: text('display_name'),
    bio: text('bio'),
    region: text('region'),
    // JSON-массив не больше чем из трёх ссылок: [{ kind, url }]
    links: text('links').notNull().default('[]'),
    // Префикс ключей аватара в S3: avatars/<userId>/<uuid>. Варианты -64/-256/-512.webp
    avatarKey: text('avatar_key'),
    // public — профиль виден всем, members — только вошедшим, hidden — скрыт
    profileVisibility: text('profile_visibility').notNull().default('public'),
    showCalendar: integer('show_calendar', { mode: 'boolean' }).notNull().default(true),
    showMap: integer('show_map', { mode: 'boolean' }).notNull().default(true),
    showRegion: integer('show_region', { mode: 'boolean' }).notNull().default(true),
    showStats: integer('show_stats', { mode: 'boolean' }).notNull().default(true),
    // Приватность друзей и списка «С кем ходил»: all — всем, friends — только
    // друзьям, none — никому. Показ счётчика и участие в чужих списках — флажки
    friendsVisibility: text('friends_visibility').notNull().default('all'),
    showFriendsCount: integer('show_friends_count', { mode: 'boolean' }).notNull().default(true),
    companionsVisibility: text('companions_visibility').notNull().default('all'),
    showInCompanions: integer('show_in_companions', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    uniqueIndex('users_login_unique').on(sql`lower(${table.login})`),
    uniqueIndex('users_email_unique').on(table.email),
    uniqueIndex('users_username_unique').on(sql`lower(${table.username})`)
  ]
)

// История смены username: старый адрес /u/<username> ещё 30 дней отдаёт 301 на
// новый, а само имя всё это время нельзя занять другому пользователю
export const usernameHistory = sqliteTable(
  'username_history',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    username: text('username').notNull(),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('username_history_username_idx').on(sql`lower(${table.username})`),
    index('username_history_user_id_idx').on(table.userId),
    index('username_history_expires_at_idx').on(table.expiresAt)
  ]
)

export type UsernameHistoryEntry = typeof usernameHistory.$inferSelect

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Момент истечения сессии в миллисекундах — так его проще сравнивать с Date.now()
    expiresAt: integer('expires_at').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt)
  ]
)

// Токены сброса пароля: в базе только SHA-256 от токена, поэтому по файлу базы
// ссылку из письма восстановить нельзя
export const passwordResetTokens = sqliteTable(
  'password_reset_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [index('password_reset_tokens_user_id_idx').on(table.userId)]
)

export const tracks = sqliteTable(
  'tracks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Публичный адрес /track/<slug>: латиница, цифры и дефис; уникален
    slug: text('slug'),
    // Описание трека для публичной страницы (необязательное)
    description: text('description'),
    // Дата похода и её источник; у треков прошлой версии даты может не быть
    startedAt: text('started_at'),
    dateSource: text('date_source'),
    // Метрики считает сервер по GPX при загрузке, а не клиент
    distanceKm: real('distance_km').notNull().default(0),
    ascentM: real('ascent_m').notNull().default(0),
    descentM: real('descent_m').notNull().default(0),
    // Оценка сложности по профилю трека (server/utils/trackDifficulty.js):
    // статус ok | no_elevation | too_short | no_relief | error, балл и уровень
    // easy | medium | hard | extreme. null — трек ещё не пересчитан
    difficultyStatus: text('difficulty_status'),
    difficultyScore: real('difficulty_score'),
    difficultyLevel: text('difficulty_level'),
    maxElevationM: real('max_elevation_m'),
    minElevationM: real('min_elevation_m'),
    avgSlopePct: real('avg_slope_pct'),
    maxSlopePct: real('max_slope_pct'),
    steepSharePct: real('steep_share_pct'),
    steepShare35Pct: real('steep_share35_pct'),
    steepDescentSharePct: real('steep_descent_share_pct'),
    estimatedTimeH: real('estimated_time_h'),
    // Версия формулы и время последнего пересчёта (ISO UTC)
    difficultyVersion: integer('difficulty_version'),
    difficultyUpdatedAt: text('difficulty_updated_at'),
    movingTimeMin: real('moving_time_min'),
    // kcal — «всего» (с обменом покоя), kcalActive — без него
    kcal: real('kcal'),
    kcalActive: real('kcal_active'),
    timeEstimated: integer('time_estimated', { mode: 'boolean' }).notNull().default(false),
    // Упрощённая геометрия для обзора всех треков — JSON-текст:
    // bbox = [[minLon, minLat], [maxLon, maxLat]], simplifiedCoords = [[[lon, lat], ...]]
    bbox: text('bbox'),
    simplifiedCoords: text('simplified_coords'),
    // Числовые границы для индексного поиска треков в видимой области карты.
    // JSON bbox остаётся для совместимости, а выборка по bbox идёт по этим полям
    minLat: real('min_lat'),
    maxLat: real('max_lat'),
    minLon: real('min_lon'),
    maxLon: real('max_lon'),
    // Геометрия для уровней детализации (LOD) карты всех треков: JSON-текст
    // [[[lon, lat], ...]]. low — для мелкого масштаба, mid — для среднего,
    // simplified_coords — для крупного
    geomLow: text('geom_low'),
    geomMid: text('geom_mid'),
    // Сам GPX лежит на диске (data/gpx/...), в базе — только путь к нему
    gpxPath: text('gpx_path').notNull(),
    // Оригинал GPX до первой правки точек: редактор трека сохраняет его рядом
    // (data/gpx/.../<id>.original.gpx), чтобы можно было «вернуть исходный трек».
    // Пусто — трек ещё ни разу не редактировали
    originalGpxPath: text('original_gpx_path'),
    // Когда точки трека последний раз сохраняли из редактора (ISO, UTC)
    pointsEditedAt: text('points_edited_at'),
    // Обратный путь (админ): трек дополнен своими же точками в обратном порядке,
    // «туда и обратно». Время добавления (ISO, UTC); пусто — не добавляли.
    // reverseBackupGpxPath — копия GPX до дублирования (<id>.reverse.gpx) для
    // отмены, reverseAppendedBy — id админа. showReverseNote осталось с миграции
    // 0015 и в интерфейсе не используется: трек не отличается от обычного
    reverseAppendedAt: text('reverse_appended_at'),
    reverseAppendedBy: text('reverse_appended_by'),
    reverseBackupGpxPath: text('reverse_backup_gpx_path'),
    showReverseNote: integer('show_reverse_note', { mode: 'boolean' }).notNull().default(true),
    // Признаки для значков: был ли на треке рассвет (03–06) или ночь (22–05)
    // по Москве и максимальная высота точки. badgeMetaVersion = null — старый
    // трек, который ещё не сканировали; после сканирования версия = 1, даже если
    // времени/высоты в GPX нет
    hasDawn: integer('has_dawn', { mode: 'boolean' }).notNull().default(false),
    hasNight: integer('has_night', { mode: 'boolean' }).notNull().default(false),
    badgeMaxElevationM: real('badge_max_elevation_m'),
    badgeMetaVersion: integer('badge_meta_version'),
    uploadedAt: text('uploaded_at'),
    // Можно ли встраивать трек в виджеты туроператоров: public — да,
    // private и hidden — никогда. На показ треков на нашем сайте не влияет:
    // там по-прежнему видны все треки всех пользователей
    visibility: text('visibility').notNull().default('public'),
    // Главное фото обложки: выбирает владелец в редактировании трека. null —
    // обложка автоматически (первое фото трека); при удалении фото — снова null
    coverPhotoId: text('cover_photo_id').references((): AnySQLiteColumn => photos.id, {
      onDelete: 'set null'
    }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    uniqueIndex('tracks_slug_unique').on(table.slug),
    index('tracks_user_id_idx').on(table.userId),
    index('tracks_started_at_idx').on(table.startedAt),
    index('tracks_difficulty_level_idx').on(table.difficultyLevel, table.difficultyScore),
    index('tracks_bbox_idx').on(table.minLat, table.maxLat, table.minLon, table.maxLon)
  ]
)

// История slug трека: старые адреса /track/<slug> навсегда отдают 301 на новый,
// а прежний slug нельзя занять другому треку
export const trackSlugHistory = sqliteTable(
  'track_slug_history',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    uniqueIndex('track_slug_history_slug_unique').on(table.slug),
    index('track_slug_history_track_id_idx').on(table.trackId)
  ]
)

export type TrackSlugHistoryEntry = typeof trackSlugHistory.$inferSelect

// Участники трека: заявка на чужой трек, которую подтверждает владелец.
// status — pending | approved | rejected (значения в shared/utils/trackParticipants.js).
// Пара track_id + user_id уникальна: одна заявка на трек от человека. Отклонённую
// заявку не удаляем, а держим с датой решения — по ней считается пауза на повторную.
// decided_by — кто из владельцев рассмотрел заявку (сейчас это всегда владелец)
export const trackParticipants = sqliteTable(
  'track_participants',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    createdAt: text('created_at').notNull(),
    decidedAt: text('decided_at'),
    decidedBy: text('decided_by').references(() => users.id, { onDelete: 'set null' })
  },
  (table) => [
    uniqueIndex('track_participants_track_user_unique').on(table.trackId, table.userId),
    index('track_participants_user_id_idx').on(table.userId),
    index('track_participants_track_status_idx').on(table.trackId, table.status)
  ]
)

// Внешние способы входа: одна строка — привязанный аккаунт VK ID или Яндекс ID.
// providerUserId — id пользователя у провайдера; email — адрес, который вернул
// провайдер (для истории и отладки, вход по нему не ищется). Уникальные индексы
// не дают привязать один внешний аккаунт к двум профилям и два аккаунта одного
// провайдера к одному профилю. При удалении пользователя identities уходят каскадом
export const authIdentities = sqliteTable(
  'auth_identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerUserId: text('provider_user_id').notNull(),
    email: text('email'),
    createdAt: text('created_at').notNull(),
    lastLoginAt: text('last_login_at').notNull()
  },
  (table) => [
    uniqueIndex('auth_identities_provider_user_unique').on(table.provider, table.providerUserId),
    uniqueIndex('auth_identities_user_provider_unique').on(table.userId, table.provider),
    index('auth_identities_user_id_idx').on(table.userId),
    check('auth_identities_provider_check', sql`${table.provider} IN ('vk', 'yandex')`)
  ]
)

export type AuthIdentity = typeof authIdentities.$inferSelect

export type User = typeof users.$inferSelect
export type Session = typeof sessions.$inferSelect
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect
export type Track = typeof tracks.$inferSelect
export type TrackParticipant = typeof trackParticipants.$inferSelect

// Группа фото: снимки одного места, которым пока не нашлось трека. Как только
// рядом появляется трек, фото уходят к нему, а группа расформировывается.
// name — то, что видит пользователь («Фото от 14 августа 2026»), поэтому его
// можно переименовать; bbox — JSON [[minLon, minLat], [maxLon, maxLat]]
export const photoGroups = sqliteTable(
  'photo_groups',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    centerLat: real('center_lat'),
    centerLng: real('center_lng'),
    bbox: text('bbox'),
    startedAt: text('started_at'),
    endedAt: text('ended_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [index('photo_groups_user_id_idx').on(table.userId)]
)

// Фото: сами файлы лежат в S3 (приватный бакет), в базе — только ключи объектов.
// Оригинал не сохраняется: photoKey — версия до 1600 px по длинной стороне,
// thumbKey — превью 400 px по ширине.
// Фото принадлежит либо треку (trackId), либо группе (groupId), либо ждёт
// привязки (оба поля пусты). При привязке к треку groupId обнуляется
export const photos = sqliteTable(
  'photos',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    photoKey: text('photo_key').notNull(),
    thumbKey: text('thumb_key').notNull(),
    lat: real('lat'),
    lng: real('lng'),
    // Время съёмки из EXIF (ISO, UTC); у снимков без EXIF его нет
    takenAt: text('taken_at'),
    trackId: text('track_id').references(() => tracks.id, { onDelete: 'set null' }),
    groupId: text('group_id').references(() => photoGroups.id, { onDelete: 'set null' }),
    // Откуда взялась позиция: exif — из файла, time — по времени и точкам трека,
    // manual — пользователь поставил маркер сам, none — координат нет
    positionSource: text('position_source').notNull().default('none'),
    caption: text('caption'),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    index('photos_user_id_idx').on(table.userId),
    index('photos_track_id_idx').on(table.trackId),
    index('photos_group_id_idx').on(table.groupId),
    // Грубый фильтр «фото рядом» при поиске соседей для группы
    index('photos_user_pos_idx').on(table.userId, table.lat, table.lng)
  ]
)

export type Photo = typeof photos.$inferSelect
export type PhotoGroup = typeof photoGroups.$inferSelect

// Клиент туроператора: одна запись = один сайт, куда встраивают треки.
// apiKey — публичный ключ (он лежит в коде вставки на чужой странице, поэтому
// секретом не является): по нему находим клиента, а доступ ограничиваем списком
// доменов. allowedDomains — JSON-массив вида ["example.ru", "*.tours.ru"];
// settings — JSON с оформлением виджета (язык, тема, высота, фото, рельеф, облёт,
// текст и стиль кнопки) — см. shared/utils/embedOptions.js
export const widgets = sqliteTable(
  'widgets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    apiKey: text('api_key').notNull(),
    allowedDomains: text('allowed_domains').notNull().default('[]'),
    // Трек, под который собран код вставки. Виджет создаётся под конкретный трек,
    // но их может быть несколько на аккаунт — по одному на каждый трек.
    // Внешнего ключа нет: удаление трека не должно ломать виджет — кабинет
    // просто попросит выбрать трек заново (trackStorage.remove сбрасывает ссылку)
    trackId: text('track_id'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    settings: text('settings').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    uniqueIndex('widgets_api_key_unique').on(table.apiKey),
    index('widgets_user_id_idx').on(table.userId)
  ]
)

// Показы виджета по дням — из них выставляются счета. date — 'YYYY-MM-DD' в UTC,
// count — сколько раз открывали виджет: одну строку за день дополняет
// registerWidgetView, показ отмечает страница виджета, когда загрузилась карта
// (server/api/embed/view.post.js). track_id без внешнего ключа: история
// показов должна пережить удаление трека
export const widgetViews = sqliteTable(
  'widget_views',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => widgets.id, { onDelete: 'cascade' }),
    trackId: text('track_id').notNull(),
    date: text('date').notNull(),
    count: integer('count').notNull().default(0)
  },
  (table) => [
    uniqueIndex('widget_views_client_track_date_unique').on(table.clientId, table.trackId, table.date),
    index('widget_views_date_idx').on(table.date)
  ]
)

export type Widget = typeof widgets.$inferSelect
export type WidgetView = typeof widgetViews.$inferSelect

// Ранняя запись с лендинга Трекаем: одна строка — один адрес почты.
// Email хранится в нижнем регистре (его нормализует server/api/waitlist.post.ts),
// createdAt — ISO UTC, как и у остальных таблиц. Уникальный индекс не даёт
// записать один адрес дважды: повторная отправка формы просто ничего не меняет
export const waitlist = sqliteTable(
  'waitlist',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    createdAt: text('created_at').notNull()
  },
  (table) => [uniqueIndex('waitlist_email_unique').on(table.email)]
)

export type WaitlistEntry = typeof waitlist.$inferSelect

// Комментарии к треку, фото и точкам трека. У цели три вида:
// track — комментарий к самому треку (photo_id, lat, lon и distance_m пустые),
// photo — комментарий висит на фото (photo_id заполнен), point — на точке трека
// (заполнены lat, lon и distance_m — расстояние от начала трека в метрах).
// Ответы только одним уровнем: parent_id ссылается на корневой комментарий.
// Удаление мягкое (deleted_at): у корня с ответами вместо текста показывается
// «Комментарий удалён», а сами ответы остаются. Автор при удалении аккаунта
// обнуляется (set null), комментарий остаётся с подписью «Удалённый пользователь».
export const comments = sqliteTable(
  'comments',
  {
    id: text('id').primaryKey(),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    targetType: text('target_type').notNull(),
    photoId: text('photo_id').references(() => photos.id, { onDelete: 'cascade' }),
    lat: real('lat'),
    lon: real('lon'),
    distanceM: real('distance_m'),
    parentId: text('parent_id').references((): AnySQLiteColumn => comments.id, {
      onDelete: 'cascade'
    }),
    text: text('text').notNull(),
    createdAt: text('created_at').notNull(),
    editedAt: text('edited_at'),
    deletedAt: text('deleted_at')
  },
  (table) => [
    index('comments_track_id_idx').on(table.trackId),
    index('comments_photo_id_idx').on(table.photoId),
    index('comments_parent_id_idx').on(table.parentId),
    check(
      'comments_photo_target_check',
      sql`${table.targetType} <> 'photo' OR ${table.photoId} IS NOT NULL`
    ),
    check(
      'comments_point_target_check',
      sql`${table.targetType} <> 'point' OR (${table.lat} IS NOT NULL AND ${table.lon} IS NOT NULL AND ${table.distanceM} IS NOT NULL)`
    )
  ]
)

export type Comment = typeof comments.$inferSelect

// Закреплённый комментарий: владелец трека закрепляет один корневой комментарий
// на цель (трек, фото или точку). Цель — строка target_key: `track`,
// `photo:<id>` или `point:<lat>,<lon>`; уникальный индекс не даёт закрепить
// два на одну цель
export const commentPins = sqliteTable(
  'comment_pins',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    targetKey: text('target_key').notNull(),
    commentId: text('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    uniqueIndex('comment_pins_track_target_unique').on(table.trackId, table.targetKey),
    index('comment_pins_comment_id_idx').on(table.commentId)
  ]
)

export type CommentPin = typeof commentPins.$inferSelect

// Жалобы на комментарии: одна жалоба от пользователя на комментарий. Текст
// жалобы необязателен; повторная отправка тем же человеком не плодит строки
export const commentReports = sqliteTable(
  'comment_reports',
  {
    id: text('id').primaryKey(),
    commentId: text('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    reporterId: text('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    createdAt: text('created_at').notNull()
  },
  (table) => [
    uniqueIndex('comment_reports_comment_reporter_unique').on(table.commentId, table.reporterId),
    index('comment_reports_comment_id_idx').on(table.commentId)
  ]
)

export type CommentReport = typeof commentReports.$inferSelect

// Уведомления: пока только запись в базе и счётчик в шапке, без писем и push.
// type — comment (новый комментарий к треку) или reply (ответ на комментарий).
// Читаются пометкой read_at; при удалении трека/комментария уходят каскадом
export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    trackId: text('track_id').references(() => tracks.id, { onDelete: 'cascade' }),
    commentId: text('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    readAt: text('read_at')
  },
  (table) => [
    index('notifications_user_id_idx').on(table.userId),
    index('notifications_user_unread_idx').on(table.userId, table.readAt)
  ]
)

export type Notification = typeof notifications.$inferSelect

// Заблокированные для комментариев пользователи: запись создаёт админ, а
// комментарии такому человеку сервер не даёт отправлять. Отдельная таблица —
// существующую users не меняем
export const userBlocks = sqliteTable(
  'user_blocks',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedBy: text('blocked_by').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    createdAt: text('created_at').notNull()
  },
  (table) => [index('user_blocks_blocked_by_idx').on(table.blockedBy)]
)

export type UserBlock = typeof userBlocks.$inferSelect

// Дружба: одна строка на пару пользователей. Пара нормализована (user_low_id <
// user_high_id), поэтому уникальный индекс не даёт двум встречным заявкам
// разойтись в две записи. requester_id — кто отправил заявку, addressee_id — кому.
// status — pending | accepted | declined (значения в shared/utils/friends.js).
// Отклонённую заявку не удаляем: по responded_at считается пауза на повторную
export const friendships = sqliteTable(
  'friendships',
  {
    id: text('id').primaryKey(),
    userLowId: text('user_low_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userHighId: text('user_high_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requesterId: text('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addresseeId: text('addressee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    createdAt: text('created_at').notNull(),
    respondedAt: text('responded_at')
  },
  (table) => [
    uniqueIndex('friendships_pair_unique').on(table.userLowId, table.userHighId),
    index('friendships_addressee_status_idx').on(table.addresseeId, table.status),
    index('friendships_requester_status_idx').on(table.requesterId, table.status),
    check(
      'friendships_status_check',
      sql`${table.status} IN ('pending', 'accepted', 'declined')`
    ),
    check('friendships_pair_check', sql`${table.userLowId} < ${table.userHighId}`),
    check('friendships_self_check', sql`${table.requesterId} <> ${table.addresseeId}`)
  ]
)

export type Friendship = typeof friendships.$inferSelect

// Полученные ступени значков. Уникальность (user_id, badge_code, tier_code) не
// даёт начислить одну и ту же ступень дважды; track_id — трек, на котором
// ступень впервые получена (при удалении трека становится null)
export const userBadges = sqliteTable(
  'user_badges',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    badgeCode: text('badge_code').notNull(),
    tierCode: text('tier_code').notNull(),
    trackId: text('track_id').references(() => tracks.id, { onDelete: 'set null' }),
    earnedAt: text('earned_at').notNull()
  },
  (table) => [
    uniqueIndex('user_badges_user_badge_tier_unique').on(
      table.userId,
      table.badgeCode,
      table.tierCode
    ),
    index('user_badges_user_id_idx').on(table.userId),
    index('user_badges_track_id_idx').on(table.trackId),
    check(
      'user_badges_tier_check',
      sql`${table.tierCode} IN ('bronze', 'silver', 'gold', 'platinum', 'diamond')`
    )
  ]
)

export type UserBadge = typeof userBadges.$inferSelect

// Текущее значение метрики каждого значка: прогресс до следующей ступени и
// подпись в профиле. Обновляется при каждом пересчёте значков пользователя
export const userBadgeProgress = sqliteTable(
  'user_badge_progress',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    badgeCode: text('badge_code').notNull(),
    value: real('value').notNull().default(0),
    updatedAt: text('updated_at').notNull()
  },
  (table) => [
    uniqueIndex('user_badge_progress_user_badge_unique').on(table.userId, table.badgeCode),
    index('user_badge_progress_user_id_idx').on(table.userId)
  ]
)

export type UserBadgeProgress = typeof userBadgeProgress.$inferSelect

// Когда пользователь последний раз видел новые значки (для тостов). Одна
// строка на пользователя: всё, что начислено позже seen_at, считается новым
export const userBadgeSeen = sqliteTable('user_badge_seen', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  seenAt: text('seen_at').notNull()
})

// Вершины рядом с треком: именованные вершины OpenStreetMap выше 750 м, к
// которым трек подходит близко (shared/utils/summits.js). Список готовит сервер
// при загрузке трека и правке его точек, страница трека берёт готовые строки.
// distanceM — ближайшее расстояние от вершины до линии трека, метры
export const trackSummits = sqliteTable(
  'track_summits',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    elevationM: integer('elevation_m').notNull(),
    distanceM: integer('distance_m').notNull(),
    lat: real('lat').notNull(),
    lon: real('lon').notNull()
  },
  (table) => [index('track_summits_track_id_idx').on(table.trackId)]
)

export type TrackSummit = typeof trackSummits.$inferSelect
