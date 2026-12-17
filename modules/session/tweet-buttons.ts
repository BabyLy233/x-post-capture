import { HoverButtonHost } from '@/components/hover-button-host'
import {
  TWEET_ACTION_LIKE_SELECTOR,
  TWEET_HEADER_ANCHOR_SELECTOR,
  findNameAnchor,
  isOwnElement,
  listTweets,
  queryOwned,
} from '@/modules/tweet/tweet-detector'

const BUTTON_SIZE = 32
const RIGHT_OFFSET = 88
const TOP_OFFSET = 10
/** 与 header 行按钮保持的水平间距 */
const HEADER_GAP = 6
/** header 行文字容器需要让出的宽度：按钮本身 + 文字侧、按钮侧各一段间距 */
const HEADER_RESERVE = BUTTON_SIZE + HEADER_GAP * 2
/** 与操作栏末尾按钮保持的水平间距 */
const ACTION_GAP = 6
/** 按钮到卡片内边缘的最小留白 */
const CARD_INSET = 4
/** 真正会接收点击的控件；用户名等文本链接不算遮挡 */
const CONTROL_SELECTOR = 'button, [role="button"], a[data-slot="xds-button"]'
const SCAN_DELAY = 120

/** 相对推文卡片 padding box 的停靠点 */
interface DockSpot {
  left: number
  top: number
}

/** 为悬浮按钮让出空间而被临时加宽的 header 文字容器 */
interface HeaderReservation {
  element: HTMLElement
  /** 加宽前的内联 padding-right，释放时原样恢复 */
  paddingRight: string
}

export interface TweetButtonCallbacks {
  onCapture: (article: HTMLElement) => void
  onOpenToolbar: (article: HTMLElement) => void
  shouldOpenToolbar: () => boolean
}

/**
 * 为页面上每条推文挂载一个常驻的截图按钮。
 * 按钮是推文卡片的子元素（绝对定位），滚动时随推文移动。
 * X 的虚拟列表增删推文时由 MutationObserver 增量同步。
 */
export class TweetButtonManager {
  private readonly buttons = new Map<HTMLElement, HoverButtonHost>()
  private readonly patchedPositions = new Set<HTMLElement>()
  private readonly headerReservations = new Map<HTMLElement, HeaderReservation>()
  private observer: MutationObserver | null = null
  private scanTimer: number | null = null
  private active = false
  private uiHidden = false

  constructor(private readonly callbacks: TweetButtonCallbacks) {}

  start(): void {
    if (this.active) return
    this.active = true
    this.observer = new MutationObserver(() => this.scheduleScan())
    if (document.body) {
      this.observer.observe(document.body, { childList: true, subtree: true })
    }
    this.scheduleScan()
  }

  stop(): void {
    this.active = false
    this.observer?.disconnect()
    this.observer = null
    if (this.scanTimer !== null) {
      window.clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    for (const [article, host] of this.buttons) {
      host.detach()
      this.restorePosition(article)
    }
    this.buttons.clear()
  }

  setHidden(hidden: boolean): void {
    this.uiHidden = hidden
    for (const host of this.buttons.values()) host.setHidden(hidden)

    // 界面隐藏时把让出的空间还回去，截图里才是 X 的原生排版
    if (hidden) {
      for (const article of Array.from(this.headerReservations.keys())) {
        this.releaseHeaderSpace(article)
      }
      return
    }
    for (const [article, host] of this.buttons) {
      if (article.isConnected) this.updatePosition(article, host)
    }
  }

  private scheduleScan(): void {
    if (!this.active || this.scanTimer !== null) return
    this.scanTimer = window.setTimeout(() => {
      this.scanTimer = null
      this.scan()
    }, SCAN_DELAY)
  }

  private scan(): void {
    if (!this.active) return
    const seen = new Set<HTMLElement>()
    for (const article of listTweets()) {
      seen.add(article)
      let host = this.buttons.get(article)
      if (!host) {
        host = new HoverButtonHost({
          onQuickCapture: () => this.callbacks.onCapture(article),
          onOpenToolbar: () => this.callbacks.onOpenToolbar(article),
          shouldOpenToolbar: () => this.callbacks.shouldOpenToolbar(),
        })
        this.buttons.set(article, host)
      }
      if (host.host.parentElement !== article) {
        this.mount(article, host)
      } else {
        this.updatePosition(article, host)
      }
    }
    for (const [article, host] of this.buttons) {
      if (seen.has(article) && article.isConnected) continue
      host.detach()
      this.restorePosition(article)
      this.buttons.delete(article)
    }
  }

  private mount(article: HTMLElement, host: HoverButtonHost): void {
    if (getComputedStyle(article).position === 'static') {
      article.style.position = 'relative'
      this.patchedPositions.add(article)
    }
    host.attach(article)
    this.updatePosition(article, host)
    host.setTheme(detectTheme())
  }

  private updatePosition(article: HTMLElement, host: HoverButtonHost): void {
    const articleRect = article.getBoundingClientRect()
    if (articleRect.width < 1) return
    // absolute 定位以 article 的 padding box 为原点
    const originLeft = articleRect.left + article.clientLeft
    const originTop = articleRect.top + article.clientTop

    // 首选 header 行按钮左侧；该位置被「关注」等按钮占用时（例如详情页主推文）
    // 会让开并停靠到操作栏末尾按钮右侧的空白处。
    const anchor = queryOwned<HTMLElement>(article, TWEET_HEADER_ANCHOR_SELECTOR)[0] ?? null
    if (anchor) {
      const headerSpot = this.headerSpot(article, anchor, originLeft, originTop)
      if (
        headerSpot &&
        !this.hitsTweetControl(article, originLeft + headerSpot.left, originTop + headerSpot.top)
      ) {
        // 名字、账号、时间铺满时会把按钮压在下面，先让 header 文字让出这块空间
        this.reserveHeaderSpace(article, anchor)
        this.applySpot(host, headerSpot)
        return
      }
    }
    this.releaseHeaderSpace(article)

    const actionSpot = this.actionSpot(article, originLeft, originTop)
    if (
      actionSpot &&
      !this.hitsTweetControl(article, originLeft + actionSpot.left, originTop + actionSpot.top)
    ) {
      this.applySpot(host, actionSpot)
      return
    }

    // 操作按钮尚未渲染时的回退位置
    host.setPosition(TOP_OFFSET, Math.max(8, articleRect.width - BUTTON_SIZE - RIGHT_OFFSET))
    host.setTheme(detectTheme())
  }

  private applySpot(host: HoverButtonHost, spot: DockSpot): void {
    // 新版头部按钮自带 margin-top:-8px，会比卡片顶部更高；
    // 允许 top 为负值，按钮才能和「更多」图标保持同一水平中心线。
    host.setPosition(spot.top, Math.max(CARD_INSET, spot.left))
    host.setTheme(detectTheme())
  }

  /**
   * header 行右侧按钮组（「解释这个帖子」/「更多」/「关注」等）左边的空白。
   * 「更多」按钮外面有一个独立的按钮组容器，取整组最左端再向左让开，
   * 这样详情页主推文里可能出现的「关注」按钮也不会被压住。
   * 经典版在「更多」按钮外面还有几层只包着它自己的容器（详情页的按钮组
   * 要向上三四层才是包含「订阅」的那层），因此从父容器开始向上找到
   * 真正包含其它头部按钮的容器；直到包含昵称的头部行还没有找到时，
   * 停靠左缘保持在最贴身的父容器，与只包一层时的行为一致。
   */
  private headerSpot(
    article: HTMLElement,
    anchor: HTMLElement,
    originLeft: number,
    originTop: number,
  ): DockSpot | null {
    const anchorRect = anchor.getBoundingClientRect()
    if (anchorRect.width < 1 || anchorRect.height < 1) return null

    const firstGroup = anchor.parentElement
    const nameAnchor = findNameAnchor(article)
    // 「更多」直接挂在包含昵称的容器里说明头部结构再次变化，退回操作栏停靠
    if (!firstGroup || firstGroup === article || (nameAnchor && firstGroup.contains(nameAnchor)))
      return null
    let group: HTMLElement = firstGroup

    let groupRect = group.getBoundingClientRect()
    if (groupRect.width < 1 || groupRect.height < 1) return null
    while (!containsOtherControl(group, anchor)) {
      const parent = group.parentElement
      if (!parent || parent === article || (nameAnchor && parent.contains(nameAnchor))) break
      group = parent
      const parentRect = group.getBoundingClientRect()
      if (parentRect.width < 1 || parentRect.height < 1) break
      groupRect = parentRect
    }

    // 直接用整个按钮组的左边界：组里可能是 <button>、[role=button]，
    // 也可能是按钮样式的 <a data-slot="xds-button">（例如「订阅」），
    // 不能只按标签名去找最左控件，否则会漏掉订阅按钮而压住它。
    return {
      left: groupRect.left - originLeft - BUTTON_SIZE - HEADER_GAP,
      top: anchorRect.top - originTop + (anchorRect.height - BUTTON_SIZE) / 2,
    }
  }

  private actionSpot(article: HTMLElement, originLeft: number, originTop: number): DockSpot | null {
    const like = queryOwned<HTMLElement>(article, TWEET_ACTION_LIKE_SELECTOR)[0]
    const group = like?.closest<HTMLElement>('[role="group"]')
    if (!group) return null
    const controls = group.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)
    // 取操作栏里最后一个真正渲染出来的按钮（分享），跳过无障碍用的隐藏节点
    let anchor: DOMRect | null = null
    for (let index = controls.length - 1; index >= 0; index -= 1) {
      const candidate = controls[index]?.getBoundingClientRect()
      if (candidate && candidate.width > 1 && candidate.height > 1) {
        anchor = candidate
        break
      }
    }
    if (!anchor) return null
    const left = anchor.right - originLeft + ACTION_GAP
    // 操作栏末尾按钮右侧没有足够空间时放弃该停靠点
    const paddingBoxWidth = article.clientWidth
    if (left + BUTTON_SIZE > paddingBoxWidth - CARD_INSET) return null
    return {
      left,
      top: anchor.top - originTop + (anchor.height - BUTTON_SIZE) / 2,
    }
  }

  /** 停靠点（视口坐标）是否与推文内按钮重叠 */
  private hitsTweetControl(
    article: HTMLElement,
    viewportLeft: number,
    viewportTop: number,
  ): boolean {
    const right = viewportLeft + BUTTON_SIZE
    const bottom = viewportTop + BUTTON_SIZE
    for (const control of queryOwned<HTMLElement>(article, CONTROL_SELECTOR)) {
      if (isOwnElement(control)) continue
      const rect = control.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      if (rect.right <= viewportLeft || rect.left >= right) continue
      if (rect.bottom <= viewportTop || rect.top >= bottom) continue
      return true
    }
    return false
  }

  /**
   * 让 header 行的「名字 + 账号 + 时间」容器在右侧留出按钮的位置。
   * 长用户名会像原生控件一样提前省略，而不是被绝对定位的按钮压住。
   */
  private reserveHeaderSpace(article: HTMLElement, anchor: HTMLElement): void {
    if (this.uiHidden) return
    const container = findHeaderTextContainer(article, anchor)
    const existing = this.headerReservations.get(article)
    if (existing && existing.element !== container) {
      // X 重渲染换掉了 header 节点，先恢复旧节点再记录新节点
      this.restoreHeaderReservation(existing)
      this.headerReservations.delete(article)
    }
    if (!container) return
    if (!this.headerReservations.has(article)) {
      this.headerReservations.set(article, {
        element: container,
        paddingRight: container.style.paddingRight,
      })
    }
    const reserve = `${HEADER_RESERVE}px`
    if (container.style.paddingRight !== reserve) container.style.paddingRight = reserve
  }

  private releaseHeaderSpace(article: HTMLElement): void {
    const record = this.headerReservations.get(article)
    if (!record) return
    this.headerReservations.delete(article)
    this.restoreHeaderReservation(record)
  }

  private restoreHeaderReservation(record: HeaderReservation): void {
    if (!record.element.isConnected) return
    if (record.paddingRight) record.element.style.paddingRight = record.paddingRight
    else record.element.style.removeProperty('padding-right')
  }

  private restorePosition(article: HTMLElement): void {
    this.releaseHeaderSpace(article)
    if (this.patchedPositions.delete(article) && article.isConnected) {
      article.style.removeProperty('position')
    }
  }
}

/** 容器里是否还有锚点按钮之外的、真实渲染出来的控件（如「订阅」） */
function containsOtherControl(container: HTMLElement, anchor: HTMLElement): boolean {
  for (const control of container.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
    if (control === anchor || isOwnElement(control)) continue
    const rect = control.getBoundingClientRect()
    if (rect.width > 1 && rect.height > 1) return true
  }
  return false
}

/**
 * header 行中承载「名字 · 账号 · 时间」的容器：
 * 找到昵称链接与右侧按钮行（Grok / 更多）最近的公共祖先，再取它下面包含昵称的那一支。
 * 时间线的头部是昵称+时间同一行，详情页则是头像+昵称一列，两种结构都能落到
 * 正确的分支上；给这一支加右内边距，就等于给悬浮按钮预留位置。
 */
function findHeaderTextContainer(article: HTMLElement, anchor: HTMLElement): HTMLElement | null {
  const userName = findNameAnchor(article)
  if (!userName || userName.contains(anchor)) return null

  let row: HTMLElement | null = userName.parentElement
  while (row && row !== article && !row.contains(anchor)) row = row.parentElement
  // 名字与按钮不在同一个 header 容器里（如引用推文、特殊卡片）时不处理
  if (!row || row === article) return null

  let container: HTMLElement | null = userName
  while (container && container.parentElement !== row) container = container.parentElement
  if (!container || container.contains(anchor)) return null
  return container
}

function detectTheme(): 'light' | 'dark' {
  try {
    const background = getComputedStyle(document.body).backgroundColor
    const match = background.match(/\d+(?:\.\d+)?/g)
    if (!match || match.length < 3) return 'light'
    const r = Number(match[0] ?? 0)
    const g = Number(match[1] ?? 0)
    const b = Number(match[2] ?? 0)
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return luminance < 0.5 ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}
