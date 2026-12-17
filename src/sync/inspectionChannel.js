import { isValidEvent, isValidMachine, isValidSite } from '../domain/inspection/validation.js'
import { ABORTED, assertShape, isUnsupported, joinNotices } from './channelUtils.js'
import { readJson, writeJson } from './kvJson.js'
import { countChanged, mergeLatest, unionById } from './merge.js'

// 현장점검 데이터를 입출고와 같은 구글 시트 연결로 주고받는 동기화 채널 (engine.js의 channels에 붙인다).
// 현장·설비는 수정일시가 최신인 쪽, 점검 이벤트는 지우지 않고 추가만 하므로 ID 합집합으로 합친다.
export const INSPECTION_SYNC_KEYS = Object.freeze({
  outbox: 'samkwang-inventory:insp-sync-outbox:v2',
  meta: 'samkwang-inventory:insp-sync-meta:v2',
})

const EMPTY_OUTBOX = Object.freeze({ sites: [], machines: [], events: [] })
const EMPTY_META = Object.freeze({ offset: 0, lastRowId: null })
const MASTERS = [
  ['sites', 'siteId'],
  ['machines', 'machineId'],
]
const BATCH_SIZE = 500
// 서버(apps-script/InspectionLogic.gs의 INSP_SCHEMA)와 같은 데이터 형식 번호. 다르면 예전 배포로 보고 기록을 지우지 않는다
export const INSPECTION_SCHEMA = 2
const isOtherSchema = (result) => result.schema !== INSPECTION_SCHEMA

const UNSUPPORTED_NOTICE = '점검 기록은 아직 시트에 올리지 못했습니다. Apps Script를 최신 버전으로 다시 배포하세요.'

const outboxSize = (box) => box.sites.length + box.machines.length + box.events.length

const enqueue = (box, change) => {
  const next = { events: unionById(box.events, change.events ?? []).items }
  MASTERS.forEach(([name, key]) => {
    const incoming = change[name] ?? []
    const changedKeys = new Set(incoming.map((item) => item[key]))
    next[name] = [...box[name].filter((item) => !changedKeys.has(item[key])), ...incoming]
  })
  return next
}

const takeBatch = (box) => ({
  sites: box.sites.slice(0, BATCH_SIZE),
  machines: box.machines.slice(0, BATCH_SIZE),
  events: box.events.slice(0, BATCH_SIZE),
})

// 서버가 처리한 이벤트와, 보낸 뒤 다시 바뀌지 않은 현장·설비만 지운다
const ackBatch = (box, sent, handledIds) => {
  const handled = new Set(handledIds)
  const next = { events: box.events.filter((e) => !handled.has(e.id)) }
  MASTERS.forEach(([name, key]) => {
    const sentVersion = new Map(sent[name].map((item) => [item[key], item.updatedAt]))
    next[name] = box[name].filter((item) => sentVersion.get(item[key]) !== item.updatedAt)
  })
  return next
}

// 받은 데이터를 이 기기 데이터와 합친다. 점검 데이터는 지우지 않으므로 전체를 다시 받아도 합치기만 하면 된다.
const mergeInspection = (local, remote) => {
  const sites = mergeLatest(local.sites, remote.sites, 'siteId')
  const machines = mergeLatest(local.machines, remote.machines, 'machineId')
  const events = unionById(local.events, remote.events)
  if (!sites.changed && !machines.changed && !events.changed) return local
  return { sites: sites.items, machines: machines.items, events: events.items }
}

// isConnected·requestSync: 엔진의 연결 여부와 "곧 동기화" 요청 (엔진이 채널보다 나중에 만들어져서 함수로 받는다)
export const createInspectionChannel = ({ store, kv, isConnected, requestSync }) => {
  const outbox = () => readJson(kv, INSPECTION_SYNC_KEYS.outbox, EMPTY_OUTBOX)
  const meta = () => ({ ...EMPTY_META, ...readJson(kv, INSPECTION_SYNC_KEYS.meta, EMPTY_META) })
  // 보낼 목록을 저장하지 못하면(저장 공간 부족) 다음 동기화 때 지금 데이터를 모두 다시 보낸다 (서버가 중복은 거름)
  let resendAll = false
  const saveOutbox = (box) => {
    const saved = writeJson(kv, INSPECTION_SYNC_KEYS.outbox, box)
    if (!saved) resendAll = true
    return saved
  }
  const saveMeta = (changes) => writeJson(kv, INSPECTION_SYNC_KEYS.meta, { ...meta(), ...changes })

  // 통째로 바뀌면(샘플 불러오기·지우기) 지금 데이터를 모두 보내고, 받은 위치를 처음으로 되돌려 시트 기록을 다시 받는다.
  // (시트에 이미 있는 이벤트는 서버가 중복으로 처리하고, 받은 것은 합치기만 한다)
  const recordLocalChange = (change) => {
    if (!isConnected()) return
    saveOutbox(enqueue(outbox(), change.replaced ? store.getState() : change))
    if (change.replaced) writeJson(kv, INSPECTION_SYNC_KEYS.meta, EMPTY_META)
    requestSync()
  }

  const push = async (client, isCurrent) => {
    let rejectedCount = 0
    while (outboxSize(outbox()) > 0) {
      const before = outbox()
      const batch = takeBatch(before)
      const result = await client.request('inspPush', batch)
      if (!isCurrent()) return ABORTED
      if (!result.ok) return isUnsupported(result) ? { ok: true, unsupported: true } : result
      // 형식이 다른 서버는 기록을 처리하지 못했을 수 있으므로 보낼 목록을 그대로 둔다
      if (isOtherSchema(result)) return { ok: true, unsupported: true }
      assertShape(Array.isArray(result.acceptedIds) && Array.isArray(result.duplicateIds) && Array.isArray(result.rejected), 'inspPush')
      const handled = [...result.acceptedIds, ...result.duplicateIds, ...result.rejected.map((r) => r.id)]
      const after = ackBatch(outbox(), batch, handled)
      // 줄어든 목록을 저장하지 못하면 같은 묶음을 끝없이 다시 보내게 되므로 멈춘다
      if (!saveOutbox(after)) return { ok: false, code: 'SAVE_FAILED', error: '브라우저 저장 공간이 부족해 보낸 기록을 정리하지 못했습니다.' }
      rejectedCount += result.rejected.length + (result.rejectedMasters?.length ?? 0)
      if (outboxSize(after) >= outboxSize(before)) {
        return { ok: false, code: 'NO_PROGRESS', error: '시트가 점검 기록을 처리하지 않았습니다. Apps Script 배포가 최신인지 확인하세요.' }
      }
    }
    return { ok: true, notice: rejectedCount > 0 ? `시트가 받지 않은 점검 기록 ${rejectedCount}건이 있습니다.` : '' }
  }

  const pull = async (client, isCurrent) => {
    const { offset, lastRowId } = meta()
    const result = await client.request('inspPull', { offset, lastRowId })
    if (!isCurrent()) return ABORTED
    if (!result.ok) return isUnsupported(result) ? { ok: true, unsupported: true } : result
    if (isOtherSchema(result)) return { ok: true, unsupported: true }
    assertShape(Array.isArray(result.sites) && Array.isArray(result.machines) && Array.isArray(result.events) && Number.isInteger(result.total), 'inspPull')

    const remote = { sites: result.sites.filter(isValidSite), machines: result.machines.filter(isValidMachine), events: result.events.filter(isValidEvent) }
    const dropped = (result.invalidCount || 0) + result.events.length - remote.events.length
    let received = 0
    const applied = store.applyRemote((current) => {
      const next = mergeInspection(current, remote)
      received =
        countChanged(current.sites, next.sites, 'siteId') + countChanged(current.machines, next.machines, 'machineId') + countChanged(current.events, next.events, 'id')
      return next
    })
    // 브라우저에 저장하지 못했으면 받은 위치를 옮기지 않는다 (다음에 다시 받음)
    if (applied.warning) return { ok: false, code: 'SAVE_FAILED', error: '받은 점검 데이터를 브라우저에 저장하지 못했습니다. 저장 공간을 확인하세요.' }
    saveMeta({ offset: result.total, lastRowId: result.lastRowId ?? null })
    return { ok: true, received, notice: dropped > 0 ? `시트에 형식이 잘못된 점검 행 ${dropped}개는 받지 않았습니다.` : '' }
  }

  const sync = async (client, isCurrent) => {
    if (resendAll) {
      resendAll = false
      if (!saveOutbox(enqueue(outbox(), store.getState()))) {
        return { ok: false, code: 'SAVE_FAILED', error: '브라우저 저장 공간이 부족해 점검 변경을 보낼 목록에 넣지 못했습니다. 백업 후 불필요한 데이터를 지우세요.' }
      }
    }
    const pushed = await push(client, isCurrent)
    if (!pushed.ok) return pushed
    if (pushed.unsupported) return { ok: true, notice: UNSUPPORTED_NOTICE }
    const pulled = await pull(client, isCurrent)
    if (!pulled.ok) return pulled
    if (pulled.unsupported) return { ok: true, notice: UNSUPPORTED_NOTICE }
    return { ok: true, received: pulled.received, notice: joinNotices(pushed.notice, pulled.notice) }
  }

  // 연결 방식(입출고 기준: 올리기·받기·합치기)과 상관없이 점검 데이터는 늘 양쪽을 합친다.
  // 입출고가 비어서 "받기"가 골라져도 이 기기에만 있던 점검 기록을 잃지 않도록.
  const onConnect = () => {
    saveOutbox(enqueue(EMPTY_OUTBOX, store.getState()))
    writeJson(kv, INSPECTION_SYNC_KEYS.meta, EMPTY_META)
  }

  const reset = () => {
    writeJson(kv, INSPECTION_SYNC_KEYS.outbox, null)
    writeJson(kv, INSPECTION_SYNC_KEYS.meta, null)
  }

  return {
    name: 'inspection',
    label: '현장점검',
    keys: Object.values(INSPECTION_SYNC_KEYS),
    pending: () => outboxSize(outbox()),
    recordLocalChange,
    sync,
    onConnect,
    reset,
  }
}
