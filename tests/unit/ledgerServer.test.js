import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'
import { generateLedgerSample } from '../../src/data/ledgerSample.js'
import { isValidContract, isValidLedgerEvent } from '../../src/domain/ledger/validation.js'

// apps-script/LedgerLogic.gs: 반입·출하 장부를 시트에 저장할 때(엄격)와 기기로 돌려줄 때(너그럽게)의 판단
let gs
beforeAll(() => {
  gs = vm.createContext({})
  for (const file of ['Logic.gs', 'InspectionLogic.gs', 'LedgerLogic.gs']) {
    vm.runInContext(readFileSync(resolve(__dirname, '../../apps-script', file), 'utf-8'), gs)
  }
})

const AT = '2026-12-17T01:00:00.000Z'
const IN = { id: 'LG-1', kind: 'IN', at: AT, recordedAt: AT, actor: '김반장', siteId: 'ST-01', kg: 9100, ticketNo: 'T-1', vehicleNo: '12가3456', partner: '한빛군청', wasteType: '폐비닐', memo: '' }
const OUT = { id: 'LG-2', kind: 'OUT', at: AT, recordedAt: AT, actor: '', siteId: 'ST-01', kg: 22000, ticketNo: '', vehicleNo: '', partner: 'A시멘트', product: 'SRF', memo: '' }
const COUNT = { id: 'LG-3', kind: 'COUNT', at: AT, recordedAt: AT, actor: '', siteId: 'ST-01', product: 'SRF', kg: 54000, memo: '' }
const VOID = { id: 'LG-4', kind: 'VOID', at: AT, recordedAt: AT, actor: '', targetId: 'LG-1', reason: '무게 잘못 적음' }
const CONTRACT = { contractId: 'K-1', partner: 'A시멘트', product: 'SRF', year: 2026, targetTons: 30000, updatedAt: AT, deleted: false }

// vm 컨텍스트의 객체를 이 쪽 객체와 비교할 수 있게 바꾼다
const plain = (value) => JSON.parse(JSON.stringify(value))

describe('validateLedgerEvent', () => {
  it.each([IN, OUT, COUNT, VOID])('앱이 만든 기록($kind)은 그대로 통과한다', (event) => {
    const result = gs.validateLedgerEvent(event)
    expect(result.ok).toBe(true)
    expect(plain(result.value)).toEqual(event)
  })

  it.each([
    ['ID 형식', { ...IN, id: '../x' }],
    ['구분', { ...IN, kind: 'MOVE' }],
    ['일시', { ...IN, at: '어제' }],
    ['시설 ID', { ...IN, siteId: 'X' }],
    ['한 차 60톤 초과', { ...IN, kg: 60001 }],
    ['0kg 반입', { ...IN, kg: 0 }],
    ['소수 kg', { ...IN, kg: 10.5 }],
    ['반입처 없음', { ...IN, partner: '' }],
    ['성상 없음', { ...IN, wasteType: ' ' }],
    ['모르는 제품', { ...OUT, product: 'GOLD' }],
    ['취소 대상 없음', { ...VOID, targetId: '' }],
    ['취소 사유 없음', { ...VOID, reason: '' }],
    ['메모 너무 김', { ...IN, memo: '가'.repeat(201) }],
    ['객체 기본 속성 이름의 구분', { ...IN, kind: 'constructor' }],
    ['객체 기본 속성 이름의 제품', { ...OUT, product: 'toString' }],
    ['객체 기본 속성 이름의 ID', { ...IN, id: 'constructor' }],
    ['객체 기본 속성 이름의 취소 대상', { ...VOID, targetId: 'hasOwnProperty' }],
  ])('저장할 때는 %s을(를) 거부한다', (_, event) => {
    expect(gs.validateLedgerEvent(event).ok).toBe(false)
  })

  it('시트에서 돌려줄 때는 길이·무게 한도는 보지 않는다 (손으로 고친 행 때문에 기록이 사라지지 않게)', () => {
    const edited = { ...IN, kg: 70000, memo: '가'.repeat(300) }
    expect(gs.validateLedgerEvent(edited).ok).toBe(false)
    expect(gs.validateLedgerEvent(edited, true).ok).toBe(true)
  })

  it('돌려줄 때 통과한 기록은 앱의 검사도 통과한다', () => {
    const sample = generateLedgerSample({ now: AT })
    sample.events.forEach((e) => expect(isValidLedgerEvent(plain(gs.validateLedgerEvent(e, true).value))).toBe(true))
    sample.events.forEach((e) => expect(gs.validateLedgerEvent(e).ok).toBe(true))
  })
})

describe('validateLedgerContract', () => {
  it('올바른 계약과 지운 표시가 있는 계약은 통과한다', () => {
    expect(plain(gs.validateLedgerContract(CONTRACT).value)).toEqual(CONTRACT)
    expect(gs.validateLedgerContract({ ...CONTRACT, deleted: true }).value.deleted).toBe(true)
  })

  it('시트에서 돌려줄 때는 길이·물량 상한은 보지 않는다', () => {
    const edited = { ...CONTRACT, partner: '가'.repeat(60), targetTons: 20_000_000 }
    expect(gs.validateLedgerContract(edited).ok).toBe(false)
    expect(gs.validateLedgerContract(edited, true).ok).toBe(true)
  })

  it.each([
    ['객체 기본 속성 이름의 ID', { ...CONTRACT, contractId: 'constructor' }],
    ['객체 기본 속성 이름의 제품', { ...CONTRACT, product: 'constructor' }],
    ['잔재물 계약', { ...CONTRACT, product: 'RESIDUE' }],
    ['연도', { ...CONTRACT, year: 1999 }],
    ['물량 0', { ...CONTRACT, targetTons: 0 }],
    ['수요처 없음', { ...CONTRACT, partner: '' }],
    ['수정 일시', { ...CONTRACT, updatedAt: '' }],
  ])('%s을(를) 거부한다', (_, contract) => {
    expect(gs.validateLedgerContract(contract).ok).toBe(false)
  })
})

describe('planLedgerPush', () => {
  it('처음 보는 기록만 덧붙이고, 이미 있는 것은 중복, 틀린 것은 거부로 알린다', () => {
    const plan = gs.planLedgerPush({ eventIds: ['LG-1'], contracts: [] }, { events: [IN, OUT, { ...OUT }, { ...COUNT, kg: -1 }], contracts: [] })
    expect(plain(plan.acceptedIds)).toEqual(['LG-2'])
    expect(plain(plan.duplicateIds)).toEqual(['LG-1', 'LG-2'])
    expect(plain(plan.rejected.map((r) => r.id))).toEqual(['LG-3'])
    expect(plan.appendEvents).toHaveLength(1)
  })

  it('계약은 수정 일시가 더 최신일 때만 고친다', () => {
    const existing = { eventIds: [], contracts: [CONTRACT] }
    const older = gs.planLedgerPush(existing, { events: [], contracts: [{ ...CONTRACT, targetTons: 1, updatedAt: '2026-01-01T00:00:00.000Z' }] })
    expect(older.contractUpserts).toHaveLength(0)
    const newer = gs.planLedgerPush(existing, { events: [], contracts: [{ ...CONTRACT, deleted: true, updatedAt: '2026-12-18T00:00:00.000Z' }] })
    expect(plain(newer.contractUpserts)).toEqual([{ item: { ...CONTRACT, deleted: true, updatedAt: '2026-12-18T00:00:00.000Z' }, rowIndex: 0 }])
  })

  it('한 번에 너무 많이 보내거나 목록이 아니면 오류를 낸다', () => {
    expect(() => gs.planLedgerPush({ eventIds: [], contracts: [] }, { events: 'x' })).toThrow()
    expect(() => gs.planLedgerPush({ eventIds: [], contracts: [] }, { events: Array(501).fill(IN) })).toThrow()
  })
})

describe('행 변환', () => {
  it.each([IN, OUT, COUNT, VOID])('$kind 기록은 행으로 갔다가 같은 값으로 돌아온다', (event) => {
    const row = gs.ledgerEventToRow(event, AT)
    expect(row).toHaveLength(gs.LEDGER_COLUMNS.length)
    expect(plain(gs.rowToLedgerEvent(row))).toEqual(event)
  })

  it('수식처럼 보이는 글은 글자로 저장하고 되돌린다', () => {
    const row = gs.ledgerEventToRow({ ...IN, memo: '=SUM(A1)' }, AT)
    expect(row[gs.LEDGER_COLUMNS.indexOf('memo')]).toBe("'=SUM(A1)")
    expect(gs.rowToLedgerEvent(row).memo).toBe('=SUM(A1)')
  })

  it('구분 칸이 객체 기본 속성 이름이어도 멈추지 않고 형식 오류로 센다', () => {
    const row = gs.ledgerEventToRow(IN, AT).map((cell, i) => (gs.LEDGER_COLUMNS[i] === 'kind' ? 'toString' : cell))
    expect(gs.filterValidLedgerEvents([gs.rowToLedgerEvent(row)]).invalidCount).toBe(1)
  })

  it('무게 칸을 비우면 0kg이 아니라 형식 오류로 본다', () => {
    const row = gs.ledgerEventToRow(IN, AT).map((cell, i) => (gs.LEDGER_COLUMNS[i] === 'kg' ? '' : cell))
    expect(gs.filterValidLedgerEvents([gs.rowToLedgerEvent(row)]).invalidCount).toBe(1)
  })

  it('시트가 숫자를 글자로 돌려줘도 kg은 숫자로 읽는다', () => {
    const row = gs.ledgerEventToRow(IN, AT).map((cell, i) => (gs.LEDGER_COLUMNS[i] === 'kg' ? '9100' : cell))
    expect(gs.rowToLedgerEvent(row).kg).toBe(9100)
  })

  it('계약은 행으로 갔다가 같은 값으로 돌아온다 (지운 표시 포함)', () => {
    const deleted = { ...CONTRACT, deleted: true }
    expect(plain(gs.rowToLedgerContract(gs.ledgerContractToRow(deleted)))).toEqual(deleted)
    expect(gs.rowToLedgerContract(gs.ledgerContractToRow(CONTRACT)).deleted).toBe(false)
  })

  it('형식이 깨지거나 ID가 겹친 행은 빼고 개수만 센다', () => {
    const result = gs.filterValidLedgerEvents([IN, { ...IN }, { ...OUT, kind: '' }, COUNT])
    expect(plain(result.events.map((e) => e.id))).toEqual(['LG-1', 'LG-3'])
    expect(result.invalidCount).toBe(2)
  })
})
