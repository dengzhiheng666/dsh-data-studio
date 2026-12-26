/** Pure SQL builders for the Data explorer's SSMS-style context menu. */

export function buildSelectTopSql({ kind = 'sqlite', ref, select = '*', distinct = false, where = '', orderBy = '', limit = 1000 } = {}) {
  const safeLimit = Math.max(1, Math.floor(Number(limit) || 1000))
  const projection = `SELECT ${distinct ? 'DISTINCT ' : ''}`
  const filters = `${where ? `\nWHERE ${where}` : ''}${orderBy ? `\nORDER BY ${orderBy}` : ''}`
  if (kind === 'sqlserver') return `${projection}TOP (${safeLimit}) ${select}\nFROM ${ref}${filters};`
  if (kind === 'oracle') return `${projection}${select}\nFROM ${ref}${filters}\nFETCH FIRST ${safeLimit} ROWS ONLY;`
  return `${projection}${select}\nFROM ${ref}${filters}\nLIMIT ${safeLimit};`
}

export function qualifiedTableName(table) {
  return `${table?.schema && table.schema !== 'main' ? `${table.schema}.` : ''}${table?.name || ''}`
}

export function sourceConnectionLabel(source) {
  if (source?.path) return String(source.path)
  if (source?.host) return `${source.host}${source.port ? `:${source.port}` : ''}${source.database ? `/${source.database}` : ''}`
  return String(source?.name || source?.kind || '')
}
