import { describe, it, expect } from 'vitest'
import { analyzeLog, buildSampleLog, parseSensorLog, LOG_LIMITS } from '../../src/domain/monitor/logCsv.js'

const machines = [
  { machineId: 'RV-01', model: 'V1', siteId: 'ST-01', name: 'V1 영상 1호기' },
  { machineId: 'RV-03', model: 'V2', siteId: 'ST-03', name: 'V2 소나 1호기' },
  { machineId: 'RV-06', model: 'V4', siteId: null, name: 'V4 로봇팔 1호기' },
]

const sites = [{ siteId: 'ST-01' }, { siteId: 'ST-03' }]

const csv = (lines) => ['timestamp,machineId,metric,value', ...lines].join('\n')

describe('parseSensorLog', () => {
  it('시각·로봇·지표·값을 읽고 시각 순서로 정렬한다', () => {
    const result = parseSensorLog(csv(['2026-10-19T01:02:00Z,RV-01,depth,12.5', '2026-10-19T01:01:00Z,rv-01,depth,12']), machines)
    expect(result.ok).toBe(true)
    expect(result.rows).toEqual([
      { at: '2026-10-19T01:01:00.000Z', machineId: 'RV-01', metric: 'depth', value: 12 },
      { at: '2026-10-19T01:02:00.000Z', machineId: 'RV-01', metric: 'depth', value: 12.5 },
    ])
  })

  it('한국어 머리글도 읽는다', () => {
    const text = ['시각,로봇,지표,값', '2026-10-19 10:00,RV-01,leak,1'].join('\n')
    expect(parseSensorLog(text, machines).rows).toHaveLength(1)
  })

  it('없는 로봇, 그 모델에 없는 지표, 숫자가 아닌 값, 잘못된 시각은 건너뛰고 이유를 센다', () => {
    const result = parseSensorLog(
      csv(['2026-10-19T01:00:00Z,RV-99,depth,1', '2026-10-19T01:00:00Z,RV-01,armTorque,1', '2026-10-19T01:00:00Z,RV-01,depth,abc', 'yesterday,RV-01,depth,1', '2026-10-19T01:00:00Z,RV-01,depth,3']),
      machines,
    )
    expect(result.rows).toHaveLength(1)
    expect(result.skipped).toBe(4)
    expect(result.errors[0]).toMatch(/2행/)
  })

  it('머리글이 맞지 않으면 거부한다', () => {
    expect(parseSensorLog('a,b,c\n1,2,3', machines)).toMatchObject({ ok: false, error: expect.stringMatching(/머리글/) })
  })

  it('따옴표가 깨진 파일은 거부한다', () => {
    expect(parseSensorLog(csv(['"2026,RV-01,depth,1']), machines).ok).toBe(false)
  })

  it('행이 너무 많으면 거부한다', () => {
    const lines = Array.from({ length: LOG_LIMITS.maxRows + 1 }, () => '2026-10-19T01:00:00Z,RV-01,depth,1')
    expect(parseSensorLog(csv(lines), machines)).toMatchObject({ ok: false, error: expect.stringMatching(/행까지/) })
  })

  it('읽을 행이 없으면 거부한다', () => {
    expect(parseSensorLog(csv([]), machines).ok).toBe(false)
  })
})

describe('analyzeLog', () => {
  const minute = (m) => new Date(Date.parse('2026-10-19T01:00:00Z') + m * 60_000).toISOString()
  const series = (machineId, metric, values) => values.map((value, i) => ({ at: minute(i), machineId, metric, value }))

  it('기준을 넘은 구간을 시작·끝 시각, 횟수, 가장 나쁜 값으로 묶는다', () => {
    const rows = series('RV-01', 'motorCurrent', [8, 22, 23, 25, 24, 9, 8])
    const [segment] = analyzeLog(rows, machines, sites)
    expect(segment).toMatchObject({
      machineId: 'RV-01', rule: { id: 'motor-overcurrent' }, from: minute(3), to: minute(4), count: 2, worst: 25,
    })
  })

  it('MIN 기준은 가장 낮은 값을 가장 나쁜 값으로 본다', () => {
    const [segment] = analyzeLog(series('RV-03', 'sonarSignal', [80, 30, 25, 20, 80]), machines, sites)
    expect(segment).toMatchObject({ rule: { id: 'sonar-weak' }, worst: 20 })
  })

  it('떨어진 두 구간은 따로 센다', () => {
    const rows = series('RV-01', 'leak', [0, 1, 0, 1, 0])
    expect(analyzeLog(rows, machines, sites)).toHaveLength(2)
  })

  it('위반이 없으면 빈 목록', () => {
    expect(analyzeLog(series('RV-01', 'depth', [10, 11]), machines, sites)).toEqual([])
  })
})

describe('buildSampleLog', () => {
  it('현장 로봇의 1분 간격 로그를 만들고, 일부러 넣은 이상이 분석에서 나온다', () => {
    const text = buildSampleLog(machines, '2026-10-19T09:00:00.000Z')
    const parsed = parseSensorLog(text, machines)
    expect(parsed.ok).toBe(true)
    expect(parsed.skipped).toBe(0)
    expect(new Set(parsed.rows.map((r) => r.machineId))).toEqual(new Set(['RV-01', 'RV-03']))
    const rules = analyzeLog(parsed.rows, machines, sites).map((s) => s.rule.id)
    expect(rules).toEqual(expect.arrayContaining(['sonar-weak', 'battery-low']))
  })
})

describe('리뷰 반영: 날짜·숫자·중복 행', () => {
  it('ISO(Z·시차 포함)와 "YYYY-MM-DD HH:mm[:ss]"(한국 시간)만 받는다', () => {
    const result = parseSensorLog(
      csv([
        '2026-10-19T01:00:00Z,RV-01,depth,1',
        '2026-10-19T10:01:00+09:00,RV-01,depth,2',
        '2026-10-19 10:02,RV-01,depth,3',
        '2026-10-19 10:03:30,RV-01,depth,4',
        '2026-10-19,RV-01,depth,9',
        '45000,RV-01,depth,9',
        '1,RV-01,depth,9',
        '1999-01-01 00:00,RV-01,depth,9',
      ]),
      machines,
    )
    expect(result.rows.map((r) => r.value)).toEqual([1, 2, 3, 4])
    expect(result.rows[2].at).toBe('2026-10-19T01:02:00.000Z')
    expect(result.skipped).toBe(4)
  })

  it('숫자는 소수까지만 받는다 (0x10·1e3 거부), 내보낼 때 붙인 작은따옴표는 뗀다', () => {
    const result = parseSensorLog(csv(["2026-10-19T01:00:00Z,RV-01,depth,0x10", '2026-10-19T01:01:00Z,RV-01,depth,1e3', "2026-10-19T01:02:00Z,RV-01,waterTemp,'-5"]), machines)
    expect(result.rows).toEqual([{ at: '2026-10-19T01:02:00.000Z', machineId: 'RV-01', metric: 'waterTemp', value: -5 }])
  })

  it('같은 로봇·지표·시각의 행이 여러 번 있으면 마지막 값 하나만 쓰고 개수를 알린다 (거짓 위반 방지)', () => {
    const rows = ['2026-10-19T01:00:00Z,RV-01,motorCurrent,25', '2026-10-19T01:00:00Z,RV-01,motorCurrent,25', '2026-10-19T01:00:00Z,RV-01,motorCurrent,8']
    const result = parseSensorLog(csv(rows), machines)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].value).toBe(8)
    expect(result.duplicates).toBe(2)
    expect(analyzeLog(result.rows, machines, sites)).toEqual([])
  })

  it('오류 메시지 속 원본 값은 40자로 자른다', () => {
    const result = parseSensorLog(csv([`2026-10-19T01:00:00Z,RV-01,depth,${'x'.repeat(500)}`, '2026-10-19T01:00:00Z,RV-01,depth,1']), machines)
    expect(result.errors[0].length).toBeLessThan(80)
  })

  it('글이 너무 길면 읽기 전에 거부한다', () => {
    expect(parseSensorLog('a'.repeat(LOG_LIMITS.maxBytes + 1), machines)).toMatchObject({ ok: false, error: expect.stringMatching(/2MB/) })
  })

  it('본사 정비 중인 로봇 구간은 요청을 만들 수 없다고 표시한다', () => {
    const rows = ['2026-10-19T01:00:00Z', '2026-10-19T01:01:00Z'].map((t) => ({ at: t, machineId: 'RV-06', metric: 'leak', value: 1 }))
    const [segment] = analyzeLog(rows, [...machines, { machineId: 'RV-06', model: 'V4', siteId: null }].filter((r, i, a) => a.findIndex((x) => x.machineId === r.machineId) === i), sites)
    expect(segment).toMatchObject({ machineId: 'RV-06', deployed: false })
  })

  it('샘플 로그는 로봇이 많아도 행 수 한도를 넘지 않는다', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ machineId: `RV-${String(i + 10).padStart(2, '0')}`, model: 'V1', siteId: 'ST-01' }))
    const parsed = parseSensorLog(buildSampleLog(many, '2026-10-19T09:00:00.000Z'), many)
    expect(parsed.ok).toBe(true)
  })
})

describe('확인 리뷰 반영: 없는 날짜, 요청할 수 없는 로봇', () => {
  it('없는 날짜·시각(2월 31일, 25시 61분)은 다음 날로 넘기지 않고 건너뛴다, 윤년 2월 29일은 받는다', () => {
    const result = parseSensorLog(
      csv(['2026-02-31 10:00,RV-01,depth,1', '2026-10-19 25:61,RV-01,depth,2', '2026-02-30T01:00:00Z,RV-01,depth,3', '2026-10-19T24:00:00Z,RV-01,depth,4', '2028-02-29 10:00,RV-01,depth,5']),
      machines,
    )
    expect(result.rows.map((r) => r.value)).toEqual([5])
    expect(result.skipped).toBe(4)
  })

  it('사용 중지한 로봇·현장의 구간은 요청할 수 없다고 이유와 함께 표시한다', () => {
    const rows = series2('RV-01', 'leak', [1, 1])
    expect(analyzeLog(rows, [{ ...machines[0], active: false }], sites)[0]).toMatchObject({ deployed: false, blocked: '사용 중지한 로봇' })
    expect(analyzeLog(rows, machines, [{ siteId: 'ST-01', active: false }])[0]).toMatchObject({ deployed: false, blocked: '사용 중지한 현장' })
    expect(analyzeLog(rows, machines, sites)[0]).toMatchObject({ deployed: true, blocked: '' })
  })
})

function series2(machineId, metric, values) {
  return values.map((value, i) => ({ at: new Date(Date.parse('2026-10-19T01:00:00Z') + i * 60_000).toISOString(), machineId, metric, value }))
}
