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

  test('이상 종류별 건수: 요청·재발생을 나눈 막대와 설비, 줄을 누르면 아래 목록을 그 이상으로 거르고 다시 누르면 푼다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const panel = page.getByTestId('fault-counts')
    const dryer = panel.locator('[data-rule-id="dryer-hot"]')
    // 건조기 과열 4회 = 요청 2 + 재발생 2 → 진한 막대와 옅은 막대
    await expect(dryer.locator('.fault-bar.req')).toHaveCount(1)
    await expect(dryer.locator('.fault-bar.recur')).toHaveCount(1)
    await expect(dryer.locator('.fault-machines')).toHaveText('건조기 1호기 ×4')
    await expect(panel.locator('[data-rule-id="vibration-high"] .fault-bar.recur')).toHaveCount(0)
    await expect(panel.locator('.legend')).toContainText('아직 완료·취소되지 않은 요청')

    const motor = panel.locator('[data-rule-id="motor-overcurrent"]')
    await motor.click()
    await expect(page.getByLabel('이상 종류')).toHaveValue('motor-overcurrent')
    await expect(page.getByLabel('상태')).toHaveValue('all')
    const rows = page.locator('.inspection-table tbody tr')
    await expect(rows).toHaveCount(3)
    for (const title of await rows.locator('td a').allTextContents()) expect(title).toContain('모터 과전류')
    await expect(panel.locator('[data-rule-id="motor-overcurrent"]')).toHaveAttribute('aria-pressed', 'true')

    await panel.locator('[data-rule-id="motor-overcurrent"]').click()
    await expect(page.getByLabel('이상 종류')).toHaveValue('')
    await expect(panel.locator('[data-rule-id="motor-overcurrent"]')).toHaveAttribute('aria-pressed', 'false')
  })

  test('최근 7일 점검 요청·완료: 요약 4개, 날마다 막대와 열린 요청 점, 요청을 등록하면 오늘 숫자가 는다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    const panel = page.getByTestId('weekly-requests')
    await expect(panel.locator('.flow-col')).toHaveCount(7)
    await expect(panel.locator('.flow-dot')).toHaveCount(7)
    await expect(panel.locator('.flow-labels .today')).toContainText('오늘')
    const value = async (id) => Number((await panel.getByTestId(id).locator('.kpi-value').textContent()).replace(/[^0-9.]/g, ''))
    const requested = await value('kpi-requested')
    const open = await value('kpi-open')
    // 샘플은 지난 7일 안에 완료가 있어 평균 처리 일수가 나온다
    expect(await value('kpi-completed')).toBeGreaterThan(0)
    await expect(panel.getByTestId('kpi-lead').locator('.kpi-value')).toHaveText(/^\d+\.\d일$/)
    // 오늘 끝 열린 요청 점 = 요약의 열린 요청
    await expect(panel.locator('.flow-dot').last()).toHaveText(String(open))

    await page.getByRole('button', { name: '점검 요청 등록' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('현장 *').selectOption({ label: '새솔시 생활폐기물 선별장' })
    await dialog.getByLabel('점검 제목 *').fill('선별기 소음 확인')
    await dialog.getByRole('button', { name: '요청 등록' }).click()

    await expect(panel.getByTestId('kpi-requested').locator('.kpi-value')).toHaveText(`${requested + 1}건`)
    await expect(panel.getByTestId('kpi-open').locator('.kpi-value')).toHaveText(`${open + 1}건`)
    await expect(panel.locator('.flow-dot').last()).toHaveText(String(open + 1))
  })

  test('현장이 없으면 두 칸을 보이지 않는다', async ({ page }) => {
    await page.goto('/#/inspections')
    await expect(page.getByTestId('fault-counts')).toHaveCount(0)
    await expect(page.getByTestId('weekly-requests')).toHaveCount(0)
  })
})
