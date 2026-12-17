import { toCsv } from '../csv.js'
import { formatDateTime } from '../dates.js'
import { ENTRY_KINDS, KG_PER_TON, PRODUCTS } from './constants.js'

const HEADER = ['구분', '계근 일시', '시설', '무게(톤)', '반입처/수요처', '성상/제품', '계근표 번호', '차량번호', '기록자', '메모']

// 엑셀에서 다시 계산할 수 있게 톤은 천 단위 쉼표 없이 숫자로
const row = (e, siteName) => [
  ENTRY_KINDS[e.kind],
  formatDateTime(e.at),
  siteName(e.siteId),
  String(e.kg / KG_PER_TON),
  e.partner ?? '',
  e.kind === 'IN' ? e.wasteType ?? '' : PRODUCTS[e.product]?.label ?? '',
  e.ticketNo ?? '',
  e.vehicleNo ?? '',
  e.actor ?? '',
  e.memo ?? '',
]

export const ledgerCsv = (entries, sites) => {
  const siteName = (id) => sites.find((s) => s.siteId === id)?.name ?? id
  return toCsv([HEADER, ...entries.map((e) => row(e, siteName))])
}
