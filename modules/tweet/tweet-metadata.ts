import type { CaptureMetadata } from '@/types/capture'

import {
  STATUS_LINK_SELECTOR,
  TWEET_TEXT_SELECTOR,
  TWEET_TIME_SELECTOR,
  findNameAnchor,
  findThreadAncestors,
  findTweetTextElement,
  getStatusId,
  queryOwned,
} from './tweet-detector'

export interface TweetMetadata {
  tweetId?: string
  author?: string
  authorName?: string
}

export function extractTweetMetadata(article: HTMLElement): TweetMetadata {
  const tweetId = getStatusId(article)
  const nameAnchor = findNameAnchor(article)
  return {
    tweetId,
    author: readHandle(article, nameAnchor),
    authorName: readDisplayName(nameAnchor),
  }
}

function readDisplayName(anchor: HTMLAnchorElement | null): string | undefined {
  const text = normalizeText(anchor?.textContent)
  return text || undefined
}

function readHandle(
  article: HTMLElement,
  nameAnchor: HTMLAnchorElement | null,
): string | undefined {
  // 昵称链接形如 /dotey，第一段就是账号
  const href = nameAnchor?.getAttribute('href') ?? ''
  const segment = href.split('/').filter(Boolean)[0]
  if (segment) return segment

  const statusLink = queryOwned<HTMLAnchorElement>(article, STATUS_LINK_SELECTOR)[0]
  const statusAuthor = statusLink?.getAttribute('href')?.split('/').filter(Boolean)[0]
  if (statusAuthor) return statusAuthor

  // 兜底：头部里形如 @dotey 的文本
  for (const anchor of queryOwned<HTMLAnchorElement>(article, 'a[href^="/"]')) {
    const match = normalizeText(anchor.textContent).match(/^@([A-Za-z0-9_]{1,30})$/)
    if (match?.[1]) return match[1]
  }
  return undefined
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

export function buildCaptureMetadata(article: HTMLElement): CaptureMetadata {
  const info = extractTweetMetadata(article)
  return {
    tweetId: info.tweetId,
    author: info.author,
    authorName: info.authorName,
    sourceUrl: location.href,
    capturedAt: Date.now(),
  }
}

export function getTweetLabel(article: HTMLElement): string {
  const info = extractTweetMetadata(article)
  if (info.author && info.authorName) return `${info.authorName} (@${info.author})`
  if (info.author) return `@${info.author}`
  if (info.authorName) return info.authorName
  const text = normalizeText(findTweetTextElement(article)?.textContent)
  return text.slice(0, 60) || '这条推文'
}

export function getTweetTimeISO(article: HTMLElement): string | undefined {
  // 新版时间线不再渲染 <time>，仅详情页有完整日期文本；保留旧结构兜底。
  // 必须只看主推文自己的时间，引用推文里的时间不能算进来。
  const time = queryOwned<HTMLTimeElement>(article, TWEET_TIME_SELECTOR)[0]
  return time?.dateTime
}

/**
 * 需要打码的名称与 ID 元素：主推文与引用推文的作者昵称和 @账号、
 * 转帖者名称、正文里的 @提及链接。头像不在打码范围内。
 * 截回复时裁切会带上连线祖先，祖先卡片里的名称与 ID 同样要打码。
 */
export function findIdentityElementsToBlur(article: HTMLElement): HTMLElement[] {
  const found = new Set<HTMLElement>()
  const add = (el: Element | null | undefined) => {
    if (el instanceof HTMLElement && el !== article) found.add(el)
  }
  const addAuthorOf = (root: HTMLElement) => {
    const nameAnchor = findNameAnchor(root)
    add(nameAnchor)
    let nameAdded = Boolean(nameAnchor)
    const author = extractTweetMetadata(root).author
    let handleAdded = false
    if (author) {
      for (const anchor of queryOwned<HTMLAnchorElement>(root, 'a[href]')) {
        if (!isProfilePath(anchor)) continue
        if (new URL(anchor.href).pathname.replace(/\/+$/, '') !== `/${author}`) continue
        if (normalizeText(anchor.textContent).startsWith('@')) {
          add(anchor)
          handleAdded = true
        }
      }
    }
    // 没有真实链接时（如引用推文只有文本节点），按 User-Name 里的文本叶子定位
    if (!nameAnchor) {
      const userName = root.querySelector<HTMLElement>('[data-testid="User-Name"]')
      if (userName) nameAdded = addUserNameLeaves(userName, add) || nameAdded
    }
    // 新版引用推文没有昵称/@账号链接、状态链接在 article 之外，两者都找不到时按纯文本定位
    if (!nameAdded || !handleAdded) addPlainTextIdentities(root, add)
  }
  const addMentionsIn = (textRoot: HTMLElement) => {
    for (const anchor of textRoot.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (!isProfilePath(anchor)) continue
      if (/^@[\w]+$/.test(normalizeText(anchor.textContent))) add(anchor)
    }
    // 无真实链接的构建里提及是纯文本 span，按叶子文本匹配
    for (const span of textRoot.querySelectorAll<HTMLSpanElement>('span')) {
      if (span.children.length > 0) continue
      if (/^@[\w]{1,30}$/.test(span.textContent.trim())) add(span)
    }
  }

  const collect = (rootArticle: HTMLElement) => {
    addAuthorOf(rootArticle)

    // 转帖者名称：经典版是卡片内的社交上下文区域，找不到时按文案兜底
    const social = rootArticle.querySelector<HTMLElement>('[data-testid="socialContext"]')
    if (social) {
      add(social)
    } else {
      add(
        queryOwned<HTMLAnchorElement>(rootArticle, 'a[href^="/"]').find((anchor) =>
          /已转帖|retweeted/i.test(normalizeText(anchor.textContent)),
        ),
      )
    }

    // 引用推文（新版）：嵌套在卡片里的 article
    for (const nested of rootArticle.querySelectorAll<HTMLElement>('article')) {
      addAuthorOf(nested)
      for (const text of queryOwned<HTMLElement>(nested, TWEET_TEXT_SELECTOR)) addMentionsIn(text)
    }
    // 引用推文（经典版）：卡片内的 div[role="link"] 容器（判定标准与 queryOwned 一致；
    // 正文选择器同时认经典版 tweetText 与新版无 testid 的文本，避免新旧结构混搭时漏掉）
    for (const container of rootArticle.querySelectorAll<HTMLElement>('div[role="link"]')) {
      if (!container.querySelector(TWEET_TEXT_SELECTOR)) continue
      addQuoteIdentities(container, add)
      for (const text of container.querySelectorAll<HTMLElement>(TWEET_TEXT_SELECTOR)) {
        addMentionsIn(text)
      }
    }

    // 本条推文正文里的 @提及
    for (const text of queryOwned<HTMLElement>(rootArticle, TWEET_TEXT_SELECTOR)) {
      addMentionsIn(text)
    }
  }

  for (const rootArticle of [article, ...findThreadAncestors(article)]) collect(rootArticle)

  return [...found]
}

/**
 * 经典版引用容器里的作者昵称与 @账号。
 * 这个构建的引用作者没有真实链接（只有 User-Name 里的文本节点），
 * 优先按文本叶子定位，找不到 User-Name 时才退回按链接匹配。
 */
function addQuoteIdentities(
  container: HTMLElement,
  add: (el: Element | null | undefined) => void,
): void {
  let added = false
  const trackedAdd = (el: Element | null | undefined) => {
    if (el instanceof HTMLElement) added = true
    add(el)
  }
  if (container.querySelectorAll('[data-testid="tweetText"]').length === 1) {
    const userName = container.querySelector<HTMLElement>('[data-testid="User-Name"]')
    if (userName && addUserNameLeaves(userName, trackedAdd)) return
  }
  for (const anchor of container.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (!isProfilePath(anchor)) continue
    if (normalizeText(anchor.textContent)) trackedAdd(anchor)
  }
  if (!added) addPlainTextIdentities(container, trackedAdd)
}

/**
 * 纯文本形态的作者昵称与 @账号（新版引用推文：头部无链接、状态链接在 article 之外）。
 * 先定位头部的 @账号叶子（正文里的提及不算），再在它最近的共同容器内找昵称叶子；
 * 找不到昵称时只打码 @账号，不越级去模糊头部时间等其他文本。
 */
function addPlainTextIdentities(
  root: HTMLElement,
  add: (el: Element | null | undefined) => void,
): void {
  let handleLeaf: HTMLElement | null = null
  for (const el of root.querySelectorAll<HTMLElement>('span, div')) {
    if (el.children.length > 0) continue
    if (!/^@[\w]{1,30}$/.test(el.textContent.trim())) continue
    if (el.closest('a[href*="/status/"]')) continue
    if (isInsideTweetText(el, root)) continue
    handleLeaf = el
    break
  }
  if (!handleLeaf) return
  add(handleLeaf)
  const nameLeaf = findNameLeafNear(handleLeaf, root)
  if (nameLeaf) add(nameLeaf)
}

function isInsideTweetText(element: HTMLElement, root: HTMLElement): boolean {
  let node: HTMLElement | null = element
  while (node && node !== root) {
    if (node.matches(TWEET_TEXT_SELECTOR)) return true
    node = node.parentElement
  }
  return false
}

/** 从 @账号叶子向上找最近共同容器里的首个文本叶子作为昵称（时间文本不算） */
function findNameLeafNear(handleLeaf: HTMLElement, root: HTMLElement): HTMLElement | null {
  let container = handleLeaf.parentElement
  for (let depth = 0; depth < 4 && container; depth += 1) {
    const candidate = Array.from(container.querySelectorAll<HTMLElement>('span, div')).find(
      (el) => {
        if (el === handleLeaf || el.children.length > 0) return false
        const text = el.textContent.trim()
        if (!text || text.startsWith('@') || isTimeLikeText(text)) return false
        return !el.closest('a[href*="/status/"]')
      },
    )
    if (candidate) return candidate
    if (container === root) break
    container = container.parentElement
  }
  return null
}

function isTimeLikeText(text: string): boolean {
  return /^\d+(\.\d+)?\s*(秒|分钟|小时|天|[smhd])$/i.test(text) || /^\d{4}年/.test(text)
}

/** User-Name 里承载昵称与 @账号的文本叶子（时间链接内的文本不算） */
function addUserNameLeaves(
  userName: HTMLElement,
  add: (el: Element | null | undefined) => void,
): boolean {
  const leaves = Array.from(userName.querySelectorAll<HTMLSpanElement>('span')).filter(
    (span) =>
      span.children.length === 0 &&
      Boolean(span.textContent.trim()) &&
      !span.closest('a[href*="/status/"]'),
  )
  if (leaves.length === 0) return false
  for (const leaf of leaves) add(leaf)
  return true
}

/**
 * 链接是否指向某个账号主页（/{handle}）。引用推文里的链接是绝对地址
 * （https://x.com/{handle}），主推文里是相对路径，两种都认需按解析
 * 后的 pathname 判断，不能只看 href 属性原文。
 */
function isProfilePath(anchor: HTMLAnchorElement): boolean {
  try {
    return /^\/[^/]+\/?$/.test(new URL(anchor.href).pathname)
  } catch {
    return false
  }
}
