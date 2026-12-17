import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

test.describe('현장점검 대시보드 아래 두 칸', () => {
  test('조치가 늦은 요청: 열린 요청을 긴급 → 오래 기다린 순으로, 경과 시간과 담당(없으면 미배정)', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const items = page.getByTestId('overdue-requests').locator('.overdue-item')
    await expect(items).toHaveCount(3)
    await expect(items.first()).toContainText('건조기 과열')
    await expect(items.first().locator('.badge')).toHaveText('긴급')
    await expect(items.first().locator('.elapsed')).toHaveText(/^(\d+일( \d+시간)?|\d+시간( \d+분)?|\d+분|방금)$/)
    await expect(items.first()).toContainText('박점검')
    await expect(page.getByTestId('overdue-requests').locator('.unassigned')).toHaveCount(1)
    await items.first().getByRole('link', { name: '건조기 과열' }).click()
    await expect(page).toHaveURL(/#\/inspection\?id=RC-R-009/)
  })

  test('자주 고장 나는 설비: 최근 30일 횟수가 많은 설비부터 5개, 주된 이상과 열린 요청 수', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const rows = page.getByTestId('frequent-machines').locator('tbody tr')
    await expect(rows).toHaveCount(5)
    await expect(rows.first()).toContainText('건조기 1호기')
    await expect(rows.first()).toContainText('3회')
    await expect(rows.first()).toContainText('건조기 과열')
    await expect(rows.first().locator('.badge')).toHaveText('2')
  })

  test('현장이 없으면 두 칸을 보이지 않는다', async ({ page }) => {
    await page.goto('/#/inspections')
    await expect(page.getByTestId('overdue-requests')).toHaveCount(0)
    await expect(page.getByTestId('frequent-machines')).toHaveCount(0)
  })
})
