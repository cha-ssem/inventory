import { describe, it, expect } from 'vitest'
import { generateInspectionSample, generateMachineStock } from '../../src/data/inspectionSample.js'
import { blockedRequests } from '../../src/domain/inspection/dashboardPanels.js'
import { MACHINE_PARTS } from '../../src/data/facilityCatalog.js'
import { isValidInspectionState } from '../../src/domain/inspection/validation.js'
import { isValidPart, isValidTransaction } from '../../src/domain/backup.js'
import { MODEL_METRICS, SECTORS } from '../../src/domain/inspection/constants.js'
import { foldRequests } from '../../src/domain/inspection/flow.js'

const NOW = '2026-10-19T09:00:00.000Z'

describe('generateInspectionSample', () => {
  const sample = generateInspectionSample({ now: NOW })

  it('형식이 올바른 상태를 만든다', () => {
    expect(isValidInspectionState(sample)).toBe(true)
  })

  it('여러 분야의 현장 8곳과 설비 6대를 담는다', () => {
    expect(sample.sites).toHaveLength(8)
    expect(sample.machines).toHaveLength(6)
    const sectors = new Set(sample.sites.map((s) => s.sector))
    expect(sectors.size).toBe(Object.keys(SECTORS).length)
    expect(new Set(sample.machines.map((r) => r.model))).toEqual(new Set(Object.keys(MODEL_METRICS)))
  })

  it('설비는 있는 현장에만 배치한다', () => {
    const siteIds = new Set(sample.sites.map((s) => s.siteId))
    sample.machines.forEach((r) => expect(r.siteId === null || siteIds.has(r.siteId)).toBe(true))
  })

  it('이벤트의 현장·설비는 모두 존재한다', () => {
    const siteIds = new Set(sample.sites.map((s) => s.siteId))
    const machineIds = new Set(sample.machines.map((r) => r.machineId))
    sample.events.filter((e) => e.type === 'REQUEST').forEach((e) => {
      expect(siteIds.has(e.payload.siteId)).toBe(true)
      expect(machineIds.has(e.payload.machineId)).toBe(true)
    })
  })

  it('센서·로그가 만든 요청은 기준 ID와 그 설비 모델의 부품 출고 요청을 담는다', () => {
    const requests = foldRequests(sample.events)
    expect(requests.get('RC-R-009')).toMatchObject({ source: 'SENSOR', ruleId: 'dryer-hot', requestedParts: [{ partNo: 'RC-EQ-009', qty: 1 }] })
    expect(requests.get('RC-R-003')).toMatchObject({ ruleId: 'motor-overcurrent', requestedParts: [{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-002', qty: 1 }] })
    expect(requests.get('RC-R-006')).toMatchObject({ source: 'LOG', ruleId: 'bearing-hot' })
    expect(requests.get('RC-R-001').requestedParts).toBeUndefined()
  })

  it('보고서 시연을 위해 지난 2주 안에 완료된 점검과, 아직 열린 요청을 함께 담는다', () => {
    const completed = sample.events.filter((e) => e.type === 'COMPLETE')
    expect(completed.length).toBeGreaterThanOrEqual(5)
    const closed = new Set(sample.events.filter((e) => e.type === 'COMPLETE' || e.type === 'CANCEL').map((e) => e.requestId))
    const open = sample.events.filter((e) => e.type === 'REQUEST' && !closed.has(e.requestId))
    expect(open.length).toBeGreaterThanOrEqual(3)
  })

  it('이벤트는 시간 순서이고 지금보다 늦지 않다', () => {
    const times = sample.events.map((e) => e.at)
    expect([...times].sort()).toEqual(times)
    expect(times.every((t) => t <= NOW)).toBe(true)
  })

  it('모든 이벤트가 흐름 규칙에 맞아서 버려지는 것이 없다', () => {
    const requests = foldRequests(sample.events)
    const kept = [...requests.values()].reduce((sum, r) => sum + r.history.length, 0)
    expect(kept).toBe(sample.events.length)
    const statuses = [...requests.values()].map((r) => r.status)
    expect(statuses.filter((s) => s === 'COMPLETED')).toHaveLength(7)
    expect(new Set(statuses)).toEqual(new Set(['COMPLETED', 'REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'CANCELLED']))
  })

  it('같은 시각이면 늘 같은 데이터를 만든다 (기기끼리 ID가 겹쳐도 같은 내용)', () => {
    expect(generateInspectionSample({ now: NOW })).toEqual(sample)
  })

  it('점검에 쓴 부품은 설비 부품 목록에 있다', () => {
    const partNos = new Set(MACHINE_PARTS.map((p) => p.partNo))
    sample.events
      .filter((e) => e.type === 'COMPLETE')
      .flatMap((e) => e.payload.usedParts)
      .forEach((u) => expect(partNos.has(u.partNo)).toBe(true))
  })
})

describe('generateMachineStock', () => {
  it('설비 부품과 첫 입고 기록을 만든다', () => {
    const { parts, transactions } = generateMachineStock({ now: NOW })
    expect(parts).toHaveLength(MACHINE_PARTS.length)
    parts.forEach((p) => expect(isValidPart(p)).toBe(true))
    transactions.forEach((t) => expect(isValidTransaction(t)).toBe(true))
    expect(transactions.filter((t) => t.type === 'IN')).toHaveLength(MACHINE_PARTS.length)
  })

  it('샘플 점검에서 쓴 부품은 출고 기록으로 남기고(메모에 요청 번호), 재고가 모자라지 않다', () => {
    const { transactions } = generateMachineStock({ now: NOW })
    const used = generateInspectionSample({ now: NOW }).events.filter((e) => e.type === 'COMPLETE').flatMap((e) =>
      e.payload.usedParts.map((u) => ({ ...u, requestId: e.requestId })),
    )
    const outs = transactions.filter((t) => t.type === 'OUT' && t.memo.startsWith('점검 '))
    expect(outs).toHaveLength(used.length)
    used.forEach((u) => expect(outs.some((t) => t.partNo === u.partNo && t.qty === u.qty && t.memo.includes(u.requestId))).toBe(true))
    const stock = new Map()
    transactions.forEach((t) => {
      stock.set(t.partNo, (stock.get(t.partNo) || 0) + (t.type === 'IN' ? t.qty : -t.qty))
      expect(stock.get(t.partNo)).toBeGreaterThanOrEqual(0)
    })
  })

  it('건조기 히터는 다른 시설 지원으로 모두 출고돼, 열린 「건조기 과열」 요청이 부품 때문에 막힌다 (대시보드 시연용)', () => {
    const { parts, transactions } = generateMachineStock({ now: NOW })
    const stock = transactions.reduce((acc, t) => new Map([...acc, [t.partNo, (acc.get(t.partNo) || 0) + (t.type === 'IN' ? t.qty : -t.qty)]]), new Map())
    expect(stock.get('RC-EQ-009')).toBe(0)
    expect(transactions.some((t) => t.partNo === 'RC-EQ-009' && t.type === 'OUT' && t.memo.includes('지원'))).toBe(true)
    const requests = [...foldRequests(generateInspectionSample({ now: NOW }).events).values()]
    const blocked = blockedRequests({ requests, parts, stockMap: stock })
    expect(blocked.map((b) => b.request.title)).toEqual(['건조기 과열'])
  })

  it('기록은 시간 순서다 (입고가 출고보다 먼저)', () => {
    const times = generateMachineStock({ now: NOW }).transactions.map((t) => t.createdAt)
    expect([...times].sort()).toEqual(times)
  })

  it('품번은 RC- 로 시작해서 삼광 부품(SK-)과 겹치지 않는다', () => {
    MACHINE_PARTS.forEach((p) => expect(p.partNo).toMatch(/^RC-[A-Z]+-\d{3}$/))
  })
})
