const pad = (n) => String(n).padStart(2, '0')

const toDate = (value) => {
  if (value === undefined || value === null || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const keyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const toDateKey = (value) => {
  const date = toDate(value)
  return date ? keyOf(date) : ''
}

export const formatDateTime = (value) => {
  const date = toDate(value)
  return date ? `${keyOf(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}` : ''
}

export const isSameLocalDay = (a, b) => {
  const key = toDateKey(a)
  return key !== '' && key === toDateKey(b)
}

export const isSameLocalMonth = (a, b) => {
  const key = toDateKey(a).slice(0, 7)
  return key !== '' && key === toDateKey(b).slice(0, 7)
}

export const addDays = (dateKey, days) => {
  const [y, m, d] = dateKey.split('-').map(Number)
  return keyOf(new Date(y, m - 1, d + days))
}

// 일시 입력칸(<input type="datetime-local">)은 현지 시각 'YYYY-MM-DDTHH:mm'을 쓴다
export const toLocalInput = (value) => {
  const date = toDate(value)
  return date ? `${keyOf(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}` : ''
}

export const fromLocalInput = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value ?? '')) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}
