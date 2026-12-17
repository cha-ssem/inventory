import { test, expect } from '@playwright/test'

for (const width of [412, 360]) {
  test(`${width}px 휴대폰: 첫 메뉴 글자가 본문 시작 위치에 맞춰진다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/#/')
    await expect(page.locator('main h1')).toHaveText('입출고 대시보드')
    const menu = await page.evaluate(() => {
      const link = document.querySelector('.app-nav a')
      const textLeft = link.getBoundingClientRect().left + parseFloat(getComputedStyle(link).paddingLeft)
      return textLeft - document.querySelector('main h1').getBoundingClientRect().left
    })
    expect(Math.abs(menu)).toBeLessThanOrEqual(1)
  })
}
