import { describe, it, expect } from 'vitest'
import { loadAppsScript } from '../support/fakeGoogle.js'

// 실제 Code.gs·Ledger.gs를 가짜 시트 위에서 실행한다
const TOKEN = 'servertoken01234567'
const AT = '2026-12-17T01:00:00.000Z'
const IN = { id: 'LG-1', kind: 'IN', at: AT, recordedAt: AT, actor: '김반장', siteId: 'ST-01', kg: 9100, ticketNo: '0012', vehicleNo: '12가3456', partner: '한빛군청', wasteType: '폐비닐', memo: '=1+1' }
const VOID = { id: 'LG-2', kind: 'VOID', at: AT, recordedAt: AT, actor: '', targetId: 'LG-1', reason: '두 번 적음' }
const CONTRACT = { contractId: 'K-1', partner: 'A시멘트', product: 'SRF', year: 2026, targetTons: 30000, updatedAt: AT, deleted: false }

const setup = () => {
  const gas = loadAppsScript({ properties: { APP_TOKEN: TOKEN } })
  const post = (action, body = {}) => gas.post({ action, token: TOKEN, ...body })
  return { gas, post }
}

describe('ledgerPush / ledgerPull', () => {
  it('올린 기록·계약을 그대로 다시 받는다 (계근표 앞자리 0, 수식처럼 보이는 메모 포함)', () => {
    const { gas, post } = setup()
    const pushed = post('ledgerPush', { events: [IN, VOID], contracts: [CONTRACT] })
    expect(pushed).toMatchObject({ ok: true, schema: 1, acceptedIds: ['LG-1', 'LG-2'], duplicateIds: [], rejected: [], rejectedContracts: [], total: 2 })
    expect(Object.keys(gas.sheets)).toEqual(expect.arrayContaining(['ledger_v1', 'contracts_v1']))

    const pulled = post('ledgerPull', { offset: 0 })
    expect(pulled).toMatchObject({ ok: true, schema: 1, full: true, total: 2, lastRowId: 'LG-2', invalidCount: 0 })
    expect(pulled.events).toEqual([IN, VOID])
    expect(pulled.contracts).toEqual([CONTRACT])
  })

  it('받은 위치 이후만 돌려주고, 같은 기록은 중복으로 알린다', () => {
    const { post } = setup()
    post('ledgerPush', { events: [IN] })
    expect(post('ledgerPush', { events: [IN, VOID] })).toMatchObject({ acceptedIds: ['LG-2'], duplicateIds: ['LG-1'], total: 2 })
    expect(post('ledgerPull', { offset: 1, lastRowId: 'LG-1' }).events.map((e) => e.id)).toEqual(['LG-2'])
  })

  it('계약을 고치거나 지우면 같은 행을 바꾼다', () => {
    const { post } = setup()
    post('ledgerPush', { contracts: [CONTRACT] })
    post('ledgerPush', { contracts: [{ ...CONTRACT, deleted: true, updatedAt: '2026-12-18T00:00:00.000Z' }] })
    expect(post('ledgerPull', { offset: 0 }).contracts).toEqual([{ ...CONTRACT, deleted: true, updatedAt: '2026-12-18T00:00:00.000Z' }])
  })

  it('형식이 틀린 기록은 저장하지 않고 이유를 알린다', () => {
    const { post } = setup()
    const pushed = post('ledgerPush', { events: [{ ...IN, kg: 70000 }] })
    expect(pushed.rejected).toEqual([{ id: 'LG-1', reason: '무게가 올바르지 않습니다.' }])
    expect(pushed.total).toBe(0)
  })

  it('목록 형식이 틀리면 서버 오류로 답하되 자세한 내용은 숨긴다', () => {
    const { post } = setup()
    expect(post('ledgerPush', { events: 'x' })).toMatchObject({ ok: false, code: 'SERVER_ERROR' })
  })

  it('setup()이 장부 탭을 만든다', () => {
    const { gas } = setup()
    gas.context.setup()
    expect(gas.sheets.ledger_v1).toBeDefined()
    expect(gas.sheets.contracts_v1).toBeDefined()
  })
})
