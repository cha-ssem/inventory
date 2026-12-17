import { test, expect } from '@playwright/test'
import { FAKE_TOKEN, FAKE_URL, createFakeAppsScript } from './fakeAppsScript.js'
import { loadInspectionSample } from './helpers.js'

const connect = async (page) => {
  await page.goto('/#/settings')
  await page.getByLabel('Apps Script 웹 앱 주소').fill(FAKE_URL)
  await page.getByLabel('연결 토큰').fill(FAKE_TOKEN)
  await page.getByRole('button', { name: '연결', exact: true }).click()
  await expect(page.getByTestId('sync-info')).toBeVisible()
}

const syncNow = async (page) => {
  await page.goto('/#/settings')
  await page.getByRole('button', { name: '지금 동기화' }).click()
  await expect(page.locator('#sync-badge')).toHaveAttribute('data-state', 'ok')
}

test('계근실 PC에서 적은 반입이 사무실 PC 장부에도 나온다 (같은 구글 시트 연결)', async ({ browser }) => {
  const server = createFakeAppsScript()
  const scale = await browser.newContext()
  const office = await browser.newContext()
  await server.attach(scale)
  await server.attach(office)
  const a = await scale.newPage()
  const b = await office.newPage()
  await loadInspectionSample(a)
  const sampleCount = await a.evaluate(() => JSON.parse(localStorage.getItem('samkwang-inventory:ledger:v1')).events.length)
  await connect(a)
  expect(server.db.ledger).toHaveLength(sampleCount)

  await a.goto('/#/ledger')
  await a.getByRole('button', { name: '반입 기록' }).click()
  const form = a.getByRole('dialog')
  await form.getByLabel('무게(톤) *').fill('9.9')
  await form.getByLabel('반입처 *').fill('동기화군청')
  await form.getByLabel('성상 *').fill('폐비닐')
  await form.getByRole('button', { name: '저장' }).click()
  await syncNow(a)

  // 사무실 PC는 빈 상태로 연결해 시설·장부를 모두 시트에서 받는다
  await connect(b)
  await b.goto('/#/ledger')
  await expect(b.locator('.ledger-table')).toContainText('동기화군청')
  await scale.close()
  await office.close()
})

test('시트에 연결된 기기에서 현장점검 샘플을 불러와도 장부 샘플은 시트에 올리지 않는다', async ({ page, context }) => {
  const server = createFakeAppsScript()
  await server.attach(context)
  await connect(page)
  await page.getByRole('button', { name: '현장점검 샘플 불러오기' }).click()
  await expect(page.getByRole('dialog')).toContainText('반입·출하 장부 샘플은 불러오지 않습니다')
  await page.getByRole('dialog').getByRole('button', { name: '불러오기' }).click()
  await syncNow(page)
  await expect.poll(() => server.db.sites.length).toBe(8)
  expect(server.db.ledger).toHaveLength(0)
  await page.goto('/#/ledger')
  await expect(page.locator('.ledger-table')).toHaveCount(0)
})
