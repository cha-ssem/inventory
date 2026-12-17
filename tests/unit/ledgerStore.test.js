import { describe, it, expect, vi } from 'vitest'
import { createLedgerStore } from '../../src/data/ledgerStore.js'
import { EMPTY_LEDGER } from '../../src/domain/ledger/validation.js'

const NOW = '2026-12-17T03:00:00.000Z'
const sites = [{ siteId: 'ST-01', name: '선별동', sector: 'OPERATION' }, { siteId: 'ST-05', name: 'SRF', sector: 'SRF' }]

const memoryStorage = (initial = null, { failSave = false } = {}) => {
  let saved = initial
  return {
    load: () => saved,
    save: (s) => (failSave ? false : ((saved = s), true)),
    clear: () => ((saved = null), true),
    peek: () => saved,
  }
}

const make = (opts = {}) => {
  let n = 0
  const onLocalChange = vi.fn()
  const storage = opts.storage ?? memoryStorage()
  const store = createLedgerStore({ storage, getSites: () => sites, now: () => NOW, makeId: () => `ID-${++n}`, onLocalChange })
  return { store, storage, onLocalChange }
}

const inbound = { kind: 'IN', at: '2026-12-17T01:00:00.000Z', siteId: 'ST-01', tons: '10', partner: '한빛군청', wasteType: '폐비닐' }

describe('createLedgerStore', () => {
  it('빈 장부로 시작하고, 기록을 더하면 저장·알림·동기화 대상에 올린다', () => {
    const { store, storage, onLocalChange } = make()
    expect(store.getState()).toEqual(EMPTY_LEDGER)
    const listener = vi.fn()
    store.subscribe(listener)
    const result = store.addEntry(inbound, '김계근')
    expect(result.ok).toBe(true)
    expect(store.entries()).toHaveLength(1)
    expect(storage.peek().events).toHaveLength(1)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(onLocalChange).toHaveBeenCalledWith({ events: [result.value] })
  })

  it('입력이 틀리면 저장하지 않고 이유를 돌려준다', () => {
    const { store } = make()
    expect(store.addEntry({ ...inbound, tons: '0' }).ok).toBe(false)
    expect(store.getState().events).toHaveLength(0)
  })

  it('같은 시설의 같은 계근표 번호면 경고와 함께 저장한다 (막지는 않음)', () => {
    const { store } = make()
    store.addEntry({ ...inbound, ticketNo: 'T-1' })
    const again = store.addEntry({ ...inbound, ticketNo: 'T-1' })
    expect(again.ok).toBe(true)
    expect(again.warning).toMatch(/계근표 번호/)
  })

  it('취소하면 집계에서 빠지고, 두 번 취소할 수는 없다', () => {
    const { store } = make()
    const { value } = store.addEntry(inbound)
    expect(store.voidEntry(value.id, '잘못 입력').ok).toBe(true)
    expect(store.entries()).toHaveLength(0)
    expect(store.voidEntry(value.id, '또').ok).toBe(false)
    expect(store.voidEntry('없는ID', '사유').ok).toBe(false)
  })

  it('공급계약을 더하고 고치고 지운다 (지운 것은 표시만, 동기화를 위해 남김)', () => {
    const { store, onLocalChange } = make()
    const added = store.saveContract({ partner: 'A시멘트', product: 'SRF', year: '2026', targetTons: '1000' })
    expect(store.contracts()).toHaveLength(1)
    const updated = store.saveContract({ partner: 'A시멘트', product: 'SRF', year: '2026', targetTons: '2000' }, added.value.contractId)
    expect(store.contracts()[0].targetTons).toBe(2000)
    expect(updated.value.contractId).toBe(added.value.contractId)
    store.deleteContract(added.value.contractId)
    expect(store.contracts()).toHaveLength(0)
    expect(store.getState().contracts[0].deleted).toBe(true)
    expect(onLocalChange).toHaveBeenLastCalledWith({ contracts: [expect.objectContaining({ deleted: true })] })
  })

  it('샘플을 불러오면 통째로 바뀌었다고 알리고, 지우기는 빈 장부로', () => {
    const { store, onLocalChange } = make()
    expect(store.loadSample().ok).toBe(true)
    expect(store.entries().length).toBeGreaterThan(100)
    expect(store.contracts().length).toBeGreaterThan(0)
    expect(onLocalChange).toHaveBeenCalledWith({ replaced: true })
    store.resetAll()
    expect(store.getState()).toEqual(EMPTY_LEDGER)
  })

  it('브라우저 저장에 실패하면 경고를 붙인다', () => {
    const { store } = make({ storage: memoryStorage(null, { failSave: true }) })
    expect(store.addEntry(inbound).warning).toMatch(/저장하지 못했습니다/)
  })
})
