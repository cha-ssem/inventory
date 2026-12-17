import { toDateKey } from '../domain/dates.js'
import { createPart } from '../domain/parts.js'
import { MACHINE_PARTS, SAMPLE_INSPECTORS, SAMPLE_MACHINES, SAMPLE_SITES } from './facilityCatalog.js'
import { partsForAlert } from './ruleParts.js'

const DAY_MS = 86_400_000
const MINUTE_MS = 60_000
const MASTER_AGE_DAYS = 30
const OPENING_AGE_DAYS = 20
const OPENING_MULTIPLIER = 3
const [KIM, LEE, PARK, CHOI] = SAMPLE_INSPECTORS

// 시연 이야기: 지난 2주의 완료된 점검(보고서용)과 지금 열려 있는 요청.
// steps: [구분, 며칠 전, 그날 지금보다 몇 분 전, 담당, 내용]. ID가 고정이라 여러 기기에서 불러와도 겹치지 않는다.
const SCENARIOS = [
  {
    no: 1, siteId: 'ST-01', machineId: 'EQ-01', source: 'MANUAL', priority: 'MID', title: '파쇄기 정기 점검 (칼날·파쇄축)',
    steps: [
      ['ASSIGN', 12, 300, KIM, { assignee: KIM }],
      ['START', 11, 400, KIM, {}],
      ['COMPLETE', 11, 200, KIM, { result: 'OK', findings: '칼날 마모 약 40%, 파쇄축 유격 정상. 고정 볼트 풀림 없음.', actions: '', usedParts: [] }],
    ],
  },
  {
    no: 2, siteId: 'ST-03', machineId: 'EQ-03', source: 'MANUAL', priority: 'MID', title: '선별기 스크린 막힘 점검',
    steps: [
      ['ASSIGN', 10, 300, LEE, { assignee: LEE }],
      ['START', 9, 400, LEE, {}],
      ['COMPLETE', 9, 150, LEE, { result: 'ISSUE', findings: '50mm 스크린 약 30% 막힘, 1매 타공부 찢어짐.', actions: '막힘 제거, 찢어진 스크린 1매 교체.', usedParts: [{ partNo: 'RC-EQ-002', qty: 1 }] }],
    ],
  },
  {
    no: 3, siteId: 'ST-01', machineId: 'EQ-01', source: 'SENSOR', priority: 'HIGH', ruleId: 'motor-overcurrent', title: '모터 과전류 (이물질 걸림 의심)', reading: { metric: 'motorCurrent', value: 172 },
    steps: [
      ['ASSIGN', 8, 380, PARK, { assignee: PARK }],
      ['START', 8, 300, PARK, {}],
      ['COMPLETE', 8, 120, PARK, { result: 'ISSUE', findings: '파쇄축에 철선·로프가 감겨 과부하 발생.', actions: '이물질 제거 후 칼날 1세트 교체, 그리스 주입. 시운전 정상.', usedParts: [{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-001', qty: 2 }] }],
    ],
  },
  {
    no: 4, siteId: 'ST-02', machineId: 'EQ-04', source: 'MANUAL', priority: 'MID', title: '건조기 히터·덕트 점검',
    steps: [
      ['ASSIGN', 6, 300, CHOI, { assignee: CHOI }],
      ['START', 5, 420, CHOI, {}],
      ['COMPLETE', 5, 180, CHOI, { result: 'OK', findings: '히터 출력 정상. 배기 덕트에 분진 약간 쌓임.', actions: '덕트 청소, 집진 필터 백 교체.', usedParts: [{ partNo: 'RC-SP-004', qty: 2 }] }],
    ],
  },
  {
    no: 5, siteId: 'ST-05', machineId: 'EQ-05', source: 'MANUAL', priority: 'LOW', title: '자력 선별기 벨트 상태 기록',
    steps: [
      ['ASSIGN', 4, 300, KIM, { assignee: KIM }],
      ['START', 3, 400, KIM, {}],
      ['COMPLETE', 3, 200, KIM, { result: 'ISSUE', findings: '컨베이어 벨트 가장자리 마모, 약 40cm 찢김.', actions: '다음 정기 정비 때 벨트 교체 계획 수립.', usedParts: [] }],
    ],
  },
  {
    no: 6, siteId: 'ST-01', machineId: 'EQ-02', source: 'LOG', priority: 'MID', ruleId: 'bearing-hot', title: '로그 분석: 베어링 온도 상승 추세', reading: { metric: 'bearingTemp', value: 88 },
    steps: [
      ['ASSIGN', 2, 200, LEE, { assignee: LEE }],
      ['START', 1, 420, LEE, {}],
      ['COMPLETE', 1, 300, LEE, { result: 'ISSUE', findings: '송풍기 쪽 베어링 윤활 부족, 이상 소음.', actions: '베어링 유닛 교체.', usedParts: [{ partNo: 'RC-EQ-003', qty: 1 }] }],
    ],
  },
  {
    no: 7, siteId: 'ST-03', machineId: 'EQ-03', source: 'MANUAL', priority: 'MID', title: '타격 해머 마모 점검',
    steps: [
      ['ASSIGN', 1, 250, PARK, { assignee: PARK }],
      ['START', 0, 300, PARK, {}],
      ['COMPLETE', 0, 120, PARK, { result: 'OK', findings: '해머 팁 마모 기준 이내. 회전체 균형 정상.', actions: '', usedParts: [] }],
    ],
  },
  { no: 8, siteId: 'ST-02', machineId: 'EQ-04', source: 'MANUAL', priority: 'MID', title: '건조기 배출 함수율 확인', steps: [] },
  {
    no: 9, siteId: 'ST-02', machineId: 'EQ-04', source: 'SENSOR', priority: 'HIGH', ruleId: 'dryer-hot', title: '건조기 과열', reading: { metric: 'dryerTemp', value: 172 },
    steps: [['ASSIGN', 0, 60, PARK, { assignee: PARK }]],
  },
  {
    no: 10, siteId: 'ST-05', machineId: 'EQ-05', source: 'MANUAL', priority: 'LOW', title: '컨베이어 체인 장력 점검',
    steps: [
      ['ASSIGN', 1, 200, CHOI, { assignee: CHOI }],
      ['START', 0, 90, CHOI, {}],
    ],
  },
  {
    no: 11, siteId: 'ST-06', machineId: 'EQ-01', source: 'MANUAL', priority: 'LOW', title: '처리현장 이동식 파쇄 시운전',
    steps: [['CANCEL', 2, 300, KIM, { reason: '지자체 반입 일정 변경으로 다시 잡음' }]],
  },
]

// 요청은 첫 단계보다 앞선 시각에 만든다 (열린 요청은 하루 전 또는 오늘 아침)
const REQUEST_LEAD = { days: 0, minutes: 90 }

const pad = (n) => String(n).padStart(3, '0')

const buildScenario = (scenario, timeAt) => {
  const requestId = `RC-R-${pad(scenario.no)}`
  const [, firstDay, firstMin] = scenario.steps[0] ?? [null, 1, 0]
  const requestAt = timeAt(firstDay + REQUEST_LEAD.days, firstMin + REQUEST_LEAD.minutes)
  const { siteId, machineId, source, priority, ruleId, title, reading } = scenario
  // 센서·로그 요청은 실제 감시 화면처럼 기준 ID와 그 설비 모델의 부품 출고 요청을 담는다
  const model = SAMPLE_MACHINES.find((m) => m.machineId === machineId)?.model
  const requestedParts = ruleId ? partsForAlert(ruleId, model) : []
  const request = {
    id: `${requestId}-0`, requestId, type: 'REQUEST', at: requestAt, actor: KIM,
    payload: {
      siteId, machineId, source, priority, title, detail: '',
      ...(ruleId ? { ruleId } : {}),
      ...(reading ? { reading } : {}),
      ...(requestedParts.length > 0 ? { requestedParts } : {}),
    },
  }
  const steps = scenario.steps.map(([type, day, min, actor, payload], i) => {
    const at = timeAt(day, min)
    const extra = type === 'ASSIGN' ? { dueDate: toDateKey(new Date(at)) } : {}
    return { id: `${requestId}-${i + 1}`, requestId, type, at, actor, payload: { ...payload, ...extra } }
  })
  return [request, ...steps]
}

const makeTimeAt = (now) => {
  const nowMs = new Date(now).getTime()
  return (days, minutes) => new Date(nowMs - days * DAY_MS - minutes * MINUTE_MS).toISOString()
}

export const generateInspectionSample = ({ now = new Date().toISOString() } = {}) => {
  const timeAt = makeTimeAt(now)
  const masterAt = timeAt(MASTER_AGE_DAYS, 0)
  const sites = SAMPLE_SITES.map((s) => ({ ...s, active: true, createdAt: masterAt, updatedAt: masterAt }))
  const machines = SAMPLE_MACHINES.map((r) => ({ ...r, active: true, createdAt: masterAt, updatedAt: masterAt }))
  const events = SCENARIOS.flatMap((s) => buildScenario(s, timeAt)).sort((a, b) => a.at.localeCompare(b.at))
  return { sites, machines, events }
}

// 다른 시설 지원으로 내보낸 예비품. 건조기 히터를 모두 보내 두어서 열린 「건조기 과열」 요청이
// 현장점검 대시보드의 「부품 때문에 막힌 요청」에 보이게 한다 (시연용)
const TRANSFERS = [{ partNo: 'RC-EQ-009', partner: '새솔시 생활폐기물 선별장', daysAgo: 3 }]

const transfers = (parts, timeAt) =>
  TRANSFERS.map((t, i) => {
    const part = parts.find((p) => p.partNo === t.partNo)
    return {
      id: `RC-MOVE-${pad(i + 1)}`, type: 'OUT', partNo: t.partNo, qty: part.safetyStock * OPENING_MULTIPLIER,
      partner: t.partner, worker: KIM, memo: '다른 시설 지원 (예비품 전량)', refId: null, createdAt: timeAt(t.daysAgo, 0),
    }
  })

// 입출고 데이터에 더할 설비 부품: 첫 입고 + 다른 시설 지원 + 샘플 점검에서 쓴 부품의 출고 기록
export const generateMachineStock = ({ now = new Date().toISOString() } = {}) => {
  const timeAt = makeTimeAt(now)
  const openingAt = timeAt(OPENING_AGE_DAYS, 0)
  const parts = MACHINE_PARTS.map((p) => createPart(p, openingAt))
  const openings = parts.map((p, i) => ({
    id: `RC-OPEN-${pad(i + 1)}`, type: 'IN', partNo: p.partNo, qty: p.safetyStock * OPENING_MULTIPLIER,
    partner: '본사 자재', worker: KIM, memo: '설비 부품 초기 재고', refId: null, createdAt: openingAt,
  }))
  const used = generateInspectionSample({ now }).events.filter((e) => e.type === 'COMPLETE')
  const outs = used.flatMap((e) =>
    e.payload.usedParts.map((u, i) => ({
      id: `${e.requestId}-OUT-${i + 1}`, type: 'OUT', partNo: u.partNo, qty: u.qty,
      partner: '현장점검', worker: e.actor, memo: `점검 ${e.requestId}`, refId: null, createdAt: e.at,
    })),
  )
  return { parts, transactions: [...openings, ...transfers(parts, timeAt), ...outs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }
}
