import { createHash, randomBytes } from 'node:crypto'

// PKCE и state для OAuth 2: значения создаются криптостойким генератором на
// каждую попытку входа. code_verifier — 43 символа base64url (допустимо 43–128),
// state — 43 символа из разрешённых VK ID a-z A-Z 0-9 _ - (нужно не короче 32).
export const OAUTH_STATE_MIN_LENGTH = 32
const OAUTH_STATE_RE = /^[A-Za-z0-9_-]{32,}$/

export function generateOAuthState() {
  return randomBytes(32).toString('base64url')
}

export function generateCodeVerifier() {
  return randomBytes(32).toString('base64url')
}

export function codeChallengeFor(verifier) {
  return createHash('sha256').update(verifier).digest('base64url')
}

export function createPkcePair() {
  const verifier = generateCodeVerifier()

  return { verifier, challenge: codeChallengeFor(verifier) }
}

export function isOAuthStateFormat(value) {
  return typeof value === 'string' && OAUTH_STATE_RE.test(value)
}

