import { addDays, toDateKey } from '../domain/dates.js'
import { createRandom } from '../domain/random.js'

// 반입·출하 장부 샘플: 최근 60일, 시설 5곳. 회사·기관 이름은 모두 가상의 일반 명칭이다.
const DAYS = 60
// 제품별 출하 차량 한 대 분량 (kg)
const SHIPMENT_KG = { SRF: 22_000, PYRO: 12_000, METAL: 5_000, PLASTIC: 8_000, RESIDUE: 10_000 }
const COUNT_DAYS_AGO = [45, 30, 15, 1] // 야적량 실사 날

// shares: 반입 1kg에서 나오는 제품 비율 (나머지는 건조 감량 등). partner: 반입처, wasteTypes: 성상
const SITES = [
  { siteId: 'ST-01', code: 'HB1', partner: '한빛군청', wasteTypes: ['생활폐기물 혼합', '폐비닐'], loads: [3, 5], tons: [8, 14], shares: { SRF: 0.74, METAL: 0.04, RESIDUE: 0.1 } },
  { siteId: 'ST-03', code: 'SS1', partner: '새솔시청', wasteTypes: ['생활폐기물 혼합', '폐플라스틱'], loads: [2, 4], tons: [7, 12], shares: { SRF: 0.6, PLASTIC: 0.14, METAL: 0.04, RESIDUE: 0.1 } },
  { siteId: 'ST-04', code: 'BR1', partner: '바름시청', wasteTypes: ['폐플라스틱', '폐비닐', '대형폐기물'], loads: [2, 3], tons: [6, 10], shares: { PLASTIC: 0.5, SRF: 0.26, METAL: 0.05, RESIDUE: 0.1 } },
  { siteId: 'ST-05', code: 'NR1', partner: '새솔시 선별장(위탁)', wasteTypes: ['폐비닐', '폐플라스틱'], loads: [2, 4], tons: [10, 18], shares: { SRF: 0.72, PYRO: 0.1, RESIDUE: 0.07 } },
  { siteId: 'ST-06', code: 'GO1', partner: '가온리 방치폐기물', wasteTypes: ['방치폐기물'], loads: [1, 3], tons: [12, 20], shares: { SRF: 0.6, METAL: 0.05, RESIDUE: 0.25 } },
]

const CUSTOMERS = { SRF: ['A시멘트', 'B시멘트'], PYRO: ['C케미칼'], METAL: ['D자원'], PLASTIC: ['E리사이클'], RESIDUE: ['한빛군 소각장'] }
const PLATE_LETTERS = ['가', '나', '다', '라', '마', '바', '사', '아', '자']

const between = (rand, [min, max]) => min + rand() * (max - min)
const pick = (rand, list) => list[Math.floor(rand() * list.length)]
const plate = (rand) => `${10 + Math.floor(rand() * 89)}${pick(rand, PLATE_LETTERS)}${String(1000 + Math.floor(rand() * 9000))}`

// 현지(한국) 시각으로 그날 h시 m분
const localTime = (dateKey, hour, minute) => {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d, hour, minute).toISOString()
}

const base = (site, kind, dateKey, seq, at) => ({
  id: `LG-${site.siteId}-${dateKey.replaceAll('-', '')}-${kind}${String(seq).padStart(2, '0')}`,
  kind,
  at,
  recordedAt: at,
  actor: '계근 담당',
  siteId: site.siteId,
})

const inboundOf = (site, rand, dateKey, seq) => ({
  ...base(site, 'IN', dateKey, seq, localTime(dateKey, 8 + seq, Math.floor(rand() * 50))),
  kg: Math.round(between(rand, site.tons) * 1000),
  ticketNo: `${site.code}-${dateKey.replaceAll('-', '')}-I${seq}`,
  vehicleNo: plate(rand),
  partner: site.partner,
  wasteType: pick(rand, site.wasteTypes),
  memo: '',
})

const shipmentOf = (site, rand, dateKey, seq, product, kg) => ({
  ...base(site, 'OUT', dateKey, seq, localTime(dateKey, 14 + (seq % 4), Math.floor(rand() * 50))),
  kg,
  ticketNo: `${site.code}-${dateKey.replaceAll('-', '')}-O${seq}`,
  vehicleNo: plate(rand),
  partner: pick(rand, CUSTOMERS[product]),
  product,
  memo: '',
})

const countOf = (site, dateKey, product, kg) => ({ ...base(site, 'COUNT', dateKey, 0, localTime(dateKey, 18, 0)), id: `LG-${site.siteId}-${dateKey.replaceAll('-', '')}-C-${product}`, product, kg, memo: '정기 실사' })

// 하루: 반입을 받고, 제품별로 쌓인 양이 차량 한 대분을 넘으면 출하한다
const simulateDay = (site, rand, dateKey, pending, daysAgo) => {
  const loads = Array.from({ length: Math.round(between(rand, site.loads)) }, (_, i) => inboundOf(site, rand, dateKey, i + 1))
  const inKg = loads.reduce((sum, e) => sum + e.kg, 0)
  const stocked = Object.fromEntries(Object.entries(site.shares).map(([p, share]) => [p, (pending[p] ?? 0) + Math.round(inKg * share)]))
  // 쌓인 양으로 채울 수 있는 만큼 차량을 보낸다
  const trucks = Object.entries(stocked).flatMap(([p, kg]) => Array.from({ length: Math.floor(kg / SHIPMENT_KG[p]) }, () => p))
  const shipments = trucks.map((product, i) => shipmentOf(site, rand, dateKey, i + 1, product, SHIPMENT_KG[product]))
  const left = Object.fromEntries(Object.entries(stocked).map(([p, kg]) => [p, kg % SHIPMENT_KG[p]]))
  const counts = COUNT_DAYS_AGO.includes(daysAgo)
    ? ['SRF', 'PYRO'].filter((p) => p in left).map((p) => countOf(site, dateKey, p, left[p] + 40_000))
    : []
  return { events: [...loads, ...shipments, ...counts], pending: left }
}

const siteEvents = (site, today, seed) => {
  const rand = createRandom(seed)
  return Array.from({ length: DAYS }, (_, i) => DAYS - 1 - i).reduce(
    (acc, daysAgo) => {
      const day = simulateDay(site, rand, addDays(today, -daysAgo), acc.pending, daysAgo)
      return { events: [...acc.events, ...day.events], pending: day.pending }
    },
    // 처음부터 제품이 조금씩 쌓여 있던 것으로 시작해 출하가 고르게 나오게 한다
    { events: [], pending: Object.fromEntries(Object.keys(site.shares).map((p) => [p, Math.round(rand() * SHIPMENT_KG[p])])) },
  ).events
}

export const generateLedgerSample = ({ now }) => {
  const today = toDateKey(now)
  const year = Number(today.slice(0, 4))
  const events = SITES.flatMap((site, i) => siteEvents(site, today, 2026 + i * 97))
    .filter((e) => e.at <= now)
    .sort((a, b) => a.at.localeCompare(b.at))
  const contract = (no, partner, product, targetTons) => ({ contractId: `LG-K-${year}-${no}`, partner, product, year, targetTons, updatedAt: now, deleted: false })
  return { events, contracts: [contract(1, 'A시멘트', 'SRF', 30_000), contract(2, 'B시멘트', 'SRF', 15_000), contract(3, 'C케미칼', 'PYRO', 2_000)] }
}
