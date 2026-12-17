import { describe, it, expect, vi } from 'vitest'
import { createSyncClient } from '../../src/sync/client.js'
import { createSyncEngine } from '../../src/sync/engine.js'
import { createLedgerChannel, LEDGER_SYNC_KEYS } from '../../src/sync/ledgerChannel.js'
import { createStore } from '../../src/data/store.js'
import { createInspectionStore } from '../../src/data/inspectionStore.js'
import { createLedgerStore } from '../../src/data/ledgerStore.js'
import { createFakeBackend } from '../support/fakeBackend.js'

const NOW = '2026-12-17T09:00:00.000Z'
const CONFIG = { url: 'https://script.google.com/macros/s/AKfycbx/exec', token: 'tok0123456789abcdef' }
const load = { kind: 'IN', at: '2026-12-17T08:00:00.000Z', siteId: 'ST-01', tons: '9.1', partner: '한빛군청', wasteType: '폐비닐', ticketNo: 'T-1' }
const contract = { partner: 'A시멘트', product: 'SRF', year: '2026', targetTons: '30000' }

const memoryKv = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  }
}

const memoryStorage = ({ failSave = () => false } = {}) => {
  let saved = null
  return {
    load: () => saved,
    save: (s) => {
      if (failSave()) return false
      saved = s
      return true
    },
    clear: () => ((saved = null), true),
  }
}

const fakeServer = () => {
  const backend = createFakeBackend({ token: CONFIG.token })
  return { db: backend.db, fetchImpl: vi.fn(backend.fetchImpl) }
}

// 기기 한 대 = 입출고 + 현장점검(시설 목록) + 장부 + 장부 채널 + 엔진 (main.js와 같은 연결)
const makeDevice = (server, { name = 'A', storageOptions, clock = () => NOW } = {}) => {
  let n = 0
  const kv = memoryKv()
  const refs = {}
  const store = createStore({ storage: memoryStorage(), now: () => NOW, onLocalChange: (c) => refs.engine?.recordLocalChange(c) })
  const inspection = createInspectionStore({ storage: memoryStorage(), now: () => NOW })
  inspection.loadSample()
  const ledger = createLedgerStore({
    storage: memoryStorage(storageOptions),
    getSites: () => inspection.getState().sites,
    now: clock,
    makeId: () => `${name}-${++n}`,
    onLocalChange: (c) => refs.channel?.recordLocalChange(c),
  })
  const channel = createLedgerChannel({ store: ledger, kv, isConnected: () => Boolean(refs.engine?.getConfig()), requestSync: () => refs.engine?.requestSync() })
  const engine = createSyncEngine({
    store,
    kv,
    createClient: (config) => createSyncClient({ ...config, fetchImpl: server.fetchImpl }),
    now: () => NOW,
    channels: [channel],
  })
  Object.assign(refs, { engine, channel })
  return { ledger, channel, engine, kv }
}

const requests = (server, action) => server.fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body)).filter((r) => r.action === action)

describe('장부 동기화 채널', () => {
  it('연결하면 이 기기의 장부를 시트에 올린다', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    a.ledger.loadSample()
    expect(await a.engine.connect(CONFIG, 'merge')).toEqual({ ok: true })
    expect(server.db.ledger).toHaveLength(a.ledger.getState().events.length)
    expect(server.db.contracts).toHaveLength(3)
    expect(a.channel.pending()).toBe(0)
    expect(requests(server, 'ledgerPush').every((r) => r.events.length <= 500)).toBe(true)
  })

  it('다른 기기가 기록·취소·계약을 받아 같은 숫자를 본다', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    const b = makeDevice(server, { name: 'B' })
    await a.engine.connect(CONFIG, 'merge')
    await b.engine.connect(CONFIG, 'merge')

    const kept = a.ledger.addEntry(load, '김반장').value
    const wrong = a.ledger.addEntry({ ...load, ticketNo: 'T-2', tons: '99' }, '김반장')
    expect(wrong.ok).toBe(false)
    const voided = a.ledger.addEntry({ ...load, ticketNo: 'T-3' }).value
    a.ledger.voidEntry(voided.id, '두 번 적음')
    a.ledger.saveContract(contract)
    await a.engine.syncNow()
    expect(a.engine.getStatus()).toMatchObject({ state: 'ok', pending: 0 })

    await b.engine.syncNow()
    expect(b.ledger.entries().map((e) => e.id)).toEqual([kept.id])
    expect(b.ledger.entries()[0]).toEqual(kept)
    expect(b.ledger.contracts()).toHaveLength(1)
    // 그다음부터는 받은 위치 이후만 받는다
    await b.engine.syncNow()
    expect(requests(server, 'ledgerPull').at(-1).offset).toBe(server.db.ledger.length)
  })

  it('양쪽에서 따로 적은 기록을 합쳐 둘 다 남긴다', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    const b = makeDevice(server, { name: 'B' })
    await a.engine.connect(CONFIG, 'merge')
    await b.engine.connect(CONFIG, 'merge')
    a.ledger.addEntry(load)
    b.ledger.addEntry({ ...load, ticketNo: 'T-9' })
    await a.engine.syncNow()
    await b.engine.syncNow()
    await a.engine.syncNow()
    expect(a.ledger.entries()).toHaveLength(2)
    expect(b.ledger.entries()).toHaveLength(2)
  })

  it('계약은 나중에 고친 쪽이 남고, 지운 계약은 다른 기기에서도 사라진다', async () => {
    const server = fakeServer()
    let t = 0
    const clock = () => new Date(Date.parse(NOW) + ++t * 1000).toISOString()
    const a = makeDevice(server, { clock })
    const b = makeDevice(server, { name: 'B', clock })
    await a.engine.connect(CONFIG, 'merge')
    const { contractId } = a.ledger.saveContract(contract).value
    await a.engine.syncNow()
    await b.engine.connect(CONFIG, 'merge')
    b.ledger.saveContract({ ...contract, targetTons: '40000' }, contractId)
    await b.engine.syncNow()
    await a.engine.syncNow()
    expect(a.ledger.contracts()[0].targetTons).toBe(40000)

    a.ledger.deleteContract(contractId)
    await a.engine.syncNow()
    await b.engine.syncNow()
    expect(b.ledger.contracts()).toHaveLength(0)
  })

  it('샘플을 다시 불러오면 지금 장부를 모두 보내고 처음부터 다시 받는다 (시트에 있던 것도 남는다)', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    const b = makeDevice(server, { name: 'B' })
    await a.engine.connect(CONFIG, 'merge')
    const mine = a.ledger.addEntry(load).value
    await a.engine.syncNow()
    await b.engine.connect(CONFIG, 'merge')
    b.ledger.loadSample()
    await b.engine.syncNow()
    expect(b.ledger.getState().events.some((e) => e.id === mine.id)).toBe(true)
    expect(server.db.ledger.length).toBeGreaterThan(1000)
  })

  it('시트가 받지 않은 기록이 있으면 알리고 보낼 목록에서는 뺀다', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    await a.engine.connect(CONFIG, 'merge')
    // 다른 기기·옛 버전이 만든 것처럼, 메모가 너무 긴 기록을 저장소에 직접 넣는다
    a.channel.recordLocalChange({ events: [{ id: 'X-1', kind: 'IN', at: NOW, recordedAt: NOW, actor: '', siteId: 'ST-01', kg: 100, ticketNo: '', vehicleNo: '', partner: 'p', wasteType: 'w', memo: '가'.repeat(300) }] })
    await a.engine.syncNow()
    expect(a.engine.getStatus().state).toBe('ok')
    expect(a.engine.getStatus().message).toMatch(/받지 않은 장부 기록 1건/)
    expect(a.channel.pending()).toBe(0)
  })

  it('장부 기능이 없는 예전 배포면 보낼 목록을 그대로 두고 다시 배포하라고 알린다', async () => {
    const server = fakeServer()
    server.db.ledgerSupported = false
    const a = makeDevice(server)
    await a.engine.connect(CONFIG, 'merge')
    a.ledger.addEntry(load)
    await a.engine.syncNow()
    expect(a.channel.pending()).toBe(1)
    expect(a.engine.getStatus().message).toMatch(/Apps Script를 최신 버전으로 다시 배포/)

    server.db.ledgerSupported = true
    await a.engine.syncNow()
    expect(a.channel.pending()).toBe(0)
    expect(server.db.ledger).toHaveLength(1)
  })

  it('형식 번호가 다른 서버면 보낸 목록을 지우지 않는다', async () => {
    const server = fakeServer()
    server.db.ledgerSchema = 99
    const a = makeDevice(server)
    await a.engine.connect(CONFIG, 'merge')
    a.ledger.addEntry(load)
    await a.engine.syncNow()
    expect(a.channel.pending()).toBe(1)
  })

  it('받은 장부를 저장하지 못하면 받은 위치를 옮기지 않는다', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    a.ledger.loadSample()
    await a.engine.connect(CONFIG, 'merge')
    let full = false
    const b = makeDevice(server, { name: 'B', storageOptions: { failSave: () => full } })
    full = true
    const result = await b.engine.connect(CONFIG, 'merge')
    expect(result.ok).toBe(true)
    expect(result.warning).toMatch(/저장하지 못/)
    expect(JSON.parse(b.kv.getItem(LEDGER_SYNC_KEYS.meta) ?? '{"offset":0}').offset).toBe(0)
  })

  it('연결을 끊으면 장부 동기화 상태를 지운다', async () => {
    const server = fakeServer()
    const a = makeDevice(server)
    await a.engine.connect(CONFIG, 'merge')
    a.ledger.addEntry(load)
    a.engine.disconnect()
    Object.values(LEDGER_SYNC_KEYS).forEach((key) => expect(a.kv.getItem(key)).toBeNull())
  })
})
