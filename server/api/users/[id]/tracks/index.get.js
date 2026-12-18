import { defineEventHandler, getQuery, getRouterParam } from 'h3'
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
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'id')
  const query = getQuery(event)
  const context = await resolveProfileContext(event, slug, { legacy: true })
  if (context.error) return context.error
  if (context.redirectTo) return { ok: false, redirectTo: context.redirectTo }

  const { target, access } = context
  const isOwner = Boolean(access?.isOwner)
  const isId = Boolean(findUserById(slug))
  const profileMode =
    Boolean(query.profile) ||
    Boolean(query.year) ||
    Boolean(query.sort) ||
    Boolean(query.cursor) ||
    !isId

  if (profileMode) {
    const result = listProfileTracks(target, {
      year: parseYearFilter(query.year),
      sort: query.sort === 'length' ? 'length' : 'date',
      cursor: query.cursor,
      includeHidden: Boolean(isOwner)
    })

    return { ...result, isOwner: Boolean(isOwner) }
  }

  const all = await listTracks(target.id)
  const tracks = isOwner
    ? all
    : all.filter(
        (track) =>
          normalizeTrackVisibility(track.visibility) === TRACK_PUBLIC &&
          track.participationStatus !== 'pending'
      )

  return { user: toPublicUser(target), tracks: withTrackOwner(tracks, target) }
})
