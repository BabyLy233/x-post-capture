import { describe, expect, it, vi } from 'vitest'

vi.mock('wxt/browser', () => ({
  browser: { storage: { local: { get: vi.fn(), set: vi.fn() } } },
}))

import { normalizeSettings } from './settings-store'

describe('normalizeSettings', () => {
  it('旧字段 hideViewsBookmarkShare 的已存值迁移到 hideGrokBookmarkShare', () => {
    expect(normalizeSettings({ hideViewsBookmarkShare: true }).hideGrokBookmarkShare).toBe(true)
    expect(normalizeSettings({ hideViewsBookmarkShare: false }).hideGrokBookmarkShare).toBe(false)
  })

  it('新字段存在时以新字段为准', () => {
    expect(
      normalizeSettings({ hideGrokBookmarkShare: false, hideViewsBookmarkShare: true })
        .hideGrokBookmarkShare,
    ).toBe(false)
    expect(normalizeSettings({ hideGrokBookmarkShare: true }).hideGrokBookmarkShare).toBe(true)
  })

  it('两个字段都没有时默认关闭', () => {
    expect(normalizeSettings({}).hideGrokBookmarkShare).toBe(false)
    expect(normalizeSettings(null).hideGrokBookmarkShare).toBe(false)
  })
})
