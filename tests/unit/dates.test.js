import { describe, it, expect } from 'vitest'
import { toDateKey, formatDateTime, isSameLocalDay, isSameLocalMonth, addDays, toLocalInput, fromLocalInput } from '../../src/domain/dates.js'

describe('dates (Asia/Seoul)', () => {
  it('UTC 시각을 현지 날짜 키로 바꾼다', () => {
    // UTC 15:30 = 한국 시간 다음 날 00:30
    expect(toDateKey('2026-10-03T15:30:00.000Z')).toBe('2026-10-04')
  })

  it('날짜와 시각을 YYYY-MM-DD HH:mm 형식으로 보여준다', () => {
    expect(formatDateTime('2026-10-04T00:05:00.000Z')).toBe('2026-10-04 09:05')
  })

  it('잘못된 값은 빈 문자열로 보여준다', () => {
    expect(formatDateTime('not-a-date')).toBe('')
    expect(toDateKey(undefined)).toBe('')
  })

  it('같은 현지 날짜인지 비교한다', () => {
    expect(isSameLocalDay('2026-10-03T15:30:00.000Z', '2026-10-04T10:00:00.000Z')).toBe(true)
    expect(isSameLocalDay('2026-10-03T14:30:00.000Z', '2026-10-04T10:00:00.000Z')).toBe(false)
  })

  it('같은 현지 달인지 (UTC로는 전달 말일이어도 한국 시간 기준)', () => {
    expect(isSameLocalMonth('2026-11-30T15:30:00.000Z', '2026-12-17T10:00:00.000Z')).toBe(true)
    expect(isSameLocalMonth('2026-11-30T14:30:00.000Z', '2026-12-17T10:00:00.000Z')).toBe(false)
    expect(isSameLocalMonth('', '2026-12-17T10:00:00.000Z')).toBe(false)
  })

  it('날짜에 일수를 더한 날짜 키를 돌려준다', () => {
    expect(addDays('2026-10-04', -7)).toBe('2026-09-27')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('일시 입력칸(datetime-local) 값과 ISO 사이를 현지 시간으로 바꾼다', () => {
    expect(toLocalInput('2026-12-16T15:30:00.000Z')).toBe('2026-12-17T00:30')
    expect(fromLocalInput('2026-12-17T00:30')).toBe('2026-12-16T15:30:00.000Z')
    expect(fromLocalInput('')).toBe('')
    expect(fromLocalInput('아무거나')).toBe('')
  })
})
