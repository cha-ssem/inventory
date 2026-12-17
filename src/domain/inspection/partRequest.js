import { INSPECTION_LIMITS } from './constants.js'

// 점검 요청의 부품 출고 요청(requestedParts)을 현재 재고와 맞춰 본다.
// 이벤트는 지우지 않고 쌓기만 하므로 받을 때는 너그럽게 받고(validation.js), 쓰는 곳에서 형식이 맞는 줄만 고른다.
export const PART_REQUEST_STATES = Object.freeze({
  OK: '출고 가능',
  SHORT: '재고 부족',
  INACTIVE: '사용 중지',
  UNKNOWN: '등록 안 된 부품',
})

const isPartLine = (p) => Boolean(p) && typeof p.partNo === 'string' && p.partNo !== '' && Number.isInteger(p.qty) && p.qty > 0

export const safeRequestedParts = (list) => (Array.isArray(list) ? list.filter(isPartLine) : [])

const stateOf = (part, qty, stock) => {
  if (!part) return 'UNKNOWN'
  if (part.active === false) return 'INACTIVE'
  return stock >= qty ? 'OK' : 'SHORT'
}

export const partRequestRows = (requestedParts, parts, stockMap) =>
  safeRequestedParts(requestedParts).map(({ partNo, qty }) => {
    const part = parts.find((p) => p.partNo === partNo)
    const stock = stockMap.get(partNo) || 0
    return { partNo, name: part?.name ?? '', unit: part?.unit ?? '', qty, stock, state: stateOf(part, qty, stock) }
  })

// 점검 완료 폼에 미리 채울 줄: 고를 수 있는(사용 중인) 부품만, 같은 품번은 수량을 합쳐 한 줄로 (완료 때 중복 오류가 나지 않게)
export const presetUsedParts = (requestedParts, choosablePartNos, limit = INSPECTION_LIMITS.maxUsedParts) => {
  const choosable = new Set(choosablePartNos)
  const totals = safeRequestedParts(requestedParts)
    .filter((p) => choosable.has(p.partNo))
    .reduce((acc, p) => ({ ...acc, [p.partNo]: (acc[p.partNo] ?? 0) + p.qty }), {})
  return Object.entries(totals)
    .map(([partNo, qty]) => ({ partNo, qty }))
    .slice(0, limit)
}
