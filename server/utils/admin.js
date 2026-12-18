// Админский кабинет: пользователи с тарифами, все виджеты и показы по клиентам.
// Логика собрана здесь, чтобы эндпоинты /api/admin/* остались тонкими,
// а правила (что считается платным планом, кто админ) не разъезжались.
import { count, desc, eq } from 'drizzle-orm'
import { readDomainList } from '#shared/utils/widgetDomains'
import { isAdminUser } from './admins'
import { db, listUsersWithTrackCounts, users, widgets } from './db'
import {
  PLAN_FREE,
  PLAN_PAID,
  listAllWidgetViews,
  parseWidgetSettings,
  planInfo,
  widgetViewTotals
} from './widgets'
import { purgeFriendships } from './friends'
import { isUserBlocked, setUserBlocked } from './userBlocks'

export const ADMIN_PLANS = [PLAN_FREE, PLAN_PAID]

// Пользователи для таблицы админки: тариф, срок, права, число треков и виджетов
export function listAdminUsers() {
  const rows = listUsersWithTrackCounts()
  const widgetRows = db
    .select({ userId: widgets.userId, value: count() })
    .from(widgets)
    .groupBy(widgets.userId)
    .all()
  const widgetCounts = new Map(widgetRows.map((row) => [row.userId, Number(row.value) || 0]))

  return rows.map(({ user, tracksCount }) => {
    const plan = planInfo(user)

    return {
      id: user.id,
      username: user.login,
      email: user.email ?? null,
      createdAt: user.createdAt,
      plan: plan.plan,
      planUntil: plan.planUntil,
      paid: plan.paid,
      isAdmin: isAdminUser(user),
      blocked: isUserBlocked(user.id),
      tracksCount: Number(tracksCount) || 0,
      widgetsCount: widgetCounts.get(user.id) ?? 0
    }
  })
}

// Срок действия плана из формы: пусто — бессрочно, дата — ISO-строка в UTC.
// Мусор не принимаем: иначе план окажется «истёкшим» из-за опечатки
export function readPlanUntil(value) {
  if (value === null || value === undefined) return { ok: true, planUntil: null }

  const text = String(value).trim()

  if (!text) return { ok: true, planUntil: null }

  const time = Date.parse(text)

  if (!Number.isFinite(time)) return { ok: false, planUntil: null }

  return { ok: true, planUntil: new Date(time).toISOString() }
}

// Правка доступа: тариф, срок, флажок админа и блокировка комментариев.
// Блокировка лежит в отдельной таблице user_blocks — существующую users не
// меняем, а в ответ и список добавляется флаг blocked
export function updateUserAccess(id, input, adminId = null) {
  const user = db.select().from(users).where(eq(users.id, String(id ?? ''))).get()

  if (!user) return { status: 'not-found' }

  const patch = {}
  const hasBlocked = input?.blocked !== undefined

  if (input?.plan !== undefined) {
    if (!ADMIN_PLANS.includes(input.plan)) return { status: 'bad-plan' }

    patch.plan = input.plan
  }

  if (input?.planUntil !== undefined) {
    const { ok, planUntil } = readPlanUntil(input.planUntil)

    if (!ok) return { status: 'bad-date' }

    patch.planUntil = planUntil
  }

  if (input?.isAdmin !== undefined) patch.isAdmin = Boolean(input.isAdmin)

  if (!Object.keys(patch).length && !hasBlocked) return { status: 'empty' }

  if (Object.keys(patch).length) {
    db.update(users).set(patch).where(eq(users.id, user.id)).run()
  }

  if (hasBlocked) {
    setUserBlocked(user.id, Boolean(input.blocked), adminId)
    if (input.blocked) purgeFriendships(user.id)
  }

  const updated = { ...user, ...patch }
  const blocked = hasBlocked ? Boolean(input.blocked) : isUserBlocked(user.id)

  return {
    status: 'ok',
    user: { ...updated, isAdmin: isAdminUser(updated), blocked }
  }
}

// Все виджеты: кто клиент, какие домены, сколько показов всего
export function listAdminWidgets() {
  const rows = db
    .select({ widget: widgets, ownerLogin: users.login, ownerId: users.id })
    .from(widgets)
    .innerJoin(users, eq(users.id, widgets.userId))
    .orderBy(desc(widgets.createdAt))
    .all()
  const views = widgetViewTotals(rows.map((row) => row.widget.id))

  return rows.map(({ widget, ownerLogin, ownerId }) => ({
    id: widget.id,
    name: widget.name,
    ownerId,
    ownerLogin,
    apiKey: widget.apiKey,
    allowedDomains: readDomainList(widget.allowedDomains),
    active: widget.active,
    settings: parseWidgetSettings(widget.settings),
    createdAt: widget.createdAt,
    updatedAt: widget.updatedAt,
    views: views.get(widget.id) ?? 0
  }))
}

// Показы за период по клиентам и дням: строка отчёта для счёта
export function adminViewStats({ from, to, widgetId }) {
  const rows = listAllWidgetViews({ from, to, widgetId })
  const widgetRows = db
    .select({ id: widgets.id, name: widgets.name, userId: widgets.userId })
    .from(widgets)
    .all()
  const widgetNames = new Map(widgetRows.map((row) => [row.id, row]))
  const loginRows = db.select({ id: users.id, login: users.login }).from(users).all()
  const logins = new Map(loginRows.map((row) => [row.id, row.login]))

  const clients = new Map()

  for (const row of rows) {
    const widget = widgetNames.get(row.clientId)
    const key = row.clientId

    if (!clients.has(key)) {
      clients.set(key, {
        clientId: row.clientId,
        clientName: widget?.name ?? 'Удалённый виджет',
        ownerLogin: widget ? logins.get(widget.userId) ?? '' : '',
        days: new Map(),
        total: 0
      })
    }

    const client = clients.get(key)

    client.total += row.count
    client.days.set(row.date, (client.days.get(row.date) ?? 0) + row.count)
  }

  const result = [...clients.values()].map((client) => ({
    clientId: client.clientId,
    clientName: client.clientName,
    ownerLogin: client.ownerLogin,
    total: client.total,
    // Свежие дни сверху: отчёт читают с конца периода
    days: [...client.days.entries()]
      .map(([date, value]) => ({ date, count: value }))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
  }))

  return {
    from,
    to,
    total: result.reduce((sum, client) => sum + client.total, 0),
    clients: result.sort((a, b) => b.total - a.total)
  }
}
