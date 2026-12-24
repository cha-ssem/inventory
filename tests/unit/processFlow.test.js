import { describe, it, expect } from 'vitest'
import { buildProcessFlow } from '../../src/domain/process/flowBoard.js'

const NOW = '2026-12-17T03:00:00.000Z' // 한국 12-17 정오
const sites = [
  { siteId: 'ST-01', name: '선별동' },
  { siteId: 'ST-02', name: '건조동' },
  { siteId: 'ST-09', name: '닫은 현장', active: false },
]
const machines = [
  { machineId: 'EQ-01', model: 'SH', name: '파쇄기 1호기', siteId: 'ST-01' },
  { machineId: 'EQ-02', model: 'IS', name: '선별기 1호기', siteId: 'ST-01' },
  { machineId: 'EQ-03', model: 'IS', name: '선별기 2호기', siteId: 'ST-01' },
  { machineId: 'EQ-04', model: 'DR', name: '건조기 1호기', siteId: 'ST-02' },
  { machineId: 'EQ-06', model: 'SH', name: '파쇄기 2호기', siteId: null },
  { machineId: 'EQ-07', model: 'MS', name: '자력 선별기', siteId: 'ST-09' },
]
const req = (over) => ({ requestId: 'R', machineId: 'EQ-01', title: '점검', priority: 'MID', source: 'MANUAL', status: 'REQUESTED', requestedAt: '2026-12-10T00:00:00.000Z', ...over })
const entry = (over) => ({ id: Math.random().toString(36), kind: 'IN', at: NOW, siteId: 'ST-01', kg: 10_000, ...over })

const stage = (flow, key) => flow.stages.find((s) => s.key === key)

describe('buildProcessFlow (공정 흐름 상태판)', () => {
  it('반입부터 출하까지 여섯 공정을 순서대로 만든다', () => {
    const flow = buildProcessFlow({ sites, machines, requests: [], now: NOW })
    expect(flow.stages.map((s) => s.label)).toEqual(['반입', '파쇄', '선별', '건조', '자력 선별', '출하'])
  })

  it('본사 정비 중 설비와 사용 중지 현장의 설비는 넣지 않고, 설비가 없는 공정은 「설비 없음」', () => {
    const flow = buildProcessFlow({ sites, machines, requests: [], now: NOW })
    expect(stage(flow, 'SH').machines.map((m) => m.machineId)).toEqual(['EQ-01'])
    expect(stage(flow, 'MS').level).toBe('NONE')
    expect(flow.machineCount).toBe(4)
    expect(flow.siteCount).toBe(2)
    expect(flow.headline.level).toBe('OK')
  })

  it('설비 상태: 점검 중 → 정지, 자동 감지 요청 → 이상, 직접 요청 → 점검 요청, 끝난 요청은 무시', () => {
    const requests = [
      req({ requestId: 'A', machineId: 'EQ-01', status: 'IN_PROGRESS' }),
      req({ requestId: 'B', machineId: 'EQ-02', source: 'SENSOR', priority: 'HIGH', title: '모터 과전류' }),
      req({ requestId: 'C', machineId: 'EQ-04', status: 'ASSIGNED' }),
      req({ requestId: 'D', machineId: 'EQ-03', status: 'COMPLETED' }),
    ]
    const flow = buildProcessFlow({ sites, machines, requests, now: NOW })
    expect(stage(flow, 'SH').machines[0].state).toBe('STOPPED')
    const sorters = stage(flow, 'IS').machines
    expect(sorters.map((m) => m.state)).toEqual(['ALERT', 'RUNNING'])
    expect(sorters[0].request).toEqual({ requestId: 'B', title: '모터 과전류', priority: 'HIGH' })
    expect(stage(flow, 'DR').machines[0].state).toBe('REQUESTED')
  })

  it('공정의 설비가 모두 멈추면 막힘, 일부만 문제면 주의. 앞 공정의 막힘을 먼저 알리고 뒤 공정을 적는다', () => {
    const requests = [req({ requestId: 'A', machineId: 'EQ-04', status: 'IN_PROGRESS' }), req({ requestId: 'B', machineId: 'EQ-02', source: 'LOG' })]
    const flow = buildProcessFlow({ sites, machines, requests, now: NOW })
    expect(stage(flow, 'IS')).toMatchObject({ level: 'WARN', state: 'ALERT', running: 2 })
    expect(stage(flow, 'DR')).toMatchObject({ level: 'BLOCKED', running: 0 })
    expect(flow.headline).toEqual({ level: 'BLOCKED', stageKey: 'DR', after: ['자력 선별', '출하'] })
  })

  it('막힌 곳이 없으면 가장 앞의 주의 공정을 알린다', () => {
    const flow = buildProcessFlow({ sites, machines, requests: [req({ machineId: 'EQ-03' })], now: NOW })
    expect(flow.headline).toMatchObject({ level: 'WARN', stageKey: 'IS' })
  })

  it('시설을 고르면 그 시설 설비와 장부만 본다', () => {
    const entries = [entry({ kg: 12_000 }), entry({ siteId: 'ST-02', kg: 5_000 }), entry({ kind: 'OUT', product: 'SRF', kg: 6_000 })]
    const flow = buildProcessFlow({ sites, machines, requests: [], entries, siteId: 'ST-02', now: NOW })
    expect(stage(flow, 'SH').level).toBe('NONE')
    expect(stage(flow, 'DR').machines).toHaveLength(1)
    expect(stage(flow, 'IN')).toMatchObject({ todayKg: 5_000, monthKg: 5_000 })
    expect(stage(flow, 'OUT').monthKg).toBe(0)
  })

  it('반입·출하 공정은 오늘·이번 달 물량, 회수율, 최근 실사 야적량을 보여 준다', () => {
    const entries = [
      entry({ kg: 20_000 }),
      entry({ kg: 10_000, at: '2026-12-02T01:00:00.000Z' }),
      entry({ kg: 9_000, at: '2026-11-30T01:00:00.000Z' }),
      entry({ kind: 'OUT', product: 'SRF', kg: 15_000 }),
      entry({ kind: 'OUT', product: 'RESIDUE', kg: 3_000 }),
      entry({ kind: 'COUNT', product: 'SRF', kg: 40_000, at: '2026-12-16T09:00:00.000Z' }),
    ]
    const flow = buildProcessFlow({ sites, machines, requests: [], entries, now: NOW })
    expect(stage(flow, 'IN')).toMatchObject({ todayKg: 20_000, monthKg: 30_000 })
    expect(stage(flow, 'OUT')).toMatchObject({ todayKg: 18_000, monthKg: 18_000, recoveryRate: 0.5, stockKg: 40_000 })
  })

  it('설비가 하나도 없으면 headline은 NONE', () => {
    const flow = buildProcessFlow({ sites, machines: [], requests: [], now: NOW })
    expect(flow.headline.level).toBe('NONE')
  })
})
