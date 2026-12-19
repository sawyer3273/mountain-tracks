import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { parseTrackListFilters } from '#shared/utils/trackDifficulty'
import { normalizeTrackVisibility, TRACK_PUBLIC } from '#shared/utils/trackVisibility'
import { findUserById } from '../../../../utils/db'
import { listProfileTracks, parseYearFilter } from '../../../../utils/profileData'
import { resolveProfileContext } from '../../../../utils/profileRequest'
import { toPublicUser } from '../../../../utils/session'
import { list as listTracks, withTrackOwner } from '../../../../utils/trackStorage'

// Треки пользователя. Два режима:
// 1) Публичный профиль (/api/users/:username/tracks?profile=1&year=&sort=&cursor=) —
//    только свои public и подтверждённые public-участия, с пагинацией и карточками.
// 2) Старый контракт карты (/api/users/:id/tracks) — плоский список метаданных,
//    но приватные треки и pending-участие чужим также не отдаём.
// Оба режима понимают added фильтры сложности и диапазонов: difficulty,
// distanceMin/Max, ascentMin/Max; sort=difficulty_asc|difficulty_desc
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'id')
  const query = getQuery(event)
  const context = await resolveProfileContext(event, slug, { legacy: true })
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const { target, access } = context
  const isOwner = Boolean(access?.isOwner)
  const isId = Boolean(findUserById(slug))
  const filters = parseTrackListFilters(query)
  // Старый sort=length остаётся признаком режима профиля; difficulty-сортировка
  // на карте не должна неожиданно переключать плоский список в профильный
  const profileMode =
    Boolean(query.profile) ||
    Boolean(query.year) ||
    query.sort === 'length' ||
    Boolean(query.cursor) ||
    !isId

  if (profileMode) {
    const result = listProfileTracks(target, {
      year: parseYearFilter(query.year),
      sort: filters.sort !== 'date' ? filters.sort : query.sort === 'length' ? 'length' : 'date',
      cursor: query.cursor,
      includeHidden: Boolean(isOwner),
      filters
    })

    return { ...result, isOwner: Boolean(isOwner) }
  }

  const all = await listTracks(target.id, filters)
  const tracks = isOwner
    ? all
    : all.filter(
        (track) =>
          normalizeTrackVisibility(track.visibility) === TRACK_PUBLIC &&
          track.participationStatus !== 'pending'
      )

  return { user: toPublicUser(target), tracks: withTrackOwner(tracks, target) }
})
