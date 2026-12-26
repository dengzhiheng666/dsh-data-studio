import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, ErrorNote, Icon, IconButton, Modal, Pill, Select, Spinner, TextInput, downloadText } from '../ui.jsx'
import { useSideDock, DockToggle } from '../SideDock.jsx'
import { isSourceWritable } from '../../shared/access.js'
import { useStudio, uid, nowIso } from '../studio-context.js'
import { csvCell, EM_DASH } from '../../shared/format.js'
import { inferFieldKind } from '../../shared/analytics.js'
import { buildSelectTopSql, qualifiedTableName, sourceConnectionLabel } from '../../shared/explorer.js'
import SourceDialog from './SourceDialog.jsx'
import RelationshipGraph from '../RelationshipGraph.jsx'
import ColumnFilterMenu, { filterSummary } from '../ColumnFilterMenu.jsx'
import ContextMenu from '../ContextMenu.jsx'
import ActionMenuButton from '../ActionMenuButton.jsx'

const PAGE_SIZE = 100

function quoteId(source, name) {
  const kind = source?.kind || 'sqlite'
  const raw = String(name)
  if (kind === 'sqlserver') return `[${raw.replaceAll(']', ']]')}]`
  if (kind === 'mysql') return `\`${raw.replaceAll('`', '``')}\``
  return `"${raw.replaceAll('"', '""')}"`
}

function tableKey(t) { return `${t?.schema || ''}.${t?.name || ''}` }

function tableRef(source, table) {
  const kind = source?.kind || 'sqlite'
  const local = ['sqlite', 'file', 'parquet', 'access'].includes(kind)
  const parts = []
  if (!local && table.schema) parts.push(quoteId(source, table.schema))
  parts.push(quoteId(source, table.name))
  return parts.join('.')
}

function sqlLiteral(value, type) {
  if (value == null) return 'NULL'
  const text = String(value)
  if (inferFieldKind('', type) === 'num' && text.trim() !== '' && Number.isFinite(Number(text))) return text.trim()
  return `'${text.replaceAll("'", "''")}'`
}

function likeLiteral(value) {
  return `'%${String(value ?? '').replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_').toLowerCase().replaceAll("'", "''")}%'`
}

function selectTopSql(source, table, { select = '*', distinct = false, where = '', orderBy = '', limit = 1000 } = {}) {
  return buildSelectTopSql({ kind: source?.kind || 'sqlite', ref: tableRef(source, table), select, distinct, where, orderBy, limit })
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
  } catch { /* fall through to the DOM fallback */ }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch { return false }
}

function filterClause(source, col, type, filter) {
  const name = quoteId(source, filter.field || col)
  switch (filter.op) {
    case 'isNull': return `${name} IS NULL`
    case 'notNull': return `${name} IS NOT NULL`
    case 'contains': return `LOWER(CAST(${name} AS TEXT)) LIKE ${likeLiteral(filter.value)} ESCAPE '\\'`
    case 'notContains': return `LOWER(CAST(${name} AS TEXT)) NOT LIKE ${likeLiteral(filter.value)} ESCAPE '\\'`
    case 'startsWith': return `LOWER(CAST(${name} AS TEXT)) LIKE ${likeLiteral(filter.value).replace(/^'%/, "'").replace(/%'$/, "%'")} ESCAPE '\\'`
    case 'endsWith': return `LOWER(CAST(${name} AS TEXT)) LIKE ${likeLiteral(filter.value).replace(/^'%/, "'%").replace(/%'$/, "'")} ESCAPE '\\'`
    case 'eq': return `${name} = ${sqlLiteral(filter.value, type)}`
    case 'neq': return `${name} <> ${sqlLiteral(filter.value, type)}`
    case 'gt': return `${name} > ${sqlLiteral(filter.value, type)}`
    case 'gte': return `${name} >= ${sqlLiteral(filter.value, type)}`
    case 'lt': return `${name} < ${sqlLiteral(filter.value, type)}`
    case 'lte': return `${name} <= ${sqlLiteral(filter.value, type)}`
    case 'between': return `${name} BETWEEN ${sqlLiteral(filter.value, type)} AND ${sqlLiteral(filter.value2, type)}`
    case 'in': {
      const values = Array.isArray(filter.values) ? filter.values : []
      const nonNull = values.filter((value) => value !== null && value !== undefined)
      const hasNull = values.some((value) => value === null || value === undefined)
      const parts = []
      if (nonNull.length) parts.push(`${name} IN (${nonNull.map((value) => sqlLiteral(value, type)).join(', ')})`)
      if (hasNull) parts.push(`${name} IS NULL`)
      return parts.length ? `(${parts.join(' OR ')})` : '1=0'
    }
    case 'notIn': {
      const values = Array.isArray(filter.values) ? filter.values : []
      const nonNull = values.filter((value) => value !== null && value !== undefined)
      const hasNull = values.some((value) => value === null || value === undefined)
      const parts = []
      if (nonNull.length) parts.push(`${name} NOT IN (${nonNull.map((value) => sqlLiteral(value, type)).join(', ')})`)
      if (hasNull) parts.push(`${name} IS NOT NULL`)
      return parts.length ? `(${parts.join(' AND ')})` : '1=1'
    }
    default: return '1=1'
  }
}

const OPS = [
  ['contains', 'contains'], ['notContains', 'does not contain'], ['eq', '='], ['neq', '≠'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'],
  ['between', 'between'], ['startsWith', 'starts with'], ['endsWith', 'ends with'], ['isNull', 'is empty'], ['notNull', 'is not empty'],
]

export default function DataView() {
  const studio = useStudio()
  const [dockCollapsed, toggleDock] = useSideDock('data')
  const { doc, update, invoke, flushSave, tr, t, pushToast, demo, askAI, isZh, dataSubtab, setDataSubtab } = studio
  const sources = doc.sources || []
  const activeSourceId = doc.settings?.activeSourceId
  const activeSource = sources.find((s) => s.id === activeSourceId) || sources[0] || null
  const [showSource, setShowSource] = useState(false)
  const [editSource, setEditSource] = useState(null)
  const [localSubtab, setLocalSubtab] = useState('browse')
  // The tour prepares Data → Browse and Data → Relationships from outside this
  // view. Outside that flow the page keeps the same subtab across tab switches.
  const subtab = dataSubtab ?? localSubtab
  const setSubtab = setDataSubtab || setLocalSubtab
  const [tableKeyState, setTableKeyState] = useState('')
  const [tableTab, setTableTab] = useState('data')
  const [filters, setFilters] = useState([])
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterMenu, setFilterMenu] = useState(null)
  const [contextMenu, setContextMenu] = useState(null)
  const [match, setMatch] = useState('all')
  const [quick, setQuick] = useState('')
  const quickRef = useRef('')
  const [page, setPage] = useState(0)
  const [sortCol, setSortCol] = useState('')
  const [sortDir, setSortDir] = useState(0)
  const [rows, setRows] = useState([])
  const [resultColumns, setResultColumns] = useState([])
  const [resultColumnTypes, setResultColumnTypes] = useState([])
  const [total, setTotal] = useState(null)
  const [loading, setLoading] = useState(false)
  const [snapshotSaving, setSnapshotSaving] = useState(false)
  const [snapshotDialog, setSnapshotDialog] = useState(null)
  const [browseError, setBrowseError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [catalog, setCatalog] = useState(null)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const requestRef = useRef(0)
  const pendingTableOpenRef = useRef(null)

  const tableList = activeSource?.tables || []
  const activeTable = tableList.find((tb) => tableKey(tb) === tableKeyState) || tableList[0] || null
  const activeTableKey = activeTable ? tableKey(activeTable) : ''

  useEffect(() => {
    setTableKeyState(''); setFilters([]); setFilterMenu(null); setPage(0); setSortCol(''); setSortDir(0); setRows([]); setTotal(null); setBrowseError(''); setQuick(''); quickRef.current = ''
  }, [activeSource?.id])

  useEffect(() => {
    setFilters([]); setFilterMenu(null); setPage(0)
  }, [activeTableKey])

  useEffect(() => {
    if (activeTable && tableKeyState !== activeTableKey) setTableKeyState(activeTableKey)
  }, [activeTableKey, activeTable])

  // Runs after the generic active-table correction above so a table opened
  // from the relationship graph wins over the new source's first table.
  useEffect(() => {
    const pending = pendingTableOpenRef.current
    if (pending && activeSource?.id === pending.sourceId) {
      pendingTableOpenRef.current = null
      setTableKeyState(pending.key); setSubtab('browse'); setTableTab(pending.tab || 'data')
    }
  }, [activeSource?.id])

  // Saved demo/legacy sources may carry only path metadata. Populate their
  // table list lazily the first time the user opens the data explorer.
  useEffect(() => {
    if (activeSource && !activeSource.tables?.length && !refreshing) refreshSchema()
  }, [activeSource?.id, activeSource?.tables?.length])

  useEffect(() => {
    if (!activeTable) { setResultColumns([]); setResultColumnTypes([]); setRows([]); setTotal(null); return }
    let disposed = false
    const timer = setTimeout(async () => {
      const token = ++requestRef.current
      setLoading(true); setBrowseError('')
      try {
        await flushSave()
        const cols = activeTable.columns || []
        const filterConditions = []
        for (const f of filters) {
          if (!f.field) continue
          if (f.op === 'in' || f.op === 'notIn') {
            const col = cols.find((c) => c.name === f.field)
            filterConditions.push(filterClause(activeSource, f.field, col?.type, f))
            continue
          }
          if (!['isNull', 'notNull'].includes(f.op) && String(f.value ?? '') === '') continue
          const col = cols.find((c) => c.name === f.field)
          filterConditions.push(filterClause(activeSource, f.field, col?.type, f))
        }
        const searchConditions = []
        const qNeedle = quickRef.current.trim().toLowerCase()
        if (qNeedle) {
          const searchable = cols.filter((c) => inferFieldKind(c.name, c.type) !== 'num').slice(0, 8)
          const useCols = searchable.length ? searchable : cols.slice(0, 4)
          if (useCols.length) {
            const like = `'%${qNeedle.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_').replaceAll("'", "''")}%'`
            searchConditions.push('(' + useCols.map((c) => `LOWER(CAST(${quoteId(activeSource, c.name)} AS TEXT)) LIKE ${like} ESCAPE '\\'`).join(' OR ') + ')')
          }
        }
        let where = filterConditions.length ? ' WHERE ' + filterConditions.join(' AND ') : ''
        if (searchConditions.length) where += (where ? ' AND ' : ' WHERE ') + searchConditions.join(' AND ')
        const ref = tableRef(activeSource, activeTable)
        const countSql = `SELECT COUNT(*) AS total FROM ${ref}${where}`
        const order = sortDir !== 0 && sortCol ? `ORDER BY ${quoteId(activeSource, sortCol)} ${sortDir > 0 ? 'ASC' : 'DESC'}` : ''
        const kind = activeSource.kind
        const offset = page * PAGE_SIZE
        let dataSql = `SELECT * FROM ${ref}${where}`
        if (kind === 'sqlserver') dataSql += `${order ? ' ' + order : ' ORDER BY (SELECT NULL)'} OFFSET ${offset} ROWS FETCH NEXT ${PAGE_SIZE} ROWS ONLY`
        else if (kind === 'oracle') dataSql += `${order ? ' ' + order : ''} OFFSET ${offset} ROWS FETCH NEXT ${PAGE_SIZE} ROWS ONLY`
        else dataSql += `${order ? ' ' + order : ''} LIMIT ${PAGE_SIZE} OFFSET ${offset}`
        const [countRes, dataRes] = await Promise.all([
          invoke('query.run', { sourceId: activeSource.id, sql: countSql, limit: 1 }),
          invoke('query.run', { sourceId: activeSource.id, sql: dataSql, limit: PAGE_SIZE }),
        ])
        if (disposed || token !== requestRef.current) return
        setTotal(Number(countRes.rows?.[0]?.[0] ?? 0))
        setResultColumns(dataRes.columns || activeTable.columns?.map((c) => c.name) || [])
        setResultColumnTypes(dataRes.columnTypes || [])
        setRows(dataRes.rows || [])
      } catch (error) {
        if (disposed || token !== requestRef.current) return
        setBrowseError(String(error?.message ?? error)); setRows([]); setTotal(null)
      } finally {
        if (!disposed && token === requestRef.current) setLoading(false)
      }
    }, filters.length || quick ? 350 : 20)
    return () => { disposed = true; clearTimeout(timer) }
  }, [activeSource?.id, activeSource?.kind, activeTableKey, page, sortCol, sortDir, JSON.stringify(filters), quick])

  const loadColumnValues = useCallback(async (columnName, searchText) => {
    if (!activeSource || !activeTable) return { values: [], truncated: false }
    const cols = activeTable.columns || []
    const conditions = []
    for (const f of filters) {
      if (!f.field || f.field === columnName) continue
      const filterCol = cols.find((c) => c.name === f.field)
      if (f.op === 'in' || f.op === 'notIn') {
        conditions.push(filterClause(activeSource, f.field, filterCol?.type, f))
        continue
      }
      if (!['isNull', 'notNull'].includes(f.op) && String(f.value ?? '') === '') continue
      conditions.push(filterClause(activeSource, f.field, filterCol?.type, f))
    }
    const qNeedle = quickRef.current.trim().toLowerCase()
    if (qNeedle) {
      const searchable = cols.filter((c) => inferFieldKind(c.name, c.type) !== 'num').slice(0, 8)
      const useCols = searchable.length ? searchable : cols.slice(0, 4)
      if (useCols.length) conditions.push('(' + useCols.map((c) => `LOWER(CAST(${quoteId(activeSource, c.name)} AS TEXT)) LIKE ${likeLiteral(qNeedle)} ESCAPE '\\'`).join(' OR ') + ')')
    }
    const colSql = quoteId(activeSource, columnName)
    const needle = String(searchText || '').trim().toLowerCase()
    if (needle) conditions.push(`LOWER(CAST(${colSql} AS TEXT)) LIKE ${likeLiteral(needle)} ESCAPE '\\'`)
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
    const ref = tableRef(activeSource, activeTable)
    const kind = activeSource.kind
    let sql
    if (kind === 'sqlserver') sql = `SELECT DISTINCT TOP 1001 ${colSql} AS kds_value FROM ${ref}${where} ORDER BY ${colSql} ASC`
    else if (kind === 'oracle') sql = `SELECT DISTINCT ${colSql} AS kds_value FROM ${ref}${where} ORDER BY ${colSql} ASC FETCH FIRST 1001 ROWS ONLY`
    else sql = `SELECT DISTINCT ${colSql} AS kds_value FROM ${ref}${where} ORDER BY ${colSql} ASC LIMIT 1001`
    const res = await invoke('query.run', { sourceId: activeSource.id, sql, limit: 1001 })
    const values = (res.rows || []).map((row) => row[0])
    return { values: values.slice(0, 1000), truncated: values.length > 1000 }
  }, [activeSource?.id, activeSource?.kind, activeTableKey, filters, quick])

  function openFilterMenu(column, event) {
    const rect = event.currentTarget.getBoundingClientRect()
    setFilterMenu((prev) => prev?.column === column ? null : { column, anchor: { left: rect.left, top: rect.top, bottom: rect.bottom, right: rect.right } })
  }

  function applyColumnFilter(column, nextFilter) {
    setFilters((prev) => [
      ...prev.filter((f) => f.field !== column),
      ...(nextFilter ? [{ id: uid('f'), field: column, ...nextFilter }] : []),
    ])
    setFilterMenu(null)
    setPage(0)
  }

  function clearColumnFilter(column) {
    setFilters((prev) => prev.filter((f) => f.field !== column))
    setFilterMenu(null)
    setPage(0)
  }

  function clearAllFilters() { setFilters([]); setFilterMenu(null); setPage(0) }

  function selectSource(id) {
    update((prev) => ({ ...prev, settings: { ...(prev.settings || {}), activeSourceId: id, activeTab: 'data' } }))
    setSubtab('browse')
  }

  function openTableFromGraph(node) {
    const source = sources.find((item) => item.id === node.dbId)
    if (!source) { pushToast(isZh ? '找不到这张表所属的数据源。' : 'The source for this table is no longer available.', 'error'); return }
    const tables = source.tables || []
    const target = tables.find((tb) => tb.name === node.table && (tb.schema || 'main') === (node.schema || 'main'))
      || tables.find((tb) => tb.name === node.table)
    const key = target ? tableKey(target) : tableKey({ schema: node.schema === 'main' ? '' : node.schema, name: node.table })
    setSubtab('browse'); setTableTab('data'); setFilters([]); setPage(0); setSortCol(''); setSortDir(0); setQuick(''); quickRef.current = ''
    if (activeSource?.id === source.id) { setTableKeyState(key); return }
    pendingTableOpenRef.current = { sourceId: source.id, key }
    selectSource(source.id)
  }

  function showExplorerMenu(event, payload) {
    event.preventDefault(); event.stopPropagation()
    setFilterMenu(null)
    setContextMenu({ ...payload, x: event.clientX, y: event.clientY })
  }

  function showCellMenu(event, rowIndex, columnIndex) {
    if (!activeSource || !activeTable) return
    const columns = resultColumns.length ? resultColumns : (activeTable.columns || []).map((column) => column.name)
    const row = rows[rowIndex]
    const columnName = columns[columnIndex]
    if (!row || !columnName) return
    const columnType = resultColumnTypes[columnIndex] || activeTable.columns?.find((column) => column.name === columnName)?.type || ''
    event.preventDefault(); event.stopPropagation()
    setFilterMenu(null)
    setContextMenu({
      kind: 'cell', x: event.clientX, y: event.clientY,
      sourceId: activeSource.id, tableKey: activeTableKey, qualifiedTable: tableRef(activeSource, activeTable),
      tableName: activeTable.name, tableSchema: activeTable.schema || '', tableType: activeTable.type || 'table',
      tableColumns: activeTable.columns || [],
      columnName, columnType, columnIndex, value: row[columnIndex] ?? null,
      columns: columns.slice(), columnTypes: resultColumnTypes.slice(), rowValues: row.slice(),
      page, rowIndex, rowNumber: page * PAGE_SIZE + rowIndex + 1,
    })
  }

  function openNewQuery(source, sql, name, autoRun = false) {
    if (!source) return
    const q = {
      id: uid('q'), name: name || `Query ${(doc.queries || []).length + 1}`, sourceId: source.id, sql,
      createdAt: nowIso(), updatedAt: nowIso(), history: [], lastRun: null, ...(autoRun ? { autoRun: true } : {}),
    }
    update((prev) => ({
      ...prev, queries: [...(prev.queries || []), q],
      settings: { ...(prev.settings || {}), activeQueryId: q.id, activeSourceId: source.id, activeTab: 'sql' },
    }))
    setContextMenu(null)
  }

  async function copyContextValue(text) {
    const ok = await copyToClipboard(String(text ?? ''))
    pushToast(tr(ok ? 'ctxCopied' : 'ctxCopyFailed'), ok ? 'success' : 'error')
  }

  function selectTableForContext(source, table, tab = 'data') {
    setSubtab('browse'); setTableTab(tab); setFilters([]); setFilterMenu(null); setPage(0); setSortCol(''); setSortDir(0); setQuick(''); quickRef.current = ''
    if (activeSource?.id === source.id) { setTableKeyState(tableKey(table)); return }
    pendingTableOpenRef.current = { sourceId: source.id, key: tableKey(table), tab }
    selectSource(source.id)
  }

  async function refreshSchema(target = activeSource) {
    if (!target) return
    setRefreshing(true)
    try {
      await flushSave()
      const res = await invoke('sources.test', { source: target, remember: false })
      update((prev) => ({
        ...prev,
        sources: (prev.sources || []).map((s) => s.id === target.id ? {
          ...s, status: 'connected', dialect: res.dialect || s.dialect, serverVersion: res.serverVersion || s.serverVersion,
          tables: res.tables || s.tables || [], tableCount: res.tableCount ?? (res.tables?.length ?? s.tableCount), lastConnectedAt: nowIso(), error: '',
        } : s),
      }))
      pushToast(tr('schemaRefreshed'), 'success')
    } catch (error) { pushToast(String(error?.message ?? error), 'error', 5000) } finally { setRefreshing(false) }
  }

  async function loadCatalog() {
    setCatalogLoading(true); setCatalogError('')
    try {
      await flushSave()
      const res = await invoke('sources.catalog', {})
      setCatalog(res)
    } catch (error) { setCatalogError(String(error?.message ?? error)) } finally { setCatalogLoading(false) }
  }

  useEffect(() => {
    if ((subtab === 'relations' || tableTab === 'links') && !catalog && !catalogLoading) loadCatalog()
  }, [subtab, tableTab])

  function exportCsv() {
    if (!resultColumns.length) return
    const lines = ['\ufeff' + resultColumns.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))]
    downloadText(`${activeTable?.name || 'table'}-page${page + 1}.csv`, lines.join('\r\n'), 'text/csv;charset=utf-8')
  }

  function buildBrowseWhere() {
    if (!activeSource || !activeTable) return ''
    const cols = activeTable.columns || []
    const conditions = []
    for (const f of filters) {
      if (!f.field) continue
      const col = cols.find((c) => c.name === f.field)
      if (f.op === 'in' || f.op === 'notIn') { conditions.push(filterClause(activeSource, f.field, col?.type, f)); continue }
      if (!['isNull', 'notNull'].includes(f.op) && String(f.value ?? '') === '') continue
      conditions.push(filterClause(activeSource, f.field, col?.type, f))
    }
    const needle = (quickRef.current || quick).trim().toLowerCase()
    if (needle) {
      const searchable = cols.filter((c) => inferFieldKind(c.name, c.type) !== 'num').slice(0, 8)
      const useCols = searchable.length ? searchable : cols.slice(0, 4)
      if (useCols.length) {
        const like = `'%${needle.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_').replaceAll("'", "''")}%'`
        conditions.push('(' + useCols.map((c) => `LOWER(CAST(${quoteId(activeSource, c.name)} AS TEXT)) LIKE ${like} ESCAPE '\\'`).join(' OR ') + ')')
      }
    }
    return conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
  }

  function buildFilteredQuery() {
    if (!activeSource || !activeTable) return ''
    const ref = tableRef(activeSource, activeTable)
    const where = buildBrowseWhere()
    const order = sortDir !== 0 && sortCol ? `ORDER BY ${quoteId(activeSource, sortCol)} ${sortDir > 0 ? 'ASC' : 'DESC'}` : ''
    return `SELECT *\nFROM ${ref}${where ? `\n${where.trim()}` : ''}${order ? `\n${order}` : ''};`
  }

  function nextQueryName(base) {
    const names = new Set((doc.queries || []).map((q) => q.name))
    if (!names.has(base)) return base
    for (let index = 2; index < 1000; index += 1) if (!names.has(`${base} (${index})`)) return `${base} (${index})`
    return `${base} ${Date.now()}`
  }

  function generateQueryFromView() {
    if (!activeSource || !activeTable) return
    const base = isZh ? `${activeTable.name} · 筛选查询` : `${activeTable.name} · filtered query`
    openNewQuery(activeSource, buildFilteredQuery(), nextQueryName(base), false)
  }

  function saveFilteredSnapshot() {
    if (!activeSource || !activeTable) return
    const defaultName = isZh ? `${activeSource.name} · ${activeTable.name} 筛选快照` : `${activeSource.name} · ${activeTable.name} filtered snapshot`
    setSnapshotDialog({ name: defaultName })
  }

  async function confirmSaveFilteredSnapshot() {
    if (!snapshotDialog || !activeSource || !activeTable || snapshotSaving) return
    const name = snapshotDialog.name.trim()
    if (!name) { pushToast(tr('snapshotNameRequired'), 'error'); return }
    setSnapshotSaving(true)
    try {
      await flushSave()
      const result = await invoke('snapshot.save', {
        mode: 'data', sourceId: activeSource.id, sql: buildFilteredQuery(), name,
        tableName: `${activeTable.name}_filtered`,
        queryName: isZh ? `${name} · 读取查询` : `${name} · reader query`,
        sourceName: activeSource.name,
      })
      pushToast(tr('snapshotSaved', { source: result.source.name, query: result.query.name, rows: result.rowCount }), 'success', 6800)
      setSnapshotDialog(null)
    } catch (error) {
      pushToast(String(error?.message ?? error), 'error', 5500)
    } finally {
      setSnapshotSaving(false)
    }
  }

  async function askAboutTable(instruction) {
    await askAI(`${instruction}\n\n数据源：${activeSource?.name || ''}（${activeSource?.id || ''}）\n表：${activeTable?.name || ''}\n当前显示：${rows.length} 行，筛选：${JSON.stringify(filters)}`)
  }

  function buildExplorerMenu(menu) {
    const source = sources.find((item) => item.id === menu.sourceId)
    if (!source) return []
    if (menu.kind === 'source') {
      const firstTable = source.tables?.[0]
      const initialSql = firstTable ? selectTopSql(source, firstTable, { limit: 1000 }) : 'SELECT 1 AS ready;'
      return [
        { heading: source.name },
        { label: tr('ctxReferenceElement'), icon: 'chat', onSelect: () => studio.referenceElement({ kind: 'source', tab: 'data', assetId: source.id, title: source.name, summary: tr('elementReferenceDetail'), context: { sourceId: source.id, sourceName: source.name, sourceKind: source.kind, dialect: source.dialect, tableCount: source.tableCount ?? source.tables?.length ?? 0, tables: (source.tables || []).slice(0, 80).map((item) => ({ name: item.name, schema: item.schema || '', type: item.type || 'table', columns: (item.columns || []).map((column) => ({ name: column.name, type: column.type || '', pk: column.pk === true, unique: column.unique === true })) })) } }) },
        { separator: true },
        { label: tr('ctxNewQuery'), icon: 'sql', primary: true, onSelect: () => openNewQuery(source, initialSql, tr('ctxQueryNameSource', { source: source.name })) },
        { label: tr('ctxBrowseTables'), icon: 'table', onSelect: () => { selectSource(source.id); setSubtab('browse') } },
        { label: tr('refreshSchema'), icon: 'refresh', disabled: refreshing, onSelect: () => refreshSchema(source) },
        { separator: true },
        { label: tr('ctxCopySourceName'), icon: 'copy', onSelect: () => copyContextValue(source.name) },
        { label: tr('ctxCopyConnection'), icon: 'copy', onSelect: () => copyContextValue(sourceConnectionLabel(source)) },
      ]
    }
    const table = (source.tables || []).find((item) => tableKey(item) === menu.tableKey)
    if (!table) return []
    if (menu.kind === 'cell') {
      const shownValue = menu.value == null ? 'NULL' : String(menu.value)
      const shortValue = shownValue.length > 54 ? `${shownValue.slice(0, 51)}…` : shownValue
      const quotedColumn = quoteId(source, menu.columnName)
      return [
        { heading: `${qualifiedTableName(table)}.${menu.columnName} · ${shortValue}` },
        {
          label: tr('ctxReferenceCell'), icon: 'chat', primary: true,
          onSelect: () => studio.referenceCell({
            sourceId: source.id, tableName: menu.tableName, tableSchema: menu.tableSchema, tableType: menu.tableType,
            qualifiedTable: menu.qualifiedTable, tableColumns: menu.tableColumns,
            columns: menu.columns, columnTypes: menu.columnTypes, rowValues: menu.rowValues,
            columnName: menu.columnName, columnType: menu.columnType, columnIndex: menu.columnIndex,
            page: menu.page, rowIndex: menu.rowIndex, rowNumber: menu.rowNumber,
          }),
        },
        { separator: true },
        { label: tr('ctxCopyCellValue'), icon: 'copy', onSelect: () => copyContextValue(menu.value == null ? '' : String(menu.value)) },
        { label: tr('ctxCopyCellPredicate'), icon: 'copy', onSelect: () => copyContextValue(menu.value == null ? `${quotedColumn} IS NULL` : `${quotedColumn} = ${sqlLiteral(menu.value, menu.columnType)}`) },
      ]
    }
    if (menu.kind === 'table') {
      const top1000 = selectTopSql(source, table, { limit: 1000 })
      return [
        { heading: qualifiedTableName(table) },
        { label: tr('ctxReferenceElement'), icon: 'chat', onSelect: () => studio.referenceElement({ kind: 'table', tab: 'data', assetId: `${source.id}:${table.schema || ''}.${table.name}`, title: qualifiedTableName(table), summary: tr('elementReferenceDetail'), context: { sourceId: source.id, sourceName: source.name, sourceKind: source.kind, tableName: table.name, tableSchema: table.schema || '', tableType: table.type || 'table', rowCount: table.rowCount ?? null, columns: (table.columns || []).map((column) => ({ name: column.name, type: column.type || '', nullable: column.nullable !== false, pk: column.pk === true, unique: column.unique === true })) } }) },
        { separator: true },
        { label: tr('ctxSelectTop1000'), icon: 'play', primary: true, hint: top1000, onSelect: () => openNewQuery(source, top1000, tr('ctxQueryNameTop', { table: table.name, count: 1000 }), true) },
        { label: tr('ctxSelectTop100'), icon: 'play', onSelect: () => openNewQuery(source, selectTopSql(source, table, { limit: 100 }), tr('ctxQueryNameTop', { table: table.name, count: 100 }), true) },
        { label: tr('ctxScriptSelect'), icon: 'sql', onSelect: () => openNewQuery(source, top1000, tr('ctxQueryNameScript', { table: table.name })) },
        { separator: true },
        { label: tr('ctxViewColumns'), icon: 'table', onSelect: () => selectTableForContext(source, table, 'columns') },
        { label: tr('ctxViewLinks'), icon: 'link', onSelect: () => selectTableForContext(source, table, 'links') },
        { separator: true },
        { label: tr('ctxCopySelect'), icon: 'copy', onSelect: () => copyContextValue(top1000) },
        { label: tr('ctxCopyQualifiedName'), icon: 'copy', onSelect: () => copyContextValue(qualifiedTableName(table)) },
        { label: tr('refreshSchema'), icon: 'refresh', disabled: refreshing, onSelect: () => refreshSchema(source) },
      ]
    }
    if (menu.kind === 'column') {
      const column = menu.columnName
      const quoted = quoteId(source, column)
      return [
        { heading: `${column}${menu.columnType ? ` · ${menu.columnType}` : ''}` },
        { label: tr('ctxReferenceElement'), icon: 'chat', onSelect: () => studio.referenceElement({ kind: 'column', tab: 'data', assetId: `${source.id}:${table.schema || ''}.${table.name}.${column}`, title: `${qualifiedTableName(table)}.${column}`, summary: tr('elementReferenceDetail'), context: { sourceId: source.id, sourceName: source.name, sourceKind: source.kind, tableName: table.name, tableSchema: table.schema || '', columnName: column, columnType: menu.columnType || '', column: (table.columns || []).find((item) => item.name === column) || null } }) },
        { separator: true },
        { label: tr('ctxSelectColumnTop1000'), icon: 'play', primary: true, onSelect: () => openNewQuery(source, selectTopSql(source, table, { select: quoted }), tr('ctxQueryNameColumn', { table: table.name, column, count: 1000 }), true) },
        { label: tr('ctxSelectDistinctTop1000'), icon: 'filter', onSelect: () => openNewQuery(source, selectTopSql(source, table, { select: quoted, distinct: true, where: `${quoted} IS NOT NULL`, orderBy: `${quoted} ASC` }), tr('ctxQueryNameDistinct', { column, count: 1000 }), true) },
        { label: tr('ctxOrderByColumnAsc'), icon: 'sql', onSelect: () => openNewQuery(source, selectTopSql(source, table, { orderBy: `${quoted} ASC` }), tr('ctxQueryNameOrder', { column, direction: 'ASC', count: 1000 }), true) },
        { label: tr('ctxOrderByColumnDesc'), icon: 'sql', onSelect: () => openNewQuery(source, selectTopSql(source, table, { orderBy: `${quoted} DESC` }), tr('ctxQueryNameOrder', { column, direction: 'DESC', count: 1000 }), true) },
        { label: tr('ctxCountNonNull'), icon: 'table', onSelect: () => openNewQuery(source, `SELECT COUNT(${quoted}) AS non_null_count, COUNT(*) AS total_count\nFROM ${tableRef(source, table)};`, tr('ctxQueryNameCount', { column }), true) },
        { separator: true },
        { label: tr('ctxScriptColumnSelect'), icon: 'sql', onSelect: () => openNewQuery(source, selectTopSql(source, table, { select: quoted }), tr('ctxQueryNameColumnScript', { table: table.name, column })) },
        { label: tr('ctxCopyColumnName'), icon: 'copy', onSelect: () => copyContextValue(column) },
        { label: tr('ctxCopyQuotedColumnName'), icon: 'copy', onSelect: () => copyContextValue(quoted) },
      ]
    }
    return []
  }

  if (!sources.length) {
    return (
      <div className="kds-view kds-view-center">
        <Empty icon="database" title={tr('dataNoSourcesTitle')} action={<div className="kds-row-gap"><ActionMenuButton action="addSource" menuTitle={tr('addDataSource')} onManual={() => setShowSource(true)} kind="primary" icon="plus">{tr('addDataSource')}</ActionMenuButton>{!demo && <Button icon="play" onClick={studio.enterDemo}>{tr('loadDemo')}</Button>}</div>}>
          {tr('dataNoSourcesBody')}
        </Empty>
      {showSource ? <SourceDialog onClose={() => setShowSource(false)} /> : null}
      </div>
    )
  }

  const totalPages = total == null ? 0 : Math.max(1, Math.ceil(total / PAGE_SIZE))
  const tableRelations = (catalog?.relationships || []).filter((rel) => rel.from?.table === activeTable?.name || rel.to?.table === activeTable?.name)
  const explorerMenuItems = contextMenu ? buildExplorerMenu(contextMenu) : []

  return (
    <div className="kds-view kds-data-view kds-right-dock-view">
      <aside className={`kds-view-side kds-data-side kds-right-dock ${dockCollapsed ? 'is-collapsed' : ''}`}>
        <div className="kds-side-head">
          <div className="kds-side-title">{tr('dataSources')}</div>
          <ActionMenuButton action="addSource" menuTitle={tr('addDataSource')} onManual={() => setShowSource(true)} size="sm" kind="primary" icon="plus">{tr('add')}</ActionMenuButton>
          <DockToggle collapsed={dockCollapsed} onToggle={toggleDock} label={tr('dataSources')} tr={tr} />
        </div>
        <div className="kds-source-list">
          {sources.map((s) => {
            const dotState = s.status === 'error' ? 'error' : (['sqlite', 'file', 'parquet', 'access'].includes(s.kind) ? 'ok' : 'idle')
            return (
            <div key={s.id} className={`kds-source-block ${s.id === activeSource?.id ? 'is-active' : ''}`}>
              <button type="button" className="kds-source-row" onClick={() => selectSource(s.id)} onContextMenu={(event) => showExplorerMenu(event, { kind: 'source', sourceId: s.id })} title={s.path || s.host || s.name}>
                <span className={`kds-dot kds-dot-${dotState}`} />
                <span className="kds-source-row-text"><span className="kds-source-row-name">{s.name}</span><span className="kds-source-row-kind">{s.kind} · {s.tableCount ?? s.tables?.length ?? 0} {tr('tables')}{isSourceWritable(s) ? ` · ${tr('sourceReadwriteShort')}` : ''}</span></span>
              </button>
              {s.id === activeSource?.id ? (
                <div className="kds-tree">
                  {s.tables?.map((tb) => (
                    <div key={tableKey(tb)}>
                      <button type="button" className={`kds-tree-table ${activeTableKey === tableKey(tb) && subtab === 'browse' ? 'is-active' : ''}`} onClick={() => { setTableKeyState(tableKey(tb)); setSubtab('browse'); setTableTab('data'); setPage(0); setFilters([]); setSortCol(''); setSortDir(0); }} onContextMenu={(event) => showExplorerMenu(event, { kind: 'table', sourceId: s.id, tableKey: tableKey(tb) })}
                        title={`${tb.schema && tb.schema !== 'main' ? tb.schema + '.' : ''}${tb.name}`}>
                        <Icon name="table" size={12} /><span>{tb.name}</span><span className="kds-tree-count">{tb.rowCount != null ? tb.rowCount : ''}</span>
                      </button>
                      {activeTableKey === tableKey(tb) ? (
                        <div className="kds-tree-columns">
                          {(tb.columns || []).slice(0, 12).map((col) => <button key={col.name} type="button" className="kds-tree-col" title={`${col.name} · ${col.type || ''}`} onClick={() => { setTableKeyState(tableKey(tb)); setSubtab('browse'); setTableTab('columns'); }} onContextMenu={(event) => showExplorerMenu(event, { kind: 'column', sourceId: s.id, tableKey: tableKey(tb), columnName: col.name, columnType: col.type })}><span>{col.name}</span><small>{col.type}</small></button>)}
                          {(tb.columns?.length || 0) > 12 ? <button type="button" className="kds-tree-more" onClick={() => { setTableKeyState(tableKey(tb)); setSubtab('browse'); setTableTab('columns') }}>{tr('showAllColumns', { count: tb.columns.length })}</button> : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                  {!s.tables?.length ? <div className="kds-side-hint">{tr('noTablesYet')}</div> : null}
                </div>
              ) : null}
            </div>
            )
          })}
          {sources.length ? <div className="kds-side-hint kds-tree-context-hint">{tr('ctxExplorerHint')}</div> : null}
        </div>
        <div className="kds-side-foot">
          <div className="kds-side-actions">
            <Button size="sm" kind="ghost" icon={refreshing ? undefined : 'refresh'} onClick={() => refreshSchema()} disabled={refreshing || !activeSource}>{refreshing ? <Spinner /> : null}{tr('refreshSchema')}</Button>
            <Button size="sm" kind="ghost" icon="key" onClick={() => setEditSource(activeSource)} disabled={!activeSource || demo}>{tr('reconnect')}</Button>
            <Button size="sm" kind="ghost" icon="sparkles" onClick={() => askAboutTable(tr('dataAskPrompt'))}>{tr('askAi')}</Button>
          </div>
          {activeSource && !['sqlite', 'file', 'parquet', 'access'].includes(activeSource.kind) ? <div className="kds-side-hint">{tr('sourceNeedsReconnect')}</div> : null}
        </div>
      </aside>

      <div className="kds-data-main">
        <div className="kds-toolbar">
          <div className="kds-toolbar-group">
            <button type="button" className={`kds-segment-btn ${subtab === 'browse' ? 'is-active' : ''}`} onClick={() => setSubtab('browse')}><Icon name="table" size={14} />{tr('browse')}</button>
            <button type="button" className={`kds-segment-btn ${subtab === 'relations' ? 'is-active' : ''}`} onClick={() => setSubtab('relations')}><Icon name="link" size={14} />{tr('relationships')}</button>
          </div>
          {activeSource ? <span className="kds-toolbar-meta"><Icon name="database" size={13} />{activeSource.name}<span>{activeSource.dialect || activeSource.kind}</span></span> : null}
          <div className="kds-toolbar-spacer" />
          {subtab === 'browse' && activeTable ? (
            <div className="kds-table-tabs">
              {['data', 'columns', 'links'].map((id) => <button key={id} type="button" className={tableTab === id ? 'is-active' : ''} onClick={() => setTableTab(id)}>{tr(id === 'data' ? 'dataTab' : id === 'columns' ? 'columnsTab' : 'linksTab')}</button>)}
            </div>
          ) : null}
        </div>

        {subtab === 'relations' ? (
          <div className="kds-relations-panel" data-tour="relationships">
            {catalogError ? <ErrorNote action={<Button size="sm" onClick={loadCatalog}>{tr('retry')}</Button>}>{catalogError}</ErrorNote> : null}
            {catalogLoading && !catalog ? <div className="kds-center-inline"><Spinner /><span>{tr('loadingCatalog')}</span></div> : null}
            {catalog ? (
              <>
                <div className="kds-relation-summary">
                  <div className="kds-stat"><strong>{catalog.summary?.databaseCount ?? catalog.databases?.length ?? 0}</strong><span>{tr('databases')}</span></div>
                  <div className="kds-stat"><strong>{catalog.summary?.tableCount ?? (catalog.databases || []).reduce((sum, db) => sum + (db.tables?.length || 0), 0)}</strong><span>{tr('tables')}</span></div>
                  <div className="kds-stat"><strong>{catalog.summary?.relationshipCount ?? catalog.relationships?.length ?? 0}</strong><span>{tr('links')}</span></div>
                  <div className="kds-stat"><strong>{catalog.summary?.crossDatabaseCount ?? (catalog.relationships || []).filter((rel) => rel.crossDatabase).length}</strong><span>{tr('crossDatabase')}</span></div>
                  <div className="kds-toolbar-spacer" />
                  <Button size="sm" icon="refresh" onClick={loadCatalog} disabled={catalogLoading}>{tr('refresh')}</Button>
                </div>
                {catalog.warnings?.length ? <div className="kds-form-hint">{catalog.warnings.join(' · ')}</div> : null}
                <RelationshipGraph catalog={catalog} tr={tr} isZh={isZh} onOpenTable={openTableFromGraph} />
              </>
            ) : (!catalogLoading ? <Empty icon="link" title={tr('loadCatalogTitle')} action={<Button icon="refresh" onClick={loadCatalog}>{tr('loadRelationships')}</Button>}>{tr('loadCatalogBody')}</Empty> : null)}
          </div>
        ) : !activeTable ? (
          <div className="kds-view-center"><Empty icon="table" title={tr('noTablesTitle')} action={<Button icon="refresh" onClick={() => refreshSchema()} disabled={refreshing}>{tr('refreshSchema')}</Button>}>{tr('noTablesBody')}</Empty></div>
        ) : (
          <div className="kds-browse-panel" data-tour="data-browse">
            <div className="kds-browse-head">
              <div><div className="kds-browse-title"><Icon name="table" size={16} /><span>{activeTable.schema && activeTable.schema !== 'main' ? activeTable.schema + '.' : ''}{activeTable.name}</span>{activeTable.type ? <Pill tone="neutral">{activeTable.type}</Pill> : null}</div>
                <div className="kds-browse-sub">{tr('columnsCount', { count: activeTable.columns?.length || 0 })}{activeTable.rowCount != null ? ` · ${tr('estimatedRows', { count: activeTable.rowCount })}` : ''}</div></div>
              <div className="kds-toolbar-spacer" />
              {tableTab === 'data' ? (
                <div className="kds-browse-search">
                  <Icon name="search" size={13} />
                  <input value={quick} placeholder={tr('quickSearchPlaceholder')} aria-label={tr('quickSearchPlaceholder')} onChange={(e) => { setQuick(e.target.value); quickRef.current = e.target.value; setPage(0) }} />
                  {quick ? <button type="button" aria-label={tr('close')} onClick={() => { setQuick(''); quickRef.current = ''; setPage(0) }}><Icon name="close" size={11} /></button> : null}
                </div>
              ) : null}
              {tableTab === 'data' ? (
                <>
                  <Button size="sm" kind="ghost" icon="sql" onClick={generateQueryFromView} disabled={!rows.length || loading}>{tr('generateQueryFromView')}</Button>
                  <Button size="sm" kind="ghost" icon="database" onClick={saveFilteredSnapshot} disabled={snapshotSaving || loading || !rows.length}>{snapshotSaving ? <Spinner /> : null}{tr('saveFilteredSnapshot')}</Button>
                  <Button size="sm" kind="ghost" icon="download" onClick={exportCsv} disabled={!rows.length}>{tr('exportCsv')}</Button>
                </>
              ) : null}
            </div>

            {tableTab === 'data' ? (
              <>
                {filters.length ? (
                  <div className="kds-filter-chips" role="region" aria-label={tr('activeFilters')}>
                    <span className="kds-filter-chips-label"><Icon name="filter" size={12} />{tr('activeFilters')}</span>
                    {filters.map((f) => (
                      <span key={f.id} className="kds-filter-chip">
                        <span className="kds-filter-chip-text" title={f.field + ': ' + filterSummary(f, tr)}><strong>{f.field}</strong> {filterSummary(f, tr)}</span>
                        <button type="button" aria-label={tr('removeFilter')} title={tr('removeFilter')} onClick={() => clearColumnFilter(f.field)}><Icon name="close" size={11} /></button>
                      </span>
                    ))}
                    <button type="button" className="kds-filter-clear-all" onClick={clearAllFilters}>{tr('clearAllFilters')}</button>
                  </div>
                ) : null}

                {browseError ? <ErrorNote action={<Button size="sm" kind="ghost" icon="sparkles" onClick={() => askAboutTable(`${tr('dataQueryErrorPrompt')}\n\n${browseError}`)}>{tr('askAi')}</Button>}>{browseError}</ErrorNote> : null}
                <div className="kds-table-scroll kds-browse-table-scroll">
                  <table className="kds-data-table">
                    <thead><tr><th className="kds-row-num">#</th>{(resultColumns.length ? resultColumns : (activeTable.columns || []).map((c) => c.name)).map((col, i) => {
                      const activeFilter = filters.find((f) => f.field === col)
                      return (
                        <th key={col + ':' + i} className={activeFilter ? 'is-filtered' : ''}>
                          <div className="kds-col-head">
                            <button type="button" className="kds-th-button" onClick={() => { if (sortCol !== col) { setSortCol(col); setSortDir(1) } else if (sortDir === 1) { setSortDir(-1) } else { setSortCol(''); setSortDir(0) } setPage(0) }}>
                              <span>{col}</span>{sortCol === col && sortDir !== 0 ? <span className="kds-sort-mark">{sortDir > 0 ? '↑' : '↓'}</span> : null}
                            </button>
                            <button type="button" data-kds-filter-trigger="true" className={'kds-col-filter-btn ' + (activeFilter ? 'is-active ' : '') + (filterMenu?.column === col ? 'is-open' : '')} aria-label={tr('filterByColumn', { column: col })} title={tr('filterByColumn', { column: col })} aria-pressed={filterMenu?.column === col} onClick={(event) => openFilterMenu(col, event)}>
                              <Icon name="filter" size={11} />
                            </button>
                          </div>
                        </th>
                      )
                    })}</tr></thead>
                    <tbody>
                      {rows.map((row, ri) => (
                        <tr key={`${page}:${ri}`}>{resultColumns.map((_, ci) => <td key={ci} className={inferFieldKind(resultColumns[ci], resultColumnTypes[ci]) === 'num' ? 'is-num' : ''} onContextMenu={(event) => showCellMenu(event, ri, ci)}>{row[ci] == null ? <span className="kds-null">{EM_DASH}</span> : String(row[ci])}</td>)}</tr>
                      ))}
                      {!rows.length && !loading ? <tr><td colSpan={(resultColumns.length || activeTable.columns?.length || 1) + 1} className="kds-table-empty">{tr('noFilteredRows')}</td></tr> : null}
                    </tbody>
                  </table>
                  {loading ? <div className="kds-table-loading"><Spinner /><span>{tr('loadingRows')}</span></div> : null}
                </div>
                <div className="kds-pager">
                  <span>{total != null ? tr('pageOf', { page: page + 1, pages: totalPages, total }) : ''}{rows.length ? ` · ${tr('rowsOnPage', { count: rows.length })}` : ''}</span>
                  <div className="kds-toolbar-spacer" />
                  <Button size="sm" kind="ghost" icon="chevron" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page <= 0 || loading}>{tr('previous')}</Button>
                  <Button size="sm" kind="ghost" onClick={() => setPage((p) => p + 1)} disabled={loading || (total != null ? page + 1 >= totalPages : rows.length < PAGE_SIZE)}>{tr('next')}<Icon name="chevronRight" size={13} /></Button>
                </div>
              </>
            ) : null}

            {tableTab === 'columns' ? (
              <div className="kds-table-scroll kds-columns-panel">
                <table className="kds-data-table kds-columns-table">
                  <thead><tr><th>#</th><th>{tr('columnName')}</th><th>{tr('columnType')}</th><th>{tr('nullable')}</th><th>{tr('key')}</th></tr></thead>
                  <tbody>{(activeTable.columns || []).map((col, i) => (
                    <tr key={col.name}><td className="kds-row-num">{i + 1}</td><td><strong>{col.name}</strong></td><td><code>{col.type || '—'}</code></td><td>{col.nullable === false ? tr('no') : tr('yes')}</td><td>{col.pk ? <Pill tone="brand">PK</Pill> : null}{col.fk ? <Pill tone="neutral">FK</Pill> : null}{col.unique ? <Pill tone="success">unique</Pill> : null}</td></tr>
                  ))}</tbody>
                </table>
                {!activeTable.columns?.length ? <Empty icon="table" title={tr('noColumns')} /> : null}
              </div>
            ) : null}

            {tableTab === 'links' ? (
              <div className="kds-links-panel">
                {catalogLoading ? <div className="kds-center-inline"><Spinner /><span>{tr('loadingCatalog')}</span></div> : catalogError ? <ErrorNote action={<Button size="sm" onClick={loadCatalog}>{tr('retry')}</Button>}>{catalogError}</ErrorNote> : (
                  tableRelations.length ? tableRelations.map((rel) => (
                    <div key={rel.id} className="kds-relationship-card">
                      <div className="kds-rel-kind"><Pill tone="neutral">{rel.kind}</Pill><Pill tone="neutral">{rel.cardinality}</Pill></div>
                      <div className="kds-rel-endpoints"><button type="button" onClick={() => { setTableKeyState(tableKey({ schema: rel.from.schema, name: rel.from.table })); setTableTab('data') }}><strong>{rel.from.table}.{rel.from.column}</strong></button><span className="kds-rel-arrow"><Icon name="chevronRight" size={15} /></span><button type="button" onClick={() => { setTableKeyState(tableKey({ schema: rel.to.schema, name: rel.to.table })); setTableTab('data') }}><strong>{rel.to.table}.{rel.to.column}</strong></button></div>
                    </div>
                  )) : <Empty icon="link" title={tr('noTableLinks')}>{tr('noTableLinksBody')}</Empty>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
      {contextMenu ? <ContextMenu x={contextMenu.x} y={contextMenu.y} items={explorerMenuItems} label={tr(contextMenu.kind === 'cell' ? 'ctxCellMenu' : 'ctxExplorerMenu')} onClose={() => setContextMenu(null)} /> : null}
      {filterMenu && activeTable ? (() => {
        const filterCol = activeTable.columns?.find((c) => c.name === filterMenu.column)
        const filterKind = inferFieldKind(filterCol?.name || filterMenu.column, filterCol?.type)
        return (
          <ColumnFilterMenu
            key={activeTableKey + ':' + filterMenu.column}
            anchor={filterMenu.anchor}
            column={filterMenu.column}
            isNumeric={filterKind === 'num'}
            isDate={filterKind === 'date'}
            filter={filters.find((f) => f.field === filterMenu.column) || null}
            sortDir={sortCol === filterMenu.column ? sortDir : 0}
            loadValues={loadColumnValues}
            onApply={(next) => applyColumnFilter(filterMenu.column, next)}
            onClear={() => clearColumnFilter(filterMenu.column)}
            onSort={(dir) => { setSortCol(filterMenu.column); setSortDir(dir); setPage(0); setFilterMenu(null) }}
            onClose={() => setFilterMenu(null)}
            tr={tr}
          />
        )
      })() : null}
      {showSource ? <SourceDialog onClose={() => setShowSource(false)} /> : null}
      {editSource ? <SourceDialog initialSource={editSource} onClose={() => setEditSource(null)} /> : null}
      {snapshotDialog ? (
        <Modal title={tr('saveFilteredSnapshot')} subtitle={tr('snapshotNamePrompt')} onClose={() => { if (!snapshotSaving) setSnapshotDialog(null) }} size="sm"
          footer={<><Button onClick={() => setSnapshotDialog(null)} disabled={snapshotSaving}>{tr('cancel')}</Button><Button kind="primary" icon="database" onClick={confirmSaveFilteredSnapshot} disabled={snapshotSaving || !snapshotDialog.name.trim()}>{snapshotSaving ? <Spinner /> : null}{tr('saveFilteredSnapshot')}</Button></>}>
          <TextInput autoFocus value={snapshotDialog.name} onChange={(event) => setSnapshotDialog((prev) => ({ ...prev, name: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') confirmSaveFilteredSnapshot() }} aria-label={tr('snapshotNamePrompt')} maxLength={120} />
        </Modal>
      ) : null}
    </div>
  )
}
