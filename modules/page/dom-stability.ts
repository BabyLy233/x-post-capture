import { parseCssColor } from '../capture/background-color'
import { applyTransparentBackground, type MaskRecord } from '../filter/dom-filter'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

export async function waitFrames(count = 2): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await nextFrame()
  }
}

/**
 * 等待目标子树短暂安静下来。X 页面持续有动画时，安静期无法满足，
 * 由 maxWait 兜底，避免无限等待。
 */
export async function waitForDomStability(
  root: Node,
  options: { quietMs?: number; maxWaitMs?: number } = {},
): Promise<void> {
  const quietMs = options.quietMs ?? 180
  const maxWaitMs = options.maxWaitMs ?? 1200
  await new Promise<void>((resolve) => {
    let finished = false
    let quietTimer: ReturnType<typeof setTimeout> | null = null

    const finish = () => {
      if (finished) return
      finished = true
      observer.disconnect()
      if (quietTimer) clearTimeout(quietTimer)
      clearTimeout(maxTimer)
      resolve()
    }

    const bump = () => {
      if (quietTimer) clearTimeout(quietTimer)
      quietTimer = setTimeout(finish, quietMs)
    }

    const observer = new MutationObserver(bump)
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
    const maxTimer = setTimeout(finish, maxWaitMs)
    bump()
  })
}

export async function waitForFonts(timeoutMs = 2000): Promise<void> {
  if (!('fonts' in document) || !document.fonts) return
  try {
    await Promise.race([document.fonts.ready, delay(timeoutMs)])
  } catch {
    // 字体加载失败不应阻塞截图
  }
}

/**
 * 等待推文内图片加载完成，超时后放弃等待但不会阻断流程。
 */
export async function waitForImages(root: ParentNode, timeoutMs = 2500): Promise<void> {
  const images = Array.from(root.querySelectorAll('img')).filter(
    (img): img is HTMLImageElement => img instanceof HTMLImageElement && !img.complete,
  )
  if (images.length === 0) return
  const waiting = Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          const done = () => {
            img.removeEventListener('load', done)
            img.removeEventListener('error', done)
            resolve()
          }
          img.addEventListener('load', done, { once: true })
          img.addEventListener('error', done, { once: true })
        }),
    ),
  )
  await Promise.race([waiting, delay(timeoutMs)])
}

/**
 * 等待推文内视频的首帧可渲染（readyState>=1），超时后放弃但不阻断流程。
 * 视频默认懒加载，滚动拼接分段截图时若首帧未到会截到黑块。
 */
export async function waitForVideos(root: ParentNode, timeoutMs = 900): Promise<void> {
  const videos = Array.from(root.querySelectorAll('video')).filter(
    (video): video is HTMLVideoElement => video instanceof HTMLVideoElement && video.readyState < 1,
  )
  if (videos.length === 0) return
  const waiting = Promise.all(
    videos.map(
      (video) =>
        new Promise<void>((resolve) => {
          const done = () => {
            video.removeEventListener('loadeddata', done)
            video.removeEventListener('canplay', done)
            video.removeEventListener('error', done)
            resolve()
          }
          video.addEventListener('loadeddata', done, { once: true })
          video.addEventListener('canplay', done, { once: true })
          video.addEventListener('error', done, { once: true })
          if (video.readyState >= 1) done()
        }),
    ),
  )
  await Promise.race([waiting, delay(timeoutMs)])
}

/** 截图前统一的页面稳定检查 */
export async function preparePageForCapture(root: Element): Promise<void> {
  await waitFrames(2)
  await Promise.all([waitForFonts(), waitForImages(root), waitForVideos(root)])
  await waitForDomStability(root)
  await waitFrames(1)
}

/**
 * 截图期间临时去掉祖先链上的半透明背景层（典型为时间线的悬停背景）。
 * 不透明层和完全透明层不动；既保证截图内底色是静止状态的页面背景，
 * 也让按不透明背景色补充的留白与内底色严格一致、无接缝。
 * 返回的记录由调用方在截图结束后用 restoreAllMasks 还原。
 */
export function suppressTranslucentAncestorBackgrounds(article: HTMLElement): MaskRecord[] {
  const records: MaskRecord[] = []
  let node: HTMLElement | null = article
  while (node && node !== document.body) {
    const color = parseCssColor(getComputedStyle(node).backgroundColor)
    if (color && color.a > 0 && color.a < 1) {
      records.push(applyTransparentBackground(node, 'rule'))
    }
    node = node.parentElement
  }
  return records
}

export { delay }
