import { ENTRY_KINDS, KG_PER_TON, LEDGER_LIMITS, PRODUCTS, VEHICLE_PATTERN } from './constants.js'

// 장부 기록은 지우거나 고치지 않고 쌓기만 한다. 잘못 적은 기록은 취소(VOID) 기록을 덧붙여 집계에서 뺀다.
// 그래야 여러 기기가 같은 시트로 동기화해도 서로의 기록을 덮어쓰지 않는다.

const clean = (value) => String(value ?? '').trim()

export const tonsToKg = (tons) => {
  const text = clean(tons)
  if (!/^-?\d+(\.\d+)?$/.test(text)) return NaN
  return Math.round(Number(text) * KG_PER_TON)
}

const TON_FORMATS = [0, 1, 2, 3].map((digits) => new Intl.NumberFormat('ko-KR', { maximumFractionDigits: digits }))
// digits: 소수 자릿수 (기본 3 = kg까지, 숫자 카드처럼 크게 보일 때는 1)
export const formatTons = (kg, digits = 3) => TON_FORMATS[digits].format((kg || 0) / KG_PER_TON)

const isLoad = (kind) => kind === 'IN' || kind === 'OUT'

const checkTime = (at, now) => {
  if (!at || Number.isNaN(Date.parse(at))) return '계근 일시를 입력하세요.'
  // 기기 시계 차이를 고려해 5분까지는 받는다
  return Date.parse(at) > Date.parse(now) + 5 * 60_000 ? '미래 일시는 적을 수 없습니다.' : ''
}

const checkWeight = (kind, kg) => {
  const max = isLoad(kind) ? LEDGER_LIMITS.maxKgPerLoad : LEDGER_LIMITS.maxKgPerCount
  if (!Number.isFinite(kg) || kg < 0) return '무게(톤)를 숫자로 입력하세요.'
  if (isLoad(kind) && kg === 0) return '무게는 0보다 커야 합니다.'
  return kg > max ? `한 번에 ${max / KG_PER_TON}톤까지 적을 수 있습니다.` : ''
}

const checkSite = (siteId, sites) => {
  const site = sites.find((s) => s.siteId === siteId)
  if (!site) return '시설을 고르세요.'
  return site.active === false ? `사용 중지된 시설입니다: ${site.name}` : ''
}

const tooLong = (value, max, label) => (value.length > max ? `${label}은(는) ${max}자까지 적을 수 있습니다.` : '')

const checkLoadFields = (kind, v) => ({
  partner: !v.partner ? (kind === 'IN' ? '반입처를 입력하세요.' : '수요처를 입력하세요.') : tooLong(v.partner, LEDGER_LIMITS.maxPartner, '거래처'),
  vehicleNo: v.vehicleNo && !VEHICLE_PATTERN.test(v.vehicleNo) ? '차량번호 형식이 올바르지 않습니다. (예: 12가3456)' : '',
  ticketNo: tooLong(v.ticketNo, LEDGER_LIMITS.maxTicket, '계근표 번호'),
  wasteType: kind === 'IN' && !v.wasteType ? '성상을 입력하세요.' : tooLong(v.wasteType, LEDGER_LIMITS.maxWasteType, '성상'),
})

const pickErrors = (errors) => Object.fromEntries(Object.entries(errors).filter(([, message]) => message))

const normalize = (input) => ({
  kind: clean(input.kind),
  at: clean(input.at),
  siteId: clean(input.siteId),
  kg: tonsToKg(input.tons),
  ticketNo: clean(input.ticketNo),
  vehicleNo: clean(input.vehicleNo).replace(/\s+/g, ''),
  partner: clean(input.partner),
  wasteType: clean(input.wasteType),
  product: clean(input.product),
  memo: clean(input.memo),
})

const validate = (v, { sites }, now) => {
  if (!Object.hasOwn(ENTRY_KINDS, v.kind) || v.kind === 'VOID') return { kind: '구분을 고르세요.' }
  const base = {
    at: checkTime(v.at, now),
    siteId: checkSite(v.siteId, sites),
    tons: checkWeight(v.kind, v.kg),
    product: v.kind !== 'IN' && !Object.hasOwn(PRODUCTS, v.product) ? '제품을 고르세요.' : '',
    memo: tooLong(v.memo, LEDGER_LIMITS.maxMemo, '메모'),
  }
  return pickErrors(isLoad(v.kind) ? { ...base, ...checkLoadFields(v.kind, v) } : base)
}

const shapeOf = (v) => {
  if (v.kind === 'COUNT') return { siteId: v.siteId, product: v.product, kg: v.kg, memo: v.memo }
  const load = { siteId: v.siteId, kg: v.kg, ticketNo: v.ticketNo, vehicleNo: v.vehicleNo, partner: v.partner }
  return v.kind === 'IN' ? { ...load, wasteType: v.wasteType, memo: v.memo } : { ...load, product: v.product, memo: v.memo }
}

// input: 화면 입력값 { kind, at, siteId, tons, ticketNo, vehicleNo, partner, wasteType, product, memo }
export const createEntryEvent = (input, { sites }, { now, makeId, actor = '' }) => {
  const v = normalize(input)
  const errors = validate(v, { sites }, now)
  if (Object.keys(errors).length > 0) return { ok: false, errors, error: Object.values(errors)[0] }
  const name = clean(actor).slice(0, LEDGER_LIMITS.maxName)
  return { ok: true, value: { id: makeId(), kind: v.kind, at: v.at, recordedAt: now, actor: name, ...shapeOf(v) } }
}

export const createVoidEvent = (target, reason, { now, makeId, actor = '' }) => {
  if (!target || target.kind === 'VOID') return { ok: false, error: '취소할 기록을 찾을 수 없습니다.' }
  const why = clean(reason)
  if (!why) return { ok: false, error: '취소 사유를 입력하세요.' }
  if (why.length > LEDGER_LIMITS.maxReason) return { ok: false, error: `사유는 ${LEDGER_LIMITS.maxReason}자까지 적을 수 있습니다.` }
  return { ok: true, value: { id: makeId(), kind: 'VOID', at: now, recordedAt: now, actor: clean(actor).slice(0, LEDGER_LIMITS.maxName), targetId: target.id, reason: why } }
}

// 취소되지 않은 기록만 (취소 기록 자체도 뺀다)
export const activeEntries = (events) => {
  const voided = new Set(events.filter((e) => e.kind === 'VOID').map((e) => e.targetId))
  return events.filter((e) => e.kind !== 'VOID' && !voided.has(e.id))
}
