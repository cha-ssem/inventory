import { INSPECTION_LIMITS, STOP_REASONS } from './constants.js'

// 점검 완료 때 적는 설비 정지: 사유 + 정지 시간(시간, 소수 한 자리).
// stopReason이 없던 예전 완료 기록도 그대로 읽어야 하므로, 입력에 그 항목이 없으면(undefined) 정지 정보 없이 둔다.
// 완료 화면은 항상 stopReason을 보내므로, 화면에서는 고르지 않으면('') 막힌다.

const HOURS = /^\d+(\.\d)?$/
const HOUR_MS = 3_600_000

const has = (key) => Object.hasOwn(STOP_REASONS, key)

export const validateStop = (input) => {
  if (input.stopReason === undefined) return { value: {} }
  const reason = String(input.stopReason ?? '').trim()
  if (!has(reason)) return { error: '설비 정지 여부(사유)를 고르세요.' }
  if (reason === 'NONE') return { value: { stopReason: 'NONE', stopHours: 0 } }
  const text = String(input.stopHours ?? '').trim()
  if (!HOURS.test(text)) return { error: '정지 시간은 숫자로, 소수는 한 자리까지 입력하세요. (예: 3.5)' }
  const hours = Number(text)
  if (hours <= 0 || hours > INSPECTION_LIMITS.maxStopHours) {
    return { error: `정지 시간은 0.1~${INSPECTION_LIMITS.maxStopHours}시간 사이로 입력하세요.` }
  }
  return { value: { stopReason: reason, stopHours: hours } }
}

// 완료 기록의 정지 정보. 사유를 적은 기록만 돌려주고, 예전 기록·형식이 틀린 기록은 null
export const recordedStop = (completion) => {
  const reason = completion?.stopReason
  if (!has(reason)) return null
  const hours = reason === 'NONE' ? 0 : completion.stopHours
  if (typeof hours !== 'number' || !(hours >= 0) || hours > INSPECTION_LIMITS.maxStopHours) return null
  return { reason, hours }
}

// 완료 화면의 정지 시간 기본값: 점검 시작부터 지금까지.
// 정지 시간은 「가동 시간」 기준이라, 하루를 넘긴 점검은 달력 시간과 달라지므로 채우지 않고 직접 적게 한다.
const SUGGEST_MAX_HOURS = 24
export const suggestStopHours = (startedAt, now) => {
  const ms = Date.parse(now) - Date.parse(startedAt ?? '')
  if (!(ms > 0) || ms > SUGGEST_MAX_HOURS * HOUR_MS) return ''
  return String(Math.max(0.1, Math.round((ms / HOUR_MS) * 10) / 10))
}
