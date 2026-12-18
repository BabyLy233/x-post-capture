import type { CaptureGeometry, Measurement, Rect, StitchPlan, ViewportInfo } from '@/types/capture'

import {
  TWEET_ACTION_LIKE_SELECTOR,
  findScrollContainer,
  findThreadAncestors,
  getStatusId,
  isOwnElement,
  queryOwned,
} from '@/modules/tweet/tweet-detector'
import { buildCaptureMetadata } from '@/modules/tweet/tweet-metadata'

import { firstOpaqueBackgroundColor, parseCssColor } from './background-color'

const MAX_STITCH_SEGMENTS = 30
const STITCH_OVERLAP = 24

export function rectFromDomRect(rect: DOMRect): Rect {
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  }
}

/**
 * 推文的可截取区域。
 * 新版详情页把「发布你的回复」表单也放进了主推文的 <article> 里，
 * 直接截 article 会把回复区带进来，因此底边裁到操作栏（点赞/分享那一行）。
 * 目标是详情页里与父帖连线的回复时，顶边扩展到整条祖先链根帖的顶部，
 * 让截图能看到回复所回的那条推文；无连线祖先时保持原来的单条裁切。
 */
export function getTweetContentRect(article: HTMLElement): DOMRect {
  const rect = article.getBoundingClientRect()
  const like = queryOwned<HTMLElement>(article, TWEET_ACTION_LIKE_SELECTOR)[0]
  const actionBar = like?.closest<HTMLElement>('[role="group"]')
  let bottom = rect.bottom
  if (actionBar && actionBar.closest('article') === article) {
    const cropped = Math.min(rect.bottom, actionBar.getBoundingClientRect().bottom)
    if (cropped > rect.top + 1) bottom = cropped
  }
  const ancestors = findThreadAncestors(article)
  if (ancestors.length === 0) {
    return bottom === rect.bottom
      ? rect
      : new DOMRect(rect.left, rect.top, rect.width, bottom - rect.top)
  }
  let left = rect.left
  let right = rect.right
  let top = rect.top
  for (const ancestor of ancestors) {
    const ancestorRect = ancestor.getBoundingClientRect()
    if (ancestorRect.width < 1) continue
    left = Math.min(left, ancestorRect.left)
    right = Math.max(right, ancestorRect.right)
    top = Math.min(top, ancestorRect.top)
  }
  return new DOMRect(left, top, right - left, bottom - top)
}

/**
 * 推文所在层级的有效背景色，用于给输出图片补充留白。
 * 时间线里推文外层带鼠标悬停时才出现的半透明背景（如 rgba(0,0,0,0.03)）不算：
 * 直接拿它填充留白会得到近透明像素、在深色背景下显示为黑边；把它合成进留白
 * 又会在悬停消失后的截图里和白色底色之间留下灰色接缝。因此跳过所有半透明层，
 * 取祖先链上第一个不透明层（静止状态的页面背景）。
 */
export function getEffectiveBackgroundColor(element: HTMLElement): string {
  const colors: string[] = []
  let node: HTMLElement | null = element
  while (node) {
    const color = getComputedStyle(node).backgroundColor
    const parsed = parseCssColor(color)
    if (parsed) {
      if (parsed.a > 0) {
        colors.push(color)
        if (parsed.a >= 1) break
      }
    } else if (color && color !== 'transparent') {
      // 无法解析的颜色格式（如未来的 CSS Color 4 表示）原样交给 Canvas 处理
      return color
    }
    node = node.parentElement
  }
  return firstOpaqueBackgroundColor(colors)
}

export function getViewportInfo(): ViewportInfo {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    dpr: window.devicePixelRatio || 1,
  }
}

export function intersectRect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  if (right <= left || bottom <= top) return null
  return { left, top, width: right - left, height: bottom - top }
}

export function expandRect(rect: Rect, padding: number): Rect {
  return {
    left: rect.left - padding,
    top: rect.top - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  }
}

/**
 * 计算目标推文的截图几何信息。
 * pageRect 使用文档坐标，供 CDP 的 clip 使用；
 * viewportRect 使用视口坐标，供 captureVisibleTab 裁切使用。
 */
export function measureGeometry(article: HTMLElement): CaptureGeometry {
  const rect = getTweetContentRect(article)
  const viewport = getViewportInfo()
  return {
    metadata: buildCaptureMetadata(article),
    viewportRect: rectFromDomRect(rect),
    pageRect: {
      left: rect.left + viewport.scrollX,
      top: rect.top + viewport.scrollY,
      width: rect.width,
      height: rect.height,
    },
    viewport,
    backgroundColor: getEffectiveBackgroundColor(article),
  }
}

/**
 * 测量固定在视口顶部、会遮挡页面内容的元素高度（例如 X 的时间线 tab 栏）。
 * 通过采样视口顶部若干点，向上查找 fixed / sticky 祖先元素。
 */
export function getTopOcclusion(article: HTMLElement): number {
  const width = window.innerWidth
  const height = window.innerHeight
  const articleRect = article.getBoundingClientRect()
  const left = Math.max(0, articleRect.left)
  const right = Math.min(width, articleRect.right)
  const points =
    right > left
      ? [0.5, 0.25, 0.75, 0.1, 0.9].map((ratio) => left + (right - left) * ratio)
      : [width / 2]
  const maxHeight = Math.min(240, height * 0.45)
  let bottom = 0
  for (const x of points) {
    const elements = document.elementsFromPoint(x, 4)
    for (const element of elements) {
      if (!(element instanceof Element)) continue
      if (isOwnElement(element)) break
      let current: Element | null = element
      let covered = 0
      while (current && current !== document.body) {
        if (article.contains(current) || current.contains(article)) break
        const style = getComputedStyle(current)
        if (style.position === 'fixed' || style.position === 'sticky') {
          const rect = current.getBoundingClientRect()
          // 排除铺满整列/整页的固定容器（例如左侧导航栏），只处理顶部横条
          if (rect.top <= 1 && rect.bottom > 0 && rect.height <= maxHeight) {
            covered = rect.bottom
          }
          break
        }
        current = current.parentElement
      }
      if (covered > 0) {
        bottom = Math.max(bottom, covered)
        break
      }
    }
  }
  return Math.min(Math.max(0, bottom), maxHeight)
}

export interface StitchContext {
  kind: 'window' | 'element'
  container: HTMLElement | null
  /** 目标内容可以出现在截图中的区域（视口坐标） */
  visibleWindow: Rect
}

export function getStitchContext(article: HTMLElement): StitchContext {
  const container = findScrollContainer(article)
  const viewportRect: Rect = {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  }
  if (container) {
    const containerRect = container.getBoundingClientRect()
    const contentRect: Rect = {
      left: containerRect.left + container.clientLeft,
      top: containerRect.top + container.clientTop,
      width: container.clientWidth,
      height: container.clientHeight,
    }
    return {
      kind: 'element',
      container,
      visibleWindow: intersectRect(contentRect, viewportRect) ?? {
        left: 0,
        top: 0,
        width: 0,
        height: 0,
      },
    }
  }
  return { kind: 'window', container: null, visibleWindow: viewportRect }
}

export function buildStitchPlan(article: HTMLElement): {
  plan: StitchPlan
  container: HTMLElement | null
} {
  const context = getStitchContext(article)
  const rect = getTweetContentRect(article)
  const occlusion = getTopOcclusion(article)
  if (context.kind === 'window') {
    const targetTop = rect.top + window.scrollY
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    const visibleHeight = Math.max(1, window.innerHeight - occlusion)
    return {
      container: null,
      plan: {
        kind: 'window',
        positions: planScrollPositions(targetTop, rect.height, maxScroll, occlusion, visibleHeight),
        maxScroll,
        targetHeight: rect.height,
      },
    }
  }
  const container = context.container!
  const containerRect = container.getBoundingClientRect()
  const contentTop = containerRect.top + container.clientTop
  const contentBottom = contentTop + container.clientHeight
  const visibleTop = Math.max(contentTop, occlusion)
  const visibleBottom = Math.min(contentBottom, window.innerHeight)
  const targetTop = container.scrollTop + (rect.top - contentTop)
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
  return {
    container,
    plan: {
      kind: 'element',
      positions: planScrollPositions(
        targetTop,
        rect.height,
        maxScroll,
        visibleTop - contentTop,
        Math.max(1, visibleBottom - visibleTop),
      ),
      maxScroll,
      targetHeight: rect.height,
    },
  }
}

function planScrollPositions(
  targetTop: number,
  targetHeight: number,
  maxScroll: number,
  topOffset: number,
  visibleHeight: number,
): number[] {
  if (visibleHeight <= 0 || targetHeight <= 0) return []
  const positions: number[] = []
  let position = Math.max(0, Math.min(targetTop - topOffset, maxScroll))
  const end = targetTop + targetHeight
  for (let index = 0; index < MAX_STITCH_SEGMENTS; index += 1) {
    positions.push(position)
    if (position + topOffset + visibleHeight >= end - 0.5) break
    if (position >= maxScroll) break
    const step = Math.max(24, visibleHeight - STITCH_OVERLAP)
    const next = Math.min(position + step, maxScroll)
    if (next === position) break
    position = next
  }
  return positions
}

/** 测量当前滚动状态下目标推文的可见区域 */
export function measureForCapture(
  article: HTMLElement,
  container: HTMLElement | null,
): Measurement {
  const rect = getTweetContentRect(article)
  const targetRect = rectFromDomRect(rect)
  const occlusion = getTopOcclusion(article)
  const viewportRect: Rect = {
    left: 0,
    top: occlusion,
    width: window.innerWidth,
    height: Math.max(0, window.innerHeight - occlusion),
  }
  const windowRect: Rect = container
    ? (() => {
        const containerRect = container.getBoundingClientRect()
        return {
          left: containerRect.left + container.clientLeft,
          top: containerRect.top + container.clientTop,
          width: container.clientWidth,
          height: container.clientHeight,
        }
      })()
    : viewportRect
  const visible = intersectRect(windowRect, viewportRect)
  const clipRect = visible ? intersectRect(targetRect, visible) : null
  return {
    targetRect,
    clipRect,
    viewport: getViewportInfo(),
    statusId: getStatusId(article),
  }
}

export { MAX_STITCH_SEGMENTS }
