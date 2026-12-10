/**
 * X 页面推文定位的适配层。
 *
 * 2026-12 X 改版后的结构特征：
 * - 推文根节点仍是 <article>，但不再带 data-testid="tweet"；
 *   卡片内的作者头像容器带 data-post-avatar，引用推文则是嵌套在卡片里的
 *   无头像 <article>，因此可以用 :has() 区分顶层推文与引用推文。
 * - 正文、用户名、时间、操作栏都不再提供 data-testid，图标统一为
 *   <use href="#icon-*">，因此按图标而不是文案（中文/英文）定位控件。
 *
 * 这里的 DOM 选择器会随 X 改版而变化，所有选择器集中在此文件，
 * 业务代码不得直接依赖具体的 data-testid 或 class。
 */

/** 顶层推文卡片：带作者头像的 article；引用推文的嵌套 article 不带该标记 */
export const TWEET_ARTICLE_SELECTOR = 'article:has([data-post-avatar])'

/** 正文：X 使用 dir="auto" + whitespace-pre-wrap 渲染可换行纯文本 */
export const TWEET_TEXT_SELECTOR = 'div[dir="auto"].whitespace-pre-wrap'

export const TWEET_TIME_SELECTOR = 'time[datetime]'

export const STATUS_LINK_SELECTOR = 'a[href*="/status/"]'

/** 推文头部右侧「更多」按钮，按图标定位，避免依赖界面语言 */
export const TWEET_HEADER_ANCHOR_SELECTOR = 'button:has(use[href="#icon-more-dots-hor"])'

/** 推文操作栏中的点赞按钮（未点赞 / 已点赞使用不同图标） */
export const TWEET_ACTION_LIKE_SELECTOR = 'button:has(use[href^="#icon-heart"])'

/** 扩展自身注入的节点标记，推文识别与元素选择时必须排除 */
export const OWN_ATTRIBUTE = 'data-xpc-owned'

export function isOwnElement(node: Element | null): boolean {
  if (!node) return false
  return Boolean(node.closest(`[${OWN_ATTRIBUTE}="true"]`))
}

/**
 * 在推文子树内查找元素，并排除引用推文里的同名节点。
 * X 的引用推文是嵌套在推文卡片内部的 <article>，直接 querySelectorAll
 * 会把引用推文内的时间、点赞按钮等一并算进来。
 */
export function queryOwned<T extends Element>(article: HTMLElement, selector: string): T[] {
  return Array.from(article.querySelectorAll<T>(selector)).filter(
    (element) => element.closest('article') === article,
  )
}

export function asTweetArticle(node: Element | null): HTMLElement | null {
  if (!node) return null
  const article = node.closest(TWEET_ARTICLE_SELECTOR)
  return article instanceof HTMLElement ? article : null
}

export function findTweetFromEvent(event: Event): HTMLElement | null {
  const path = event.composedPath()
  for (const node of path) {
    if (node instanceof Element) {
      if (isOwnElement(node)) return null
      const article = asTweetArticle(node)
      if (article) return article
    }
  }
  return null
}

export function listTweets(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TWEET_ARTICLE_SELECTOR)).filter(
    (article) => !isOwnElement(article) && !article.parentElement?.closest('article'),
  )
}

/**
 * 作者显示名所在的链接。
 * 头部里指向 /{author} 的链接有两个：头像链接（只有图片）与昵称链接（有文本），
 * 取第一个带文本且不以 @ 开头的，即可同时兼容时间线与详情页的两种头部排版。
 */
export function findNameAnchor(article: HTMLElement): HTMLAnchorElement | null {
  for (const anchor of queryOwned<HTMLAnchorElement>(article, 'a[href^="/"]')) {
    const href = anchor.getAttribute('href') ?? ''
    if (href.includes('/status/')) continue
    const text = normalizeText(anchor.textContent)
    if (!text || text.startsWith('@')) continue
    return anchor
  }
  return null
}

export function findTweetTextElement(article: HTMLElement): HTMLElement | null {
  return queryOwned<HTMLElement>(article, TWEET_TEXT_SELECTOR)[0] ?? null
}

export function isXPage(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url)
    return (
      (protocol === 'https:' || protocol === 'http:') &&
      (hostname === 'x.com' ||
        hostname.endsWith('.x.com') ||
        hostname === 'twitter.com' ||
        hostname.endsWith('.twitter.com'))
    )
  } catch {
    return false
  }
}

export interface TweetIdentity {
  key: string
  article: HTMLElement
  statusId?: string
}

export function getTweetIdentity(article: HTMLElement): TweetIdentity {
  const statusId = getStatusId(article)
  if (statusId) {
    return { key: `status:${statusId}`, article, statusId }
  }
  return { key: buildFallbackKey(article), article }
}

export function getStatusId(article: HTMLElement): string | undefined {
  // 时间戳、媒体、分析入口都指向同一条推文；取第一个即可
  for (const anchor of queryOwned<HTMLAnchorElement>(article, STATUS_LINK_SELECTOR)) {
    const match = anchor.href.match(/\/status(?:es)?\/(\d+)/)
    if (match?.[1]) return match[1]
  }
  return undefined
}

function buildFallbackKey(article: HTMLElement): string {
  const tweets = listTweets()
  const index = tweets.indexOf(article)
  if (index >= 0) return `index:${index}`
  if (!article.dataset.xpcRef) {
    article.dataset.xpcRef = `ref-${Math.random().toString(36).slice(2, 10)}`
  }
  return `ref:${article.dataset.xpcRef}`
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

/** 查找目标元素最近的、真正可滚动的祖先容器（不含 document） */
export function findScrollContainer(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = getComputedStyle(parent)
    const overflowY = style.overflowY
    const scrollable = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
    if (scrollable && parent.scrollHeight > parent.clientHeight + 1) {
      return parent
    }
    parent = parent.parentElement
  }
  return null
}
