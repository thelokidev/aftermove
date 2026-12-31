import { gameKey, validRequest } from './routes.ts'

const review = chrome.runtime.getURL('review.html')
chrome.action.onClicked.addListener(async () => {
  const [tab] = await chrome.tabs.query({ url: review, currentWindow: true })
  if (tab?.id) await chrome.tabs.update(tab.id, { active: true })
  else await chrome.tabs.create({ url: review })
})

// Only a top-level extension content script can request the fixed local destination.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const path = message?.path
  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.tab?.id ||
    message?.type !== 'after:review' ||
    !validRequest(message) ||
    !sender.url?.startsWith('https://www.chess.com/')
  )
    return
  // sender.url may still identify the original document after a client-side route change.
  if (typeof path !== 'string' || !/^\/[a-z0-9/\-]{1,100}$/i.test(path)) return
  const url = new URL('https://www.chess.com' + path)
  const direct = gameKey(url.href)
  if (direct ? direct !== message.game : !/^\/play\/online\/?$/.test(url.pathname)) return
  const { game, player, month } = message
  const hash = new URLSearchParams({ game, player, month })
  chrome.tabs
    .create({
      url: review + '#' + hash.toString(),
      active: true,
      openerTabId: sender.tab.id,
      windowId: sender.tab.windowId,
    })
    .then(
      () => reply(true),
      () => reply(false),
    )
  return true
})
