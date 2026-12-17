import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'

// Apps Script는 파일끼리 전역 이름을 공유하므로 Logic.gs와 함께 실행한다
let gs
beforeAll(() => {
  gs = vm.createContext({})
  for (const file of ['Logic.gs', 'InspectionLogic.gs']) {
    vm.runInContext(readFileSync(resolve(__dirname, '../../apps-script', file), 'utf-8'), gs)
  }
})

const AT = '2026-10-19T01:00:00.000Z'
const LATER = '2026-10-19T02:00:00.000Z'
const site = { siteId: 'ST-01', name: '한빛군 자원순환센터 선별동', sector: 'OPERATION', region: '경남', contact: '정운영', active: true, createdAt: AT, updatedAt: AT }
const machine = { machineId: 'EQ-01', model: 'SH', name: 'V1 1호기', serial: 'V1-2501', siteId: 'ST-01', active: true, createdAt: AT, updatedAt: AT }
const event = {
  id: 'E-1', requestId: 'R-1', type: 'REQUEST', at: AT, actor: '김설비',
  payload: { siteId: 'ST-01', machineId: 'EQ-01', source: 'MANUAL', priority: 'MID', title: '정기 점검', detail: '' },
}
const plain = (v) => JSON.parse(JSON.stringify(v))

describe('validateIncomingSite / Machine / Event', () => {
  it('올바른 값을 받고 글자 앞뒤 공백을 지운다', () => {
    expect(plain(gs.validateIncomingSite({ ...site, name: ' 한빛군 자원순환센터 선별동 ' }))).toEqual({ ok: true, value: site })
    expect(plain(gs.validateIncomingMachine(machine))).toEqual({ ok: true, value: machine })
    expect(gs.validateIncomingEvent(event).ok).toBe(true)
  })

  it.each([
    ['현장 ID', () => gs.validateIncomingSite({ ...site, siteId: '=HYPERLINK()' })],
    ['현장 분야', () => gs.validateIncomingSite({ ...site, sector: 'MOON' })],
    ['현장 이름 길이', () => gs.validateIncomingSite({ ...site, name: '가'.repeat(51) })],
    ['현장 수정일시', () => gs.validateIncomingSite({ ...site, updatedAt: 'x' })],
    ['설비 모델', () => gs.validateIncomingMachine({ ...machine, model: 'V9' })],
    ['설비 현장 ID', () => gs.validateIncomingMachine({ ...machine, siteId: 'nowhere' })],
    ['이벤트 구분', () => gs.validateIncomingEvent({ ...event, type: 'DROP' })],
    ['이벤트 일시', () => gs.validateIncomingEvent({ ...event, at: '어제' })],
    ['이벤트 ID 길이', () => gs.validateIncomingEvent({ ...event, id: 'x'.repeat(65) })],
    ['이벤트 내용 형식', () => gs.validateIncomingEvent({ ...event, payload: 'text' })],
    ['요청 필요 부품 수량', () => gs.validateIncomingEvent({ ...event, payload: { ...event.payload, requestedParts: [{ partNo: 'RC-EQ-001', qty: 0 }] } })],
    ['요청 필요 부품 형식', () => gs.validateIncomingEvent({ ...event, payload: { ...event.payload, requestedParts: 'RC-EQ-001' } })],
    ['요청 필요 부품 종류 수', () => gs.validateIncomingEvent({ ...event, payload: { ...event.payload, requestedParts: Array.from({ length: 21 }, (_, i) => ({ partNo: `RC-X-${i}`, qty: 1 })) } })],
    ['이벤트 내용 크기', () => gs.validateIncomingEvent({ ...event, payload: { ...event.payload, detail: '가'.repeat(4001) } })],
    ['요청 내용', () => gs.validateIncomingEvent({ ...event, payload: { ...event.payload, title: '' } })],
    ['이벤트 일시 형식(ISO 아님)', () => gs.validateIncomingEvent({ ...event, at: '2026' })],
    ['완료 내용: 사용 부품 없음', () => gs.validateIncomingEvent({ ...event, type: 'COMPLETE', payload: { result: 'OK' } })],
    ['완료 내용: 수량', () => gs.validateIncomingEvent({ ...event, type: 'COMPLETE', payload: { result: 'OK', usedParts: [{ partNo: 'A', qty: 0 }] } })],
    ['배정 내용', () => gs.validateIncomingEvent({ ...event, type: 'ASSIGN', payload: {} })],
    ['취소 내용', () => gs.validateIncomingEvent({ ...event, type: 'CANCEL', payload: { reason: 3 } })],
  ])('%s가 틀리면 거부한다', (_, check) => {
    expect(check().ok).toBe(false)
  })

  it('설비가 본사에 있으면(현장 없음) 받는다', () => {
    expect(gs.validateIncomingMachine({ ...machine, siteId: '' }).value.siteId).toBe(null)
  })
})

describe('planInspectionPush', () => {
  const empty = { sites: [], machines: [], eventIds: [] }

  it('새 현장·설비는 추가하고, 이벤트는 처음 보는 ID만 추가한다', () => {
    const plan = gs.planInspectionPush({ ...empty, eventIds: ['E-0'] }, { sites: [site], machines: [machine], events: [event, { ...event, id: 'E-0' }] })
    expect(plan.siteUpserts).toHaveLength(1)
    expect(plan.siteUpserts[0].rowIndex).toBe(null)
    expect(plan.machineUpserts).toHaveLength(1)
    expect(plain(plan.acceptedIds)).toEqual(['E-1'])
    expect(plain(plan.duplicateIds)).toEqual(['E-0'])
  })

  it('수정일시가 더 최신일 때만 기존 행을 바꾼다', () => {
    const existing = { ...empty, sites: [site] }
    expect(gs.planInspectionPush(existing, { sites: [{ ...site, name: '옛 이름' }] }).siteUpserts).toHaveLength(0)
    const newer = gs.planInspectionPush(existing, { sites: [{ ...site, name: '새 이름', updatedAt: LATER }] }).siteUpserts
    expect(newer).toHaveLength(1)
    expect(newer[0].rowIndex).toBe(0)
  })

  it('형식이 틀린 항목은 이유와 함께 돌려준다', () => {
    const plan = gs.planInspectionPush(empty, { sites: [{ ...site, sector: '?' }], events: [{ ...event, type: '?' }] })
    expect(plan.rejectedMasters[0]).toMatchObject({ id: 'ST-01' })
    expect(plan.rejected[0]).toMatchObject({ id: 'E-1' })
  })

  it('같은 요청 안에서 같은 이벤트 ID가 두 번 오면 한 번만 추가한다', () => {
    const plan = gs.planInspectionPush(empty, { events: [event, event] })
    expect(plain(plan.acceptedIds)).toEqual(['E-1'])
    expect(plain(plan.duplicateIds)).toEqual(['E-1'])
  })

  it('목록이 배열이 아니면 거부한다', () => {
    expect(() => gs.planInspectionPush(empty, { events: 'x' })).toThrow(/형식/)
  })

  it('한 번에 너무 많이 보내면 거부한다', () => {
    const events = Array.from({ length: 501 }, (_, i) => ({ ...event, id: `E-${i}` }))
    expect(() => gs.planInspectionPush(empty, { events })).toThrow(/500건/)
  })
})

describe('행 변환', () => {
  it('이벤트 내용은 JSON 글자로 저장하고 다시 읽는다', () => {
    const row = gs.eventToRow(event, LATER)
    expect(row[gs.EVENT_COLUMNS.indexOf('payload')]).toBe(JSON.stringify(event.payload))
    expect(plain(gs.rowToEvent(row))).toEqual(event)
  })

  it('수식처럼 보이는 글자는 작은따옴표를 붙여 저장하고, 읽을 때 뗀다', () => {
    const tricky = { ...event, actor: '=SUM(A1)' }
    const row = gs.eventToRow(tricky, LATER)
    expect(row[gs.EVENT_COLUMNS.indexOf('actor')]).toBe("'=SUM(A1)")
    expect(gs.rowToEvent(row).actor).toBe('=SUM(A1)')
  })

  it('현장·설비 행을 되돌린다 (시트의 FALSE 글자도 사용 중지로 읽음)', () => {
    expect(plain(gs.rowToSite(gs.siteToRow(site)))).toEqual(site)
    const row = gs.machineToRow({ ...machine, siteId: null })
    row[gs.MACHINE_COLUMNS.indexOf('active')] = 'FALSE'
    expect(plain(gs.rowToMachine(row))).toEqual({ ...machine, siteId: null, active: false })
  })

  it('JSON이 깨진 행은 걸러서 개수만 알린다', () => {
    const broken = gs.eventToRow(event, LATER)
    broken[gs.EVENT_COLUMNS.indexOf('payload')] = '{broken'
    const result = gs.filterValidEvents([gs.rowToEvent(broken), gs.rowToEvent(gs.eventToRow({ ...event, id: 'E-2' }, LATER))])
    expect(result.events).toHaveLength(1)
    expect(result.invalidCount).toBe(1)
  })
})

describe('filterValidEvents 중복', () => {
  it('시트에 같은 ID 행이 두 개면 하나만 보낸다', () => {
    const rows = [gs.eventToRow(event, LATER), gs.eventToRow(event, LATER)].map(gs.rowToEvent)
    const result = gs.filterValidEvents(rows)
    expect(result.events).toHaveLength(1)
    expect(result.invalidCount).toBe(1)
  })
})

describe('부품 출고 요청: 받을 때만 엄격하게', () => {
  const badParts = { ...event, id: 'E-9', payload: { ...event.payload, requestedParts: [{ partNo: 'RC-EQ-001', qty: 0 }] } }

  it('기기가 보낸 요청의 부품 목록이 틀리면 시트에 저장하지 않는다', () => {
    const plan = gs.planInspectionPush({ sites: [site], machines: [machine], eventIds: [] }, { events: [badParts] })
    expect(plan.appendEvents).toHaveLength(0)
    expect(plan.rejected[0].reason).toMatch(/부품 출고 요청/)
  })

  it('시트에서 부품 목록만 틀어진 요청은 기기로 돌려줄 때 버리지 않는다 (배정·완료 기록이 갈 곳을 잃지 않게)', () => {
    const rows = [gs.eventToRow(badParts, LATER)].map(gs.rowToEvent)
    const result = gs.filterValidEvents(rows)
    expect(result.events.map((e) => e.id)).toEqual(['E-9'])
    expect(result.invalidCount).toBe(0)
  })

  it('돌려줄 때도 필수 항목(현장·설비·제목)이 없으면 걸러 낸다', () => {
    const noTitle = { ...event, id: 'E-8', payload: { ...event.payload, title: '' } }
    expect(gs.filterValidEvents([gs.eventToRow(noTitle, LATER)].map(gs.rowToEvent)).invalidCount).toBe(1)
  })
})

describe('needsFullEventPull', () => {
  it('처음 받거나, 받은 위치 직전 행 ID가 다르면(행 삭제·정렬) 전체를 다시 보낸다', () => {
    expect(gs.needsFullEventPull(0, null, null)).toBe(true)
    expect(gs.needsFullEventPull(3, 'E-3', 'E-3')).toBe(false)
    expect(gs.needsFullEventPull(3, 'E-3', 'E-9')).toBe(true)
    expect(gs.needsFullEventPull(3, null, 'E-3')).toBe(true)
  })
})
