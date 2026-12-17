// 점검 요청의 부품 출고 요청(requestedParts)을 현재 재고와 맞춰 본다.
// state: OK(출고 가능) · SHORT(재고 부족) · UNKNOWN(등록되지 않은 부품)
export const PART_REQUEST_STATES = Object.freeze({ OK: '출고 가능', SHORT: '재고 부족', UNKNOWN: '등록 안 된 부품' })

const stateOf = (part, qty, stock) => {
  if (!part) return 'UNKNOWN'
  return stock >= qty ? 'OK' : 'SHORT'
}

export const partRequestRows = (requestedParts, parts, stockMap) =>
  (requestedParts ?? []).map(({ partNo, qty }) => {
    const part = parts.find((p) => p.partNo === partNo)
    const stock = stockMap.get(partNo) || 0
    return { partNo, name: part?.name ?? '', unit: part?.unit ?? '', qty, stock, state: stateOf(part, qty, stock) }
  })
