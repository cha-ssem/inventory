import { describe, it, expect } from 'vitest'
import { ANOMALIES, advance, anomaliesFor, clearAnomaly, createSimulation, injectAnomaly, latest } from '../../src/domain/monitor/generator.js'
import { METRICS, MODEL_METRICS } from '../../src/domain/inspection/constants.js'
import { findViolations } from '../../src/domain/monitor/rules.js'

const machines = [
  { machineId: 'EQ-01', model: 'SH', siteId: 'ST-01' },
  { machineId: 'EQ-04', model: 'DR', siteId: 'ST-05' },
  { machineId: 'EQ-06', model: 'MS', siteId: null },
]

const run = (sim, ticks) => Array.from({ length: ticks }).reduce((s) => advance(s), sim)

describe('createSimulation / advance', () => {
  it('현장에 나가 있는 설비만 모델별 지표를 만든다', () => {
    const sim = advance(createSimulation(machines, 1))
    expect(Object.keys(sim.history)).toEqual(['EQ-01', 'EQ-04'])
    expect(Object.keys(sim.history['EQ-01'])).toEqual(MODEL_METRICS.SH)
    expect(Object.keys(sim.history['EQ-04'])).toEqual(MODEL_METRICS.DR)
  })

  it('값은 지표 범위 안에 있고, 정상일 때는 어떤 기준도 위반하지 않는다', () => {
    const sim = run(createSimulation(machines, 7), 60)
    Object.entries(sim.history).forEach(([machineId, metrics]) => {
      Object.entries(metrics).forEach(([metric, values]) => {
        values.forEach((v) => {
          expect(v).toBeGreaterThanOrEqual(METRICS[metric].min)
          expect(v).toBeLessThanOrEqual(METRICS[metric].max)
        })
      })
      const model = machines.find((r) => r.machineId === machineId).model
      expect(findViolations(model, metrics)).toEqual([])
    })
  })

  it('현장에 설비가 많아도 정상일 때는 과전류 기준을 넘지 않는다', () => {
    const many = Array.from({ length: 24 }, (_, i) => ({ machineId: `EQ-${String(i + 10)}`, model: 'IS', siteId: 'ST-01' }))
    const sim = run(createSimulation(many, 11), 40)
    Object.values(sim.history).forEach((metrics) => expect(findViolations('IS', metrics)).toEqual([]))
  })

  it('같은 seed면 같은 값을 만든다', () => {
    expect(run(createSimulation(machines, 3), 10)).toEqual(run(createSimulation(machines, 3), 10))
  })

  it('지표별로 최근 값만 남긴다 (메모리 보호)', () => {
    const sim = run(createSimulation(machines, 3), 200)
    expect(sim.history['EQ-01'].motorCurrent.length).toBeLessThanOrEqual(60)
    expect(sim.tick).toBe(200)
  })

  it('원래 상태를 바꾸지 않고 새 상태를 돌려준다', () => {
    const sim = createSimulation(machines, 3)
    const next = advance(sim)
    expect(sim.tick).toBe(0)
    expect(next).not.toBe(sim)
  })
})

describe('이상 넣기', () => {
  it.each(Object.keys(ANOMALIES).filter((k) => ANOMALIES[k].models === undefined))('%s를 넣으면 몇 번 안에 해당 기준을 위반한다', (kind) => {
    let sim = injectAnomaly(run(createSimulation(machines, 5), 5), 'EQ-01', kind)
    sim = run(sim, 8)
    const found = findViolations('SH', sim.history['EQ-01'])
    expect(found.map((f) => f.rule.metric)).toContain(ANOMALIES[kind].metric)
  })

  it('모델 전용 이상은 그 모델에서만 고를 수 있다', () => {
    expect(anomaliesFor('SH')).toContain('bladeWearFast')
    expect(anomaliesFor('DR')).not.toContain('bladeWearFast')
    expect(anomaliesFor('DR')).toContain('dryerOverheat')
    expect(anomaliesFor('IS')).toContain('airflowDrop')
    expect(anomaliesFor('MS')).toContain('conveyorStall')
  })

  it('모델 전용 이상도 위반을 만든다', () => {
    let sim = injectAnomaly(run(createSimulation(machines, 5), 3), 'EQ-04', 'dryerOverheat')
    sim = run(sim, 8)
    expect(findViolations('DR', sim.history['EQ-04']).map((f) => f.rule.metric)).toContain('dryerTemp')
  })

  it('정상화하면 다시 기준 안으로 돌아온다', () => {
    let sim = run(injectAnomaly(createSimulation(machines, 5), 'EQ-01', 'jam'), 6)
    sim = run(clearAnomaly(sim, 'EQ-01'), 6)
    expect(findViolations('SH', sim.history['EQ-01'])).toEqual([])
  })

  it('없는 설비나 그 모델에 없는 이상은 무시한다', () => {
    const sim = createSimulation(machines, 5)
    expect(injectAnomaly(sim, 'EQ-99', 'fire')).toBe(sim)
    expect(injectAnomaly(sim, 'EQ-04', 'bladeWearFast')).toBe(sim)
  })

  it('latest: 설비의 지표별 마지막 값을 준다', () => {
    const sim = run(createSimulation(machines, 5), 2)
    const values = latest(sim, 'EQ-01')
    expect(Object.keys(values)).toEqual(MODEL_METRICS.SH)
    expect(values.motorCurrent).toBe(sim.history['EQ-01'].motorCurrent.at(-1))
  })

  it('칼날 마모도는 정상일 때 천천히 오르되 교체 기준 아래에 머문다', () => {
    const sim = run(createSimulation(machines, 5), 300)
    const wear = sim.history['EQ-01'].bladeWear
    expect(wear.at(-1)).toBeGreaterThan(wear[0])
    expect(Math.max(...wear)).toBeLessThan(85)
  })

  it('칼날 급마모를 넣으면 교체 기준을 넘고, 정상화하면 칼날을 교체한 것으로 보고 낮아진다', () => {
    let sim = run(injectAnomaly(createSimulation(machines, 5), 'EQ-01', 'bladeWearFast'), 8)
    expect(findViolations('SH', sim.history['EQ-01']).map((f) => f.rule.metric)).toContain('bladeWear')
    sim = advance(clearAnomaly(sim, 'EQ-01'))
    expect(sim.history['EQ-01'].bladeWear.at(-1)).toBeLessThan(10)
  })

  it('칼날 급마모로 기준을 넘긴 뒤 다른 이상을 넣어도, 교체(정상화) 전에는 마모도가 내려가지 않는다', () => {
    let sim = run(injectAnomaly(createSimulation(machines, 5), 'EQ-01', 'bladeWearFast'), 8)
    const worn = sim.history['EQ-01'].bladeWear.at(-1)
    sim = run(injectAnomaly(sim, 'EQ-01', 'jam'), 3)
    expect(sim.history['EQ-01'].bladeWear.at(-1)).toBeGreaterThanOrEqual(worn)
  })
})
