export interface RequestGame {
  ticket?: string
  game: string
  player: string
  month: string
}

// Compare the game type as well as the numeric ID. Daily and live are separate namespaces.
export function gameKey(href: string | undefined) {
  if (!href) return ''
  try {
    const url = new URL(href)
    if (!['https://www.chess.com', 'https://chess.com'].includes(url.origin)) return ''
    const match = url.pathname.match(
      /^\/(?:analysis\/)?game\/(live|daily|correspondence)\/([1-9]\d{0,19})(?:\/(?:analysis|review|game-review))?\/?$/i,
    )
    if (match) return (match[1].toLowerCase() === 'live' ? 'live' : 'daily') + '.' + match[2]
    const current = url.pathname.match(
      /^\/(?:analysis\/)?game\/([1-9]\d{0,19})(?:\/(?:analysis|review|game-review))?\/?$/i,
    )
    if (current) return 'live.' + current[1]
    const daily = url.pathname.match(/^\/daily\/game\/([1-9]\d{0,19})\/?$/)
    if (daily) return 'daily.' + daily[1]
  } catch {
    /* Not an absolute game URL. */
  }
  return ''
}

export const validName = (value: string) => /^[a-z0-9_-]{1,50}$/i.test(value)
export function validRequest(request: Partial<RequestGame>): request is RequestGame {
  return (
    typeof request.game === 'string' &&
    /^(live|daily)\.[1-9]\d{0,19}$/.test(request.game) &&
    typeof request.player === 'string' &&
    (!request.player || validName(request.player)) &&
    typeof request.month === 'string' &&
    (!request.month || /^20\d\d-(0[1-9]|1[012])$/.test(request.month))
  )
}
