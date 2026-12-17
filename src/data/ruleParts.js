import { MODEL_PARTS } from './facilityCatalog.js'

// 센서 기준(rules.js의 id)별로 점검 때 필요할 것 같은 부품. 센서가 점검 요청을 만들 때 "부품 출고 요청"으로 담는다.
// 설비 모델에 쓰지 않는 부품은 빼고 담는다 (예: 선별기 과전류에는 파쇄 칼날 대신 타격 해머 팁).
// 화재 감지는 부품보다 안전 점검이 먼저라서 비워 둔다.
export const RULE_PARTS = Object.freeze({
  fire: [],
  'motor-overcurrent': [
    { partNo: 'RC-EQ-001', qty: 1 },
    { partNo: 'RC-SP-003', qty: 1 },
    { partNo: 'RC-SP-002', qty: 1 },
  ],
  'bearing-hot': [
    { partNo: 'RC-EQ-003', qty: 1 },
    { partNo: 'RC-SP-001', qty: 1 },
  ],
  'vibration-high': [{ partNo: 'RC-EQ-003', qty: 1 }],
  'blade-worn': [{ partNo: 'RC-EQ-001', qty: 1 }],
  'hydraulic-low': [{ partNo: 'RC-EQ-006', qty: 1 }],
  'airflow-low': [{ partNo: 'RC-EQ-005', qty: 1 }],
  'dryer-hot': [{ partNo: 'RC-EQ-009', qty: 1 }],
  'conveyor-stall': [{ partNo: 'RC-EQ-007', qty: 1 }],
})

// 새 배열·객체로 돌려준다 (받은 쪽이 바꿔도 RULE_PARTS는 그대로)
export const partsForAlert = (ruleId, model) => {
  const usable = new Set(MODEL_PARTS[model] ?? [])
  return (RULE_PARTS[ruleId] ?? []).filter((p) => usable.has(p.partNo)).map((p) => ({ ...p }))
}
