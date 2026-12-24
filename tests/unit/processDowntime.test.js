import { describe, it, expect } from 'vitest'
import { downtimeAnalysis } from '../../src/domain/process/downtime.js'
import { collectOperation } from '../../src/domain/report/operation.js'

const NOW = '2026-12-10T03:00:00.000Z' // 한국 12-10 정오
const sites = [{ siteId: 'ST-01', name: '선별동' }, { siteId: 'ST-02', name: '건조동' }, { siteId: 'ST-09', name: '닫음', active: false }]
const machines = [
  { machineId: 'EQ-01', model: 'SH', name: '파쇄기 1호기', siteId: 'ST-01' },
  { machineId: 'EQ-02', model: 'IS', name: '선별기 1호기', siteId: 'ST-01' },
  { machineId: 'EQ-04', model: 'DR', name: '건조기 1호기', siteId: 'ST-02' },
  { machineId: 'EQ-06', model: 'SH', name: '파쇄기 2호기', siteId: null },
]
const done = (id, machineId, completedAt, completion, over = {}) => ({
  requestId: id, siteId: machineId === 'EQ-04' ? 'ST-02' : 'ST-01', machineId, title: `요청 ${id}`, priority: 'MID', status: 'COMPLETED',
  requestedAt: '2026-11-01T00:00:00.000Z', completedAt, completion: { result: 'ISSUE', usedParts: [], ...completion }, ...over,
})
const requests = [
  done('A', 'EQ-01', '2026-12-03T06:00:00.000Z', { stopReason: 'BREAKDOWN', stopHours: 6 }),
  done('B', 'EQ-01', '2026-12-05T06:00:00.000Z', { stopReason: 'PLANNED', stopHours: 2 }),
  done('C', 'EQ-04', '2026-12-08T06:00:00.000Z', { stopReason: 'BREAKDOWN', stopHours: 4 }),
  done('D', 'EQ-02', '2026-12-09T06:00:00.000Z', { stopReason: 'NONE', stopHours: 0 }),
  done('E', 'EQ-02', '2026-11-20T06:00:00.000Z', { stopReason: 'POWER', stopHours: 3 }), // 지난달
  // 예전 기록: 긴급, 12-09 15:00Z ~ 12-10 03:00Z (12시간 달력 × 8/24 = 4시간)
  done('F', 'EQ-04', '2026-12-10T03:00:00.000Z', { result: 'OK' }, { priority: 'HIGH', requestedAt: '2026-12-09T15:00:00.000Z' }),
  done('G', 'EQ-04', '2026-12-04T06:00:00.000Z', { stopReason: 'OTHER', stopHours: 1 }, { status: 'CANCELLED' }),
]

const run = (over = {}) => downtimeAnalysis({ sites, machines, requests, month: '2026-12', hoursPerDay: 8, now: NOW, ...over })

describe('downtimeAnalysis (비가동 분석)', () => {
  it('그달 정지를 사유별로 쌓는다 (정지 없음·취소 제외, 예전 기록은 사유 미기록)', () => {
    const a = run()
    expect(a.totalHours).toBe(16)
    expect(a.count).toBe(4)
    expect(a.unknownCount).toBe(1)
    expect(a.byReason).toEqual([
      { reason: 'BREAKDOWN', label: '고장', hours: 10, count: 2 },
      { reason: 'PLANNED', label: '정기 점검·계획 정비', hours: 2, count: 1 },
      { reason: 'UNKNOWN', label: '사유 미기록', hours: 4, count: 1 },
    ])
  })

  it('설비별로 정지 시간이 많은 순, 주 사유와 가용률(지난 10일 × 8시간)', () => {
    const a = run()
    expect(a.days).toBe(10)
    expect(a.byMachine.map((m) => [m.machineId, m.hours])).toEqual([['EQ-01', 8], ['EQ-04', 8], ['EQ-02', 0]])
    expect(a.byMachine[0]).toMatchObject({ stage: '파쇄', topReason: { reason: 'BREAKDOWN', hours: 6 }, availability: 0.9 })
    expect(a.byMachine[2].topReason).toBeNull()
    // 본사 정비 중(EQ-06)은 빼고 3대 × 80시간
    expect(a.plannedHours).toBe(240)
    expect(a.availability).toBeCloseTo(1 - 16 / 240)
  })

  it('시설을 고르면 그 시설만, 정지 기록은 최근 순, 지난달 합계도 준다', () => {
    const a = run({ siteId: 'ST-02' })
    expect(a.records.map((r) => r.requestId)).toEqual(['F', 'C'])
    expect(a.byMachine.map((m) => m.machineId)).toEqual(['EQ-04'])
    expect(run().previous).toMatchObject({ month: '2026-11', totalHours: 3 })
  })

  it('지난달은 그달 전체(30일)로, 미래 달은 계획 시간 0', () => {
    const nov = run({ month: '2026-11' })
    expect(nov).toMatchObject({ days: 30, isCurrent: false, totalHours: 3 })
    const jan = run({ month: '2027-01' })
    expect(jan).toMatchObject({ days: 0, totalHours: 0, availability: null })
  })

  it('같은 설비에서 겹친 정지는 설비·전체 시간에 한 번만 (사유별에는 각각)', () => {
    const overlap = [
      done('X', 'EQ-01', '2026-12-05T06:00:00.000Z', { stopReason: 'BREAKDOWN', stopHours: 4 }),
      done('Y', 'EQ-01', '2026-12-05T05:00:00.000Z', { stopReason: 'OTHER', stopHours: 2 }), // 03:00~05:00, X(02:00~06:00) 안에 있음
    ]
    const a = run({ requests: overlap })
    expect(a.byMachine[0]).toMatchObject({ machineId: 'EQ-01', hours: 4, count: 2 })
    expect(a.totalHours).toBe(4)
    expect(a.byReason.map((r) => [r.reason, r.hours])).toEqual([['BREAKDOWN', 4], ['OTHER', 2]])
  })

  it('달을 걸친 정지는 그달에 든 부분만 센다', () => {
    // 12-01 02:00(한국) 완료, 5시간 → 11-30 21:00 ~ 12-01 02:00: 11월 3시간, 12월 2시간
    const across = [done('Z', 'EQ-01', '2026-11-30T17:00:00.000Z', { stopReason: 'BREAKDOWN', stopHours: 5 })]
    expect(run({ requests: across }).totalHours).toBe(2)
    expect(run({ requests: across, month: '2026-11' }).totalHours).toBe(3)
  })

  it('달 형식이나 하루 가동 시간(1~24)이 틀리면 null', () => {
    expect(run({ month: '2026-13' })).toBeNull()
    expect(run({ hoursPerDay: 0.5 })).toBeNull()
    expect(run({ hoursPerDay: 0 })).toBeNull()
    expect(run({ hoursPerDay: 25 })).toBeNull()
  })
})

describe('위탁운영 보고서 가동률과 같은 규칙', () => {
  it('정지 사유를 적은 완료는 그 시간·사유로, 정지 없음은 빼고 계산한다', () => {
    const masters = { sites, machines }
    const op = collectOperation({ entries: [], requests, masters, siteId: 'ST-01', from: '2026-12-01', to: '2026-12-31', hoursPerDay: 8, now: NOW })
    expect(op.uptime.stops.map((s) => [s.requestId, s.reason, s.hours])).toEqual([['A', '고장', 6], ['B', '정기 점검·계획 정비', 2]])
    expect(op.uptime.downHours).toBe(8)
  })
})
