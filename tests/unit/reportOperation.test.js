import { describe, it, expect } from 'vitest'
import { applyUptime, collectOperation, monthRange, operationBody } from '../../src/domain/report/operation.js'

// 한국 시간 기준. 2026-12 한 달, 시설 ST-01
const RANGE = { from: '2026-12-01', to: '2026-12-31' }
const masters = { sites: [{ siteId: 'ST-01', name: '선별동' }], machines: [{ machineId: 'EQ-01', name: '파쇄기 1호기' }] }
const load = (id, over) => ({ id, kind: 'IN', at: '2026-12-10T01:00:00.000Z', siteId: 'ST-01', kg: 10_000, partner: '군청', wasteType: '폐비닐', ...over })
const out = (id, product, kg, over = {}) => load(id, { kind: 'OUT', product, kg, partner: 'A시멘트', ...over })
const count = (id, product, kg, at) => ({ id, kind: 'COUNT', siteId: 'ST-01', product, kg, at })

const entries = [
  load('i1'),
  load('i2', { at: '2026-12-11T01:00:00.000Z', wasteType: '생활폐기물 혼합' }),
  load('i3', { at: '2026-12-11T05:00:00.000Z' }), // 같은 날 → 운영 일수 2일
  load('i9', { siteId: 'ST-03' }), // 다른 시설
  load('p1', { at: '2026-11-15T01:00:00.000Z', kg: 20_000 }), // 전월
  out('o1', 'SRF', 15_000),
  out('o2', 'RESIDUE', 3_000),
  out('p2', 'SRF', 10_000, { at: '2026-11-20T01:00:00.000Z' }),
  count('c0', 'SRF', 5_000, '2026-11-30T01:00:00.000Z'), // 월초 재고
  count('c1', 'SRF', 7_000, '2026-12-28T01:00:00.000Z'), // 월말 재고
]

const request = (id, over) => ({
  requestId: id, siteId: 'ST-01', machineId: 'EQ-01', title: '파쇄날 교체', priority: 'HIGH', status: 'COMPLETED',
  requestedAt: '2026-12-15T00:00:00.000Z', completedAt: '2026-12-15T12:00:00.000Z', completion: { result: 'ISSUE' }, ...over,
})
const requests = [
  request('R-1'), // 긴급: 12시간 멈춤
  request('R-2', { priority: 'MID', completion: { result: 'FAIL' }, requestedAt: '2026-12-20T00:00:00.000Z', completedAt: '2026-12-21T00:00:00.000Z' }), // 점검 불가: 24시간
  request('R-3', { priority: 'MID' }), // 보통·조치 필요 → 멈춤으로 보지 않음
  request('R-4', { status: 'CANCELLED', completedAt: null, completion: null }), // 취소
  request('R-5', { siteId: 'ST-03' }), // 다른 시설
  request('R-6', { requestedAt: '2026-11-30T12:00:00.000Z', completedAt: '2026-12-01T03:00:00.000Z' }), // 11-30 21:00 ~ 12-01 12:00 → 12월 안은 12시간
]

const NOW = '2027-01-05T00:00:00.000Z'
const collect = (over = {}) => collectOperation({ entries, requests, masters, siteId: 'ST-01', ...RANGE, hoursPerDay: 8, now: NOW, ...over })

describe('monthRange', () => {
  it('YYYY-MM이나 그달의 날짜로 1일~말일을 돌려준다 (윤년 포함)', () => {
    expect(monthRange('2026-12')).toEqual(RANGE)
    expect(monthRange('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(monthRange('2026-13')).toBeNull()
    expect(monthRange('')).toBeNull()
  })
})

describe('collectOperation (월간 위탁운영 물량·가동)', () => {
  it('그 시설·그달의 반입·출하·잔재물과 회수율·잔재물 비율을 모은다', () => {
    const { volumes } = collect()
    expect(volumes).toMatchObject({ inKg: 30_000, processedKg: 30_000, outKg: 18_000, recoveryKg: 15_000, residueKg: 3_000 })
    expect(volumes.recoveryRate).toBeCloseTo(0.5)
    expect(volumes.residueRate).toBeCloseTo(0.1)
    expect(volumes.byProduct).toEqual({ SRF: 15_000, RESIDUE: 3_000 })
    expect(volumes.byWasteType).toEqual({ 폐비닐: 20_000, '생활폐기물 혼합': 10_000 })
  })

  it('생산량 = 회수 제품 출하 + (월말 − 월초 야적량), 감량률 = 1 − (생산량 + 잔재물) ÷ 반입', () => {
    const { volumes } = collect()
    expect(volumes).toMatchObject({ stockStartKg: 5_000, stockEndKg: 7_000, hasCounts: true, productionKg: 17_000 })
    expect(volumes.reductionRate).toBeCloseTo(1 - 20_000 / 30_000)
  })

  it('그달에 처음 실사한 제품은 월초 값이 없으므로 야적량 변화에서 뺀다 (생산량을 부풀리지 않게)', () => {
    const { volumes } = collect({ entries: [...entries, count('c2', 'PYRO_OIL', 9_000, '2026-12-20T01:00:00.000Z')] })
    expect(volumes).toMatchObject({ stockStartKg: 5_000, stockEndKg: 7_000, hasCounts: true, productionKg: 17_000 })
  })

  it('월초에 실사한 제품이 없으면 실사 기록 없음으로 본다', () => {
    const late = entries.filter((e) => e.id !== 'c0')
    expect(collect({ entries: late }).volumes).toMatchObject({ stockStartKg: 0, stockEndKg: 0, hasCounts: false, productionKg: 15_000 })
  })

  it('야적량이 출하보다 많이 줄어 생산량이 음수가 되면 0으로 두고 감량률도 그 값으로 계산한다', () => {
    const drop = [...entries.filter((e) => e.kind !== 'COUNT'), count('c0', 'SRF', 30_000, '2026-11-30T01:00:00.000Z'), count('c1', 'SRF', 0, '2026-12-28T01:00:00.000Z')]
    const { volumes } = collect({ entries: drop })
    expect(volumes.productionKg).toBe(0)
    expect(volumes.reductionRate).toBeCloseTo(1 - 3_000 / 30_000)
  })

  it('실사가 없으면 재고 변화는 0으로 보고 표시한다', () => {
    const { volumes } = collect({ entries: entries.filter((e) => e.kind !== 'COUNT') })
    expect(volumes).toMatchObject({ stockStartKg: 0, stockEndKg: 0, hasCounts: false, productionKg: 15_000 })
  })

  it('반입이 없으면 비율은 null', () => {
    const { volumes } = collect({ from: '2026-10-01', to: '2026-10-31' })
    expect(volumes.inKg).toBe(0)
    expect(volumes.recoveryRate).toBeNull()
    expect(volumes.reductionRate).toBeNull()
  })

  it('전월 실적을 함께 모은다', () => {
    expect(collect().previous).toMatchObject({ month: '2026-11', inKg: 20_000, outKg: 10_000, recoveryKg: 10_000, residueKg: 0 })
    expect(collect().previous.recoveryRate).toBeCloseTo(0.5)
  })

  it('가동: 운영 일수는 반입한 날 수, 정지 시간은 긴급·점검 불가 요청의 요청~완료 시간을 하루 가동 시간 비율로 환산', () => {
    const { uptime } = collect()
    expect(uptime.operatingDays).toBe(2)
    expect(uptime.hoursPerDay).toBe(8)
    expect(uptime.plannedHours).toBe(16)
    // 12h + 24h + 12h = 48h(달력 시간) × 8/24 = 16h
    expect(uptime.stops.map((s) => [s.requestId, s.hours])).toEqual([['R-6', 4], ['R-1', 4], ['R-2', 8]])
    expect(uptime.stops[1]).toMatchObject({ machineName: '파쇄기 1호기', title: '파쇄날 교체', reason: '긴급' })
    expect(uptime.stops[2].reason).toBe('점검 불가')
    expect(uptime.downHours).toBe(16)
    expect(uptime.rate).toBe(0)
  })

  it('아직 끝나지 않은 긴급 요청은 지금(또는 월말)까지 멈춘 것으로 본다', () => {
    const open = [request('R-7', { status: 'IN_PROGRESS', completedAt: null, completion: null, requestedAt: '2026-12-31T03:00:00.000Z' })]
    const { uptime } = collect({ requests: open, now: '2026-12-31T09:00:00.000Z' })
    expect(uptime.stops[0].hours).toBe(2) // 6h × 8/24
    expect(uptime.stops[0].to).toBe('')
  })

  it('여러 요청이 겹친 시간은 정지 시간에 한 번만 센다 (설비별 줄은 그대로)', () => {
    const overlap = [request('R-1'), request('R-8', { machineId: 'EQ-02', requestedAt: '2026-12-15T06:00:00.000Z', completedAt: '2026-12-15T18:00:00.000Z' })]
    const { uptime } = collect({ requests: overlap })
    expect(uptime.stops.map((s) => s.hours)).toEqual([4, 4])
    expect(uptime.downHours).toBe(6) // 00:00~18:00 = 18h × 8/24
  })

  it('그달 날 수를 담는다 (운영 일수 상한)', () => {
    expect(collect().uptime.calendarDays).toBe(31)
    expect(collect({ from: '2026-11-01', to: '2026-11-30' }).uptime.calendarDays).toBe(30)
  })

  it('반입 기록이 없는 달은 운영 일수를 그달 날 수로 둔다', () => {
    expect(collect({ entries: [] }).uptime.operatingDays).toBe(31)
  })

  it('월과 시설 이름을 담는다', () => {
    expect(collect()).toMatchObject({ month: '2026-12', siteId: 'ST-01', siteName: '선별동' })
  })
})

describe('applyUptime (보고서에서 가동 시간 고치기)', () => {
  const base = collect().uptime

  it('운영 일수·하루 가동 시간·정지 시간을 고치면 계획 시간과 가동률을 다시 계산한다', () => {
    const result = applyUptime(base, { operatingDays: '25', hoursPerDay: '16', downHours: '20' })
    expect(result.ok).toBe(true)
    expect(result.value).toMatchObject({ operatingDays: 25, hoursPerDay: 16, plannedHours: 400, downHours: 20, edited: true })
    expect(result.value.rate).toBeCloseTo(0.95)
  })

  it('하루 가동 시간을 바꾸면 정지 내역의 시간도 그 비율로 바꾸고, 정지 시간을 그대로 두었으면 함께 바꾼다', () => {
    const result = applyUptime(base, { operatingDays: '2', hoursPerDay: '16', downHours: '16' })
    expect(result.value.stops.map((s) => s.hours)).toEqual([8, 8, 16])
    expect(result.value).toMatchObject({ plannedHours: 32, downHours: 32 })
  })

  it('하루 가동 시간이 같으면 정지 내역은 그대로 둔다', () => {
    const result = applyUptime(base, { operatingDays: '3', hoursPerDay: '8', downHours: '10' })
    expect(result.value.stops).toBe(base.stops)
    expect(result.value.downHours).toBe(10)
  })

  it('운영 일수는 그달 날 수를 넘을 수 없다 (11월 31일 거부, 예전 초안은 31일까지)', () => {
    const november = collect({ from: '2026-11-01', to: '2026-11-30' }).uptime
    expect(applyUptime(november, { operatingDays: '31', hoursPerDay: '8', downHours: '0' }).error).toContain('0~30')
    const { calendarDays, ...old } = base
    expect(calendarDays).toBe(31)
    expect(applyUptime(old, { operatingDays: '31', hoursPerDay: '8', downHours: '0' }).ok).toBe(true)
  })

  it.each([
    ['운영 일수가 정수가 아님', { operatingDays: '2.5' }, '운영 일수'],
    ['운영 일수 32일', { operatingDays: '32' }, '운영 일수'],
    ['하루 가동 0시간', { hoursPerDay: '0' }, '하루 가동 시간'],
    ['하루 25시간', { hoursPerDay: '25' }, '하루 가동 시간'],
    ['정지 시간 음수', { downHours: '-1' }, '정지 시간'],
    ['정지 시간이 계획보다 김', { downHours: '17' }, '정지 시간'],
  ])('%s → 거부', (_, change, word) => {
    const result = applyUptime(base, { operatingDays: '2', hoursPerDay: '8', downHours: '0', ...change })
    expect(result.ok).toBe(false)
    expect(result.error).toContain(word)
  })

  it('바꾼 것이 없으면 그대로 돌려준다', () => {
    const same = applyUptime(base, { operatingDays: '2', hoursPerDay: '8', downHours: '16' })
    expect(same.value).toBe(base)
  })
})

describe('operationBody (AI 없이 만드는 기본 문장)', () => {
  it('운영 개요·물량 분석·설비 운영·다음 달 계획 문장을 만든다', () => {
    const operation = collect()
    const body = operationBody(operation, { completed: [], open: [] })
    expect(body.summary).toContain('2026년 12월')
    expect(body.summary).toContain('반입 30톤')
    expect(body.summary).toContain('회수율 50%')
    expect(body.summary).toContain('가동률 0%')
    expect(body.findings).toContain('반입: 30톤 (전월 20톤, +50%)')
    expect(body.findings).toContain('감량률')
    expect(body.actions).toContain('파쇄기 1호기 · 파쇄날 교체')
    expect(body.nextPlan).toBe('남은 점검 요청 없음')
  })

  it('전월 실적이 없으면 증감 대신 "전월 기록 없음"', () => {
    const body = operationBody(collect({ entries: entries.filter((e) => !e.at.startsWith('2026-11')) }), { completed: [], open: [] })
    expect(body.findings).toContain('전월 기록 없음')
  })
})
