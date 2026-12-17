import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

// 보고서 목록·보고서 화면의 배치 (긴 제목·여러 현장)
const lastMonth = () => {
  const d = new Date()
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
}

const newReport = async (page, fill) => {
  await page.goto('/#/reports')
  await page.getByRole('button', { name: '새 보고서' }).click()
  const dialog = page.getByRole('dialog')
  await fill(dialog)
  await dialog.getByRole('button', { name: '초안 만들기' }).click()
  await expect(page.getByTestId('report-sheet')).toBeVisible()
}

const weekly = (dialog) => dialog.getByLabel('기간 *').selectOption('WEEKLY')
const operation = async (dialog) => {
  await dialog.getByLabel('보고서 종류 *').selectOption('OPERATION')
  await dialog.getByLabel('시설 *').selectOption({ label: '누리 SRF 생산시설' })
  await dialog.getByLabel('월 *').fill(lastMonth())
}

const finalize = async (page) => {
  await page.getByRole('button', { name: '확정', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '확정' }).click()
  await expect(page.locator('.page-head .badge-rp-FINALIZED')).toBeVisible()
}

test.describe('보고서 화면 배치', () => {
  for (const width of [1280, 1024, 800]) {
    test(`${width}px: 보고서 목록에 가로 스크롤막대가 생기지 않고, 고친 일시는 한 줄`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await loadInspectionSample(page)
      await newReport(page, weekly)
      await newReport(page, operation)
      await newReport(page, (d) => d.getByLabel('기간 *').selectOption('MONTHLY'))
      await page.goto('/#/reports')
      const wrap = page.locator('.table-wrap')
      await expect(wrap.locator('tbody tr')).toHaveCount(3)
      const { scroll, client } = await wrap.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      expect(scroll).toBeLessThanOrEqual(client)
      // 고친 일시 글자가 차지하는 줄 수 (글자 상자의 서로 다른 윗선 개수)
      const lines = await wrap.locator('tbody td:last-child').evaluateAll((cells) =>
        cells.map((c) => {
          const range = document.createRange()
          range.selectNodeContents(c)
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
        }),
      )
      lines.forEach((n) => expect(n).toBe(1))
    })
  }

  for (const width of [1280, 1024]) {
    test(`${width}px: 제목이 길어 단추가 다음 줄로 내려가도 오른쪽에 붙는다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await loadInspectionSample(page)
      await newReport(page, operation)
      await finalize(page)
      const head = await page.locator('.page-head').boundingBox()
      const actions = await page.locator('.page-head .actions').boundingBox()
      const submit = await page.getByRole('button', { name: '제출 (시트 기록·메일)' }).boundingBox()
      expect(Math.abs(head.x + head.width - (submit.x + submit.width))).toBeLessThanOrEqual(1)
      expect(actions.x).toBeGreaterThan(head.x + 1)
    })
  }
})
