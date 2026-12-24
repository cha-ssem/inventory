// 현장점검(폐기물 처리 설비) 도메인의 고정 값

export const SECTORS = Object.freeze({
  OPERATION: '위탁운영 시설',
  SRF: 'SRF 생산시설',
  CLEANUP: '방치폐기물 처리현장',
  DELIVERY: '설비 납품처',
})

export const MACHINE_MODELS = Object.freeze({
  SH: '다축 파쇄기',
  IS: '타격식 복합 선별기',
  DR: '저온 건조기',
  MS: '자력 선별기',
})

// 센서 지표: 이름, 단위, 그래프 범위
export const METRICS = Object.freeze({
  motorCurrent: { label: '모터 전류', unit: 'A', min: 0, max: 200 },
  bearingTemp: { label: '베어링 온도', unit: '℃', min: 0, max: 120 },
  vibration: { label: '진동', unit: 'mm/s', min: 0, max: 20 },
  fire: { label: '화재(불꽃) 감지', unit: '', min: 0, max: 1 },
  bladeWear: { label: '칼날 마모도', unit: '%', min: 0, max: 100 },
  hydraulicPressure: { label: '유압', unit: 'bar', min: 0, max: 250 },
  airflow: { label: '송풍 풍량', unit: '㎥/분', min: 0, max: 300 },
  dryerTemp: { label: '건조 온도', unit: '℃', min: 0, max: 200 },
  conveyorSpeed: { label: '컨베이어 속도', unit: 'm/min', min: 0, max: 60 },
})

const COMMON_METRICS = ['motorCurrent', 'bearingTemp', 'vibration', 'fire']

export const MODEL_METRICS = Object.freeze({
  SH: [...COMMON_METRICS, 'bladeWear', 'hydraulicPressure'],
  IS: [...COMMON_METRICS, 'airflow'],
  DR: [...COMMON_METRICS, 'dryerTemp'],
  MS: [...COMMON_METRICS, 'conveyorSpeed'],
})

// 점검 이벤트: 지우지 않고 추가만 한다. 요청의 현재 상태는 이벤트를 차례로 접어서 계산한다.
export const EVENT_TYPES = Object.freeze({
  REQUEST: 'REQUEST',
  ASSIGN: 'ASSIGN',
  START: 'START',
  COMPLETE: 'COMPLETE',
  CANCEL: 'CANCEL',
  RECUR: 'RECUR', // 열린 요청과 같은 이상이 다시 감지됨
})

// 이벤트가 반영된 뒤의 상태 (RECUR는 상태를 바꾸지 않음). flow.js의 전이표와 보고서 집계가 함께 쓴다.
export const STATUS_AFTER_EVENT = Object.freeze({
  REQUEST: 'REQUESTED',
  ASSIGN: 'ASSIGNED',
  START: 'IN_PROGRESS',
  COMPLETE: 'COMPLETED',
  CANCEL: 'CANCELLED',
})

export const STATUSES = Object.freeze({
  REQUESTED: '요청',
  ASSIGNED: '배정',
  IN_PROGRESS: '점검 중',
  COMPLETED: '완료',
  CANCELLED: '취소',
})

export const SOURCES = Object.freeze({ MANUAL: '직접 등록', SENSOR: '센서 감지', LOG: '로그 분석' })

export const PRIORITIES = Object.freeze({ HIGH: '긴급', MID: '보통', LOW: '낮음' })

export const RESULTS = Object.freeze({ OK: '이상 없음', ISSUE: '조치 필요', FAIL: '점검 불가' })

// 점검 완료 때 고르는 설비 정지 사유 (비가동 분석·위탁운영 보고서 가동률에 쓰인다)
export const STOP_REASONS = Object.freeze({
  NONE: '정지 없음',
  BREAKDOWN: '고장',
  PLANNED: '정기 점검·계획 정비',
  NO_FEED: '투입 부족',
  POWER: '정전·유틸리티',
  OTHER: '기타',
})

export const INSPECTION_LIMITS = Object.freeze({
  maxStopHours: 744, // 한 번 정지는 31일(744시간)까지
  maxName: 50,
  maxTitle: 100,
  maxDetail: 500,
  maxNote: 1000,
  maxUsedParts: 20,
  maxPayload: 4000, // 이벤트 내용 JSON 글자 수 (apps-script/InspectionLogic.gs의 INSP_LIMITS.maxPayload와 같게)
})

export const SITE_ID_PATTERN = /^ST-\d{2,4}$/
export const MACHINE_ID_PATTERN = /^EQ-\d{2,4}$/
