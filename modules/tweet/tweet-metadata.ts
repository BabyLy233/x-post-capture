import type { CaptureMetadata } from '@/types/capture'

import {
  STATUS_LINK_SELECTOR,
  TWEET_TIME_SELECTOR,
  findNameAnchor,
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
