// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { findIdentityElementsToBlur } from './tweet-metadata'

function blurredTexts(html: string): string[] {
  document.body.innerHTML = html
  const article = document.querySelector<HTMLElement>('article[data-testid="tweet"]')
  if (!article) throw new Error('fixture 缺少主推文 article')
  return findIdentityElementsToBlur(article).map((el) => el.textContent?.trim() ?? '')
}

describe('findIdentityElementsToBlur', () => {
  it('新版引用推文的纯文本昵称与 @账号也要打码（无链接、无 User-Name）', () => {
    const texts = blurredTexts(`
      <article data-testid="tweet">
        <a href="/zach"><span>Zach</span></a>
        <a href="/zach">@zach</a>
        <div data-testid="tweetText" dir="auto">真的吗</div>
        <div data-href="/waylybaye/status/2133469822088532276">
          <a href="/waylybaye/status/2133469822088532276"></a>
          <article>
            <div>
              <div>
                <div>
                  <div aria-hidden="true"><img alt="@waylybaye" /></div>
                  <div>
                    <span><div dir="auto">Baye</div></span>
                    <span><span>@waylybaye</span></span>
                  </div>
                </div>
                <span>18h</span>
              </div>
            </div>
            <div dir="auto" class="whitespace-pre-wrap">SSD 终于要降价了 <a href="https://x.com/someone">@someone</a></div>
          </article>
        </div>
      </article>
    `)
    expect(texts).toContain('Baye')
    expect(texts).toContain('@waylybaye')
    expect(texts).toContain('@someone')
    expect(texts).toContain('Zach')
    expect(texts).toContain('@zach')
    expect(texts).not.toContain('18h')
  })

  it('主推文头部为纯文本时昵称与 @账号也要打码', () => {
    const texts = blurredTexts(`
      <article data-testid="tweet">
        <div>
          <div><div dir="auto">Zach</div></div>
          <span><span>@zach</span></span>
          <span>6h</span>
        </div>
        <div dir="auto" class="whitespace-pre-wrap">主推文正文</div>
      </article>
    `)
    expect(texts).toContain('Zach')
    expect(texts).toContain('@zach')
    expect(texts).not.toContain('6h')
  })

  it('经典版引用容器的 User-Name 文本叶子仍要打码', () => {
    const texts = blurredTexts(`
      <article data-testid="tweet">
        <a href="/zach"><span>Zach</span></a>
        <a href="/zach">@zach</a>
        <div data-testid="tweetText">主推文正文</div>
        <div role="link">
          <div data-testid="User-Name">
            <span><span>Baye</span></span>
            <span><span>@waylybaye</span></span>
            <a href="/waylybaye/status/2133469822088532276"><span>18h</span></a>
          </div>
          <div data-testid="tweetText">引用正文</div>
        </div>
      </article>
    `)
    expect(texts).toContain('Baye')
    expect(texts).toContain('@waylybaye')
    expect(texts).not.toContain('18h')
  })
})
