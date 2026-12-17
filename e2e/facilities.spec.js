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

  test('모니터링은 시설 현황 안의 탭: 메뉴에는 없고, 모니터링 화면에서도 시설 현황 메뉴가 켜진다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/facilities')
    await expect(page.locator('.app-nav').getByRole('link', { name: '모니터링' })).toHaveCount(0)
    const tabs = page.getByRole('navigation', { name: '시설 화면' })
    await expect(tabs.getByRole('link', { name: '현황' })).toHaveAttribute('aria-current', 'page')
    await tabs.getByRole('link', { name: '센서 모니터링' }).click()
    await expect(page).toHaveURL(/#\/monitor$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('센서 모니터링')
    await expect(tabs.getByRole('link', { name: '센서 모니터링' })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('.app-nav a.active')).toHaveText('시설 현황')
  })

  test('시설 카드의 [모니터링]은 그 시설 설비만 보여 주고, 설비 카드의 현장 이름으로 시설 현황에 돌아간다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/facilities')
    await page.locator('[data-site-id="ST-01"]').getByRole('link', { name: '한빛군 자원순환센터 선별동 모니터링' }).click()
    await expect(page).toHaveURL(/#\/monitor\?site=ST-01/)
    await expect(page.locator('.machine-card')).toHaveCount(2)
    await expect(page.getByTestId('monitor-site-filter')).toContainText('한빛군 자원순환센터 선별동')
    await page.getByTestId('monitor-site-filter').getByRole('link', { name: '전체 설비 보기' }).click()
    await expect(page.locator('.machine-card')).toHaveCount(5)
    await page.locator('[data-machine-id="EQ-04"]').getByRole('link', { name: '한빛군 자원순환센터 건조동' }).click()
    await expect(page).toHaveURL(/#\/facilities\?site=ST-02/)
    await expect(page.locator('[data-site-id="ST-02"]')).toHaveClass(/is-focus/)
  })

  test('설비 카드의 현장 이름으로 넘어오면 그 시설 카드가 화면 안에 보인다 (좁은 화면)', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 700 })
    await loadInspectionSample(page)
    await page.goto('/#/monitor')
    await page.locator('[data-machine-id="EQ-03"]').getByRole('link', { name: '새솔시 생활폐기물 선별장' }).click()
    const target = page.locator('[data-site-id="ST-03"]')
    await expect(target).toHaveClass(/is-focus/)
    await expect(target).toBeInViewport()
    await expect(target).toBeFocused()
  })

  test('모니터링에서 알 수 없는 현장은 알리고 전체를, 설비가 없는 현장은 그 사실을 보여 준다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/monitor?site=ST-99')
    await expect(page.getByTestId('monitor-site-filter')).toContainText('알 수 없거나 사용 중지된 현장')
    await expect(page.locator('.machine-card')).toHaveCount(5)
    await page.goto('/#/monitor?site=ST-04')
    const grid = page.locator('.machine-grid')
    await expect(grid).toContainText('바름시 재활용선별센터에 가동 중인 설비가 없습니다')
    await expect(grid).not.toContainText('샘플')
    await expect(page.getByTestId('log-scope-note')).toContainText('모든 현장')
  })
})
