import { describe, it, expect } from 'vitest'
import { ledgerCsv } from '../../src/domain/ledger/ledgerCsv.js'

describe('ledgerCsv', () => {
  it('구분·일시·시설·톤·거래처·성상/제품·계근표·차량을 한 줄씩 (엑셀용 BOM, 수식 문자 막기)', () => {
    const entries = [
      { id: 'a', kind: 'IN', at: '2026-12-16T15:30:00.000Z', siteId: 'ST-01', kg: 12340, partner: '=군청', wasteType: '폐비닐', ticketNo: 'T1', vehicleNo: '12가3456', actor: '김', memo: '' },
      { id: 'b', kind: 'OUT', at: '2026-12-17T05:00:00.000Z', siteId: 'ST-09', kg: 22000, partner: 'A시멘트', product: 'SRF', ticketNo: '', vehicleNo: '', actor: '', memo: '메모' },
    ]
    const csv = ledgerCsv(entries, [{ siteId: 'ST-01', name: '선별동' }])
    const lines = csv.replace('\ufeff', '').split('\r\n')
    expect(lines[0]).toBe('구분,계근 일시,시설,무게(톤),반입처/수요처,성상/제품,계근표 번호,차량번호,기록자,메모')
    expect(lines[1]).toBe("반입,2026-12-17 00:30,선별동,12.34,'=군청,폐비닐,T1,12가3456,김,")
    expect(lines[2]).toBe('출하,2026-12-17 14:00,ST-09,22,A시멘트,SRF(고형연료),,,,메모')
  })
})
