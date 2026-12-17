import { isValidContract, isValidLedgerEvent } from '../domain/ledger/validation.js'
import { ABORTED, assertShape, isUnsupported, joinNotices } from './channelUtils.js'
import { readJson, writeJson } from './kvJson.js'
import { countChanged, mergeLatest, unionById } from './merge.js'

// 반입·출하 장부를 입출고와 같은 구글 시트 연결로 주고받는 동기화 채널 (engine.js의 channels에 붙인다).
// 기록(반입·출하·실사·취소)은 지우지 않고 추가만 하므로 ID 합집합, 계약은 수정일시가 최신인 쪽(지운 표시 포함)으로 합친다.
export const LEDGER_SYNC_KEYS = Object.freeze({
  outbox: 'samkwang-inventory:ledger-sync-outbox:v1',
  meta: 'samkwang-inventory:ledger-sync-meta:v1',
})

const EMPTY_OUTBOX = Object.freeze({ events: [], contracts: [] })
const EMPTY_META = Object.freeze({ offset: 0, lastRowId: null })
const BATCH_SIZE = 500
// 서버(apps-script/LedgerLogic.gs의 LEDGER_SCHEMA)와 같은 데이터 형식 번호. 다르면 예전 배포로 보고 보낼 목록을 지우지 않는다
export const LEDGER_SCHEMA = 1
const isOtherSchema = (result) => result.schema !== LEDGER_SCHEMA

const UNSUPPORTED_NOTICE = '반입·출하 장부는 아직 시트에 올리지 못했습니다. Apps Script를 최신 버전으로 다시 배포하세요.'

const outboxSize = (box) => box.events.length + box.contracts.length

const enqueue = (box, change) => {
  const incoming = change.contracts ?? []
  const changedIds = new Set(incoming.map((c) => c.contractId))
  return {
    events: unionById(box.events, change.events ?? []).items,
    contracts: [...box.contracts.filter((c) => !changedIds.has(c.contractId)), ...incoming],
  }
}

const takeBatch = (box) => ({ events: box.events.slice(0, BATCH_SIZE), contracts: box.contracts.slice(0, BATCH_SIZE) })

// 서버가 처리한 기록과, 보낸 뒤 다시 바뀌지 않은 계약만 지운다
const ackBatch = (box, sent, handledIds) => {
  const handled = new Set(handledIds)
  const sentVersion = new Map(sent.contracts.map((c) => [c.contractId, c.updatedAt]))
  return {
    events: box.events.filter((e) => !handled.has(e.id)),
    contracts: box.contracts.filter((c) => sentVersion.get(c.contractId) !== c.updatedAt),
  }
}

const mergeLedger = (local, remote) => {
  const events = unionById(local.events, remote.events)
  const contracts = mergeLatest(local.contracts, remote.contracts, 'contractId')
  if (!events.changed && !contracts.changed) return local
  return { events: events.items, contracts: contracts.items }
}

// 서버 응답 하나를 처리 결과로 바꾼다: 오류·예전 배포면 그대로 돌려주고, 아니면 null
const checkResponse = (result, isCurrent) => {
  if (!isCurrent()) return ABORTED
  if (!result.ok) return isUnsupported(result) ? { ok: true, unsupported: true } : result
  // 형식이 다른 서버는 기록을 처리하지 못했을 수 있으므로 보낼 목록·받은 위치를 그대로 둔다
  if (isOtherSchema(result)) return { ok: true, unsupported: true }
  return null
}

const readOutbox = (kv) => readJson(kv, LEDGER_SYNC_KEYS.outbox, EMPTY_OUTBOX)
const readMeta = (kv) => ({ ...EMPTY_META, ...readJson(kv, LEDGER_SYNC_KEYS.meta, EMPTY_META) })

// ctx: { store, kv, saveOutbox } — 채널이 만든 저장 함수(저장 실패를 기억함)를 함께 받는다
const pushBatch = async ({ kv, saveOutbox }, client, isCurrent) => {
  const before = readOutbox(kv)
  const batch = takeBatch(before)
  const result = await client.request('ledgerPush', batch)
  const stop = checkResponse(result, isCurrent)
  if (stop) return stop
  assertShape(Array.isArray(result.acceptedIds) && Array.isArray(result.duplicateIds) && Array.isArray(result.rejected), 'ledgerPush')
  const after = ackBatch(readOutbox(kv), batch, [...result.acceptedIds, ...result.duplicateIds, ...result.rejected.map((r) => r.id)])
  // 줄어든 목록을 저장하지 못하면 같은 묶음을 끝없이 다시 보내게 되므로 멈춘다
  if (!saveOutbox(after)) return { ok: false, code: 'SAVE_FAILED', error: '브라우저 저장 공간이 부족해 보낸 장부 기록을 정리하지 못했습니다.' }
  if (outboxSize(after) >= outboxSize(before)) {
    return { ok: false, code: 'NO_PROGRESS', error: '시트가 장부 기록을 처리하지 않았습니다. Apps Script 배포가 최신인지 확인하세요.' }
  }
  return { ok: true, rejected: result.rejected.length + (result.rejectedContracts?.length ?? 0) }
}

const push = async (ctx, client, isCurrent) => {
  let rejected = 0
  while (outboxSize(readOutbox(ctx.kv)) > 0) {
    const step = await pushBatch(ctx, client, isCurrent)
    if (!step.ok || step.unsupported) return step
    rejected += step.rejected
  }
  return { ok: true, notice: rejected > 0 ? `시트가 받지 않은 장부 기록 ${rejected}건이 있습니다.` : '' }
}

const pull = async ({ store, kv }, client, isCurrent) => {
  const { offset, lastRowId } = readMeta(kv)
  const result = await client.request('ledgerPull', { offset, lastRowId })
  const stop = checkResponse(result, isCurrent)
  if (stop) return stop
  assertShape(Array.isArray(result.contracts) && Array.isArray(result.events) && Number.isInteger(result.total), 'ledgerPull')

  const remote = { events: result.events.filter(isValidLedgerEvent), contracts: result.contracts.filter(isValidContract) }
  const dropped = (result.invalidCount || 0) + result.events.length - remote.events.length
  let received = 0
  const applied = store.applyRemote((current) => {
    const next = mergeLedger(current, remote)
    received = countChanged(current.events, next.events, 'id') + countChanged(current.contracts, next.contracts, 'contractId')
    return next
  })
  // 브라우저에 저장하지 못했으면 받은 위치를 옮기지 않는다 (다음에 다시 받음)
  if (applied.warning) return { ok: false, code: 'SAVE_FAILED', error: '받은 장부를 브라우저에 저장하지 못했습니다. 저장 공간을 확인하세요.' }
  writeJson(kv, LEDGER_SYNC_KEYS.meta, { offset: result.total, lastRowId: result.lastRowId ?? null })
  return { ok: true, received, notice: dropped > 0 ? `시트에 형식이 잘못된 장부 행 ${dropped}개는 받지 않았습니다.` : '' }
}

const RESEND_FAILED = Object.freeze({
  ok: false,
  code: 'SAVE_FAILED',
  error: '브라우저 저장 공간이 부족해 장부 변경을 보낼 목록에 넣지 못했습니다. 백업 후 불필요한 데이터를 지우세요.',
})

// 보내고 받는다. 예전 배포면 안내만 하고 성공으로 본다 (입출고 동기화는 계속)
const pushThenPull = async (ctx, client, isCurrent) => {
  const pushed = await push(ctx, client, isCurrent)
  if (!pushed.ok) return pushed
  if (pushed.unsupported) return { ok: true, notice: UNSUPPORTED_NOTICE }
  const pulled = await pull(ctx, client, isCurrent)
  if (!pulled.ok) return pulled
  if (pulled.unsupported) return { ok: true, notice: UNSUPPORTED_NOTICE }
  return { ok: true, received: pulled.received, notice: joinNotices(pushed.notice, pulled.notice) }
}

// isConnected·requestSync: 엔진의 연결 여부와 "곧 동기화" 요청 (엔진이 채널보다 나중에 만들어져서 함수로 받는다)
export const createLedgerChannel = ({ store, kv, isConnected, requestSync }) => {
  // 보낼 목록을 저장하지 못하면(저장 공간 부족) 다음 동기화 때 지금 장부를 모두 다시 보낸다 (서버가 중복은 거름)
  let resendAll = false
  const saveOutbox = (box) => {
    const saved = writeJson(kv, LEDGER_SYNC_KEYS.outbox, box)
    if (!saved) resendAll = true
    return saved
  }
  const ctx = { store, kv, saveOutbox }

  // 통째로 바뀌면(샘플 불러오기·지우기) 지금 장부를 모두 보내고, 받은 위치를 처음으로 되돌려 시트 기록을 다시 받는다
  const recordLocalChange = (change) => {
    if (!isConnected()) return
    saveOutbox(enqueue(readOutbox(kv), change.replaced ? store.getState() : change))
    if (change.replaced) writeJson(kv, LEDGER_SYNC_KEYS.meta, EMPTY_META)
    requestSync()
  }

  const sync = async (client, isCurrent) => {
    if (resendAll) {
      resendAll = false
      if (!saveOutbox(enqueue(readOutbox(kv), store.getState()))) return RESEND_FAILED
    }
    return pushThenPull(ctx, client, isCurrent)
  }

  return {
    name: 'ledger',
    label: '반입·출하 장부',
    keys: Object.values(LEDGER_SYNC_KEYS),
    pending: () => outboxSize(readOutbox(kv)),
    recordLocalChange,
    sync,
    // 연결 방식(입출고 기준)과 상관없이 장부는 늘 양쪽을 합친다 (이 기기에만 있던 기록을 잃지 않도록)
    onConnect: () => {
      saveOutbox(enqueue(EMPTY_OUTBOX, store.getState()))
      writeJson(kv, LEDGER_SYNC_KEYS.meta, EMPTY_META)
    },
    reset: () => Object.values(LEDGER_SYNC_KEYS).forEach((key) => writeJson(kv, key, null)),
  }
}
