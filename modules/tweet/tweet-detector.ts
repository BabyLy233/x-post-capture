/**
 * X 页面推文定位的适配层。
 *
 * X 存在新旧两版页面结构且会来回切换（2026-12 曾出现改版后又回退到
 * 经典结构的情况），因此所有选择器都写成两版的并集，业务代码不得
 * 直接依赖具体的 data-testid 或 class：
 *
 * 新版（2026-12 改版后）：
 * - 推文根节点仍是 <article>，但不再带 data-testid="tweet"；
 *   卡片内的作者头像容器带 data-post-avatar，引用推文则是嵌套在卡片里的
 *   无头像 <article>，因此可以用 :has() 区分顶层推文与引用推文。
 * - 正文、用户名、时间、操作栏都不再提供 data-testid，图标统一为
 *   <use href="#icon-*">，因此按图标而不是文案（中文/英文）定位控件。
 *
 * 经典版（改版前 / 回退后，基于 2026-12 真实页面 DOM）：
 * - 根节点是 <article data-testid="tweet">，正文是
 *   <div data-testid="tweetText" dir="auto">；
 * - 头部「更多」是 <button data-testid="caret">，操作栏按钮自身带
 *   data-testid="like" 等，操作栏仍是 [role="group"]；
 * - 引用推文不是嵌套 <article>，而是卡片内的一个 div[role="link"]
 *   容器（里面有自己的 User-Name / tweetText），排除引用内容时
 *   需要同时识别这个边界，见 queryOwned。
 */

/** 顶层推文卡片：经典版带 data-testid="tweet"，新版带作者头像标记 */
export const TWEET_ARTICLE_SELECTOR =
  'article[data-testid="tweet"], article:has([data-post-avatar])'

/** 正文：经典版是 tweetText 容器，新版使用 dir="auto" + whitespace-pre-wrap */
export const TWEET_TEXT_SELECTOR =
  'div[data-testid="tweetText"], div[dir="auto"].whitespace-pre-wrap'

export const TWEET_TIME_SELECTOR = 'time[datetime]'

export const STATUS_LINK_SELECTOR = 'a[href*="/status/"]'

/** 推文头部右侧「更多」按钮：经典版带 data-testid="caret"，新版按图标定位 */
export const TWEET_HEADER_ANCHOR_SELECTOR =
  'button[data-testid="caret"], button:has(use[href="#icon-more-dots-hor"])'

/** 推文操作栏中的点赞按钮（经典版带 data-testid="like"，新版按图标定位） */
export const TWEET_ACTION_LIKE_SELECTOR =
  'button[data-testid="like"], button:has(use[href^="#icon-heart"])'

/** 扩展自身注入的节点标记，推文识别与元素选择时必须排除 */
export const OWN_ATTRIBUTE = 'data-xpc-owned'

export function isOwnElement(node: Element | null): boolean {
  if (!node) return false
  return Boolean(node.closest(`[${OWN_ATTRIBUTE}="true"]`))
}

/**
 * 在推文子树内查找元素，并排除引用推文里的同名节点。
 * 新版的引用推文是嵌套在推文卡片内部的 <article>，经典版则是卡片内的
 * 一个 div[role="link"] 容器（里面有引用推文的用户名与正文），直接
 * querySelectorAll 会把引用推文内的时间、链接等一并算进来，两种边界
 * 都要排除。经典版的媒体链接也是 div[role="link"]，但它里面没有
 * tweetText，因此不会被误排除。
 */
export function queryOwned<T extends Element>(article: HTMLElement, selector: string): T[] {
  return Array.from(article.querySelectorAll<T>(selector)).filter((element) =>
    isOwnedBy(element, article),
  )
}

function isOwnedBy(element: Element, article: HTMLElement): boolean {
  if (element.closest('article') !== article) return false
  const quote = element.closest('div[role="link"]')
  if (!quote || quote === article || !article.contains(quote)) return true
  return !quote.querySelector('[data-testid="tweetText"]')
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
 *
 * 转帖时社交上下文（「某某已转帖」，经典版是 article 内的
 * span[data-testid="socialContext"]，外面包着指向转帖者主页的链接）
 * 排在作者名之前，不能把转帖者误认成作者：优先用状态链接里的
 * 作者账号（/{author}/status/...）去匹配昵称链接，匹配不到才回退
 * 到第一个合规链接，并跳过社交上下文区域。
 */
export function findNameAnchor(article: HTMLElement): HTMLAnchorElement | null {
  const candidates = queryOwned<HTMLAnchorElement>(article, 'a[href^="/"]')
  const usable = (anchor: HTMLAnchorElement): boolean => {
    const href = anchor.getAttribute('href') ?? ''
    if (href.includes('/status/')) return false
    if (anchor.closest('[data-testid="socialContext"]')) return false
    const text = normalizeText(anchor.textContent)
    return Boolean(text) && !text.startsWith('@')
  }
  const statusAuthor = findStatusAuthor(article)
  if (statusAuthor) {
    const byStatusAuthor = candidates.find(
      (anchor) =>
        usable(anchor) &&
        (anchor.getAttribute('href') ?? '').replace(/\/+$/, '') === `/${statusAuthor}`,
    )
    if (byStatusAuthor) return byStatusAuthor
  }
  return candidates.find(usable) ?? null
}

/** 状态链接（/{author}/status/{id}）里的作者账号，取主推文自己的 */
function findStatusAuthor(article: HTMLElement): string | undefined {
  for (const anchor of queryOwned<HTMLAnchorElement>(article, STATUS_LINK_SELECTOR)) {
    const match = (anchor.getAttribute('href') ?? '').match(/^\/([^/]+)\/status(?:es)?\/\d+/)
    if (match?.[1]) return match[1]
  }
  return undefined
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
