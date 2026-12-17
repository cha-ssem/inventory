import { LEDGER_LIMITS, PRODUCTS } from './constants.js'

// 브라우저 저장소·구글 시트에서 읽은 장부 데이터 확인. 읽을 때는 기록 하나가 틀렸다고 전체를 버리지 않는다.
export const EMPTY_LEDGER = Object.freeze({ events: [], contracts: [] })

const isText = (v) => typeof v === 'string'
const isFilled = (v) => isText(v) && v.trim() !== ''
const isTime = (v) => isText(v) && !Number.isNaN(Date.parse(v))
const isKg = (v) => Number.isInteger(v) && v >= 0
// 'toString'·'constructor' 같은 객체 기본 속성 이름이 구분·제품으로 통과하지 않게 자기 속성만 본다
const isProduct = (p) => Object.hasOwn(PRODUCTS, p)

const KIND_CHECKS = {
  IN: (e) => isFilled(e.siteId) && isKg(e.kg) && isText(e.partner),
  OUT: (e) => isFilled(e.siteId) && isKg(e.kg) && isProduct(e.product),
  COUNT: (e) => isFilled(e.siteId) && isKg(e.kg) && isProduct(e.product),
  VOID: (e) => isFilled(e.targetId),
}

export const isValidLedgerEvent = (e) =>
  Boolean(e) && isFilled(e.id) && Object.hasOwn(KIND_CHECKS, e.kind) && isTime(e.at) && KIND_CHECKS[e.kind](e)

export const isValidContract = (c) =>
  Boolean(c) && isFilled(c.contractId) && isFilled(c.partner) && isProduct(c.product) &&
  Number.isInteger(c.year) && c.year >= 2000 && c.year <= 2100 && Number.isInteger(c.targetTons) && c.targetTons > 0 &&
  isTime(c.updatedAt)

// 처음 나온 것만 남긴다 (Set은 이 함수 안에서만 쓰는 지역 값)
const uniqueBy = (list, key) => {
  const seen = new Set()
  return list.filter((item) => !seen.has(item[key]) && Boolean(seen.add(item[key])))
}

export const normalizeLedgerState = (data) => {
  const events = Array.isArray(data?.events) ? uniqueBy(data.events.filter(isValidLedgerEvent), 'id') : []
  const contracts = Array.isArray(data?.contracts) ? uniqueBy(data.contracts.filter(isValidContract), 'contractId') : []
  return events.length === 0 && contracts.length === 0 ? EMPTY_LEDGER : { events, contracts }
}

export const isValidLedgerState = (data) => Array.isArray(data?.events) && Array.isArray(data?.contracts)

const clean = (v) => String(v ?? '').trim()
const toInt = (v) => (/^\d+$/.test(clean(v)) ? Number(clean(v)) : NaN)

// 공급계약 (예: ○○시멘트 SRF 2026년 10만 톤). 잔재물은 계약 대상이 아니다.
export const createContract = (input, { now, makeId }, contractId = makeId()) => {
  const value = { partner: clean(input.partner), product: clean(input.product), year: toInt(input.year), targetTons: toInt(input.targetTons) }
  const errors = Object.fromEntries(
    Object.entries({
      partner: !value.partner ? '수요처를 입력하세요.' : value.partner.length > LEDGER_LIMITS.maxPartner ? '수요처 이름이 너무 깁니다.' : '',
      product: !(isProduct(value.product) && PRODUCTS[value.product].recovery) ? '제품을 고르세요.' : '',
      year: !(value.year >= 2000 && value.year <= 2100) ? '연도를 확인하세요.' : '',
      targetTons: !(value.targetTons > 0 && value.targetTons <= LEDGER_LIMITS.maxContractTons) ? '계약 물량은 1톤 이상의 정수로 입력하세요.' : '',
    }).filter(([, m]) => m),
  )
  if (Object.keys(errors).length > 0) return { ok: false, errors, error: Object.values(errors)[0] }
  return { ok: true, value: { contractId, ...value, updatedAt: now, deleted: false } }
}
