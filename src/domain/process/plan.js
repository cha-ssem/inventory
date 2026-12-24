import { toDateKey } from '../dates.js'
import { KG_PER_TON } from '../ledger/constants.js'
import { summarize } from '../ledger/summary.js'
import { TARGET_LIMITS, WATCH_RATIO } from './constants.js'

// 계획 대비 실적: 시설마다 월 처리 목표(반입 톤)와 이번 달 반입 실적을 견준다. 날짜는 현지(한국) 날짜 기준.

const daysInMonth = (dateKey) => {
  const [y, m] = dateKey.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

const monthStart = (dateKey) => `${dateKey.slice(0, 8)}01`

const ratio = (part, whole) => (whole > 0 ? part / whole : null)

// 어제까지 지나야 할 몫에 견주어 판정한다 (오늘은 아직 계근 중이라 1일 아침에 「늦음」이 뜨지 않게)
const paceOf = (actualKg, targetKg, expectedKg) => {
  if (!targetKg) return 'NONE'
  if (actualKg >= targetKg) return 'DONE'
  if (actualKg >= expectedKg) return 'ON'
  return actualKg >= expectedKg * WATCH_RATIO ? 'WATCH' : 'BEHIND'
}

const rowOf = ({ siteId, name, targetKg, monthKg, todayKg }, calendar) => {
  const { day, days } = calendar
  const elapsed = day - 1 // 다 지난 날 수
  const expectedKg = targetKg ? Math.round((targetKg * elapsed) / days) : 0
  const remainingDays = days - day + 1 // 오늘 포함
  return {
    siteId,
    name,
    targetKg,
    actualKg: monthKg,
    todayKg,
    dailyTargetKg: targetKg ? Math.round(targetKg / days) : 0,
    rate: ratio(monthKg, targetKg),
    expectedRate: elapsed / days,
    expectedKg,
    // 월말 예상: 어제까지 하루 평균 × 그달 날 수 (1일에는 아직 알 수 없음)
    forecastKg: elapsed > 0 ? Math.round(((monthKg - todayKg) / elapsed) * days) : null,
    neededPerDayKg: targetKg ? Math.ceil(Math.max(0, targetKg - monthKg) / remainingDays) : 0,
    remainingDays,
    pace: paceOf(monthKg, targetKg, expectedKg),
  }
}

const figuresOf = (entries, siteId, today) => ({
  monthKg: summarize(entries, { from: monthStart(today), to: today, siteId }).inKg,
  todayKg: summarize(entries, { from: today, to: today, siteId }).inKg,
})

// targets: { [siteId]: { monthlyTons } }. 목표가 없는 시설도 실적은 보여 준다. 합계는 목표가 있는 시설만 더한다.
export const planProgress = ({ sites, targets, entries, now }) => {
  const today = toDateKey(now)
  const calendar = { day: Number(today.slice(8, 10)), days: daysInMonth(today), month: today.slice(0, 7) }
  const rows = sites
    .filter((s) => s.active !== false)
    .map((s) =>
      rowOf(
        { siteId: s.siteId, name: s.name, targetKg: Math.round((targets[s.siteId]?.monthlyTons ?? 0) * KG_PER_TON), ...figuresOf(entries, s.siteId, today) },
        calendar,
      ),
    )
  const targeted = rows.filter((r) => r.targetKg > 0)
  const total =
    targeted.length === 0
      ? null
      : rowOf(
          {
            siteId: '',
            name: '목표가 있는 시설 합계',
            targetKg: targeted.reduce((t, r) => t + r.targetKg, 0),
            monthKg: targeted.reduce((t, r) => t + r.actualKg, 0),
            todayKg: targeted.reduce((t, r) => t + r.todayKg, 0),
          },
          calendar,
        )
  return { rows, total, ...calendar }
}

const roundUpTons = (tons) => (tons < 100 ? Math.ceil(tons) : Math.ceil(tons / 10) * 10)

const lastMonthRange = (today) => {
  const [y, m] = today.split('-').map(Number)
  const first = toDateKey(new Date(y, m - 2, 1))
  return { from: first, to: `${first.slice(0, 8)}${String(daysInMonth(first)).padStart(2, '0')}` }
}

// 지난달(현지 날짜) 그 시설의 반입량 (kg)
export const lastMonthInboundKg = (entries, siteId, now) => summarize(entries, { ...lastMonthRange(toDateKey(now)), siteId }).inKg

// 지난달 반입 실적에 여유를 더한 목표 예시 (100톤 미만은 1톤, 그 이상은 10톤 단위로 올림). 지난달 실적이 없는 시설은 빼고 돌려준다.
export const suggestTargets = ({ sites, entries, now, uplift = 1.05 }) =>
  sites
    .filter((s) => s.active !== false)
    .map((s) => ({ siteId: s.siteId, kg: lastMonthInboundKg(entries, s.siteId, now) }))
    .filter((s) => s.kg > 0)
    .map((s) => ({ siteId: s.siteId, monthlyTons: roundUpTons((s.kg * uplift) / KG_PER_TON) }))

const TONS_PATTERN = /^(\d{1,3}(,\d{3})+|\d+)(\.\d)?$/

// 입력값 확인: 빈칸은 「목표 지움」(null), 숫자는 소수 한 자리까지
export const parseTargetTons = (value) => {
  const typed = String(value ?? '').trim()
  if (typed === '') return { ok: true, value: null }
  // 쉼표는 천 단위 자리에만 (1,200 은 되고 1,2,0 은 안 됨)
  if (!TONS_PATTERN.test(typed)) return { ok: false, error: '목표는 숫자로, 소수는 한 자리까지 입력하세요.' }
  const tons = Number(typed.replaceAll(',', ''))
  if (tons < TARGET_LIMITS.minTons || tons > TARGET_LIMITS.maxTons) {
    return { ok: false, error: `목표는 ${TARGET_LIMITS.minTons}톤 이상 ${TARGET_LIMITS.maxTons.toLocaleString('ko-KR')}톤 이하로 입력하세요.` }
  }
  return { ok: true, value: tons }
}
