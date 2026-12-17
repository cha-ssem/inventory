import { test, expect } from '@playwright/test'

// 첫 메뉴(입출고 대시보드) 글자는 본문(화면 제목) 시작선에 맞추고,
// 페이지 제목과 시트 연결 배지는 원래 자리(헤더 왼쪽 끝 · 오른쪽 끝, 같은 줄)에 둔다
const measure = (page) =>
  page.evaluate(() => {
    const badge = document.getElementById('sync-badge')
    badge.hidden = false
    badge.textContent = '시트 연결됨'
    const box = (el) => el.getBoundingClientRect()
    const link = document.querySelector('.app-nav a')
    return {
      menuText: box(link).left + parseFloat(getComputedStyle(link).paddingLeft),
      h1: box(document.querySelector('main h1')).left,
      brand: box(document.querySelector('.brand')),
      badge: box(badge),
      width: document.documentElement.clientWidth,
      pad: 1.25 * parseFloat(getComputedStyle(document.documentElement).fontSize), // 헤더 좌우 여백 1.25rem
    }
  })

for (const width of [1440, 1280, 1024]) {
  test(`${width}px: 첫 메뉴는 본문 시작선에, 제목과 배지는 원래 자리에`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/#/')
    await expect(page.locator('main h1')).toHaveText('입출고 대시보드')
    const m = await measure(page)
    expect(Math.abs(m.menuText - m.h1)).toBeLessThanOrEqual(1)
    expect(Math.abs(m.brand.left - m.pad)).toBeLessThanOrEqual(1)
    expect(Math.abs(m.badge.right - (m.width - m.pad))).toBeLessThanOrEqual(1)
    expect(Math.abs(m.badge.top + m.badge.height / 2 - (m.brand.top + m.brand.height / 2))).toBeLessThanOrEqual(2)
  })
}
