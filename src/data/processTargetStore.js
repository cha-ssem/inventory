import { SITE_ID_PATTERN } from '../domain/inspection/constants.js'
import { TARGET_LIMITS } from '../domain/process/constants.js'
import { parseTargetTons } from '../domain/process/plan.js'

// 시설별 월 처리 목표. 시트에 올리지 않고 이 기기(브라우저)에만 저장한다.
export const PROCESS_TARGET_STORAGE_KEY = 'samkwang-inventory:process-targets:v1'

export const EMPTY_TARGETS = Object.freeze({ targets: {} })

const SAVE_WARNING = '브라우저에 저장하지 못했습니다. 화면을 닫으면 방금 내용이 사라질 수 있습니다.'

const isTarget = (t) =>
  Boolean(t) && typeof t.monthlyTons === 'number' && t.monthlyTons >= TARGET_LIMITS.minTons && t.monthlyTons <= TARGET_LIMITS.maxTons

export const isValidTargetState = (data) => Boolean(data) && typeof data.targets === 'object' && data.targets !== null && !Array.isArray(data.targets)

// 틀린 목표 하나 때문에 전체를 버리지 않도록 맞는 것만 남긴다
export const normalizeTargetState = (data) => {
  if (!isValidTargetState(data)) return data
  return { targets: Object.fromEntries(Object.entries(data.targets).filter(([siteId, t]) => SITE_ID_PATTERN.test(siteId) && isTarget(t))) }
}

export const createProcessTargetStore = ({ storage, now = () => new Date().toISOString() }) => {
  let state = storage.load() ?? EMPTY_TARGETS
  const listeners = new Set()

  const notify = () => listeners.forEach((listener) => listener(state))
  const commit = (next) => {
    state = next
    const saved = storage.save(state)
    notify()
    return saved ? { ok: true } : { ok: true, warning: SAVE_WARNING }
  }

  // input: { [siteId]: '120' | '' } — 칸 하나라도 틀리면 아무것도 바꾸지 않는다
  const saveTargets = (input, siteIds) => {
    const parsed = Object.entries(input).filter(([siteId]) => siteIds.includes(siteId)).map(([siteId, v]) => [siteId, parseTargetTons(v)])
    const errors = Object.fromEntries(parsed.filter(([, r]) => !r.ok).map(([siteId, r]) => [siteId, r.error]))
    if (Object.keys(errors).length > 0) return { ok: false, error: '목표를 확인하세요.', errors }
    const at = now()
    const changed = Object.fromEntries(parsed.map(([siteId, r]) => [siteId, r.value === null ? null : { monthlyTons: r.value, updatedAt: at }]))
    const targets = Object.fromEntries(
      Object.entries({ ...state.targets, ...changed }).filter(([, t]) => t !== null),
    )
    return commit({ targets })
  }

  const subscribe = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  const reload = () => {
    state = storage.load() ?? EMPTY_TARGETS
    notify()
  }

  const resetAll = () => {
    storage.clear()
    return commit(EMPTY_TARGETS)
  }

  return { getState: () => state, targets: () => state.targets, saveTargets, subscribe, reload, resetAll }
}
