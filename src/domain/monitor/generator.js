import { METRICS, MODEL_METRICS } from '../inspection/constants.js'
import { createRandom } from '../random.js'

// 시연용 가상 센서. 상태를 바꾸지 않고 advance가 새 상태를 돌려준다. 같은 seed면 늘 같은 값이 나온다.
const HISTORY_LIMIT = 60
const WEAR_START = 30
const WEAR_NORMAL_RATE = 0.05
const WEAR_CEILING = 75 // 정상일 때는 이 위로 올라가지 않는다 (칼날 교체 기준 85%)
const WEAR_FAST_RATE = 12
const WEAR_AFTER_REPLACE = 5
// 설비마다 모터 전류를 조금씩 다르게 (최대 +15A라 정상값이 과전류 기준 150A를 넘지 않는다)
const CURRENT_OFFSET_STEP = 3
const CURRENT_OFFSET_SLOTS = 6

// 정상값: [기준, 흔들림 폭]
const NORMAL = {
  motorCurrent: [80, 8],
  bearingTemp: [55, 2],
  vibration: [3, 0.6],
  hydraulicPressure: [140, 5],
  airflow: [180, 8],
  dryerTemp: [110, 3],
  conveyorSpeed: [30, 1],
}

// metric을 [기준, 흔들림 폭]으로 바꾸는 이상. models가 있으면 그 모델만 고를 수 있다.
export const ANOMALIES = Object.freeze({
  fire: { label: '화재(불꽃) 발생', metric: 'fire' },
  jam: { label: '이물질 걸림', metric: 'motorCurrent', value: [175, 8] },
  bearingHot: { label: '베어링 과열', metric: 'bearingTemp', value: [95, 2] },
  vibrationHigh: { label: '진동 이상', metric: 'vibration', value: [14, 1] },
  bladeWearFast: { label: '칼날 급마모', metric: 'bladeWear', models: ['SH'] },
  hydraulicDrop: { label: '유압 저하', metric: 'hydraulicPressure', value: [60, 5], models: ['SH'] },
  airflowDrop: { label: '송풍 풍량 저하', metric: 'airflow', value: [70, 8], models: ['IS'] },
  dryerOverheat: { label: '건조기 과열', metric: 'dryerTemp', value: [175, 3], models: ['DR'] },
  conveyorStall: { label: '컨베이어 걸림', metric: 'conveyorSpeed', value: [5, 2], models: ['MS'] },
})

export const anomaliesFor = (model) =>
  Object.keys(ANOMALIES).filter((kind) => !ANOMALIES[kind].models || ANOMALIES[kind].models.includes(model))

const round1 = (v) => Math.round(v * 10) / 10
const clamp = (metric, v) => Math.min(METRICS[metric].max, Math.max(METRICS[metric].min, v))

// 현장에 나가 있는 설비만 센서를 돌린다 (본사 공장에서 정비 중인 설비는 제외)
export const createSimulation = (machines, seed = Date.now()) => {
  const deployed = machines.filter((r) => r.siteId && MODEL_METRICS[r.model])
  return {
    seed,
    tick: 0,
    machines: deployed.map((r) => ({ machineId: r.machineId, model: r.model })),
    anomalies: {},
    wear: Object.fromEntries(deployed.map((r) => [r.machineId, WEAR_START])),
    history: Object.fromEntries(deployed.map((r) => [r.machineId, Object.fromEntries(MODEL_METRICS[r.model].map((m) => [m, []]))])),
  }
}

// 칼날 마모도: 조금씩 오르고, 급마모 이상이면 빠르게 오른다. 이미 정상 범위를 넘었으면 교체(정상화) 전까지 내려가지 않는다
const nextWear = (level, anomaly) => {
  if (anomaly === 'bladeWearFast') return Math.min(100, level + WEAR_FAST_RATE)
  return level >= WEAR_CEILING ? level : Math.min(WEAR_CEILING, level + WEAR_NORMAL_RATE)
}

const readMetric = (metric, { random, anomaly, wear, offset }) => {
  if (metric === 'fire') return anomaly === 'fire' ? 1 : 0
  if (metric === 'bladeWear') return round1(wear)
  const override = anomaly && ANOMALIES[anomaly].metric === metric ? ANOMALIES[anomaly].value : null
  const [base, spread] = override ?? NORMAL[metric]
  const shift = metric === 'motorCurrent' ? offset : 0
  return round1(clamp(metric, base + shift + (random() * 2 - 1) * spread))
}

export const advance = (sim) => {
  const random = createRandom(sim.seed + sim.tick * 7919)
  const wear = {}
  const history = {}
  sim.machines.forEach(({ machineId, model }, index) => {
    const anomaly = sim.anomalies[machineId]
    wear[machineId] = nextWear(sim.wear[machineId], anomaly)
    const context = { random, anomaly, wear: wear[machineId], offset: (index % CURRENT_OFFSET_SLOTS) * CURRENT_OFFSET_STEP }
    history[machineId] = Object.fromEntries(
      MODEL_METRICS[model].map((metric) => [metric, [...sim.history[machineId][metric], readMetric(metric, context)].slice(-HISTORY_LIMIT)]),
    )
  })
  return { ...sim, tick: sim.tick + 1, wear, history }
}

export const injectAnomaly = (sim, machineId, kind) => {
  const machine = sim.machines.find((r) => r.machineId === machineId)
  if (!machine || !anomaliesFor(machine.model).includes(kind)) return sim
  return { ...sim, anomalies: { ...sim.anomalies, [machineId]: kind } }
}

// 정상화: 칼날 급마모였으면 칼날을 교체한 것으로 본다
export const clearAnomaly = (sim, machineId) => {
  const { [machineId]: removed, ...rest } = sim.anomalies
  const wear = removed === 'bladeWearFast' ? { ...sim.wear, [machineId]: WEAR_AFTER_REPLACE } : sim.wear
  return { ...sim, anomalies: rest, wear }
}

export const latest = (sim, machineId) =>
  Object.fromEntries(Object.entries(sim.history[machineId] ?? {}).map(([metric, values]) => [metric, values.at(-1)]))
