import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

const lastMonth = () => {
  const d = new Date()
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
}
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const newReport = async (page, fill) => {
  await page.goto('/#/reports')
  await page.getByRole('button', { name: '새 보고서' }).click()
  const dialog = page.getByRole('dialog')
  await fill(dialog)
  await dialog.getByRole('button', { name: '초안 만들기' }).click()
  await expect(page.getByTestId('report-sheet')).toBeVisible()
}

test('보고서 목록을 종류·제목·현장·상태·버전·고친 일시로 거르고, 필터 지우기로 되돌린다', async ({ page }) => {
  await loadInspectionSample(page)
  await newReport(page, (d) => d.getByLabel('기간 *').selectOption('WEEKLY'))
  await newReport(page, async (d) => {
    await d.getByLabel('보고서 종류 *').selectOption('OPERATION')
    await d.getByLabel('시설 *').selectOption({ label: '누리 SRF 생산시설' })
    await d.getByLabel('월 *').fill(lastMonth())
  })
  await page.getByRole('button', { name: '확정', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '확정' }).click()
  await page.getByRole('button', { name: '수정본 만들기' }).click()
  await expect(page.getByTestId('report-sheet')).toContainText('버전 2')

  await page.goto('/#/reports')
  const rows = page.locator('.report-list-table tbody tr')
  const filters = page.locator('form.report-filters')
  await expect(rows).toHaveCount(3)
  await expect(page.locator('.report-count')).toHaveText('3건')

  await filters.getByLabel('종류').selectOption('OPERATION')
  await expect(rows).toHaveCount(2)
  await expect(page.locator('.report-count')).toHaveText('3건 중 2건')
  await filters.getByLabel('버전').selectOption('latest')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('초안')
  await filters.getByLabel('상태').selectOption('FINALIZED')
  await expect(rows).toHaveCount(0)
  await expect(page.locator('.table-area')).toContainText('조건에 맞는 보고서가 없습니다')

  await filters.getByRole('button', { name: '필터 지우기' }).click()
  await expect(rows).toHaveCount(3)
  await expect(filters.getByLabel('종류')).toHaveValue('')

  await filters.getByLabel('보고서').fill('주간')
  await expect(rows).toHaveCount(1)
  await filters.getByLabel('보고서').fill('')
  await filters.getByLabel('현장·시설').selectOption('한빛군 자원순환센터 선별동')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('주간 점검 보고서')
  await filters.getByRole('button', { name: '필터 지우기' }).click()

  await filters.getByLabel('고친 일시 시작').fill(today())
  await filters.getByLabel('고친 일시 끝').fill(today())
  await expect(rows).toHaveCount(3)
  await filters.getByLabel('고친 일시 시작').fill('2099-01-01')
  await expect(rows).toHaveCount(0)
})

test('보고서가 없으면 필터를 보이지 않는다', async ({ page }) => {
  await loadInspectionSample(page)
  await page.goto('/#/reports')
  await expect(page.locator('form.report-filters')).toBeHidden()
  await expect(page.locator('.table-area')).toContainText('아직 만든 보고서가 없습니다')
})
