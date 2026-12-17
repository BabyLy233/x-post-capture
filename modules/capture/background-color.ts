/**
 * 背景色解析与合成。
 *
 * 时间线里的推文外层（cellInnerDiv）带悬停背景 rgba(0,0,0,0.03)：
 * 直接把第一个 alpha>0 的颜色当留白填充色，Canvas 上得到的将是
 * 近透明像素（alpha≈8），在深色背景下看就是一圈黑边。因此这里把
 * 祖先链上的颜色按 alpha 合成成最终的不透明颜色再返回。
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

function over(front: RgbaColor, back: RgbaColor): RgbaColor {
  const a = front.a + back.a * (1 - front.a)
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 }
  const mix = (fg: number, bg: number) => (fg * front.a + bg * back.a * (1 - front.a)) / a
  return { r: mix(front.r, back.r), g: mix(front.g, back.g), b: mix(front.b, back.b), a }
}

/**
 * 把从元素向上收集到的背景色（最近的在前）合成成不透明颜色。
 * 没有任何不透明层时以白色兜底。
 */
export function compositeBackgroundColors(colorsTopFirst: readonly string[]): string {
  const layers: RgbaColor[] = []
  for (const color of colorsTopFirst) {
    const parsed = parseCssColor(color)
    if (parsed && parsed.a > 0) layers.push(parsed)
  }
  let result: RgbaColor = { r: 255, g: 255, b: 255, a: 1 }
  // 从最底层往上逐层覆盖：layers[0] 是最靠近元素的顶层，最后叠加
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    result = over(layers[index]!, result)
  }
  const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value)))
  return `rgb(${channel(result.r)}, ${channel(result.g)}, ${channel(result.b)})`
}
