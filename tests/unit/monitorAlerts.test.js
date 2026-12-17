import { describe, it, expect } from 'vitest'
import { planAlerts } from '../../src/domain/monitor/alerts.js'

const NOW = '2026-10-19T09:00:00.000Z'
const MIN = 60_000
const at = (minutesAgo) => new Date(Date.parse(NOW) - minutesAgo * MIN).toISOString()
const machine = { machineId: 'EQ-01', model: 'SH', siteId: 'ST-01', name: '파쇄기 1호기' }
const fireRule = { id: 'fire', metric: 'fire', kind: 'BOOL', threshold: 1, windowN: 1, priority: 'HIGH', title: '화재(불꽃) 감지', cooldownMin: 10 }
const violation = { machine, rule: fireRule, reading: { metric: 'fire', value: 1 } }
const openRequest = (overrides = {}) => ({
  requestId: 'R-1', machineId: 'EQ-01', ruleId: 'fire', status: 'REQUESTED', source: 'SENSOR', requestedAt: at(30), lastRecurAt: null, ...overrides,
})

describe('planAlerts', () => {
  it('열린 요청이 없으면 센서 점검 요청을 만든다', () => {
    const [action] = planAlerts([violation], [], NOW)
    expect(action).toEqual({
      kind: 'REQUEST',
      input: {
        siteId: 'ST-01', machineId: 'EQ-01', source: 'SENSOR', priority: 'HIGH', ruleId: 'fire',
        title: '화재(불꽃) 감지 (파쇄기 1호기)', detail: '센서 기준을 넘었습니다: 화재(불꽃) 감지', reading: { metric: 'fire', value: 1 },
      },
    })
  })

  it('partsFor를 주면 새 요청에 그 설비 모델의 필요 부품(출고 요청)을 담는다', () => {
    const partsFor = (ruleId, model) => (ruleId === 'fire' && model === 'SH' ? [{ partNo: 'RC-EQ-001', qty: 1 }] : [])
    const [action] = planAlerts([violation], [], NOW, { partsFor })
    expect(action.input.requestedParts).toEqual([{ partNo: 'RC-EQ-001', qty: 1 }])
  })

  it('같은 설비·같은 기준의 열린 요청이 있으면 재발생으로 기록한다', () => {
    expect(planAlerts([violation], [openRequest()], NOW)).toEqual([{ kind: 'RECUR', requestId: 'R-1', reading: { metric: 'fire', value: 1 } }])
  })

  it('재발생은 기준의 대기 시간(cooldown) 안이면 다시 기록하지 않는다', () => {
    expect(planAlerts([violation], [openRequest({ requestedAt: at(5) })], NOW)).toEqual([])
    expect(planAlerts([violation], [openRequest({ lastRecurAt: at(3) })], NOW)).toEqual([])
    expect(planAlerts([violation], [openRequest({ lastRecurAt: at(11) })], NOW)).toHaveLength(1)
  })

  it('끝난 요청은 중복으로 보지 않는다 (완료 후 다시 생기면 새 요청)', () => {
    const [action] = planAlerts([violation], [openRequest({ status: 'COMPLETED' })], NOW)
    expect(action.kind).toBe('REQUEST')
  })

  it('다른 기준·다른 설비의 요청은 상관없다', () => {
    expect(planAlerts([violation], [openRequest({ ruleId: 'bearing-hot' })], NOW)[0].kind).toBe('REQUEST')
    expect(planAlerts([violation], [openRequest({ machineId: 'EQ-02' })], NOW)[0].kind).toBe('REQUEST')
  })

  it('현장에 배치되지 않은 설비는 요청을 만들지 않는다', () => {
    expect(planAlerts([{ ...violation, machine: { ...machine, siteId: null } }], [], NOW)).toEqual([])
  })

  it('한 번에 같은 설비·기준이 두 번 오면 하나만 만든다', () => {
    expect(planAlerts([violation, violation], [], NOW)).toHaveLength(1)
  })

  it('열린 요청 시각이 미래(다른 기기 시계가 빠름)면 대기 시간이 지난 것으로 본다', () => {
    expect(planAlerts([violation], [openRequest({ requestedAt: at(-60) })], NOW)).toHaveLength(1)
  })

  it('재발생이 50번 쌓인 요청에는 더 기록하지 않는다 (저장 공간 보호)', () => {
    expect(planAlerts([violation], [openRequest({ recurCount: 50, lastRecurAt: at(30) })], NOW)).toEqual([])
  })

  it('로그 분석에서 온 위반은 출처를 LOG로 남긴다', () => {
    const [action] = planAlerts([violation], [], NOW, { source: 'LOG' })
    expect(action.input).toMatchObject({ source: 'LOG', title: '로그 분석: 화재(불꽃) 감지 (파쇄기 1호기)' })
  })
})
