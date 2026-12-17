import { describe, it, expect } from 'vitest'
import { partRequestRows } from '../../src/domain/inspection/partRequest.js'

const parts = [
  { partNo: 'RC-EQ-001', name: '파쇄 칼날 세트', unit: 'SET', active: true },
  { partNo: 'RC-SP-002', name: 'V벨트 세트', unit: 'SET', active: false },
]

describe('partRequestRows (부품 출고 요청 표)', () => {
  it('품명·단위·현재고와 출고 가능 여부를 붙인다', () => {
    const stock = new Map([['RC-EQ-001', 3], ['RC-SP-002', 1]])
    const rows = partRequestRows([{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-002', qty: 2 }], parts, stock)
    expect(rows).toEqual([
      { partNo: 'RC-EQ-001', name: '파쇄 칼날 세트', unit: 'SET', qty: 1, stock: 3, state: 'OK' },
      { partNo: 'RC-SP-002', name: 'V벨트 세트', unit: 'SET', qty: 2, stock: 1, state: 'SHORT' },
    ])
  })

  it('등록되지 않은 부품은 재고 0, 따로 표시한다', () => {
    const [row] = partRequestRows([{ partNo: 'RC-EQ-404', qty: 1 }], parts, new Map())
    expect(row).toMatchObject({ partNo: 'RC-EQ-404', name: '', stock: 0, state: 'UNKNOWN' })
  })

  it('요청이 없으면 빈 목록', () => {
    expect(partRequestRows(undefined, parts, new Map())).toEqual([])
    expect(partRequestRows([], parts, new Map())).toEqual([])
  })
})
