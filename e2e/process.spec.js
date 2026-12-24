import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

const stage = (page, key) => page.locator(`[data-stage="${key}"]`)

test.describe('공정 현황', () => {
  test('샘플이 없으면 설정으로 안내한다', async ({ page }) => {
    await page.goto('/#/process')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('공정 현황')
    await expect(page.locator('main')).toContainText('설정 → 폐기물 처리 설비 현장점검 샘플')
  })

  test('공정 흐름: 여섯 공정을 순서대로, 막힌 공정과 뒤 공정을 알린다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/')
    await page.locator('.app-nav').getByRole('link', { name: '공정 현황' }).click()
    await expect(page).toHaveURL(/#\/process$/)
    await expect(page.locator('.app-nav a.active')).toHaveText('공정 현황')
    await expect(page.locator('.proc-stage h3')).toHaveText(['반입', '파쇄', '선별', '건조', '자력 선별', '출하'])
    await expect(stage(page, 'MS')).toHaveClass(/level-BLOCKED/)
    await expect(stage(page, 'MS').locator('[data-machine-id="EQ-05"]')).toContainText('점검 중(정지)')
    await expect(stage(page, 'DR').locator('[data-machine-id="EQ-04"]')).toContainText('이상 감지')
    await expect(page.getByTestId('proc-headline')).toContainText('자력 선별 공정의 설비가 모두 점검 중(정지)')
    await expect(page.getByTestId('proc-headline')).toContainText('뒤 공정(출하)')
    await expect(stage(page, 'IN')).toContainText('이번 달')
    await expect(stage(page, 'OUT')).toContainText('회수율')
  })

  test('시설을 고르면 그 시설 설비만 보고, 설비 요청에서 점검 상세로 간다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/process')
    await page.getByLabel('시설', { exact: true }).selectOption('ST-02')
    await expect(stage(page, 'SH')).toHaveClass(/level-NONE/)
    await expect(page.getByTestId('proc-headline')).toContainText('건조 공정에 확인할 설비')
    await stage(page, 'DR').getByRole('link', { name: '건조기 과열' }).click()
    await expect(page).toHaveURL(/#\/inspection\?id=/)
  })

  test('계획 대비 실적: 지난달 실적으로 목표를 채우고, 직접 고치고, 틀린 값은 막는다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/process')
    await expect(page.getByTestId('proc-plan-summary')).toContainText('아직 정한 목표가 없습니다')
    await page.getByRole('button', { name: '지난달 실적으로 목표 채우기' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '채우기' }).click()
    await expect(page.getByTestId('proc-plan-summary')).toContainText('이번 달 목표 대비')
    await expect(page.getByRole('button', { name: '지난달 실적으로 목표 채우기' })).toHaveCount(0)
    const row = page.locator('[data-testid="proc-plan-table"] tbody tr[data-site-id="ST-02"]')
    await expect(row).toContainText('목표 없음')

    await page.getByRole('button', { name: '목표 정하기' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('한빛군 자원순환센터 건조동').fill('12.34')
    await dialog.getByRole('button', { name: '저장' }).click()
    await expect(dialog).toContainText('소수는 한 자리까지')
    await dialog.getByLabel('한빛군 자원순환센터 건조동').fill('500')
    await dialog.getByRole('button', { name: '저장' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(row).toContainText('/ 500')
    await expect(row.locator('.proc-pace')).toHaveText('늦음')

    // 목표는 이 기기에 남고, 현장점검 샘플을 다시 불러오면 비운다
    await page.reload()
    await expect(row).toContainText('/ 500')
    await loadInspectionSample(page)
    await page.goto('/#/process')
    await expect(page.getByTestId('proc-plan-summary')).toContainText('아직 정한 목표가 없습니다')
  })

  test('비가동 분석: 사유별·설비별 정지 시간과 가용률, 하루 가동 시간을 바꾸면 다시 계산하고, 점검을 완료하면 바로 반영된다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/process')
    const panel = page.getByTestId('proc-downtime')
    await expect(panel.getByLabel('하루 가동 시간')).toHaveValue('8')
    await expect(panel.getByTestId('dt-reason-BREAKDOWN')).toContainText('고장')
    await expect(panel.getByTestId('dt-reason-PLANNED')).toBeVisible()
    await expect(panel.getByTestId('dt-machine-EQ-01')).toContainText('파쇄기 1호기')
    const before = await panel.getByTestId('dt-availability').textContent()

    // 하루 가동 시간을 늘리면 계획 시간이 늘어 가용률이 오른다 (사유를 적은 정지 시간은 그대로)
    await panel.getByLabel('하루 가동 시간').fill('16')
    await expect(panel.getByTestId('dt-availability')).not.toHaveText(before)
    await expect(panel.getByLabel('하루 가동 시간')).toBeFocused()

    // 표로 보기: 정지 기록에서 점검 상세로 간다
    await panel.getByText(/정지 기록 \d+건/).click()
    await expect(panel.getByTestId('dt-records')).toBeVisible()

    // 열린 요청을 정전으로 완료하면 분석에 새 사유가 생긴다
    await expect(panel.getByTestId('dt-reason-POWER')).toHaveCount(0)
    await page.goto('/#/inspection?id=RC-R-010')
    await page.getByRole('button', { name: '점검 완료' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('점검 결과 *').selectOption('OK')
    await dialog.getByLabel('설비 정지 *').selectOption('POWER')
    await dialog.getByLabel('정지 시간(시간) *').fill('2.5')
    await dialog.getByRole('button', { name: '완료' }).click()
    await expect(page.getByTestId('stop-line')).toHaveText('정전·유틸리티 · 2.5시간')
    await page.goto('/#/process')
    await expect(page.getByTestId('dt-reason-POWER')).toContainText('2.5시간')
  })
})
