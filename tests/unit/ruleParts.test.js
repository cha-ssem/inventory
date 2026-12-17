import { describe, it, expect } from 'vitest'
import { RULE_PARTS, partsForAlert } from '../../src/data/ruleParts.js'
import { MACHINE_PARTS } from '../../src/data/facilityCatalog.js'
import { SENSOR_RULES } from '../../src/domain/monitor/rules.js'

describe('partsForAlert (이상 감지 → 필요 부품)', () => {
  it('기준별 필요 부품 중 그 설비 모델에 쓰는 부품만 돌려준다', () => {
    expect(partsForAlert('motor-overcurrent', 'SH')).toEqual([{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-002', qty: 1 }])
    expect(partsForAlert('motor-overcurrent', 'IS')).toEqual([{ partNo: 'RC-SP-003', qty: 1 }, { partNo: 'RC-SP-002', qty: 1 }])
    expect(partsForAlert('bearing-hot', 'DR')).toEqual([{ partNo: 'RC-EQ-003', qty: 1 }, { partNo: 'RC-SP-001', qty: 1 }])
    expect(partsForAlert('dryer-hot', 'DR')).toEqual([{ partNo: 'RC-EQ-009', qty: 1 }])
  })

  it('화재 감지처럼 부품보다 안전 점검이 먼저인 기준, 모르는 기준·모델은 빈 목록', () => {
    expect(partsForAlert('fire', 'SH')).toEqual([])
    expect(partsForAlert('unknown', 'SH')).toEqual([])
    expect(partsForAlert('bearing-hot', 'XX')).toEqual([])
    expect(partsForAlert(undefined, undefined)).toEqual([])
  })

  it('모든 센서 기준에 항목이 있고, 적힌 부품은 모두 설비 부품 목록에 있다', () => {
    SENSOR_RULES.forEach((rule) => expect(RULE_PARTS).toHaveProperty(rule.id))
    const known = new Set(MACHINE_PARTS.map((p) => p.partNo))
    Object.values(RULE_PARTS).flat().forEach(({ partNo, qty }) => {
      expect(known.has(partNo)).toBe(true)
      expect(Number.isInteger(qty) && qty > 0).toBe(true)
    })
  })

  it('돌려준 목록을 바꿔도 원본은 바뀌지 않는다', () => {
    const list = partsForAlert('blade-worn', 'SH')
    list[0].qty = 99
    expect(partsForAlert('blade-worn', 'SH')[0].qty).toBe(1)
  })
})
