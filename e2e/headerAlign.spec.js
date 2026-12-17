import { test, expect } from '@playwright/test'

// 첫 메뉴(입출고 대시보드) 글자의 왼쪽 끝이 본문(화면 제목) 왼쪽 끝과 같은 위치에서 시작한다
const offsets = (page) =>
  page.evaluate(() => {
    const link = document.querySelector('.app-nav a')
    const textLeft = link.getBoundingClientRect().left + parseFloat(getComputedStyle(link).paddingLeft)
    const h1 = document.querySelector('main h1').getBoundingClientRect().left
    const brand = document.querySelector('.brand').getBoundingClientRect().left
    return { menu: textLeft - h1, brand: brand - h1 }
  })

for (const width of [1440, 1280, 1024]) {
  test(`${width}px: 첫 메뉴와 제목이 본문 시작 위치에 맞춰진다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/#/')
    await expect(page.locator('main h1')).toHaveText('입출고 대시보드')
    const o = await offsets(page)
    expect(Math.abs(o.menu)).toBeLessThanOrEqual(1)
    expect(Math.abs(o.brand)).toBeLessThanOrEqual(1)
  })
}
