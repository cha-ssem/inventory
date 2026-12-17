import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

test.describe('현장점검 대시보드 아래 두 칸', () => {
  test('이상 종류별 건수: 최근 30일 센서·로그 요청을 종류별로, 많은 순 막대와 열린 요청 수', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const panel = page.getByTestId('fault-counts')
    const rows = panel.locator('.fault-row')
    await expect(rows.first()).toBeVisible()
    const counts = await rows.locator('.fault-count b').allTextContents()
    const numbers = counts.map((t) => Number(t.replace('회', '')))
    expect(numbers.length).toBeGreaterThan(1)
    expect([...numbers].sort((a, b) => b - a)).toEqual(numbers)
    await expect(panel.locator('[data-rule-id="dryer-hot"]')).toContainText('건조기 과열')
    await expect(panel.locator('[data-rule-id="dryer-hot"] .badge')).toHaveText('열린 1')
    await expect(panel.locator('.note')).toContainText('직접 등록한 요청')
    await expect(rows).toHaveCount(5)
    await expect(rows.first()).toContainText('건조기 과열')
    await expect(rows.first()).toContainText('4회')
  })

  test('자주 고장 나는 설비: 최근 30일 횟수가 많은 설비부터 5개를 막대로, 주된 이상은 마우스를 올리면', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const rows = page.getByTestId('frequent-machines').locator('.machine-row')
    await expect(rows).toHaveCount(5)
    const first = rows.first()
    await expect(first).toContainText('건조기 1호기')
    // 요청 4건(직접 2 · 센서 2) + 열린 건조기 과열의 재발생 2회
    await expect(first.locator('.fault-count b')).toHaveText('6회')
    await expect(first.locator('.badge')).toHaveText('열린 2')
    await expect(first).toHaveAttribute('title', /주된 이상: 건조기 과열 .* 재발생 2회/)
    await expect(page.getByTestId('frequent-machines').locator('table')).toHaveCount(0)
  })

  test('현장이 없으면 두 칸을 보이지 않는다', async ({ page }) => {
    await page.goto('/#/inspections')
    await expect(page.getByTestId('fault-counts')).toHaveCount(0)
    await expect(page.getByTestId('frequent-machines')).toHaveCount(0)
  })
})
