/**
 * 背景色解析与选取。
 *
 * 时间线里的推文外层（cellInnerDiv）带悬停背景 rgba(0,0,0,0.03)：
 * 直接把第一个 alpha>0 的颜色当留白填充色，Canvas 上得到的将是
 * 近透明像素（alpha≈8），在深色背景下看就是一圈黑边；把它与页面底色
 * 合成也会出问题——测量时鼠标正悬停在推文上，但截图渲染前鼠标可能已经
 * 移开或页面已经滚动，悬停色消失，合成出的 247 灰边就会和截图内 255 的
 * 白底之间留下接缝。因此留白色只取第一个不透明层（静止状态的页面背景）。
 */
export interface RgbaColor {
  r: number
  g: number
  b: number
  a: number
}

/** 解析 rgb()/rgba()（含空格与斜杠的现代语法），失败返回 null */
export function parseCssColor(color: string): RgbaColor | null {
  const match = color.trim().match(/^rgba?\((.+)\)$/i)
  if (!match?.[1]) return null
  const inner = match[1]
  let channelParts: string[]
  let alphaPart: string | undefined
  if (inner.includes(',')) {
    const parts = inner.split(',').map((part) => part.trim())
    channelParts = parts.slice(0, 3)
    alphaPart = parts[3]
  } else {
    const [channels, alpha] = inner.split('/').map((part) => part.trim())
    channelParts = channels?.split(/\s+/) ?? []
    alphaPart = alpha
  }
  if (channelParts.length !== 3) return null
  const channels = channelParts.map(parseChannel)
  if (channels.some((value) => value === null)) return null
  const alpha = alphaPart === undefined ? 1 : parseAlpha(alphaPart)
  if (alpha === null) return null
  return { r: channels[0]!, g: channels[1]!, b: channels[2]!, a: alpha }
}

function parseChannel(part: string): number | null {
  const value = Number.parseFloat(part)
  if (Number.isNaN(value)) return null
  const resolved = part.endsWith('%') ? (value / 100) * 255 : value
  return Math.min(255, Math.max(0, resolved))
}

function parseAlpha(part: string): number | null {
  const value = Number.parseFloat(part)
  if (Number.isNaN(value)) return null
  const resolved = part.endsWith('%') ? value / 100 : value
  return Math.min(1, Math.max(0, resolved))
}

/**
 * 从元素向上收集到的背景色（最近的在前）中取第一个不透明颜色。
 * 半透明层（典型为时间线的悬停背景）一律跳过；没有任何不透明层时以白色兜底。
 */
export function firstOpaqueBackgroundColor(colorsTopFirst: readonly string[]): string {
  for (const color of colorsTopFirst) {
    const parsed = parseCssColor(color)
    if (!parsed || parsed.a < 1) continue
    const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value)))
    return `rgb(${channel(parsed.r)}, ${channel(parsed.g)}, ${channel(parsed.b)})`
  }
  return 'rgb(255, 255, 255)'
}
