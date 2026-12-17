import { addDays, toDateKey } from '../dates.js'
import { KG_PER_TON, PRODUCTS } from './constants.js'

// 장부 집계. entries는 취소를 뺀 기록(activeEntries)을 받는다. 날짜는 현지(한국) 날짜 기준.

const isLoad = (e) => e.kind === 'IN' || e.kind === 'OUT'

const inRange = (e, { from, to, siteId }) => {
  const day = toDateKey(e.at)
  return (!from || day >= from) && (!to || day <= to) && (!siteId || e.siteId === siteId)
}

const sum = (list) => list.reduce((total, e) => total + e.kg, 0)

const sumBy = (list, key) => list.reduce((acc, e) => ({ ...acc, [e[key]]: (acc[e[key]] ?? 0) + e.kg }), {})

const ratio = (part, whole) => (whole > 0 ? part / whole : null)

// 회수율 = 회수 제품 출하 ÷ 반입 (잔재물은 빼고 「잔재물 비율」로 따로)
export const summarize = (entries, range = {}) => {
  const shown = entries.filter((e) => isLoad(e) && inRange(e, range))
  const ins = shown.filter((e) => e.kind === 'IN')
  const outs = shown.filter((e) => e.kind === 'OUT')
  const inKg = sum(ins)
  const recoveryKg = sum(outs.filter((e) => PRODUCTS[e.product]?.recovery))
  const residueKg = sum(outs.filter((e) => e.product === 'RESIDUE'))
  return {
    inKg,
    outKg: sum(outs),
    recoveryKg,
    residueKg,
    recoveryRate: ratio(recoveryKg, inKg),
    residueRate: ratio(residueKg, inKg),
    byProduct: sumBy(outs, 'product'),
    byWasteType: sumBy(ins, 'wasteType'),
    count: shown.length,
  }
}

const daysBetween = (from, to) => {
  const days = []
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day)
  return days
}

export const dailyTotals = (entries, { from, to, siteId }) => {
  const shown = entries.filter((e) => isLoad(e) && inRange(e, { from, to, siteId }))
  return daysBetween(from, to).map((date) => {
    const today = shown.filter((e) => toDateKey(e.at) === date)
    return { date, inKg: sum(today.filter((e) => e.kind === 'IN')), outKg: sum(today.filter((e) => e.kind === 'OUT')) }
  })
}

// 제품 야적량은 생산량을 따로 적지 않으므로 정기 실사값으로 본다. 실사 뒤 나간 출하량을 함께 보여 줘 판단을 돕는다.
export const stockpiles = (entries) => {
  const latest = entries
    .filter((e) => e.kind === 'COUNT')
    .reduce((acc, e) => {
      const key = `${e.siteId}|${e.product}`
      return acc[key] && acc[key].at >= e.at ? acc : { ...acc, [key]: e }
    }, {})
  return Object.values(latest)
    .map((c) => ({
      siteId: c.siteId,
      product: c.product,
      kg: c.kg,
      countedAt: c.at,
      outSinceKg: sum(entries.filter((e) => e.kind === 'OUT' && e.siteId === c.siteId && e.product === c.product && e.at > c.at)),
    }))
    .sort((a, b) => a.siteId.localeCompare(b.siteId) || a.product.localeCompare(b.product))
}

// 공급계약: { contractId, partner, product, year, targetTons } — 그 해(현지 날짜) 그 수요처로 나간 그 제품 출하량
export const contractProgress = (contracts, entries) =>
  contracts.map((c) => {
    const achievedKg = sum(
      entries.filter((e) => e.kind === 'OUT' && e.partner === c.partner && e.product === c.product && toDateKey(e.at).startsWith(`${c.year}-`)),
    )
    const targetKg = c.targetTons * KG_PER_TON
    return { ...c, achievedKg, targetKg, rate: targetKg > 0 ? achievedKg / targetKg : 0 }
  })

// 같은 시설에서 같은 계근표 번호를 쓴 기록 (두 기기에서 같은 계근표를 입력한 경우 등)
export const duplicateTicketIds = (entries) => {
  const keyOf = (e) => `${e.siteId}|${e.ticketNo}`
  const loads = entries.filter((e) => isLoad(e) && e.ticketNo)
  // 기록이 수천 건이어도 빠르도록 함수 안에서만 쓰는 Map으로 센다
  const counts = loads.reduce((map, e) => map.set(keyOf(e), (map.get(keyOf(e)) ?? 0) + 1), new Map())
  return new Set(loads.filter((e) => counts.get(keyOf(e)) > 1).map((e) => e.id))
}
