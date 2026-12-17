import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

test.describe('시설 현황', () => {
  test('샘플이 없으면 설정으로 안내한다', async ({ page }) => {
    await page.goto('/#/facilities')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('시설 현황')
    await expect(page.locator('main')).toContainText('설정 → 폐기물 처리 설비 현장점검 샘플')
  })

  test('시설마다 카드 한 장, 긴급 시설이 맨 위에 오고 감지된 이상과 열린 요청을 보여 준다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/')
    await page.getByRole('link', { name: '시설 현황' }).click()
    await expect(page).toHaveURL(/#\/facilities/)
    const cards = page.locator('[data-site-id]')
    await expect(cards).toHaveCount(8)
    const first = cards.first()
    await expect(first).toHaveAttribute('data-site-id', 'ST-02')
    await expect(first.locator('.fac-level')).toHaveText('긴급 요청 있음')
    await expect(first.locator('[data-machine-id="EQ-04"]')).toContainText('건조기 과열')
    await expect(first.getByTestId('fac-open')).toContainText('2')
    await expect(page.locator('[data-site-id="ST-01"] .fac-level')).toHaveText('정상')
    await expect(page.getByTestId('fac-summary')).toContainText('긴급 요청 있음 1곳')
    await expect(page.getByTestId('fac-unassigned')).toContainText('파쇄기 2호기')
  })

  test('분야로 거르고, 카드에서 그 시설의 점검 목록으로 간다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/facilities')
    await page.getByLabel('분야').selectOption('SRF')
    await expect(page.locator('[data-site-id]')).toHaveCount(1)
    await page.getByLabel('분야').selectOption('')
    await page.locator('[data-site-id="ST-02"]').getByRole('link', { name: '한빛군 자원순환센터 건조동 점검 목록' }).click()
    await expect(page).toHaveURL(/#\/inspections\?site=ST-02/)
    await expect(page.getByLabel('현장', { exact: true })).toHaveValue('ST-02')
    await expect(page.locator('.inspection-table tbody tr')).toHaveCount(2)
  })
})
