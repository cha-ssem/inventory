import { test, expect } from '@playwright/test'
import { loadInspectionSample, loadSample } from './helpers.js'

// 입출고 이력 표: 9칸 그대로, 메모만 「…」로 줄이고 눌러서 펼친다. 어떤 너비에서도 가로 스크롤 막대가 없다.
const LONG_MEMO = '2라인 금형 교체 작업 중 긴급 출고. 다음 주 월요일까지 동일 수량 추가 입고 예정이며 품질팀 확인 완료'

const longMemo = (page) => page.locator('.tx-memo', { hasText: '2라인 금형 교체' })

const overflowOf = (page) =>
  page.evaluate(() => {
    const wrap = document.querySelector('.table-area .table-wrap')
    return { table: wrap.scrollWidth - wrap.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth }
  })

// 가장 최근 기록에 긴 메모를 넣는다 (대시보드 최근 10건에도 나오게)
const withLongMemo = async (page) => {
  await page.evaluate((memo) => {
    const key = 'samkwang-inventory:v1'
    const state = JSON.parse(localStorage.getItem(key))
    const newest = state.transactions.reduce((a, b) => (b.createdAt > a.createdAt ? b : a))
    localStorage.setItem(key, JSON.stringify({ ...state, transactions: state.transactions.map((t) => (t.id === newest.id ? { ...t, memo } : t)) }))
  }, LONG_MEMO)
}

test.beforeEach(async ({ page }) => {
  await loadSample(page)
  await loadInspectionSample(page)
  await withLongMemo(page)
  await page.reload() // 앱이 저장소를 다시 읽게
})

for (const width of [1440, 1280, 1024]) {
  test(`${width}px: 9칸 표 그대로, 가로 스크롤 없이 메모만 줄인다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#/history')
    await expect(page.locator('.tx-table thead th')).toHaveText(['일시', '구분', '품번', '품명', '수량', '거래처·사용처', '작업자', '메모', '상태'])
    await expect(page.locator('.tx-table tbody tr').first().locator('td').first()).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    expect(await overflowOf(page)).toEqual({ table: 0, page: 0 })
    const memo = longMemo(page)
    await expect(memo).toHaveText(LONG_MEMO)
    const truncated = await memo.evaluate((el) => el.scrollWidth > el.clientWidth)
    expect(truncated).toBe(true)
  })
}

test('메모를 누르면 펼쳐 전체를 보여 주고, 다시 누르면 접는다 (표를 다시 그려도 동작)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/history')
  const memo = longMemo(page)
  const heightOf = () => memo.evaluate((el) => el.getBoundingClientRect().height)
  const closed = await heightOf()
  await memo.click()
  await expect(memo).toHaveAttribute('aria-expanded', 'true')
  expect(await heightOf()).toBeGreaterThan(closed * 1.5)
  await memo.click()
  await expect(memo).toHaveAttribute('aria-expanded', 'false')
  // 걸러서 표를 다시 그린 뒤에도 펼칠 수 있다
  await page.getByLabel('구분').selectOption('OUT')
  await page.getByLabel('구분').selectOption('')
  await longMemo(page).click()
  await expect(longMemo(page)).toHaveAttribute('aria-expanded', 'true')
})

test('태블릿(800px): 기록마다 카드, 가로로 넘치지 않고 메모를 펼칠 수 있다', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 })
  await page.goto('/#/history')
  await expect(page.locator('.tx-table tbody tr').first()).toHaveCSS('display', 'flex')
  expect(await overflowOf(page)).toEqual({ table: 0, page: 0 })
  await longMemo(page).click()
  await expect(longMemo(page)).toHaveAttribute('aria-expanded', 'true')
})

test('대시보드의 최근 입출고도 같은 표, 메모를 펼칠 수 있다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/#/')
  const memo = longMemo(page)
  await memo.click()
  await expect(memo).toHaveAttribute('aria-expanded', 'true')
})
