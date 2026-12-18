// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { applyBuiltinFilters } from './dom-filter'

function setup(html: string): HTMLElement {
  document.body.innerHTML = html
  const article = document.querySelector<HTMLElement>('article[data-testid="tweet"]')
  if (!article) throw new Error('fixture 缺少主推文 article')
  return article
}

const NEW_VERSION_ACTION_BAR = `
  <article data-testid="tweet">
    <div role="group">
      <div><button aria-label="回复"><svg><use href="#icon-reply"></use></svg>67</button></div>
      <div><button aria-label="转帖"><svg><use href="#icon-repost"></use></svg>2</button></div>
      <div><button aria-label="点赞"><svg><use href="#icon-heart"></use></svg>205</button></div>
      <div><button aria-label="浏览量"><svg><use href="#icon-bar-chart"></use></svg></button></div>
      <div><button aria-label="向 Grok 提问"><svg data-icon="icon-logo-grok"><path></path></svg></button></div>
      <div><button aria-label="收藏"><svg><use href="#icon-bookmark"></use></svg></button></div>
      <button aria-label="分享"><svg><use href="#icon-share-ios"></use></svg></button>
    </div>
  </article>
`

describe('applyBuiltinFilters 隐藏 Grok/收藏/分享按钮', () => {
  it('开启时隐藏 Grok、收藏、分享按钮，保留回复/转帖/点赞/浏览量', () => {
    const article = setup(NEW_VERSION_ACTION_BAR)
    const records = applyBuiltinFilters(article, true)
    const buttons = Array.from(article.querySelectorAll('button'))
    const isHidden = (button: Element) => (button as HTMLElement).style.display === 'none'

    expect(records).toHaveLength(3)
    expect(isHidden(buttons[0]!)).toBe(false)
    expect(isHidden(buttons[1]!)).toBe(false)
    expect(isHidden(buttons[2]!)).toBe(false)
    expect(isHidden(buttons[3]!)).toBe(false)
    expect(isHidden(buttons[4]!)).toBe(true)
    expect(isHidden(buttons[5]!)).toBe(true)
    expect(isHidden(buttons[6]!)).toBe(true)
  })

  it('关闭（默认）时不隐藏任何操作按钮', () => {
    const article = setup(NEW_VERSION_ACTION_BAR)
    const records = applyBuiltinFilters(article)
    expect(records).toHaveLength(0)
    for (const button of article.querySelectorAll('button')) {
      expect((button as HTMLElement).style.display).toBe('')
    }
  })

  it('经典版隐藏 Grok、收藏与分享，保留浏览量', () => {
    const article = setup(`
      <article data-testid="tweet">
        <div role="group">
          <div><button data-testid="reply">67</button></div>
          <div><button data-testid="retweet">2</button></div>
          <div><button data-testid="like">205</button></div>
          <div><button data-testid="views">1,234</button></div>
          <div><button aria-label="Ask Grok about this post"><svg><path></path></svg></button></div>
          <div><button data-testid="bookmark"></button></div>
          <div><button data-testid="share"></button></div>
        </div>
      </article>
    `)
    const records = applyBuiltinFilters(article, true)
    expect(records).toHaveLength(3)
    const byTestId = (id: string) =>
      (article.querySelector(`[data-testid="${id}"]`) as HTMLElement).style.display
    expect(byTestId('reply')).toBe('')
    expect(byTestId('like')).toBe('')
    expect(byTestId('views')).toBe('')
    expect(byTestId('bookmark')).toBe('none')
    expect(byTestId('share')).toBe('none')
    const grok = article.querySelector<HTMLElement>('button[aria-label*="Grok"]')
    expect(grok?.style.display).toBe('none')
  })

  it('Grok 按钮的几种形态都能识别（use 图标 / role=button / engagement 包装）', () => {
    const article = setup(`
      <article data-testid="tweet">
        <div role="group">
          <div><button data-testid="like">205</button></div>
          <a role="button" aria-label="Ask Grok"><svg><use href="#icon-grok"></use></svg></a>
          <div role="button" aria-label="向 Grok 提问"><svg data-icon="icon-logo-grok"><path></path></svg></div>
          <div data-engagement-action="grok"><button><svg><path></path></svg></button></div>
          <div><button data-testid="bookmark"></button></div>
          <div><button data-testid="share"></button></div>
        </div>
      </article>
    `)
    const records = applyBuiltinFilters(article, true)
    expect(records).toHaveLength(5)
    const byTestId = (id: string) =>
      (article.querySelector(`[data-testid="${id}"]`) as HTMLElement).style.display
    expect(byTestId('like')).toBe('')
    expect(byTestId('bookmark')).toBe('none')
    expect(byTestId('share')).toBe('none')
    const grokLink = article.querySelector<HTMLElement>('a[aria-label*="Grok"]')
    expect(grokLink?.style.display).toBe('none')
    const grokRoleButton = article.querySelector<HTMLElement>('div[role="button"]')
    expect(grokRoleButton?.style.display).toBe('none')
    const grokWrapper = article.querySelector<HTMLElement>('[data-engagement-action="grok"]')
    expect(grokWrapper?.style.display).toBe('none')
  })
})
