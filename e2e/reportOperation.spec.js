import { test, expect } from '@playwright/test'
import { FAKE_TOKEN, FAKE_URL, createFakeAppsScript } from './fakeAppsScript.js'
import { loadInspectionSample } from './helpers.js'

// 지난달 'YYYY-MM' (샘플 장부는 최근 60일이라 지난달은 한 달 내내 기록이 있다)
const lastMonth = () => {
  const d = new Date()
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
}

const newOperationReport = async (page, { month = lastMonth() } = {}) => {
  await page.goto('/#/reports')
  await page.getByRole('button', { name: '새 보고서' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('보고서 종류 *').selectOption('OPERATION')
  await expect(form.getByLabel('기간 *')).toBeHidden()
  await form.getByLabel('시설 *').selectOption({ label: '누리 SRF 생산시설' })
  await form.getByLabel('월 *').fill(month)
  await expect(form.getByLabel('하루 가동 시간 *')).toHaveValue('8')
  await form.getByRole('button', { name: '초안 만들기' }).click()
}

test.describe('월간 위탁운영 보고서', () => {
  test('시설·월을 고르면 물량 실적·설비 가동 표가 든 초안을 만들고, 가동 시간을 고치면 가동률이 바로 바뀐다', async ({ page }) => {
    await loadInspectionSample(page)
    await newOperationReport(page)
    const [y, m] = lastMonth().split('-')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${y}년 ${Number(m)}월 누리 SRF 생산시설 위탁운영 보고서`)
    const sheet = page.getByTestId('report-sheet')
    for (const text of ['운영 개요', '물량 실적', '반입량', '감량률', '제품별 출하', '성상별 반입', '설비 가동', '고장·정비 이력', '특이 사항·다음 달 계획']) {
      await expect(sheet).toContainText(text)
    }
    await expect(page.getByTestId('op-in')).toHaveText(/^[\d,.]+톤$/)
    await expect(page.getByLabel('운영 개요')).toHaveValue(/반입 [\d,.]+톤/)

    await page.getByLabel('운영 일수').fill('20')
    await page.getByLabel('하루 가동 시간').fill('8')
    await page.getByLabel('정지 시간').fill('16')
    await expect(page.getByTestId('op-uptime')).toHaveText('90%')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await page.reload()
    await expect(page.getByLabel('운영 일수')).toHaveValue('20')
    await expect(page.getByTestId('op-uptime')).toHaveText('90%')
    await expect(sheet).toContainText('사람이 고친 값')

    await page.getByLabel('정지 시간').fill('999')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('.toast')).toContainText('정지 시간')
  })

  test('확정하면 목록에 「위탁운영」으로 보이고, 점검 보고서와 구별된다', async ({ page }) => {
    await loadInspectionSample(page)
    await newOperationReport(page)
    await page.getByRole('button', { name: '확정', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '확정' }).click()
    await expect(page.locator('.page-head .badge-rp-FINALIZED')).toBeVisible()
    await expect(page.getByLabel('운영 일수')).toHaveCount(0)
    await page.goto('/#/reports')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('보고서 관리')
    await expect(page.locator('tbody tr').first()).toContainText('위탁운영')
  })

  test('월을 고르지 않으면 만들지 않는다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/reports')
    await page.getByRole('button', { name: '새 보고서' }).click()
    const form = page.getByRole('dialog')
    await form.getByLabel('보고서 종류 *').selectOption('OPERATION')
    await form.getByLabel('월 *').fill('')
    await form.getByRole('button', { name: '초안 만들기' }).click()
    await expect(form.getByRole('alert')).toContainText('월')
  })

  test('AI 초안에는 물량 숫자를 보내고, 제출하면 [위탁운영 보고서] 메일과 시트 줄이 남는다', async ({ page, context }) => {
    const server = createFakeAppsScript()
    server.db.reportResult = { summary: 'AI 운영 개요', findings: '- 물량', actions: '- 정비', nextPlan: '- 계획' }
    await server.attach(context)
    await loadInspectionSample(page)
    await page.goto('/#/settings')
    await page.getByLabel('Apps Script 웹 앱 주소').fill(FAKE_URL)
    await page.getByLabel('연결 토큰').fill(FAKE_TOKEN)
    await page.getByRole('button', { name: '연결', exact: true }).click()
    await expect(page.getByTestId('sync-info')).toBeVisible()

    await newOperationReport(page)
    await page.getByRole('button', { name: 'AI 초안 쓰기' }).click()
    await expect(page.getByRole('dialog')).toContainText('물량')
    await page.getByRole('dialog').getByRole('button', { name: 'AI 초안 쓰기' }).click()
    await expect(page.getByLabel('운영 개요')).toHaveValue('AI 운영 개요')
    expect(server.db.reportInputs[0]).toMatchObject({ kind: 'OPERATION', period: 'MONTHLY' })
    expect(server.db.reportInputs[0].operation.volumes.inTons).toBeGreaterThan(0)

    await page.getByRole('button', { name: '확정', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '확정' }).click()
    await page.getByRole('button', { name: '제출 (시트 기록·메일)' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '제출' }).click()
    await expect(page.locator('.page-head .badge-rp-SUBMITTED')).toBeVisible()
    expect(server.db.mails[0].subject).toMatch(/^\[위탁운영 보고서\] \d{4}년 \d{1,2}월 누리 SRF 생산시설 위탁운영 보고서 v1$/)
    expect(server.db.mails[0].html).toContain('물량 실적')
  })
})
