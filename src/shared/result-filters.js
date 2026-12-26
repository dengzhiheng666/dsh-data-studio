export function quoteResultIdentifier(source, name) {
  const kind = source?.kind || 'sqlite'
  const raw = String(name ?? '')
  if (kind === 'sqlserver') return `[${raw.replaceAll(']', ']]')}]`
  if (kind === 'mysql') return `\`${raw.replaceAll('`', '``')}\``
  return `"${raw.replaceAll('"', '""')}"`
}

export function resultSqlLiteral(value, type) {
  if (value == null) return 'NULL'
  const text = String(value)
  const numeric = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(text) || typeof value === 'number'
  if (numeric && text.trim() !== '' && Number.isFinite(Number(text)) && (typeof value === 'number' || /num|int|real|dec|double|float|money|percent|number/i.test(String(type || '')))) return text.trim()
  return `'${text.replaceAll("'", "''")}'`
}

export function resultLikeLiteral(value) {
  return `'%${String(value ?? '').replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_').toLowerCase().replaceAll("'", "''")}%'`
}

export function resultSqlFilterClause(source, fieldName, type, filter) {
  const name = quoteResultIdentifier(source, filter?.field || fieldName)
  switch (filter?.op) {
    case 'isNull': return `${name} IS NULL`
    case 'notNull': return `${name} IS NOT NULL`
    case 'contains': return `LOWER(CAST(${name} AS TEXT)) LIKE ${resultLikeLiteral(filter.value)} ESCAPE '\\'`
    case 'notContains': return `LOWER(CAST(${name} AS TEXT)) NOT LIKE ${resultLikeLiteral(filter.value)} ESCAPE '\\'`
    case 'startsWith': return `LOWER(CAST(${name} AS TEXT)) LIKE ${resultLikeLiteral(filter.value).replace(/^'%/, "'").replace(/%'$/, "%'")} ESCAPE '\\'`
    case 'endsWith': return `LOWER(CAST(${name} AS TEXT)) LIKE ${resultLikeLiteral(filter.value).replace(/^'%/, "'%").replace(/%'$/, "'")} ESCAPE '\\'`
    case 'eq': return `${name} = ${resultSqlLiteral(filter.value, type)}`
    case 'neq': return `${name} <> ${resultSqlLiteral(filter.value, type)}`
    case 'gt': return `${name} > ${resultSqlLiteral(filter.value, type)}`
    case 'gte': return `${name} >= ${resultSqlLiteral(filter.value, type)}`
    case 'lt': return `${name} < ${resultSqlLiteral(filter.value, type)}`
    case 'lte': return `${name} <= ${resultSqlLiteral(filter.value, type)}`
    case 'between': return `${name} BETWEEN ${resultSqlLiteral(filter.value, type)} AND ${resultSqlLiteral(filter.value2, type)}`
    case 'in': {
      const values = Array.isArray(filter.values) ? filter.values : []
      const nonNull = values.filter((value) => value != null)
      const hasNull = values.some((value) => value == null)
      const parts = []
      if (nonNull.length) parts.push(`${name} IN (${nonNull.map((value) => resultSqlLiteral(value, type)).join(', ')})`)
      if (hasNull) parts.push(`${name} IS NULL`)
      return parts.length ? `(${parts.join(' OR ')})` : '1=0'
    }
    case 'notIn': {
      const values = Array.isArray(filter.values) ? filter.values : []
      const nonNull = values.filter((value) => value != null)
      const hasNull = values.some((value) => value == null)
      const parts = []
      if (nonNull.length) parts.push(`${name} NOT IN (${nonNull.map((value) => resultSqlLiteral(value, type)).join(', ')})`)
      if (hasNull) parts.push(`${name} IS NOT NULL`)
      return parts.length ? `(${parts.join(' AND ')})` : '1=1'
    }
    default: return '1=1'
  }
}

function text(value) { return String(value ?? '').toLowerCase() }

export function compareResultValues(a, b, kind = '') {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (kind === 'num') {
    const an = Number(a); const bn = Number(b)
    if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

function sameCell(a, b) {
  if (a == null || b == null) return a == null && b == null
  if (typeof a === 'number' && typeof b === 'number') return a === b
  return String(a) === String(b)
}

function orderValues(a, b) {
  const an = Number(a); const bn = Number(b)
  if (a != null && b != null && a !== '' && b !== '' && Number.isFinite(an) && Number.isFinite(bn)) return an - bn
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' })
}

export function resultMatchesFilter(value, filter, kind = '') {
  if (!filter || !filter.op) return true
  const needle = text(filter.value)
  switch (filter.op) {
    case 'isNull': return value == null
    case 'notNull': return value != null
    case 'contains': return value != null && text(value).includes(needle)
    case 'notContains': return value != null && !text(value).includes(needle)
    case 'startsWith': return value != null && text(value).startsWith(needle)
    case 'endsWith': return value != null && text(value).endsWith(needle)
    case 'eq': return value != null && (kind === 'num' ? Number(value) === Number(filter.value) : text(value) === needle)
    case 'neq': return value != null && (kind === 'num' ? Number(value) !== Number(filter.value) : text(value) !== needle)
    case 'gt': return value != null && orderValues(value, filter.value) > 0
    case 'gte': return value != null && orderValues(value, filter.value) >= 0
    case 'lt': return value != null && orderValues(value, filter.value) < 0
    case 'lte': return value != null && orderValues(value, filter.value) <= 0
    case 'between': return value != null && orderValues(value, filter.value) >= 0 && orderValues(value, filter.value2) <= 0
    case 'in': return (Array.isArray(filter.values) ? filter.values : []).some((item) => sameCell(item, value))
    case 'notIn': return value != null && !(Array.isArray(filter.values) ? filter.values : []).some((item) => sameCell(item, value))
    default: return true
  }
}

export default { quoteResultIdentifier, resultSqlLiteral, resultLikeLiteral, resultSqlFilterClause, resultMatchesFilter, compareResultValues }
