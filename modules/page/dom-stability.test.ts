// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { restoreAllMasks } from '../filter/dom-filter'

import { suppressTranslucentAncestorBackgrounds } from './dom-stability'

describe('suppressTranslucentAncestorBackgrounds', () => {
  it('临时透明化悬停半透明背景层，不动不透明层，恢复后还原原样式', () => {
    document.body.innerHTML = `
      <div id="column" style="background-color: rgb(255, 255, 255)">
        <div id="cell" style="background-color: rgba(0, 0, 0, 0.03)">
          <article id="tweet"><p>推文</p></article>
        </div>
      </div>
    `
    const article = document.querySelector<HTMLElement>('#tweet')!
    const cell = document.querySelector<HTMLElement>('#cell')!
    const column = document.querySelector<HTMLElement>('#column')!

    const records = suppressTranslucentAncestorBackgrounds(article)

    expect(records).toHaveLength(1)
    expect(records[0]?.element).toBe(cell)
    expect(cell.style.getPropertyValue('background-color')).toBe('transparent')
    expect(cell.style.getPropertyPriority('background-color')).toBe('important')
    expect(column.style.getPropertyValue('background-color')).toBe('rgb(255, 255, 255)')

    restoreAllMasks(records)
    expect(cell.style.getPropertyValue('background-color')).toBe('rgba(0, 0, 0, 0.03)')
  })

  it('没有半透明背景层时不做任何处理', () => {
    document.body.innerHTML = `
      <div style="background-color: rgb(0, 0, 0)">
        <article id="tweet"><p>推文</p></article>
      </div>
    `
    const article = document.querySelector<HTMLElement>('#tweet')!
    expect(suppressTranslucentAncestorBackgrounds(article)).toHaveLength(0)
  })
})
