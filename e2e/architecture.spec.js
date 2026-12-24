import { test, expect } from '@playwright/test'

// 설정 화면에서 시스템 아키텍처 문서를 모달 창 안에서 연다 (문서는 배포본 dist에 함께 들어간다)
test('설정의 「시스템 아키텍처 보기」는 구성 문서를 모달로 열고, 닫기·Esc로 닫는다', async ({ page, context }) => {
  await page.goto('/#/settings')
  const pagesBefore = context.pages().length
  await page.getByTestId('architecture-link').click()
  const dialog = page.getByRole('dialog', { name: '시스템 아키텍처' })
  await expect(dialog).toBeVisible()
  expect(context.pages().length).toBe(pagesBefore) // 새 탭이 아니다
  const doc = page.frameLocator('[data-testid="architecture-frame"]')
  await expect(doc.getByRole('heading', { name: '데이터 지도: 무엇이 어디에 저장되나' })).toBeVisible()
  await expect(doc.getByRole('img', { name: /브라우저 앱/ })).toBeVisible()

  await dialog.getByRole('button', { name: '닫기' }).click()
  await expect(dialog).toHaveCount(0)

  // 문서 안을 누른 뒤 Esc를 눌러도 닫힌다
  await page.getByTestId('architecture-link').click()
  await doc.getByRole('heading', { name: '데이터 지도: 무엇이 어디에 저장되나' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '시스템 아키텍처' })).toHaveCount(0)
})
