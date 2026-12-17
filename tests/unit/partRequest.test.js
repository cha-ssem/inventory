import { describe, it, expect } from 'vitest'
import { partRequestRows, presetUsedParts, safeRequestedParts } from '../../src/domain/inspection/partRequest.js'

const parts = [
  { partNo: 'RC-EQ-001', name: '파쇄 칼날 세트', unit: 'SET', active: true },
  { partNo: 'RC-SP-002', name: 'V벨트 세트', unit: 'SET', active: true },
  { partNo: 'RC-SP-009', name: '사용 중지 부품', unit: 'EA', active: false },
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

  it('사용 중지한 부품은 재고가 있어도 따로 표시한다 (완료 때 고를 수 없으므로)', () => {
    const [row] = partRequestRows([{ partNo: 'RC-SP-009', qty: 1 }], parts, new Map([['RC-SP-009', 5]]))
    expect(row.state).toBe('INACTIVE')
  })

  it('등록되지 않은 부품은 재고 0, 따로 표시한다', () => {
    const [row] = partRequestRows([{ partNo: 'RC-EQ-404', qty: 1 }], parts, new Map())
    expect(row).toMatchObject({ partNo: 'RC-EQ-404', name: '', stock: 0, state: 'UNKNOWN' })
  })

  it('요청이 없거나 형식이 틀린 줄은 빼고 보여 준다', () => {
    expect(partRequestRows(undefined, parts, new Map())).toEqual([])
    expect(partRequestRows('RC-EQ-001', parts, new Map())).toEqual([])
    expect(partRequestRows([{ partNo: 'RC-EQ-001', qty: 0 }, null], parts, new Map())).toEqual([])
  })
})

describe('safeRequestedParts', () => {
  it('품번과 1 이상의 정수 수량인 줄만 남긴다', () => {
    expect(safeRequestedParts([{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: '', qty: 1 }, { partNo: 'RC-SP-002', qty: 1.5 }, null])).toEqual([{ partNo: 'RC-EQ-001', qty: 1 }])
    expect(safeRequestedParts({})).toEqual([])
  })
})

describe('presetUsedParts (점검 완료 폼에 미리 채울 부품)', () => {
  const choosable = ['RC-EQ-001', 'RC-SP-002']

  it('고를 수 있는 부품만, 같은 품번은 수량을 합쳐 한 줄로', () => {
    const preset = presetUsedParts([{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-009', qty: 1 }, { partNo: 'RC-EQ-001', qty: 2 }, { partNo: 'RC-SP-002', qty: 1 }], choosable)
    expect(preset).toEqual([{ partNo: 'RC-EQ-001', qty: 3 }, { partNo: 'RC-SP-002', qty: 1 }])
  })

  it('형식이 틀린 줄은 빼고, 한도까지만 채운다', () => {
    expect(presetUsedParts([{ partNo: 'RC-EQ-001', qty: 'x' }], choosable)).toEqual([])
    expect(presetUsedParts([{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-002', qty: 1 }], choosable, 1)).toEqual([{ partNo: 'RC-EQ-001', qty: 1 }])
    expect(presetUsedParts(undefined, choosable)).toEqual([])
  })
})
