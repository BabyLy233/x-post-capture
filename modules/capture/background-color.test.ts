import { describe, expect, it } from 'vitest'

import { compositeBackgroundColors, parseCssColor } from './background-color'

describe('compositeBackgroundColors', () => {
  it('合成时间线悬停色与白色页面背景，得到不透明留白色', () => {
    // rgba(0,0,0,0.03) 覆盖在 rgb(255,255,255) 上：255 * 0.97 = 247.35 -> 247
    expect(
      compositeBackgroundColors(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.03)', 'rgb(255, 255, 255)']),
    ).toBe('rgb(247, 247, 247)')
  })

  it('只有不透明层时直接返回该颜色', () => {
    expect(compositeBackgroundColors(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'])).toBe(
      'rgb(255, 255, 255)',
    )
  })

  it('合成深色模式下的悬停色', () => {
    // rgba(217,217,217,0.03) 覆盖在 rgb(0,0,0) 上：217 * 0.03 = 6.51 -> 7
    expect(compositeBackgroundColors(['rgba(217, 217, 217, 0.03)', 'rgb(0, 0, 0)'])).toBe(
      'rgb(7, 7, 7)',
    )
  })

  it('多层半透明颜色按从下往上的顺序合成', () => {
    // 蓝 50% 覆盖白 -> (127.5, 127.5, 255)，再红 50% 覆盖 -> (191.25, 63.75, 127.5)
    expect(
      compositeBackgroundColors([
        'rgba(255, 0, 0, 0.5)',
        'rgba(0, 0, 255, 0.5)',
        'rgb(255, 255, 255)',
      ]),
    ).toBe('rgb(191, 64, 128)')
  })

  it('没有任何颜色时以白色兜底', () => {
    expect(compositeBackgroundColors([])).toBe('rgb(255, 255, 255)')
    expect(compositeBackgroundColors(['rgba(0, 0, 0, 0)'])).toBe('rgb(255, 255, 255)')
  })

  it('只有半透明层时合成到白色上', () => {
    expect(compositeBackgroundColors(['rgba(0, 0, 0, 0.03)'])).toBe('rgb(247, 247, 247)')
  })
})

describe('parseCssColor', () => {
  it('解析逗号语法与现代空格斜杠语法', () => {
    expect(parseCssColor('rgba(15, 20, 25, 0.1)')).toEqual({ r: 15, g: 20, b: 25, a: 0.1 })
    expect(parseCssColor('rgb(255 255 255 / 50%)')).toEqual({ r: 255, g: 255, b: 255, a: 0.5 })
    expect(parseCssColor('rgb(255, 255, 255)')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
  })

  it('解析百分比通道', () => {
    expect(parseCssColor('rgb(100%, 0%, 0%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
  })

  it('无法解析时返回 null', () => {
    expect(parseCssColor('transparent')).toBeNull()
    expect(parseCssColor('currentcolor')).toBeNull()
    expect(parseCssColor('')).toBeNull()
  })
})
