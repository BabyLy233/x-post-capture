import type { DomFilterRule, HideMode } from '@/types/settings'

export interface MaskRecord {
  id: string
  element: HTMLElement
  /** 屏蔽前 style 属性的快照；null 表示原本没有 style 属性 */
  originalStyle: string | null
  hideMode: HideMode
  label: string
  source: 'manual' | 'rule'
  saved: boolean
}

let maskCounter = 0

export function describeElement(element: Element): string {
  const testId = element.getAttribute('data-testid')
  if (testId) return `data-testid="${testId}"`
  const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
  if (text) return text.slice(0, 48)
  const tag = element.tagName.toLowerCase()
  const role = element.getAttribute('role')
  return role ? `${tag}[role="${role}"]` : tag
}

function createMaskRecord(
  element: HTMLElement,
  hideMode: HideMode,
  source: MaskRecord['source'],
): MaskRecord {
  return {
    id: `mask-${++maskCounter}`,
    element,
    originalStyle: element.hasAttribute('style') ? element.getAttribute('style') : null,
    hideMode,
    label: describeElement(element),
    source,
    saved: false,
  }
}

export function applyMask(
  element: HTMLElement,
  hideMode: HideMode,
  source: MaskRecord['source'],
): MaskRecord {
  const record = createMaskRecord(element, hideMode, source)
  if (hideMode === 'remove-space') {
    element.style.setProperty('display', 'none', 'important')
  } else if (hideMode === 'blur') {
    // 只模糊文字本身、保留布局占位；原样式已快照，恢复时整体还原
    element.style.setProperty('filter', 'blur(8px)', 'important')
  } else {
    element.style.setProperty('visibility', 'hidden', 'important')
  }
  return record
}

/**
 * 临时把背景设为透明并禁用过渡（截图期间去掉悬停等瞬态半透明背景用），
 * 记录的原 style 可用 restoreMask 还原。hideMode 仅为记录占位，布局不受影响。
 */
export function applyTransparentBackground(
  element: HTMLElement,
  source: MaskRecord['source'],
): MaskRecord {
  const record = createMaskRecord(element, 'keep-space', source)
  element.style.setProperty('background-color', 'transparent', 'important')
  element.style.setProperty('transition', 'none', 'important')
  return record
}

export function restoreMask(record: MaskRecord): void {
  const { element, originalStyle } = record
  if (!element.isConnected) return
  if (originalStyle === null) {
    element.removeAttribute('style')
  } else {
    element.setAttribute('style', originalStyle)
  }
}

export function restoreAllMasks(records: MaskRecord[]): void {
  for (const record of records) {
    try {
      restoreMask(record)
    } catch {
      // 元素可能已经被 X 的虚拟列表移除，忽略
    }
  }
}

const QUOTES_SELECTOR = 'a[href*="/quotes"]'

/**
 * 操作栏右下角的 Grok、收藏、分享按钮：新版按图标定位（Grok 是内联 svg 无 use 引用），
 * 经典版按 data-testid / aria-label。只在操作设置开关开启时隐藏，默认保留。
 * 时间线操作栏里并没有浏览量按钮（详情页的浏览量在时间信息行），不要误藏 bar-chart。
 */
const ENGAGEMENT_BUTTONS_SELECTOR = [
  ':is(button, [role="button"]):has(svg[data-icon="icon-logo-grok"])',
  ':is(button, [role="button"])[aria-label*="Grok"]',
  ':is(button, [role="button"]):has(use[href*="grok"])',
  '[data-engagement-action="grok"]',
  ':is(button, [role="button"]):has(use[href="#icon-bookmark"])',
  ':is(button, [role="button"]):has(use[href="#icon-share-ios"])',
  '[data-testid="bookmark"]',
  '[data-testid="share"]',
].join(', ')

/**
 * 内置过滤：截图时默认去掉推文底部的「相关」下拉与「查看引用」入口；
 * hideEngagementButtons 开启时再去掉操作栏的 Grok、收藏与分享按钮。
 * 只匹配推文内的链接 / 按钮，不会误伤正文。
 */
export function applyBuiltinFilters(
  article: HTMLElement,
  hideEngagementButtons = false,
): MaskRecord[] {
  const records: MaskRecord[] = []
  const seen = new Set<HTMLElement>()
  const hide = (element: Element | null) => {
    if (!(element instanceof HTMLElement) || element === article) return
    if (seen.has(element)) return
    seen.add(element)
    records.push(applyMask(element, 'remove-space', 'rule'))
  }

  for (const link of Array.from(article.querySelectorAll<HTMLElement>(QUOTES_SELECTOR))) {
    hide(link)
  }
  for (const control of Array.from(
    article.querySelectorAll<HTMLElement>('a[role="button"], button, [role="button"]'),
  )) {
    const text = (control.textContent ?? '').replace(/\s+/g, '')
    if (!text) continue
    if (text === '相关' || text.startsWith('查看引用')) {
      hide(control)
    }
  }
  if (hideEngagementButtons) {
    for (const control of Array.from(
      article.querySelectorAll<HTMLElement>(ENGAGEMENT_BUTTONS_SELECTOR),
    )) {
      // 只处理本条推文操作栏里的按钮，引用推文的同名控件不在截图裁切范围内
      const group = control.closest('[role="group"]')
      if (group && group.closest('article') === article) hide(control)
    }
  }
  return records
}

/**
 * 在推文子树内应用已保存的过滤规则。返回本次实际应用到的记录。
 */
export function applyRulesToTweet(article: HTMLElement, rules: DomFilterRule[]): MaskRecord[] {
  const records: MaskRecord[] = []
  for (const rule of rules) {
    if (!rule.enabled) continue
    let matches: Element[] = []
    try {
      matches = Array.from(article.querySelectorAll(rule.selector))
    } catch {
      continue
    }
    for (const match of matches) {
      if (!(match instanceof HTMLElement)) continue
      if (match === article) continue
      records.push(applyMask(match, rule.hideMode, 'rule'))
    }
  }
  return records
}

/**
 * 生成只作用于目标推文子树的稳定选择器。
 * 优先使用 data-testid / role，避免依赖 X 随机哈希 class。
 */
export function buildSelectorWithin(element: HTMLElement, root: HTMLElement): string | null {
  if (element === root || !root.contains(element)) return null
  const preferred = buildPath(element, root, true)
  if (preferred && isUniqueWithin(preferred, root)) return preferred
  const fallback = buildPath(element, root, false)
  if (fallback && isUniqueWithin(fallback, root)) return fallback
  return null
}

function buildPath(
  element: HTMLElement,
  root: HTMLElement,
  preferAttributes: boolean,
): string | null {
  const parts: string[] = []
  let current: HTMLElement | null = element
  while (current && current !== root) {
    parts.unshift(selectorPart(current, preferAttributes))
    current = current.parentElement
  }
  if (current !== root || parts.length === 0) return null
  return parts.join(' > ')
}

function selectorPart(element: HTMLElement, preferAttributes: boolean): string {
  const tag = element.tagName.toLowerCase()
  if (preferAttributes) {
    const testId = element.getAttribute('data-testid')
    if (testId && /^[A-Za-z0-9_-]+$/.test(testId)) {
      return `${tag}[data-testid="${testId}"]`
    }
    const role = element.getAttribute('role')
    if (role && /^[A-Za-z-]+$/.test(role)) {
      return `${tag}[role="${role}"]`
    }
  }
  const parent = element.parentElement
  if (!parent) return tag
  const siblings = Array.from(parent.children).filter(
    (sibling) => sibling.tagName === element.tagName,
  )
  const index = siblings.indexOf(element) + 1
  return `${tag}:nth-of-type(${index})`
}

function isUniqueWithin(selector: string, root: HTMLElement): boolean {
  try {
    return root.querySelectorAll(selector).length === 1
  } catch {
    return false
  }
}

/** 从点击位置解析出应当屏蔽的块级元素 */
export function resolvePickTarget(target: Element, article: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement
  while (current && current !== article) {
    const display = getComputedStyle(current).display
    if (
      display === 'block' ||
      display === 'flex' ||
      display === 'grid' ||
      display === 'list-item' ||
      display === 'table'
    ) {
      return current
    }
    current = current.parentElement
  }
  const fallback = target instanceof HTMLElement ? target : null
  return fallback && fallback !== article ? fallback : null
}
