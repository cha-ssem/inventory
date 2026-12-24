// 공정 현황 (확장 기능): 공정 흐름 상태판과 계획 대비 실적의 고정 값

// 반입 → 파쇄 → 선별 → 건조 → 자력 선별 → 출하. model이 있는 공정은 그 모델의 설비로 상태를 본다.
export const PROCESS_STAGES = Object.freeze([
  { key: 'IN', label: '반입', ledger: 'IN' },
  { key: 'SH', label: '파쇄', model: 'SH' },
  { key: 'IS', label: '선별', model: 'IS' },
  { key: 'DR', label: '건조', model: 'DR' },
  { key: 'MS', label: '자력 선별', model: 'MS' },
  { key: 'OUT', label: '출하', ledger: 'OUT' },
])

// 설비 상태. rank가 클수록 나쁘다. 점검 중(작업 시작)인 설비는 멈춘 것으로 본다.
export const MACHINE_RUN_STATES = Object.freeze({
  STOPPED: { label: '점검 중(정지)', rank: 3 },
  ALERT: { label: '이상 감지', rank: 2 },
  REQUESTED: { label: '점검 요청', rank: 1 },
  RUNNING: { label: '가동', rank: 0 },
})

// 공정 상태: 설비가 모두 멈춤 → 막힘, 하나라도 문제 → 주의, 설비가 없으면 없음
export const STAGE_LEVELS = Object.freeze({
  BLOCKED: '막힘',
  WARN: '주의',
  OK: '정상 가동',
  NONE: '설비 없음',
})

// 계획 대비 실적 판정: 달성 / 계획대로 / 조금 늦음(기대 진도의 90% 이상) / 늦음 / 목표 없음
export const PACE_LEVELS = Object.freeze({
  DONE: '목표 달성',
  ON: '계획대로',
  WATCH: '조금 늦음',
  BEHIND: '늦음',
  NONE: '목표 없음',
})

export const WATCH_RATIO = 0.9

export const TARGET_LIMITS = Object.freeze({ minTons: 0.1, maxTons: 1_000_000 })
