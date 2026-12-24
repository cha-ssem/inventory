import { describe, it, expect } from 'vitest'
import { recordedStop, suggestStopHours, validateStop } from '../../src/domain/inspection/stop.js'
import { clipInterval, intervalHours, stopInterval, unionHoursRaw } from '../../src/domain/inspection/stopIntervals.js'
import { createTransitionEvent } from '../../src/domain/inspection/flow.js'

const H = 3_600_000

describe('validateStop (점검 완료의 설비 정지)', () => {
  it('항목이 없으면(예전 방식) 정지 정보 없이 통과', () => {
    expect(validateStop({})).toEqual({ value: {} })
  })

  it('화면에서 고르지 않으면(빈칸) 막는다', () => {
    expect(validateStop({ stopReason: '' }).error).toMatch(/정지 여부/)
    expect(validateStop({ stopReason: 'toString' }).error).toMatch(/정지 여부/)
  })

  it('정지 없음은 0시간, 사유가 있으면 0.1~744시간·소수 한 자리', () => {
    expect(validateStop({ stopReason: 'NONE', stopHours: '5' })).toEqual({ value: { stopReason: 'NONE', stopHours: 0 } })
    expect(validateStop({ stopReason: 'BREAKDOWN', stopHours: ' 3.5 ' })).toEqual({ value: { stopReason: 'BREAKDOWN', stopHours: 3.5 } })
    expect(validateStop({ stopReason: 'BREAKDOWN', stopHours: '' }).error).toMatch(/숫자/)
    expect(validateStop({ stopReason: 'PLANNED', stopHours: '1.25' }).error).toMatch(/소수/)
    expect(validateStop({ stopReason: 'PLANNED', stopHours: '0' }).error).toMatch(/0.1~744/)
    expect(validateStop({ stopReason: 'PLANNED', stopHours: '745' }).error).toMatch(/0.1~744/)
  })

  it('점검 완료 이벤트에 정지 사유·시간이 담긴다', () => {
    const request = { requestId: 'R1', status: 'IN_PROGRESS', history: [] }
    const ctx = { now: '2026-12-10T03:00:00.000Z', makeId: () => 'E1', actor: '김설비' }
    const ok = createTransitionEvent(request, 'COMPLETE', { result: 'ISSUE', usedParts: [], stopReason: 'BREAKDOWN', stopHours: '2' }, ctx)
    expect(ok.value.payload).toMatchObject({ result: 'ISSUE', stopReason: 'BREAKDOWN', stopHours: 2 })
    expect(createTransitionEvent(request, 'COMPLETE', { result: 'OK', usedParts: [], stopReason: '' }, ctx).ok).toBe(false)
  })
})

describe('recordedStop · suggestStopHours', () => {
  it('사유를 적은 기록만 읽고, 형식이 틀리면 null', () => {
    expect(recordedStop({ stopReason: 'POWER', stopHours: 4 })).toEqual({ reason: 'POWER', hours: 4 })
    expect(recordedStop({ stopReason: 'NONE' })).toEqual({ reason: 'NONE', hours: 0 })
    expect(recordedStop({ result: 'OK' })).toBeNull()
    expect(recordedStop({ stopReason: 'POWER', stopHours: '4' })).toBeNull()
    expect(recordedStop(null)).toBeNull()
  })

  it('점검 시작부터 지금까지를 소수 한 자리로, 시작 기록이 없거나 하루가 넘으면 빈칸', () => {
    expect(suggestStopHours('2026-12-10T01:00:00.000Z', '2026-12-10T03:15:00.000Z')).toBe('2.3')
    expect(suggestStopHours('2026-12-10T03:00:00.000Z', '2026-12-10T03:01:00.000Z')).toBe('0.1')
    expect(suggestStopHours(null, '2026-12-10T03:00:00.000Z')).toBe('')
    // 하루를 넘긴 점검은 실제 정지 시간과 다를 수 있어 채우지 않는다
    expect(suggestStopHours('2026-12-08T03:00:00.000Z', '2026-12-10T03:00:00.000Z')).toBe('')
  })
})

describe('stopInterval (정지 구간)', () => {
  const NOW = '2026-12-10T12:00:00.000Z'
  const done = (over) => ({ status: 'COMPLETED', priority: 'MID', requestedAt: '2026-12-01T00:00:00.000Z', completedAt: '2026-12-02T00:00:00.000Z', completion: { result: 'OK' }, ...over })

  it('사유를 적은 완료: 완료 시각에서 적은 시간만큼, 적은 시간을 그대로 센다 (하루 가동 시간과 무관)', () => {
    const r = done({ completion: { result: 'ISSUE', stopReason: 'BREAKDOWN', stopHours: 4 } })
    for (const hoursPerDay of [8, 24]) {
      const i = stopInterval(r, { hoursPerDay, now: NOW })
      expect(i).toMatchObject({ reason: 'BREAKDOWN', recorded: true, open: false, rate: 1 })
      expect((i.toMs - i.fromMs) / H).toBe(4)
      expect(intervalHours(i)).toBe(4)
    }
  })

  it('정지 없음이면 긴급 요청이어도 정지가 아니다', () => {
    expect(stopInterval(done({ priority: 'HIGH', completion: { result: 'OK', stopReason: 'NONE', stopHours: 0 } }), { hoursPerDay: 8, now: NOW })).toBeNull()
  })

  it('예전 기록: 긴급·점검 불가만, 요청~완료(열려 있으면 지금) × 하루 가동 시간 ÷ 24. 취소는 제외', () => {
    expect(stopInterval(done({}), { hoursPerDay: 8, now: NOW })).toBeNull()
    expect(stopInterval(done({ completion: { result: 'FAIL' } }), { hoursPerDay: 8, now: NOW })).toMatchObject({ reason: 'UNKNOWN', recorded: false })
    const open = stopInterval({ status: 'ASSIGNED', priority: 'HIGH', requestedAt: '2026-12-10T00:00:00.000Z', completedAt: null }, { hoursPerDay: 8, now: NOW })
    expect(open).toMatchObject({ open: true })
    expect(intervalHours(open)).toBe(4) // 달력 12시간 × 8/24
    expect(stopInterval({ status: 'CANCELLED', priority: 'HIGH', requestedAt: NOW }, { hoursPerDay: 8, now: NOW })).toBeNull()
  })

  it('clipInterval은 기간 밖을 잘라 내고, 겹치지 않으면 null', () => {
    const i = { fromMs: 0, toMs: 10 * H, rate: 1 }
    expect(clipInterval(i, 4 * H, 20 * H)).toMatchObject({ fromMs: 4 * H, toMs: 10 * H })
    expect(clipInterval(i, 10 * H, 20 * H)).toBeNull()
  })

  it('unionHoursRaw: 겹친 구간은 한 번만, 겹친 곳은 큰 rate로', () => {
    expect(unionHoursRaw([{ fromMs: 0, toMs: 4 * H, rate: 1 }, { fromMs: 2 * H, toMs: 6 * H, rate: 1 }, { fromMs: 8 * H, toMs: 9 * H, rate: 1 }])).toBe(7)
    // 0~6시 예전 기록(1/3) 위에 2~4시 기록(1): 2×1/3 + 2×1 + 2×1/3
    expect(unionHoursRaw([{ fromMs: 0, toMs: 6 * H, rate: 1 / 3 }, { fromMs: 2 * H, toMs: 4 * H, rate: 1 }])).toBeCloseTo(2 / 3 + 2 + 2 / 3)
    expect(unionHoursRaw([])).toBe(0)
  })
})

describe('Apps Script(InspectionLogic.gs)와 맞음', () => {
  it('정지 사유·시간이 든 완료 이벤트를 지금 배포된 스크립트 규칙이 그대로 받는다 (스크립트 재배포 필요 없음)', async () => {
    const { createFakeBackend } = await import('../support/fakeBackend.js')
    const { gs } = createFakeBackend()
    const event = {
      id: 'RC-R-001-9', requestId: 'RC-R-001', type: 'COMPLETE', at: '2026-12-10T03:00:00.000Z', actor: '김설비',
      payload: { result: 'ISSUE', findings: '', actions: '', usedParts: [], stopReason: 'BREAKDOWN', stopHours: 3.5 },
    }
    const checked = gs.validateIncomingEvent(event, false)
    expect(checked.ok).toBe(true)
    expect(checked.value.payload).toMatchObject({ stopReason: 'BREAKDOWN', stopHours: 3.5 })
  })
})
