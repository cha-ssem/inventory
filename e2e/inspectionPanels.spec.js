import { test, expect } from '@playwright/test'
import { loadInspectionSample, scanAndSubmit } from './helpers.js'

test.describe('현장점검 대시보드 아래 두 칸', () => {
  test('부품 때문에 막힌 요청: 샘플의 긴급 「건조기 과열」은 히터 재고가 없어 막히고, 입고하면 사라진다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const blocked = page.getByTestId('blocked-requests')
    const item = blocked.locator('.blocked-item')
    await expect(item).toHaveCount(1)
    await expect(item).toContainText('건조기 과열')
    await expect(item).toContainText('건조기 히터')
    await expect(item).toContainText('재고 0')
    await item.getByRole('link', { name: '건조기 과열' }).click()
    await expect(page).toHaveURL(/#\/inspection\?id=RC-R-009/)

    await page.goto('/#/inbound')
    await scanAndSubmit(page, 'RC-EQ-009', { qty: 1, worker: '김설비' })
    await page.goto('/#/inspections')
    await expect(blocked.locator('.blocked-item')).toHaveCount(0)
    await expect(blocked).toContainText('부품이 모자라 막힌 요청이 없습니다')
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
    await expect(page.getByTestId('blocked-requests')).toHaveCount(0)
    await expect(page.getByTestId('frequent-machines')).toHaveCount(0)
  })
})
