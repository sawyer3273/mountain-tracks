// Клиенты туроператоров и показы их виджетов. Всё, что связано с планами,
// ключами и счётчиками, живёт здесь: эндпоинты кабинета, /api/embed/* и /api/admin/*
// работают через эти функции, поэтому правила доступа записаны в одном месте.
import { randomBytes, randomUUID } from 'node:crypto'
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { normalizeEmbedOptions, parseEmbedFlag } from '#shared/utils/embedOptions'
import { isTrackEmbeddable } from '#shared/utils/trackVisibility'
import { domainListProblem, parseDomainList, readDomainList, serializeDomainList } from '#shared/utils/widgetDomains'
import { db, tracks, users, widgetViews, widgets, type UserRecord, type Widget } from './db'

export const PLAN_FREE = 'free'
export const PLAN_PAID = 'paid'

// Один клиент — один сайт: больше пяти встраиваний одному аккаунту не нужно,
// а количество ключей в базе остаётся под контролем
export const MAX_WIDGETS_PER_USER = 5
export const WIDGET_NAME_MAX = 60
export const WIDGET_NAME_FALLBACK = 'Виджет'

// Сколько дней показов отдаём в кабинет и админку одним запросом
export const WIDGET_VIEWS_RANGE_DAYS = 90

// Настройки виджета — те же поля, что в shared/utils/embedOptions.js,
// плюс всё нужное для отрисовки: язык, тема, высота, фото, рельеф, облёт,
// подпись кнопки и её цвет
export type WidgetSettings = ReturnType<typeof normalizeEmbedOptions>

export type PlanInfo = {
  plan: typeof PLAN_FREE | typeof PLAN_PAID
  planUntil: string | null
  paid: boolean
  isAdmin: boolean
}

// Платный ли план у пользователя. planUntil в прошлом — план истёк сам,
// без вмешательства админа: иначе доступ к виджетам остался бы навсегда
export function planInfo(user: UserRecord | null | undefined): PlanInfo {
  const plan = user?.plan === PLAN_PAID ? PLAN_PAID : PLAN_FREE
  const planUntil = user?.planUntil ?? null
  const until = planUntil ? Date.parse(planUntil) : Number.NaN
  const paid = plan === PLAN_PAID && (!planUntil || (Number.isFinite(until) && until > Date.now()))

  return { plan, planUntil, paid, isAdmin: Boolean(user?.isAdmin) }
}

// Виджеты доступны только на платном плане
export function canCreateWidgets(user: UserRecord | null | undefined): boolean {
  return planInfo(user).paid
}

// Настройки из JSON-колонки widgets.settings: битое значение — настройки по умолчанию
export function parseWidgetSettings(value: unknown): WidgetSettings {
  if (value && typeof value === 'object') return normalizeEmbedOptions(value as Record<string, unknown>)

  const text = String(value ?? '').trim()

  if (!text) return normalizeEmbedOptions()

  try {
    return normalizeEmbedOptions(JSON.parse(text))
  } catch {
    return normalizeEmbedOptions()
  }
}

export function serializeWidgetSettings(value: unknown): string {
  return JSON.stringify(normalizeEmbedOptions(value))
}

export function generateWidgetKey(): string {
  // 16 байт — 32 символа hex: такой ключ не подбирается перебором,
  // но остаётся читаемым в коде вставки
  return randomBytes(16).toString('hex')
}

export type PublicWidget = {
  id: string
  name: string
  apiKey: string
  allowedDomains: string[]
  // Трек, под который собран код вставки: null — трек ещё не выбран или удалён
  trackId: string | null
  active: boolean
  settings: WidgetSettings
  createdAt: string
  updatedAt: string
  views: number
}

export function toPublicWidget(row: Widget, views = 0): PublicWidget {
  return {
    id: row.id,
    name: row.name,
    apiKey: row.apiKey,
    allowedDomains: readDomainList(row.allowedDomains),
    trackId: row.trackId ?? null,
    active: row.active,
    settings: parseWidgetSettings(row.settings),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    views
  }
}


// Показы по каждому виджету пользователя: одним запросом, чтобы кабинет
// не делал по запросу на строку списка
export function widgetViewTotals(widgetIds: string[]): Map<string, number> {
  const result = new Map<string, number>()

  if (!widgetIds.length) return result

  const rows = db
    .select({ clientId: widgetViews.clientId, views: sql<number>`sum(${widgetViews.count})` })
    .from(widgetViews)
    .where(inArray(widgetViews.clientId, widgetIds))
    .groupBy(widgetViews.clientId)
    .all()

  for (const row of rows) result.set(row.clientId, Number(row.views) || 0)

  return result
}

export function listUserWidgets(userId: string): PublicWidget[] {
  const rows = db
    .select()
    .from(widgets)
    .where(eq(widgets.userId, String(userId ?? '')))
    .orderBy(desc(widgets.createdAt))
    .all()

  const views = widgetViewTotals(rows.map((row) => row.id))

  return rows.map((row) => toPublicWidget(row, views.get(row.id) ?? 0))
}

// Виджет пользователя по id: чужой не отдаём, даже зная id
export function findUserWidget(userId: string, id: string): Widget | null {
  return db
    .select()
    .from(widgets)
    .where(and(eq(widgets.id, String(id ?? '')), eq(widgets.userId, String(userId ?? ''))))
    .get() ?? null
}

// Виджет по ключу без проверки активности: нужен middleware, которая ставит
// CSP frame-ancestors ещё до того, как станет ясно, активен виджет или нет
export function findWidgetByKey(apiKey: string): Widget | null {
  return db
    .select()
    .from(widgets)
    .where(eq(widgets.apiKey, String(apiKey ?? '')))
    .get() ?? null
}

// Активный виджет вместе с владельцем — первая проверка /api/embed/*
export function findActiveWidgetByKey(apiKey: string): { widget: Widget; owner: UserRecord } | null {
  const row = db
    .select({ widget: widgets, owner: users })
    .from(widgets)
    .innerJoin(users, eq(users.id, widgets.userId))
    .where(and(eq(widgets.apiKey, String(apiKey ?? '')), eq(widgets.active, true)))
    .get()

  return row ?? null
}

export type WidgetValues = {
  name: string
  allowedDomains: string[]
  // Трек, под который собирается код вставки: null — виджет без трека
  trackId: string | null
  settings: WidgetSettings
  active: boolean
}

export type WidgetValuesResult = { problem: string; values: WidgetValues }

// Трек виджета: пустая строка или отсутствие поля — «без трека», а выбранный
// трек должен принадлежать этому же пользователю и быть открытым для встраивания.
// Иначе код вставки собрался бы под чужой трек или под закрытый.
function readWidgetTrackId(value: unknown, current: Widget | null, userId: string) {
  if (value === undefined) return { problem: '', trackId: current?.trackId ?? null }

  const trackId = String(value ?? '').trim()

  if (!trackId) return { problem: '', trackId: null }

  const track = db
    .select({ userId: tracks.userId, visibility: tracks.visibility })
    .from(tracks)
    .where(eq(tracks.id, trackId))
    .get()

  if (!track || track.userId !== userId) return { problem: 'Трек не найден', trackId: null }

  if (!isTrackEmbeddable(track.visibility)) {
    return { problem: 'Этот трек закрыт для встраивания — включите «Можно встраивать» на вкладке «Видимость треков»', trackId: null }
  }

  return { problem: '', trackId }
}

// Разбор формы виджета: одни и те же правила для создания и правки.
// current — сохранённый виджет, чтобы частичное обновление не сбрасывало
// остальные поля; userId нужен, чтобы нельзя было привязать чужой трек
export function readWidgetValues(input: unknown, current: Widget | null = null, userId = ''): WidgetValuesResult {
  const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>

  // Название нужно только для списка виджетов в кабинете
  const name = String(source.name ?? current?.name ?? '').trim().slice(0, WIDGET_NAME_MAX)
  const domains = source.domains === undefined
    ? readDomainList(current?.allowedDomains ?? [])
    : parseDomainList(source.domains)
  const baseSettings = current ? parseWidgetSettings(current.settings) : {}
  const settingsInput = source.settings && typeof source.settings === 'object'
    ? { ...baseSettings, ...(source.settings as Record<string, unknown>) }
    : baseSettings

  const track = source.trackId === undefined && current
    ? { problem: '', trackId: current.trackId ?? null }
    : readWidgetTrackId(source.trackId, current, userId)

  const values: WidgetValues = {
    name: name || WIDGET_NAME_FALLBACK,
    allowedDomains: domains,
    trackId: track.trackId,
    settings: normalizeEmbedOptions(settingsInput),
    active: source.active === undefined ? Boolean(current?.active ?? true) : parseEmbedFlag(source.active, true)
  }

  return { problem: track.problem || domainListProblem(domains), values }
}

export function createUserWidget(userId: string, values: WidgetValues): Widget {
  const now = new Date().toISOString()
  const widget: Widget = {
    id: randomUUID(),
    userId,
    name: values.name,
    apiKey: generateWidgetKey(),
    allowedDomains: serializeDomainList(values.allowedDomains),
    trackId: values.trackId,
    active: values.active,
    settings: serializeWidgetSettings(values.settings),
    createdAt: now,
    updatedAt: now
  }

  db.insert(widgets).values(widget).run()

  return widget
}

export function updateUserWidget(userId: string, id: string, values: WidgetValues): Widget | null {
  const current = findUserWidget(userId, id)

  if (!current) return null

  const updatedAt = new Date().toISOString()

  db.update(widgets)
    .set({
      name: values.name,
      allowedDomains: serializeDomainList(values.allowedDomains),
      trackId: values.trackId,
      active: values.active,
      settings: serializeWidgetSettings(values.settings),
      updatedAt
    })
    .where(and(eq(widgets.id, current.id), eq(widgets.userId, userId)))
    .run()

  return {
    ...current,
    name: values.name,
    allowedDomains: serializeDomainList(values.allowedDomains),
    trackId: values.trackId,
    active: values.active,
    settings: serializeWidgetSettings(values.settings),
    updatedAt
  }
}

export function deleteUserWidget(userId: string, id: string): boolean {
  const current = findUserWidget(userId, id)

  if (!current) return false

  db.delete(widgets).where(and(eq(widgets.id, current.id), eq(widgets.userId, userId))).run()

  return true
}

// Удаление трека отвязывает от него виджеты: код вставки с этим треком всё равно
// перестанет работать, но сам виджет, его ключ и домены остаются — в кабинете
// достаточно выбрать другой трек. Функция нужна trackStorage.remove
export function detachWidgetTrack(trackId: string) {
  const id = String(trackId ?? '')

  if (!id) return

  db.update(widgets).set({ trackId: null }).where(eq(widgets.trackId, id)).run()
}

// Новый ключ вместо старого: код вставки на старом сайте перестаёт работать,
// пока его не обновят — это и нужно, если ключ утёк
export function rotateUserWidgetKey(userId: string, id: string): Widget | null {
  const current = findUserWidget(userId, id)

  if (!current) return null

  const apiKey = generateWidgetKey()
  const updatedAt = new Date().toISOString()

  db.update(widgets)
    .set({ apiKey, updatedAt })
    .where(and(eq(widgets.id, current.id), eq(widgets.userId, userId)))
    .run()

  return { ...current, apiKey, updatedAt }
}

// День показа в UTC: счётчики и счета не должны зависеть от часового пояса сервера
export function widgetViewDate(date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

// Один показ: строка на «виджет + трек + день», в ней счётчик.
// Повторы в пределах получаса отсекает вызывающий код (widgetAccess.ts)
export function registerWidgetView(widgetId: string, trackId: string, date = widgetViewDate()) {
  db.insert(widgetViews)
    .values({ id: randomUUID(), clientId: widgetId, trackId, date, count: 1 })
    .onConflictDoUpdate({
      target: [widgetViews.clientId, widgetViews.trackId, widgetViews.date],
      set: { count: sql`${widgetViews.count} + 1` }
    })
    .run()
}

export type WidgetViewDay = { date: string; count: number }
export type WidgetViewRow = { clientId: string; trackId: string; date: string; count: number }

function viewConditions({ widgetIds, from, to }: { widgetIds?: string[]; from?: string; to?: string }) {
  const conditions = []

  if (widgetIds) conditions.push(inArray(widgetViews.clientId, widgetIds))
  if (from) conditions.push(gte(widgetViews.date, from))
  if (to) conditions.push(lte(widgetViews.date, to))

  return conditions.length ? and(...conditions) : undefined
}

// Показы одного виджета по дням: график и сумма в кабинете
export function listWidgetViewDays(
  widgetId: string,
  { from, to }: { from?: string; to?: string } = {}
): WidgetViewDay[] {
  const rows = db
    .select({ date: widgetViews.date, count: sql<number>`sum(${widgetViews.count})` })
    .from(widgetViews)
    .where(viewConditions({ widgetIds: [widgetId], from, to }))
    .groupBy(widgetViews.date)
    .orderBy(widgetViews.date)
    .all()

  return rows.map((row) => ({ date: row.date, count: Number(row.count) || 0 }))
}

// Строки показов пользователя (все его виджеты) за период — для отчёта в кабинете
export function listUserWidgetViews(
  userId: string,
  { from, to, widgetId }: { from?: string; to?: string; widgetId?: string } = {}
): WidgetViewRow[] {
  const own = db.select({ id: widgets.id }).from(widgets).where(eq(widgets.userId, String(userId ?? ''))).all()
  const ids = widgetId ? own.filter((row) => row.id === widgetId).map((row) => row.id) : own.map((row) => row.id)

  if (!ids.length) return []

  return db
    .select({
      clientId: widgetViews.clientId,
      trackId: widgetViews.trackId,
      date: widgetViews.date,
      count: widgetViews.count
    })
    .from(widgetViews)
    .where(viewConditions({ widgetIds: ids, from, to }))
    .orderBy(desc(widgetViews.date))
    .all()
}

// Те же строки, но по всем клиентам — для админки
export function listAllWidgetViews(
  { from, to, widgetId }: { from?: string; to?: string; widgetId?: string } = {}
): WidgetViewRow[] {
  return db
    .select({
      clientId: widgetViews.clientId,
      trackId: widgetViews.trackId,
      date: widgetViews.date,
      count: widgetViews.count
    })
    .from(widgetViews)
    .where(viewConditions({ widgetIds: widgetId ? [widgetId] : undefined, from, to }))
    .orderBy(desc(widgetViews.date))
    .all()
}

// Начало периода по умолчанию: N дней назад в UTC
export function viewRangeStart(days = WIDGET_VIEWS_RANGE_DAYS, now = new Date()): string {
  return widgetViewDate(new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000))
}

// Период из адреса: 'YYYY-MM-DD' или значение по умолчанию.
// Кривую дату не разбираем — молча берём границы периода
export function readViewRange(query: { from?: unknown; to?: unknown } = {}) {
  const day = /^\d{4}-\d{2}-\d{2}$/
  const from = String(query.from ?? '').trim()
  const to = String(query.to ?? '').trim()

  return {
    from: day.test(from) ? from : viewRangeStart(),
    to: day.test(to) ? to : widgetViewDate()
  }
}

