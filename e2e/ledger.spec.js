import { test, expect } from '@playwright/test'
import { loadInspectionSample } from './helpers.js'

const tons = async (locator) => Number((await locator.textContent()).replace(/[^\d.]/g, ''))

const openForm = async (page, name) => {
  await page.getByRole('button', { name }).click()
  return page.getByRole('dialog')
}

test.describe('반입·출하 장부', () => {
  test('샘플이 없으면 설정으로 안내한다', async ({ page }) => {
    await page.goto('/#/ledger')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('반입·출하 장부')
    await expect(page.locator('main')).toContainText('설정 → 폐기물 처리 설비 현장점검 샘플')
  })

  test('샘플: 메뉴에서 열면 오늘·이번 달 숫자와 회수율, 계약 달성률, 야적량, 장부 목록을 보여 준다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/')
    await page.locator('.app-nav').getByRole('link', { name: '반입·출하' }).click()
    await expect(page).toHaveURL(/#\/ledger/)
    await expect(page.getByTestId('ledger-month-rate')).toContainText('%')
    await expect(page.getByTestId('ledger-contracts')).toContainText('A시멘트')
    await expect(page.getByTestId('ledger-stockpile')).toContainText('SRF')
    await expect(page.locator('.ledger-table tbody tr').first()).toBeVisible()
    await page.getByLabel('구분').selectOption('OUT')
    await expect(page.locator('.ledger-table tbody tr td.kind').first()).toHaveText('출하')
    await expect(page.locator('.ledger-table tbody td.kind', { hasText: '반입' })).toHaveCount(0)
  })

  test('반입을 기록하면 오늘 반입이 늘고, 같은 계근표면 경고·표시, 취소하면 집계에서 빠진다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/ledger')
    const todayIn = page.getByTestId('ledger-today-in')
    const before = await tons(todayIn)

    const add = async () => {
      const dialog = await openForm(page, '반입 기록')
      await dialog.getByLabel('시설 *').selectOption('ST-01')
      await dialog.getByLabel('무게(톤) *').fill('12.5')
      await dialog.getByLabel('반입처 *').fill('한빛군청')
      await dialog.getByLabel('성상 *').fill('폐비닐')
      await dialog.getByLabel('계근표 번호').fill('E2E-1')
      await dialog.getByLabel('차량번호').fill('12가 3456')
      await dialog.getByRole('button', { name: '저장' }).click()
      await expect(dialog).toBeHidden()
    }
    await add()
    await expect.poll(() => tons(todayIn)).toBeCloseTo(before + 12.5, 3)
    await add()
    await expect(page.locator('.toast', { hasText: '계근표 번호' })).toBeVisible()
    const dupRows = page.locator('.ledger-table tbody tr', { hasText: 'E2E-1' })
    await expect(dupRows).toHaveCount(2)
    await expect(dupRows.first()).toContainText('계근표 중복')

    await dupRows.first().getByRole('button', { name: '취소' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('취소 사유 *').fill('중복 입력')
    await dialog.getByRole('button', { name: '기록 취소' }).click()
    await expect(dupRows).toHaveCount(1)
    await expect(dupRows.first()).not.toContainText('계근표 중복')
    await expect.poll(() => tons(todayIn)).toBeCloseTo(before + 12.5, 3)
  })

  test('입력이 틀리면 저장하지 않고 이유를 보여 준다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/ledger')
    const dialog = await openForm(page, '출하 기록')
    await dialog.getByLabel('무게(톤) *').fill('80')
    await dialog.getByRole('button', { name: '저장' }).click()
    await expect(dialog.locator('[data-form-error]')).toContainText('60톤')
  })

  test('공급계약을 더하고 지우며, 야적량 실사를 기록한다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/ledger')
    const panel = page.getByTestId('ledger-contracts')
    await panel.getByRole('button', { name: '계약 추가' }).click()
    let dialog = page.getByRole('dialog')
    await dialog.getByLabel('수요처 *').fill('F시멘트')
    await dialog.getByLabel('제품 *').selectOption('SRF')
    await dialog.getByLabel('계약 물량(톤) *').fill('5000')
    await dialog.getByRole('button', { name: '저장' }).click()
    const row = panel.locator('[data-contract-id]', { hasText: 'F시멘트' })
    await expect(row).toContainText('0%')
    await row.getByRole('button', { name: '삭제' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '삭제' }).click()
    await expect(row).toHaveCount(0)

    dialog = await openForm(page, '야적량 실사')
    await dialog.getByLabel('시설 *').selectOption('ST-05')
    await dialog.getByLabel('제품 *').selectOption('SRF')
    await dialog.getByLabel('야적량(톤) *').fill('123.4')
    await dialog.getByRole('button', { name: '저장' }).click()
    await expect(page.getByTestId('ledger-stockpile')).toContainText('123.4')
  })

  test('CSV로 내려받는다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/ledger')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV 내려받기' }).click()])
    expect(download.suggestedFilename()).toMatch(/^반입출하장부_.*\.csv$/)
  })

  test('시설 현황 카드에 이번 달 반입·출하·회수율이 나온다', async ({ page }) => {
    await loadInspectionSample(page)
    await page.goto('/#/facilities')
    await expect(page.locator('[data-site-id="ST-05"]').getByTestId('fac-ledger')).toContainText('회수율')
  })
})

for (const width of [1280, 1024, 800]) {
  test(`${width}px: 장부·야적량 표에 가로 스크롤막대가 생기지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await loadInspectionSample(page)
    await page.goto('/#/ledger')
    await expect(page.locator('.ledger-table tbody tr').first()).toBeVisible()
    const overflow = await page.locator('.table-wrap').evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth))
    overflow.forEach((px) => expect(px).toBeLessThanOrEqual(0))
    await expect(page.getByTestId('ledger-today-in')).toHaveText(/^[\d,]+(\.\d)?톤$/)
  })
}

test('화면을 켜 둔 채 자정이 지나도 새로 적은 반입이 목록과 오늘 숫자에 나온다', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-17T14:50:00.000Z') }) // 한국 시간 23:50
  await loadInspectionSample(page)
  await page.goto('/#/ledger')
  await expect(page.getByLabel('종료일')).toHaveValue('2026-12-17')
  await page.clock.setSystemTime(new Date('2026-12-17T15:30:00.000Z')) // 다음 날 00:30
  await page.getByRole('button', { name: '반입 기록' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('무게(톤) *').fill('7.7')
  await form.getByLabel('반입처 *').fill('자정군청')
  await form.getByLabel('성상 *').fill('폐비닐')
  await form.getByRole('button', { name: '저장' }).click()
  await expect(page.getByLabel('종료일')).toHaveValue('2026-12-18')
  await expect(page.locator('.ledger-table')).toContainText('자정군청')
  await expect(page.getByTestId('ledger-today-in')).toHaveText('7.7톤')
})

test('기록 폼의 필수 칸과 계약 버튼을 화면 읽기 프로그램이 구별할 수 있다', async ({ page }) => {
  await loadInspectionSample(page)
  await page.goto('/#/ledger')
  await expect(page.getByRole('button', { name: /^A시멘트 \d{4}년 계약 고치기$/ })).toBeVisible()
  await expect(page.getByRole('meter', { name: /A시멘트 SRF\(고형연료\) \d{4}년 달성률/ })).toBeVisible()
  await page.getByRole('button', { name: '반입 기록' }).click()
  const form = page.getByRole('dialog')
  await expect(form.getByLabel('반입처 *')).toHaveAttribute('aria-required', 'true')
  await expect(form.getByLabel('메모')).not.toHaveAttribute('aria-required', 'true')
  await form.getByRole('button', { name: '저장' }).click()
  await expect(form.getByRole('alert')).toContainText('입력하세요')
})
