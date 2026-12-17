import { createContract } from '../domain/ledger/validation.js'
import { activeEntries, createEntryEvent, createVoidEvent } from '../domain/ledger/entries.js'
import { EMPTY_LEDGER } from '../domain/ledger/validation.js'
import { generateLedgerSample } from './ledgerSample.js'

export const LEDGER_STORAGE_KEY = 'samkwang-inventory:ledger:v1'

const SAVE_WARNING = '브라우저에 저장하지 못했습니다. 화면을 닫으면 방금 내용이 사라질 수 있습니다.'
const DUPLICATE_TICKET = '같은 시설에 같은 계근표 번호가 이미 있습니다. 중복 입력이 아닌지 확인하세요.'
const REPLACED = Object.freeze({ replaced: true })

const defaultMakeId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

// 반입·출하 장부. 입출고·현장점검과 저장 키를 나눈다. 시설 목록은 현장점검의 현장을 함께 쓴다(getSites).
// onLocalChange: { events } | { contracts } | { replaced } — 동기화 채널의 보낼 목록에 쓰인다
export const createLedgerStore = ({ storage, getSites, now = () => new Date().toISOString(), makeId = defaultMakeId, onLocalChange = () => {} }) => {
  let state = storage.load() ?? EMPTY_LEDGER
  let cache = { events: null, entries: [] }
  const listeners = new Set()

  const getState = () => state
  const entries = () => {
    if (cache.events !== state.events) cache = { events: state.events, entries: activeEntries(state.events) }
    return cache.entries
  }
  const contracts = () => state.contracts.filter((c) => !c.deleted)

  // 다른 탭이 저장한 내용을 덮어쓰지 않도록, 바꾸기 직전에 저장소의 최신 상태를 읽는다
  const syncFromStorage = () => {
    const latest = storage.load()
    if (latest) state = latest
  }
  const notify = () => listeners.forEach((listener) => listener(state))

  const commit = (next, result, change = null) => {
    state = next
    const saved = storage.save(state)
    if (change) onLocalChange(change)
    notify()
    return saved ? result : { ...result, warning: SAVE_WARNING }
  }

  const appendEvent = (event, warning = '') => {
    const result = commit({ ...state, events: [...state.events, event] }, { ok: true, value: event }, { events: [event] })
    return warning && !result.warning ? { ...result, warning } : result
  }

  const hasTicket = (e) =>
    Boolean(e.ticketNo) && entries().some((other) => other.siteId === e.siteId && other.ticketNo === e.ticketNo && other.kind !== 'COUNT')

  const addEntry = (input, actor = '') => {
    syncFromStorage()
    const result = createEntryEvent(input, { sites: getSites() }, { now: now(), makeId, actor })
    if (!result.ok) return result
    return appendEvent(result.value, hasTicket(result.value) ? DUPLICATE_TICKET : '')
  }

  const voidEntry = (id, reason, actor = '') => {
    syncFromStorage()
    const target = entries().find((e) => e.id === id)
    if (!target) return { ok: false, error: '취소할 기록을 찾을 수 없습니다. (이미 취소했을 수 있습니다)' }
    const result = createVoidEvent(target, reason, { now: now(), makeId, actor })
    return result.ok ? appendEvent(result.value) : result
  }

  const putContract = (contract) =>
    commit(
      { ...state, contracts: [...state.contracts.filter((c) => c.contractId !== contract.contractId), contract] },
      { ok: true, value: contract },
      { contracts: [contract] },
    )

  // contractId가 있으면 그 계약을 고친다
  const saveContract = (input, contractId) => {
    syncFromStorage()
    const result = createContract(input, { now: now(), makeId }, contractId || makeId())
    return result.ok ? putContract(result.value) : result
  }

  // 지운 계약은 다른 기기에도 알리도록 표시만 남긴다
  const deleteContract = (contractId) => {
    syncFromStorage()
    const target = state.contracts.find((c) => c.contractId === contractId && !c.deleted)
    if (!target) return { ok: false, error: '계약을 찾을 수 없습니다.' }
    return putContract({ ...target, deleted: true, updatedAt: now() })
  }

  const applyRemote = (mergeFn) => {
    syncFromStorage()
    const next = mergeFn(state)
    if (next === state) return { ok: true, changed: false }
    return commit(next, { ok: true, changed: true })
  }

  const subscribe = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  const reload = () => {
    syncFromStorage()
    notify()
  }

  const loadSample = () => commit(generateLedgerSample({ now: now() }), { ok: true }, REPLACED)

  const resetAll = () => {
    storage.clear()
    return commit(EMPTY_LEDGER, { ok: true }, REPLACED)
  }

  return { getState, entries, contracts, addEntry, voidEntry, saveContract, deleteContract, applyRemote, subscribe, reload, loadSample, resetAll }
}
