import { test, expect } from '@playwright/test'
import { loadInspectionSample, loadSample } from './helpers.js'

test.describe('현장점검 확장', () => {
  test('샘플을 불러오면 기존 입출고 데이터는 두고 설비 부품과 재고만 더한다', async ({ page }) => {
    await loadSample(page)
    await loadInspectionSample(page)
    await expect(page.getByTestId('data-summary')).toContainText('부품 38개')

    await page.goto('/#/stock')
    await expect(page.locator('tr[data-part-no="SK-AD-001"]')).toBeVisible()
    // 초기 재고 4×3=12개에서 샘플 점검(RC-R-003)에 1개를 썼다
    await expect(page.locator('tr[data-part-no="RC-EQ-001"] td.stock')).toHaveText('11')

    // 다시 불러와도 부품·기록이 두 번 들어가지 않는다
    await loadInspectionSample(page)
    await expect(page.getByTestId('data-summary')).toContainText('부품 38개')
    await page.goto('/#/stock')
    await expect(page.locator('tr[data-part-no="RC-EQ-001"] td.stock')).toHaveText('11')
  })

  test('점검 데이터 지우기는 입출고 데이터를 건드리지 않는다', async ({ page }) => {
    await loadSample(page)
    await loadInspectionSample(page)
    await page.getByRole('button', { name: '점검 데이터 지우기' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '지우기' }).click()
    await expect(page.getByTestId('inspection-summary')).toContainText('현장 0곳')
    await expect(page.getByTestId('data-summary')).toContainText('부품 38개')
  })

  test('새로고침해도 점검 데이터가 남는다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.reload()
    await expect(page.getByTestId('inspection-summary')).toContainText('현장 8곳')
  })
})

test.describe('현장점검 흐름', () => {
  test('요청 등록 → 배정 → 시작 → 완료하면 쓴 부품이 출고되고 이력에 남는다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    await expect(page.getByTestId('insp-open')).toContainText('3')

    await page.getByRole('button', { name: '점검 요청 등록' }).click()
    let dialog = page.getByRole('dialog')
    await dialog.getByLabel('현장 *').selectOption({ label: '새솔시 생활폐기물 선별장' })
    await dialog.getByLabel('우선순위 *').selectOption('HIGH')
    await dialog.getByLabel('점검 제목 *').fill('선별기 베어링 긴급 점검')
    await dialog.getByLabel('작성자').fill('김설비')
    await dialog.getByRole('button', { name: '요청 등록' }).click()
    await expect(page.getByTestId('insp-open')).toContainText('4')

    await page.locator('.inspection-table').getByRole('link', { name: '선별기 베어링 긴급 점검' }).click()
    await expect(page.getByRole('heading', { name: '선별기 베어링 긴급 점검' })).toBeVisible()

    await page.getByRole('button', { name: '담당자 배정' }).click()
    dialog = page.getByRole('dialog')
    await dialog.getByLabel('담당자 *').fill('이설비')
    await dialog.getByRole('button', { name: '배정' }).click()

    await page.getByRole('button', { name: '점검 시작' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '점검 시작' }).click()

    await page.getByRole('button', { name: '점검 완료' }).click()
    dialog = page.getByRole('dialog')
    await dialog.getByLabel('점검 결과 *').selectOption('ISSUE')
    await dialog.getByLabel('점검 내용').fill('회전축 베어링 소음·발열')
    await dialog.getByRole('button', { name: '+ 부품 추가' }).click()
    await dialog.getByLabel('사용 부품').selectOption('RC-SP-001')
    await dialog.getByLabel('사용 수량').fill('2')
    // 설비 정지를 고르지 않으면 완료되지 않는다
    await dialog.getByRole('button', { name: '완료' }).click()
    await expect(dialog.locator('[data-form-error]')).toContainText('설비 정지 여부')
    await expect(dialog.getByLabel('정지 시간(시간) *')).toBeHidden()
    await dialog.getByLabel('설비 정지 *').selectOption('BREAKDOWN')
    // 방금 점검을 시작했으므로 시작부터 지금까지(최소 0.1시간)로 채워 둔다
    await expect(dialog.getByLabel('정지 시간(시간) *')).toHaveValue('0.1')
    await dialog.getByLabel('정지 시간(시간) *').fill('3')
    await dialog.getByRole('button', { name: '완료' }).click()

    await expect(page.locator('.page-head')).not.toContainText('점검 완료')
    await expect(page.getByText('회전축 베어링 소음·발열')).toBeVisible()
    await expect(page.getByTestId('stop-line')).toHaveText('고장 · 3시간')
    await expect(page.locator('.timeline li')).toHaveCount(4)

    // 그리스 초기 재고 20×3=60, 샘플 점검에서 2개 → 이번에 2개 출고
    await page.goto('/#/stock')
    await expect(page.locator('tr[data-part-no="RC-SP-001"] td.stock')).toHaveText('56')
    await page.goto('/#/history')
    await expect(page.locator('.table-area')).toContainText('현장점검')
  })

  test('센서가 만든 요청은 부품 출고 요청을 보여 주고, 점검 완료 때 그 부품이 미리 채워져 출고된다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspection?id=RC-R-009')
    const panel = page.getByTestId('part-request')
    await expect(panel).toContainText('RC-EQ-009')
    await expect(panel).toContainText('건조기 히터')
    // 초기 재고 2×3=6, 요청 1개
    await expect(panel.locator('tr[data-part-no="RC-EQ-009"] .stock')).toHaveText('6')
    await expect(panel.locator('tr[data-part-no="RC-EQ-009"] .part-state')).toHaveText('출고 가능')

    await page.getByRole('button', { name: '점검 시작' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '점검 시작' }).click()
    await page.getByRole('button', { name: '점검 완료' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('사용 부품')).toHaveValue('RC-EQ-009')
    await expect(dialog.getByLabel('사용 수량')).toHaveValue('1')
    await dialog.getByLabel('점검 결과 *').selectOption('ISSUE')
    await dialog.getByLabel('설비 정지 *').selectOption('NONE')
    await dialog.getByRole('button', { name: '완료' }).click()

    await expect(page.getByTestId('part-request')).toHaveCount(0)
    await expect(page.getByTestId('stop-line')).toHaveText('정지 없음')
    await page.goto('/#/stock')
    await expect(page.locator('tr[data-part-no="RC-EQ-009"] td.stock')).toHaveText('5')
  })

  test('재고보다 많이 쓰면 완료되지 않고 이유를 보여 준다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/inspection?id=RC-R-010')
    await page.getByRole('button', { name: '점검 완료' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('점검 결과 *').selectOption('OK')
    await dialog.getByLabel('설비 정지 *').selectOption('NONE')
    await dialog.getByRole('button', { name: '+ 부품 추가' }).click()
    await dialog.getByLabel('사용 부품').selectOption('RC-SP-004')
    await dialog.getByLabel('사용 수량').fill('99')
    await dialog.getByRole('button', { name: '완료' }).click()
    await expect(dialog.locator('[data-form-error]')).toContainText('현재고')
    await dialog.getByRole('button', { name: '닫기', exact: true }).first().click()
    await expect(page.getByRole('button', { name: '점검 완료' })).toBeVisible()
  })

  test('샘플이 없으면 설정으로 안내한다', async ({ page }) => {
    await page.goto('/#/inspections')
    await expect(page.locator('.table-area')).toContainText('폐기물 처리 설비 현장점검 샘플')
  })
})

test('확장 메뉴·화면·부품은 기존 입출고와 구별해서 보이고 회사 이름은 쓰지 않는다', async ({ page }) => {
  await loadInspectionSample(page)
  await expect(page.locator('.app-nav')).not.toContainText('영풍')
  await expect(page.locator('body')).not.toContainText('영풍')
  await expect(page.locator('.app-nav a.nav-fac')).toHaveText(['현장점검 대시보드', '모니터링', '시설 현황', '공정 현황', '반입·출하', '보고서 관리'])
  await expect(page.locator('.app-nav a:not(.nav-fac)')).toHaveText(['입출고 대시보드', '입고', '출고', '이력', '재고 현황', '부품 관리'])
  await expect(page.locator('.fac-panel .section-tag')).toBeVisible()

  await page.goto('/#/inspections')
  await expect(page.getByTestId('section-banner')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-section', 'facility')
  await page.goto('/#/monitor')
  await expect(page.getByTestId('section-banner')).toBeVisible()

  await page.goto('/#/stock')
  await expect(page.locator('body')).toHaveAttribute('data-section', 'inventory')
  await expect(page.getByTestId('section-banner')).toHaveCount(0)
  await expect(page.locator('tr[data-part-no="RC-EQ-001"] .section-tag')).toHaveText('설비')
})

test('페이지 제목과 대시보드 메뉴 이름', async ({ page }) => {
  await page.goto('/#/')
  await expect(page).toHaveTitle('부품·현장점검 통합관리')
  await expect(page.locator('.brand-text')).toHaveText('부품·현장점검 통합관리')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('입출고 대시보드')
  await page.getByRole('link', { name: '현장점검 대시보드' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('현장점검 대시보드')
})

for (const width of [1280, 1024, 800]) {
  test(`${width}px: 현장점검 대시보드 목록에 가로 스크롤막대가 생기지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await loadInspectionSample(page)
    await page.goto('/#/inspections')
    await page.getByLabel('상태').selectOption('all')
    const wrap = page.locator('.table-wrap:has(.inspection-table)')
    await expect(wrap.locator('tbody tr')).toHaveCount(17)
    const [scrollW, clientW] = await wrap.evaluate((el) => [el.scrollWidth, el.clientWidth])
    expect(scrollW).toBeLessThanOrEqual(clientW)
    // 요청 일시는 모든 행에서 한 줄
    const lines = await wrap.locator('td[data-label="요청 일시"]').evaluateAll((tds) =>
      tds.map((td) => {
        const range = document.createRange()
        range.selectNodeContents(td)
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
      }),
    )
    lines.forEach((n) => expect(n).toBe(1))
  })
}

test('시설 현황에서 넘어온 현장 필터는 현장 데이터가 나중에 들어와도 적용된다', async ({ page }) => {
  await page.goto('/#/inspections?site=ST-02')
  await loadInspectionSample(page)
  await page.goto('/#/inspections?site=ST-02')
  await expect(page.getByLabel('현장', { exact: true })).toHaveValue('ST-02')
})
