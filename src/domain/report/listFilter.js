import { toDateKey } from '../dates.js'
import { reportKindOf } from './report.js'

// 보고서 목록의 항목별 필터. 빈 값('')은 그 항목을 거르지 않는다.
// kind·status: 코드 그대로, title: 제목에 든 글자, site: 현장 이름, version: 'latest'면 최신 판만,
// from·to: 고친 일시의 현지(한국) 날짜 'YYYY-MM-DD' (양 끝 포함)
export const EMPTY_REPORT_FILTERS = Object.freeze({ kind: '', title: '', site: '', status: '', version: '', from: '', to: '' })

const supersededIds = (reports) => new Set(reports.map((r) => r.supersedes).filter(Boolean))

const matcher = (filters, superseded) => {
  const title = filters.title.trim().toLowerCase()
  return (r) => {
    const day = toDateKey(r.updatedAt)
    return (
      (!filters.kind || reportKindOf(r) === filters.kind) &&
      (!title || r.title.toLowerCase().includes(title)) &&
      (!filters.site || r.siteNames.includes(filters.site)) &&
      (!filters.status || r.status === filters.status) &&
      (filters.version !== 'latest' || !superseded.has(r.reportId)) &&
      (!filters.from || day >= filters.from) &&
      (!filters.to || day <= filters.to)
    )
  }
}

export const filterReports = (reports, filters = EMPTY_REPORT_FILTERS) => {
  const normalized = { ...EMPTY_REPORT_FILTERS, ...filters }
  return reports.filter(matcher(normalized, supersededIds(reports)))
}

export const reportSiteNames = (reports) => [...new Set(reports.flatMap((r) => r.siteNames))].sort((a, b) => a.localeCompare(b, 'ko'))

export const hasReportFilters = (filters) => Object.entries(EMPTY_REPORT_FILTERS).some(([key, empty]) => (filters[key] ?? empty) !== empty)
