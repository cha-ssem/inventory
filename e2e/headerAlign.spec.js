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

// 설정은 메뉴 줄이 아니라 첫 줄 오른쪽, 시트 연결 배지 바로 왼쪽에 있다 (배지가 없으면 오른쪽 끝)
for (const width of [1440, 412, 360]) {
  test(`${width}px: 설정은 시트 연결 배지 왼쪽, 제목과 같은 줄`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/#/')
    const settings = page.locator('.header-tools').getByRole('link', { name: '설정' })
    await expect(settings).toBeVisible()
    await expect(page.locator('.app-nav').getByRole('link', { name: '설정' })).toHaveCount(0)
    const m = await page.evaluate(() => {
      const badge = document.getElementById('sync-badge')
      const box = (el) => el.getBoundingClientRect()
      const alone = box(document.querySelector('.header-settings'))
      badge.hidden = false
      badge.textContent = '시트 연결됨'
      return { alone, settings: box(document.querySelector('.header-settings')), badge: box(badge), brand: box(document.querySelector('.brand-text')), width: document.documentElement.clientWidth }
    })
    const center = (b) => b.top + b.height / 2
    expect(m.settings.right).toBeLessThanOrEqual(m.badge.left)
    expect(m.badge.left - m.settings.right).toBeLessThan(24)
    expect(Math.abs(center(m.settings) - center(m.badge))).toBeLessThanOrEqual(2)
    expect(m.settings.left - m.brand.right).toBeGreaterThanOrEqual(8)
    expect(m.alone.right).toBeGreaterThan(m.width - 40)
    await settings.click()
    await expect(page).toHaveURL(/#\/settings/)
    await expect(settings).toHaveClass(/active/)
    await expect(settings).toHaveAttribute('aria-current', 'page')
  })
}

// 메뉴 줄은 본문 너비에 맞춰 늘어선다: 첫 메뉴(입출고 대시보드) 글자는 본문 시작선, 마지막 메뉴(보고서) 글자는 본문 끝선
for (const width of [1440, 1280, 1024]) {
  test(`${width}px: 입출고 대시보드부터 보고서까지 본문 너비에 맞춤 정렬`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/#/')
    const m = await page.evaluate(() => {
      const links = [...document.querySelectorAll('.app-nav a')]
      const pad = (el, side) => parseFloat(getComputedStyle(el)[side])
      const [first, last, main, nav] = [links[0], links.at(-1), document.querySelector('main'), document.querySelector('.app-nav')]
      return {
        last: last.textContent.trim(),
        firstText: first.getBoundingClientRect().left + pad(first, 'paddingLeft'),
        lastText: last.getBoundingClientRect().right - pad(last, 'paddingRight'),
        left: main.getBoundingClientRect().left + pad(main, 'paddingLeft'),
        right: main.getBoundingClientRect().right - pad(main, 'paddingRight'),
        tops: new Set(links.map((a) => Math.round(a.getBoundingClientRect().top))).size,
        overflow: nav.scrollWidth - nav.clientWidth,
      }
    })
    expect(m.last).toBe('보고서 관리')
    expect(Math.abs(m.firstText - m.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(m.lastText - m.right)).toBeLessThanOrEqual(1)
    expect(m.tops).toBe(1)
    expect(m.overflow).toBe(0)
  })
}

test('태블릿(800px): 메뉴가 넘치지 않고 입출고 / 확장 메뉴 두 줄', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 })
  await page.goto('/#/')
  const m = await page.evaluate(() => {
    const nav = document.querySelector('.app-nav')
    const top = (text) => [...nav.querySelectorAll('a')].find((a) => a.textContent.trim() === text).getBoundingClientRect().top
    return { overflow: nav.scrollWidth - nav.clientWidth, first: top('입출고 대시보드'), fac: top('현장점검 대시보드'), last: top('보고서 관리') }
  })
  expect(m.overflow).toBe(0)
  expect(m.fac).toBeGreaterThan(m.first)
  expect(m.last).toBe(m.fac)
})

test('태블릿(800px): 둘째 줄 첫 메뉴(현장점검 대시보드)도 본문 시작선', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 })
  await page.goto('/#/')
  const diff = await page.evaluate(() => {
    const [first, fac] = ['입출고 대시보드', '현장점검 대시보드'].map((t) => [...document.querySelectorAll('.app-nav a')].find((a) => a.textContent.trim() === t))
    return fac.getBoundingClientRect().left - first.getBoundingClientRect().left
  })
  expect(Math.abs(diff)).toBeLessThanOrEqual(1)
})
