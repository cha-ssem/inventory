import { MODEL_METRICS } from '../inspection/constants.js'

// 센서 기준: 최근 windowN개 값이 모두 기준을 넘으면 위반이다 (순간 튀는 값으로 요청이 생기지 않도록).
// kind: MAX(기준보다 큼) · MIN(기준보다 작음) · BOOL(1이면 위반). cooldownMin: 재발생을 다시 기록하기까지 기다리는 분.
export const SENSOR_RULES = Object.freeze([
  { id: 'fire', metric: 'fire', kind: 'BOOL', threshold: 1, windowN: 1, priority: 'HIGH', title: '화재(불꽃) 감지', cooldownMin: 10 },
  { id: 'motor-overcurrent', metric: 'motorCurrent', kind: 'MAX', threshold: 150, windowN: 3, priority: 'HIGH', title: '모터 과전류 (이물질 걸림 의심)', cooldownMin: 10 },
  { id: 'bearing-hot', metric: 'bearingTemp', kind: 'MAX', threshold: 85, windowN: 3, priority: 'HIGH', title: '베어링 과열', cooldownMin: 10 },
  { id: 'vibration-high', metric: 'vibration', kind: 'MAX', threshold: 10, windowN: 3, priority: 'MID', title: '진동 이상', cooldownMin: 20 },
  { id: 'blade-worn', metric: 'bladeWear', kind: 'MAX', threshold: 85, windowN: 2, priority: 'MID', title: '파쇄 칼날 교체 시기', cooldownMin: 30 },
  { id: 'hydraulic-low', metric: 'hydraulicPressure', kind: 'MIN', threshold: 90, windowN: 3, priority: 'MID', title: '유압 저하', cooldownMin: 20 },
  { id: 'airflow-low', metric: 'airflow', kind: 'MIN', threshold: 110, windowN: 3, priority: 'MID', title: '송풍 풍량 저하 (선별 효율 떨어짐)', cooldownMin: 30 },
  { id: 'dryer-hot', metric: 'dryerTemp', kind: 'MAX', threshold: 160, windowN: 3, priority: 'HIGH', title: '건조기 과열', cooldownMin: 10 },
  { id: 'conveyor-stall', metric: 'conveyorSpeed', kind: 'MIN', threshold: 15, windowN: 2, priority: 'MID', title: '컨베이어 속도 저하 (걸림 의심)', cooldownMin: 20 },
])

const VIOLATES = {
  MAX: (value, threshold) => value > threshold,
  MIN: (value, threshold) => value < threshold,
  BOOL: (value, threshold) => value >= threshold,
}

export const evaluateRule = (rule, values) => {
  if (values.length < rule.windowN) return false
  return values.slice(-rule.windowN).every((v) => Number.isFinite(v) && VIOLATES[rule.kind](v, rule.threshold))
}

export const rulesFor = (model) => {
  const metrics = new Set(MODEL_METRICS[model] ?? [])
  return SENSOR_RULES.filter((rule) => metrics.has(rule.metric))
}

// history: { 지표: [값, …] } (오래된 것부터). 위반한 기준과 그 지표의 마지막 값을 돌려준다.
export const findViolations = (model, history) =>
  rulesFor(model)
    .filter((rule) => Array.isArray(history[rule.metric]) && evaluateRule(rule, history[rule.metric]))
    .map((rule) => ({ rule, reading: { metric: rule.metric, value: history[rule.metric].at(-1) } }))
