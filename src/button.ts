import { gameKey, validName } from './routes.ts'

// The site script adds one launcher. It never reads pieces, moves, clocks, or game state from app internals.
const controls = 'button,a[href],[role="button"]'
const reviewSignal =
  '[data-cy*="game-review"],[data-cy*="review-game"],[data-testid*="game-review"],[class*="game-review-button"],[class*="review-button"]'
const overSignal =
  '[data-cy*="game-over"],[class*="game-over-"],[class*="game-over-modal"],[data-cy*="rematch"],[class*="rematch-button"],[class*="game-result"],[class*="move-list-result"],[class*="game-termination"]'
const visible = (n: Element) =>
  n.getClientRects().length > 0 && n.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
const title = (n: Element) =>
  (n.getAttribute('aria-label') || n.textContent || '').trim().replace(/\s+/g, ' ')
function target() {
  const direct = gameKey(location.href)
  if (!direct && !/^\/play\/online\/?$/.test(location.pathname)) return
  const buttons = Array.from(document.querySelectorAll<HTMLElement>(controls))
  if (
    buttons.some(
      (el) =>
        (/^(?:resign|resign game|abort game|offer draw)$/i.test(title(el)) ||
          el.matches('[data-cy="resign"],[data-cy="resign-button"]')) &&
        visible(el),
    )
  )
    return
  const review = buttons.find(
    (el) =>
      (el.matches(reviewSignal) ||
        /^(?:start |get |view |run )?(?:game review|review game|review this game)$/i.test(title(el)) ||
        /\/analysis\/game\/(?:(live|daily)\/)?\d+\/review/.test(el.getAttribute('href') || '')) &&
      visible(el),
  )
  const rematch = buttons.find(
    (el) =>
      (/^rematch$/i.test(title(el)) || el.matches('[data-cy*="rematch"],[class*="rematch-button"]')) &&
      visible(el),
  )
  const ended = rematch || Array.from(document.querySelectorAll<HTMLElement>(overSignal)).find(visible)
  // A generic review item alone can be present in the navigation during live play.
  const analysis = location.pathname.startsWith('/analysis/game/')
  if (!ended && !(analysis && review)) return
  const anchor =
    review || rematch?.closest<HTMLElement>('[class*="buttons"],[class*="actions"]') || rematch
  if (!anchor) return
  const linked = gameKey(anchor.closest('a')?.href) || gameKey(anchor.querySelector('a')?.href)
  if (linked && direct && linked !== direct) return
  const game = direct || linked
  if (!game) return
  return { anchor, game }
}

// Use public navigation links as archive hints only. A hint never selects the game.
function hints() {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/member/"]')]
    .filter(
      (a) =>
        a.closest(
          '[class*="player"],[data-cy*="player"],[class*="user-tagline"],[class*="user-username"]',
        ) && visible(a),
    )
    .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)
  let player = ''
  for (const link of links) {
    const url = new URL(link.href)
    const name = url.pathname.match(/^\/member\/([^/]+)\/?$/i)?.[1]
    if (url.origin === location.origin && name && validName(name)) {
      player = name
      break
    }
  }
  if (!player) {
    const avatars = [...document.querySelectorAll<HTMLImageElement>('img[alt^="Avatar of "]')].filter(
      (img) =>
        img.closest('[class*="player"],[data-cy*="player"],[class*="board-layout"]') && visible(img),
    )
    const username = avatars
      .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0]
      ?.alt.slice(10)
      .trim()
    if (username && validName(username)) player = username
  }
  if (!player) {
    const label = [
      ...document.querySelectorAll<HTMLElement>(
        '[class*="player-bottom"] [data-username],[class*="player-bottom"] [class*="username"],[data-cy="player-bottom"] [class*="username"],[class*="player-component"] [class*="username"]',
      ),
    ]
      .filter(visible)
      .at(-1)
    const name = label?.dataset.username || label?.textContent?.trim()
    if (name && validName(name)) player = name
  }
  const time = document.querySelector<HTMLTimeElement>(
    '[class*="game-info"] time[datetime],[class*="game-date"] time[datetime],time[data-cy*="game"][datetime]',
  )
  const date = Date.parse(time?.dateTime ?? '')
  return {
    player,
    month: Number.isFinite(date) ? new Date(date).toISOString().slice(0, 7) : '',
  }
}

// Use the site's visible export UI only after a trusted post-game click.
async function sharedGame(game: string) {
  const startUrl = location.href
  const dialogs =
    'dialog,[role="dialog"],[class*="cc-modal"],[class*="share-modal"],[class*="modal-share"],[class*="share-menu"],[class*="share-game"],[class*="share-component"],[class*="share-dialog"],[data-cy*="share-modal"],[class*="modal-content"]'
  const actions =
    controls +
    ', [role="tab"], [data-cy*="share"], [class*="icon-share"], [class*="share-button"], [title="Share"],[class~="share"],[class~="share-ios"],[class*="share-icon"]'
  const shown = (root: ParentNode, selector: string) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(visible)
  const named = (el: HTMLElement, re: RegExp) =>
    [
      title(el),
      el.title,
      el.dataset.cy,
      el.getAttribute('data-tooltip-target'),
      el.getAttribute('data-tooltip'),
    ].some((v) => v && re.test(v.trim()))
  const share = shown(document, actions).find(
    (el) =>
      named(el, /^(?:game[- ])?share(?:[- ](?:this )?game)?(?:-button)?$/i) ||
      el.matches(
        '[class~="share"],[class~="share-ios"],[class*="share-icon"],[class*="icon-share"],[class*="share-button"]',
      ),
  )
  const previous = new Set(shown(document, dialogs))
  let opened = false,
    selected = false,
    panel: HTMLElement | undefined
  try {
    for (let i = 0; i < 35; i++) {
      if (location.href !== startUrl || target()?.game !== game) return
      const roots = shown(document, dialogs)
      for (const root of roots) {
        const tab = shown(root, controls + ',[role="tab"],[class*="tab"],li,[data-cy*="pgn"]').find(
          (el) => named(el, /^(?:share-)?pgn(?:-tab)?$/i),
        )
        const data = shown(root, 'textarea,pre,code,[data-cy*="pgn"],[contenteditable="true"]')
          .map((el) => (el instanceof HTMLTextAreaElement ? el.value : el.textContent || ''))
          .find(
            (v) =>
              v.trimStart().startsWith('[') &&
              /\[Result\s+"(?:1-0|0-1|1\/2-1\/2)"\]/.test(v) &&
              /(?:1-0|0-1|1\/2-1\/2)\s*$/.test(v),
          )
        if (!tab && !data) continue
        panel = root
        if (data && data.length <= 262144) return data.trim()
        if (tab && !selected) {
          selected = true
          tab.click()
          break
        }
      }
      if (!opened && !panel) {
        if (!share) return
        opened = true
        ;(share.closest<HTMLElement>(controls) || share).click()
      }
      await new Promise((r) => setTimeout(r, 100))
    }
  } finally {
    if (opened && panel && !previous.has(panel) && location.href === startUrl) {
      shown(panel, controls)
        .find(
          (el) =>
            named(el, /^close(?: (?:dialog|share|modal))?$/i) ||
            el.matches('[class*="close-button"],[data-cy="modal-close"]'),
        )
        ?.click()
    }
  }
}

const host = document.createElement('div')
host.id = 'aftermove-postgame'
host.style.cssText =
  'display:block;box-sizing:border-box;flex:0 0 auto;grid-column:1/-1;width:100%;min-width:0;padding:5px 0 10px;position:relative;z-index:1;'
const shadow = host.attachShadow({ mode: 'open' })
const style = document.createElement('style')
style.textContent =
  'button{box-sizing:border-box;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px;font:700 17px/1.2 system-ui,sans-serif;letter-spacing:-.2px;color:#25190c;width:100%;min-height:50px;border:1px solid #ffe6ad80;border-radius:9px;background:linear-gradient(#ffda93,#edb65e);box-shadow:0 3px #93612b,0 6px 12px #0002;transition:filter .14s}button:hover{filter:brightness(1.07)}button:active{transform:translateY(2px);box-shadow:none}button:focus-visible{outline:3px solid white;outline-offset:3px}button:disabled{opacity:.7}span{font:24px Georgia,serif}'
const button = document.createElement('button')
button.type = 'button'
button.setAttribute('aria-label', 'Aftermove Review')
button.title = 'Copy finished PGN and analyze in a separate tab'
function label(text: string) {
  const icon = document.createElement('span')
  icon.setAttribute('aria-hidden', 'true')
  icon.textContent = '♞'
  button.replaceChildren(icon, document.createTextNode(text))
}
label('Aftermove Review')
shadow.append(style, button)
let mounted = ''
button.addEventListener('click', async (event) => {
  if (!event.isTrusted || button.disabled) return
  event.stopPropagation()
  const current = target()
  if (!current || current.game !== mounted) {
    sync()
    return
  }
  button.disabled = true
  try {
    label('Getting PGN…')
    const info = hints()
    const pgn = await sharedGame(current.game).catch(() => undefined)
    if (target()?.game !== current.game) return
    const ok = await chrome.runtime.sendMessage({
      type: 'after:review',
      path: location.pathname,
      game: current.game,
      ...info,
      pgn,
    })
    if (!ok) throw Error()
    label('Review opened ↗')
  } catch {
    label('Refresh this page to reconnect')
  } finally {
    setTimeout(() => {
      button.disabled = false
      label('Aftermove Review')
    }, 1600)
  }
})
function sync() {
  if (!chrome.runtime?.id) {
    observer.disconnect()
    host.remove()
    return
  }
  const next = target()
  if (!next) {
    host.remove()
    mounted = ''
    return
  }
  let anchor = next.anchor
  // If an action sits in a horizontal button group, insert above that group.
  const group = anchor.parentElement
  if (
    group &&
    group !== document.body &&
    getComputedStyle(group).display === 'flex' &&
    getComputedStyle(group).flexDirection === 'row' &&
    group.querySelectorAll(controls).length > 1 &&
    group.getBoundingClientRect().height < 160
  )
    anchor = group
  if (anchor.previousElementSibling !== host) anchor.before(host)
  mounted = next.game
}
let pending = false
function schedule() {
  if (pending) return
  pending = true
  setTimeout(() => {
    pending = false
    sync()
  }, 150)
}
const observer = new MutationObserver(schedule)
observer.observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['hidden', 'aria-hidden', 'href'],
})
window.addEventListener('pageshow', schedule)
window.addEventListener('popstate', schedule)
window.navigation?.addEventListener('navigatesuccess', schedule)
sync()
