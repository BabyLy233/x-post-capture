import { describe, expect, it } from 'vitest'

import { firstOpaqueBackgroundColor, parseCssColor } from './background-color'

describe('firstOpaqueBackgroundColor', () => {
  it('跳过时间线悬停半透明色，取下层不透明页面背景', () => {
    // 测量时鼠标在推文上触发 rgba(0,0,0,0.03)，但截图渲染时悬停可能已消失，
    // 把它算进留白会得到 247 灰边配 255 白底的接缝，应直接取页面白色
    expect(
      firstOpaqueBackgroundColor(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.03)', 'rgb(255, 255, 255)']),
    ).toBe('rgb(255, 255, 255)')
  })

  it('深色模式跳过半透明悬停色取黑色页面背景', () => {
    expect(firstOpaqueBackgroundColor(['rgba(217, 217, 217, 0.03)', 'rgb(0, 0, 0)'])).toBe(
      'rgb(0, 0, 0)',
    )
  })

  it('多层半透明颜色全部跳过，取第一个不透明层', () => {
    expect(
      firstOpaqueBackgroundColor([
        'rgba(255, 0, 0, 0.5)',
        'rgba(0, 0, 255, 0.5)',
        'rgb(255, 255, 255)',
      ]),
    ).toBe('rgb(255, 255, 255)')
  })

  it('不透明层直接返回其颜色', () => {
    expect(firstOpaqueBackgroundColor(['rgb(21, 32, 43)'])).toBe('rgb(21, 32, 43)')
    expect(firstOpaqueBackgroundColor(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'])).toBe(
      'rgb(255, 255, 255)',
    )
  })

  it('没有任何不透明层时以白色兜底', () => {
    expect(firstOpaqueBackgroundColor([])).toBe('rgb(255, 255, 255)')
    expect(firstOpaqueBackgroundColor(['rgba(0, 0, 0, 0.03)'])).toBe('rgb(255, 255, 255)')
    expect(firstOpaqueBackgroundColor(['rgba(0, 0, 0, 0)'])).toBe('rgb(255, 255, 255)')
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
