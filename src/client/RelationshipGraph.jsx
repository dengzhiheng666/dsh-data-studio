import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, Icon, Pill, TextInput } from './ui.jsx'

const NODE_W = 244
const NODE_HEAD = 44
const COL_ROW_H = 22
const NODE_FOOT = 22
const NODE_BOTTOM = 12
const CLUSTER_HEAD = 38
const CLUSTER_PAD = 16
const NODE_GAP_X = 14
const NODE_GAP_Y = 14
const GROUP_GAP = 30
const WORLD_PAD = 32

const DB_COLORS = ['#4f7cff', '#0f9d8a', '#d97706', '#8b5cf6', '#db2777', '#0284c7', '#65a30d', '#c2410c']
const KIND_META = {
  foreign_key: { color: 'var(--kds-accent)', dash: undefined, labelKey: 'graphKindForeignKey' },
  inferred: { color: 'var(--kds-warn)', dash: '6 4', labelKey: 'graphKindInferred' },
  shared_key: { color: 'var(--kds-success)', dash: '2 4', labelKey: 'graphKindSharedKey' },
  junction: { color: 'var(--kds-violet)', dash: '10 4 2 4', labelKey: 'graphKindJunction' },
}
const KIND_ORDER = ['foreign_key', 'inferred', 'shared_key', 'junction']
const CARDINALITY_GLYPH = { 'one-to-one': '1 : 1', 'one-to-many': '1 : N', 'many-to-one': 'N : 1', 'many-to-many': 'N : N' }

function lower(value) { return String(value ?? '').trim().toLowerCase() }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)) }
function r2(value) { return Math.round(value * 100) / 100 }

function relationEndpointId(endpoint) {
  return endpoint?.tableKey || `${endpoint?.databaseId || ''}|${endpoint?.schema || 'main'}.${endpoint?.table || ''}`
}

function metaFor(kind) {
  return KIND_META[kind] || { color: 'var(--kds-warn)', dash: '6 4', labelKey: 'graphKindInferred' }
}

function shortType(type) {
  const value = String(type || '').toUpperCase()
  if (!value) return ''
  if (value.startsWith('VARCHAR') || value.startsWith('NVARCHAR')) return 'TEXT'
  if (value.startsWith('DECIMAL') || value.startsWith('NUMERIC')) return 'NUM'
  if (value.startsWith('TIMESTAMP')) return 'TIME'
  return value.length > 9 ? value.slice(0, 8) + '…' : value
}

function relationTag(rel) {
  const base = CARDINALITY_GLYPH[rel.cardinality] || rel.cardinality || ''
  if (rel.kind === 'inferred' || rel.kind === 'shared_key') {
    const percent = Number.isFinite(Number(rel.confidence)) ? Math.round(Number(rel.confidence) * 100) : null
    return percent == null ? base : `${base} · ${percent}%`
  }
  return base
}

function buildGraph(catalog) {
  const databases = Array.isArray(catalog?.databases) ? catalog.databases : []
  const nodes = []
  const nodeById = new Map()
  const groups = []
  const groupById = new Map()

  databases.forEach((db, index) => {
    const id = String(db.sourceId || db.id || `db_${index}`)
    const group = {
      id, name: db.name || db.fileName || id, kind: db.kind || '', kindLabel: db.kindLabel || db.dialect || db.kind || '',
      color: DB_COLORS[index % DB_COLORS.length], order: index, crossCount: 0, nodes: [],
    }
    for (const table of db.tables || []) {
      const nodeId = `${id}|${table.schema || 'main'}.${table.name || ''}`
      if (nodeById.has(nodeId)) continue
      const columns = Array.isArray(table.columns) ? table.columns : []
      const node = {
        id: nodeId, w: NODE_W, h: 90, x: 0, y: 0, table: table.name || 'table', schema: table.schema || 'main',
        dbId: id, dbName: group.name, color: group.color, columns, rowCount: Number.isFinite(table.rowCount) ? table.rowCount : null,
        degree: 0, endpointMap: new Map(), visibleColumns: [], hiddenCount: 0,
        searchText: [table.name, table.schema || 'main', group.name, ...columns.map((column) => column.name)].join(' ').toLowerCase(),
      }
      nodes.push(node)
      nodeById.set(nodeId, node)
      group.nodes.push(node)
    }
    if (group.nodes.length) { groups.push(group); groupById.set(id, group) }
  })

  const relationships = []
  for (const raw of catalog?.relationships || []) {
    const fromId = relationEndpointId(raw.from)
    const toId = relationEndpointId(raw.to)
    const fromNode = nodeById.get(fromId)
    const toNode = nodeById.get(toId)
    if (!fromNode || !toNode) continue
    relationships.push({ ...raw, fromId, toId })
    fromNode.degree += 1
    toNode.degree += 1
    const mark = (node, column, direction) => {
      const key = lower(column)
      if (!key) return
      let item = node.endpointMap.get(key)
      if (!item) { item = { incoming: 0, outgoing: 0 }; node.endpointMap.set(key, item) }
      item[direction] += 1
    }
    mark(fromNode, raw.from?.column, 'outgoing')
    mark(toNode, raw.to?.column, 'incoming')
    if (raw.crossDatabase && fromNode.dbId !== toNode.dbId) {
      const fromGroup = groupById.get(fromNode.dbId)
      const toGroup = groupById.get(toNode.dbId)
      if (fromGroup) fromGroup.crossCount += 1
      if (toGroup) toGroup.crossCount += 1
    }
  }

  for (const node of nodes) {
    const endpointCols = node.columns.filter((column) => node.endpointMap.has(lower(column.name)))
    const keyCols = node.columns.filter((column) => !node.endpointMap.has(lower(column.name)) && (column.pk || column.fk))
    let visible = endpointCols.concat(keyCols)
    if (!visible.length) visible = node.columns.slice(0, 3)
    if (visible.length > 10) visible = visible.slice(0, 10)
    node.visibleColumns = visible.map((column) => {
      const endpoint = node.endpointMap.get(lower(column.name))
      return {
        name: column.name, type: column.type || '', pk: Boolean(column.pk), fk: Boolean(column.fk),
        incoming: endpoint?.incoming || 0, outgoing: endpoint?.outgoing || 0, isEndpoint: Boolean(endpoint),
      }
    })
    node.hiddenCount = Math.max(0, node.columns.length - node.visibleColumns.length)
    node.h = NODE_HEAD + node.visibleColumns.length * COL_ROW_H + (node.hiddenCount ? NODE_FOOT : 0) + NODE_BOTTOM
  }

  for (const group of groups) {
    group.nodes.sort((a, b) => b.degree - a.degree || a.table.localeCompare(b.table))
    group.crossCount = group.crossCount || 0
  }
  groups.sort((a, b) => b.crossCount - a.crossCount || a.order - b.order)

  const perRow = groups.length <= 2 ? Math.max(1, groups.length) : (groups.length <= 6 ? 2 : 3)
  let cursorX = WORLD_PAD
  let cursorY = WORLD_PAD
  let rowHeight = 0
  let rowColumn = 0
  let maxX = 0
  let maxY = 0
  const clusters = []

  for (const group of groups) {
    if (rowColumn >= perRow) {
      cursorX = WORLD_PAD
      cursorY += rowHeight + GROUP_GAP
      rowHeight = 0
      rowColumn = 0
    }
    const innerCols = Math.min(2, group.nodes.length)
    const rows = []
    for (let i = 0; i < group.nodes.length; i += innerCols) rows.push(group.nodes.slice(i, i + innerCols))
    const rowHeights = rows.map((row) => Math.max(...row.map((node) => node.h)))
    const width = CLUSTER_PAD * 2 + innerCols * NODE_W + (innerCols - 1) * NODE_GAP_X
    const height = CLUSTER_HEAD + rowHeights.reduce((sum, value) => sum + value, 0) + (rows.length - 1) * NODE_GAP_Y + CLUSTER_PAD

    let nodeY = cursorY + CLUSTER_HEAD
    rows.forEach((row, rowIndex) => {
      row.forEach((node, columnIndex) => {
        node.x = cursorX + CLUSTER_PAD + columnIndex * (NODE_W + NODE_GAP_X)
        node.y = nodeY
        maxX = Math.max(maxX, node.x + node.w)
        maxY = Math.max(maxY, node.y + node.h)
      })
      nodeY += rowHeights[rowIndex] + NODE_GAP_Y
    })
    clusters.push({ id: group.id, name: group.name, kindLabel: group.kindLabel, color: group.color, x: cursorX, y: cursorY, w: width, h: height, count: group.nodes.length })
    maxX = Math.max(maxX, cursorX + width)
    maxY = Math.max(maxY, cursorY + height)
    cursorX += width + GROUP_GAP
    rowHeight = Math.max(rowHeight, height)
    rowColumn += 1
  }

  return {
    nodes, nodeById, clusters, relationships, worldW: Math.max(560, maxX + WORLD_PAD), worldH: Math.max(380, maxY + WORLD_PAD),
    key: `${nodes.map((node) => node.id).join(',')}|${relationships.map((rel) => rel.id).join(',')}`,
  }
}

function columnCenter(node, column) {
  const index = node.visibleColumns.findIndex((candidate) => lower(candidate.name) === lower(column))
  return index >= 0 ? node.y + NODE_HEAD + index * COL_ROW_H + COL_ROW_H / 2 : node.y + node.h / 2
}

function edgeGeometry(rel, nodeById) {
  const a = nodeById.get(rel.fromId)
  const b = nodeById.get(rel.toId)
  if (!a || !b) return null
  const meta = metaFor(rel.kind)
  let x1, y1, x2, y2, c1x, c1y, c2x, c2y, labelX, labelY

  if (a.id === b.id) {
    x1 = a.x + a.w; y1 = columnCenter(a, rel.from?.column); y2 = columnCenter(b, rel.to?.column)
    const reach = 72
    x2 = b.x + b.w
    c1x = x1 + reach; c1y = y1 - 26; c2x = x2 + reach; c2y = y2 + 26
    labelX = x1 + reach * 0.78; labelY = (y1 + y2) / 2
  } else if (b.x >= a.x + a.w + 2 || a.x >= b.x + b.w + 2) {
    const right = b.x >= a.x + a.w + 2
    x1 = right ? a.x + a.w : a.x
    x2 = right ? b.x : b.x + b.w
    y1 = columnCenter(a, rel.from?.column)
    y2 = columnCenter(b, rel.to?.column)
    const reach = Math.max(46, Math.abs(x2 - x1) * 0.42)
    c1x = x1 + (right ? reach : -reach); c1y = y1
    c2x = x2 + (right ? -reach : reach); c2y = y2
    labelX = (x1 + 3 * c1x + 3 * c2x + x2) / 8; labelY = (y1 + 3 * c1y + 3 * c2y + y2) / 8
  } else {
    const down = b.y + b.h / 2 >= a.y + a.h / 2
    x1 = a.x + a.w * 0.5; x2 = b.x + b.w * 0.5
    y1 = down ? a.y + a.h : a.y
    y2 = down ? b.y : b.y + b.h
    const reach = Math.max(40, Math.abs(y2 - y1) * 0.42)
    c1x = x1; c1y = y1 + (down ? reach : -reach)
    c2x = x2; c2y = y2 + (down ? -reach : reach)
    labelX = (x1 + 3 * c1x + 3 * c2x + x2) / 8; labelY = (y1 + 3 * c1y + 3 * c2y + y2) / 8
  }

  return {
    ...rel, path: `M ${r2(x1)} ${r2(y1)} C ${r2(c1x)} ${r2(c1y)}, ${r2(c2x)} ${r2(c2y)}, ${r2(x2)} ${r2(y2)}`,
    labelX, labelY, tag: relationTag(rel), color: meta.color, dash: meta.dash,
  }
}

function stopPointer(event) { event.stopPropagation() }

export default function RelationshipGraph({ catalog, tr, isZh, onOpenTable }) {
  const layout = useMemo(() => buildGraph(catalog), [catalog])
  const [manual, setManual] = useState({})
  const [view, setView] = useState({ x: 24, y: 54, k: 0.8 })
  const [selectedNodeId, setSelectedNodeId] = useState('')
  const [selectedRelId, setSelectedRelId] = useState('')
  const [hoverRelId, setHoverRelId] = useState('')
  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState('all')
  const [panning, setPanning] = useState(false)
  const containerRef = useRef(null)
  const dragRef = useRef(null)

  const nodes = useMemo(() => layout.nodes.map((node) => ({ ...node, x: manual[node.id]?.x ?? node.x, y: manual[node.id]?.y ?? node.y })), [layout, manual])
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const edges = useMemo(() => layout.relationships.map((rel) => edgeGeometry(rel, nodeById)).filter(Boolean), [layout.relationships, nodeById])
  const relById = useMemo(() => new Map(layout.relationships.map((rel) => [rel.id, rel])), [layout.relationships])

  const kindCounts = useMemo(() => {
    const counts = { all: layout.relationships.length }
    for (const kind of KIND_ORDER) counts[kind] = layout.relationships.filter((rel) => rel.kind === kind).length
    return counts
  }, [layout.relationships])

  const normalizedQuery = lower(query)
  const searchMatchIds = useMemo(() => {
    if (!normalizedQuery) return null
    return new Set(nodes.filter((node) => node.searchText.includes(normalizedQuery)).map((node) => node.id))
  }, [nodes, normalizedQuery])

  const filteredEdges = useMemo(() => edges.filter((edge) => kindFilter === 'all' || edge.kind === kindFilter), [edges, kindFilter])
  const kindNodeIds = useMemo(() => {
    if (kindFilter === 'all') return null
    const ids = new Set()
    for (const edge of filteredEdges) { ids.add(edge.fromId); ids.add(edge.toId) }
    return ids
  }, [filteredEdges, kindFilter])

  const activeRelId = hoverRelId || selectedRelId
  const focus = useMemo(() => {
    if (activeRelId) {
      const rel = relById.get(activeRelId)
      if (rel) return { nodeIds: new Set([rel.fromId, rel.toId]), edgeIds: new Set([rel.id]) }
    }
    if (selectedNodeId) {
      const edgeIds = new Set()
      const nodeIds = new Set([selectedNodeId])
      for (const rel of layout.relationships) {
        if (rel.fromId === selectedNodeId || rel.toId === selectedNodeId) {
          edgeIds.add(rel.id); nodeIds.add(rel.fromId); nodeIds.add(rel.toId)
        }
      }
      return { nodeIds, edgeIds }
    }
    return null
  }, [activeRelId, selectedNodeId, relById, layout.relationships])

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null
  const selectedRel = selectedRelId ? relById.get(selectedRelId) || null : null

  function fitView() {
    const el = containerRef.current
    if (!el) return
    const width = el.clientWidth, height = el.clientHeight
    if (!width || !height) return
    const top = 56, bottom = 34
    const availableW = Math.max(120, width - 48)
    const availableH = Math.max(120, height - top - bottom - 20)
    const k = clamp(Math.min(availableW / layout.worldW, availableH / layout.worldH), 0.18, 1.25)
    setView({ k, x: (width - layout.worldW * k) / 2, y: top + (availableH - layout.worldH * k) / 2 })
  }

  function zoomAt(px, py, factor) {
    setView((previous) => {
      const k = clamp(previous.k * factor, 0.18, 3)
      const ratio = k / previous.k
      return { k, x: px - (px - previous.x) * ratio, y: py - (py - previous.y) * ratio }
    })
  }

  function zoomBy(factor) {
    const el = containerRef.current
    if (!el) return
    zoomAt(el.clientWidth / 2, el.clientHeight / 2, factor)
  }

  function autoArrange() {
    setManual({})
    setSelectedRelId('')
    requestAnimationFrame(() => fitView())
  }

  function chooseKind(kind) {
    setKindFilter(kind)
    setHoverRelId('')
    if (selectedRelId && kind !== 'all' && relById.get(selectedRelId)?.kind !== kind) setSelectedRelId('')
  }

  function focusMatches() {
    if (!searchMatchIds || !searchMatchIds.size) return
    const matched = nodes.filter((node) => searchMatchIds.has(node.id))
    const minX = Math.min(...matched.map((node) => node.x)) - 30
    const minY = Math.min(...matched.map((node) => node.y)) - 30
    const maxX = Math.max(...matched.map((node) => node.x + node.w)) + 30
    const maxY = Math.max(...matched.map((node) => node.y + node.h)) + 30
    const el = containerRef.current
    if (!el) return
    const width = el.clientWidth, height = el.clientHeight
    const top = 56, bottom = 34
    const k = clamp(Math.min((width - 48) / (maxX - minX), (height - top - bottom - 20) / (maxY - minY)), 0.3, 1.6)
    setView({ k, x: (width - (maxX - minX) * k) / 2 - minX * k, y: top + (height - top - bottom - 20 - (maxY - minY) * k) / 2 - minY * k })
  }

  useEffect(() => {
    setManual({}); setSelectedNodeId(''); setSelectedRelId(''); setHoverRelId(''); setQuery(''); setKindFilter('all'); setPanning(false); dragRef.current = null
    const el = containerRef.current
    let fitted = false
    const frame = requestAnimationFrame(() => { if (el?.clientWidth) { fitView(); fitted = true } })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (!fitted && el?.clientWidth) { fitView(); fitted = true } })
    if (observer && el) observer.observe(el)
    return () => { cancelAnimationFrame(frame); observer?.disconnect() }
    // Deliberately refit only when the graph topology changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.key])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return undefined
    const onWheel = (event) => {
      if (event.target.closest?.('[data-kds-graph-overlay]')) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, event.deltaY < 0 ? 1.12 : 1 / 1.12)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function startPointer(event) {
    if (event.button !== 0) return
    if (event.target.closest?.('[data-kds-graph-overlay]')) return
    if (event.target.closest?.('[data-kds-graph-edge]')) return
    const nodeEl = event.target.closest?.('[data-kds-graph-node]')
    if (nodeEl) {
      const id = nodeEl.getAttribute('data-kds-node-id')
      const node = nodeById.get(id)
      if (!node) return
      setSelectedNodeId(id)
      setSelectedRelId('')
      dragRef.current = { mode: 'node', id, startX: event.clientX, startY: event.clientY, originalX: node.x, originalY: node.y, moved: false }
    } else {
      setSelectedNodeId('')
      setSelectedRelId('')
      dragRef.current = { mode: 'pan', startX: event.clientX, startY: event.clientY, originalX: view.x, originalY: view.y, moved: false }
      setPanning(true)
    }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* pointer capture unavailable */ }
  }

  function movePointer(event) {
    const drag = dragRef.current
    if (!drag) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true
    if (drag.mode === 'pan') {
      setView((previous) => ({ ...previous, x: drag.originalX + dx, y: drag.originalY + dy }))
    } else {
      const node = nodeById.get(drag.id)
      if (!node) return
      setManual((previous) => ({
        ...previous,
        [drag.id]: {
          x: clamp(drag.originalX + dx / view.k, 8, Math.max(8, layout.worldW - node.w - 8)),
          y: clamp(drag.originalY + dy / view.k, 8, Math.max(8, layout.worldH - node.h - 8)),
        },
      }))
    }
  }

  function endPointer(event) {
    dragRef.current = null
    setPanning(false)
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* pointer capture unavailable */ }
  }

  function selectRelation(id) {
    setSelectedRelId(id)
    setSelectedNodeId('')
  }

  if (!layout.nodes.length) {
    return <div className="kds-graph kds-graph-empty"><Empty icon="database" title={tr('graphNoTablesTitle')}>{tr('graphNoTablesBody')}</Empty></div>
  }

  const incident = selectedNode ? layout.relationships.filter((rel) => rel.fromId === selectedNode.id || rel.toId === selectedNode.id) : []
  const zoomPercent = Math.round(view.k * 100)
  const searchCount = searchMatchIds ? searchMatchIds.size : null

  return (
    <div className="kds-graph-wrap">
      <div className="kds-graph-toolbar" data-kds-graph-overlay onPointerDown={stopPointer}>
        <div className="kds-graph-search">
          <Icon name="search" size={14} />
          <TextInput value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') focusMatches() }} placeholder={tr('graphSearchPlaceholder')} aria-label={tr('graphSearchPlaceholder')} />
          {query ? <button type="button" className="kds-graph-search-clear" aria-label={tr('close')} onClick={() => setQuery('')}><Icon name="close" size={12} /></button> : null}
        </div>
        <div className="kds-graph-kind-chips" role="group" aria-label={tr('graphRelationTypes')}>
          <button type="button" className={`kds-graph-chip ${kindFilter === 'all' ? 'is-active' : ''}`} onClick={() => chooseKind('all')}>
            <span>{tr('graphAllRelations')}</span><small>{kindCounts.all}</small>
          </button>
          {KIND_ORDER.filter((kind) => kindCounts[kind]).map((kind) => (
            <button key={kind} type="button" className={`kds-graph-chip ${kindFilter === kind ? 'is-active' : ''}`} onClick={() => chooseKind(kind)} title={tr(KIND_META[kind].labelKey)}>
              <i style={{ background: KIND_META[kind].color }} /><span>{tr(KIND_META[kind].labelKey)}</span><small>{kindCounts[kind]}</small>
            </button>
          ))}
        </div>
        <div className="kds-graph-toolbar-spacer" />
        {query ? <span className="kds-graph-match-count">{searchCount ? tr('graphMatches', { count: searchCount }) : tr('graphNoMatches')}{searchCount ? <em> ↵</em> : null}</span> : null}
        <Button size="sm" kind="ghost" icon="refresh" onClick={autoArrange}>{tr('graphAutoArrange')}</Button>
      </div>

      <div
        ref={containerRef}
        className={`kds-graph ${panning ? 'is-panning' : ''}`}
        onPointerDown={startPointer}
        onPointerMove={movePointer}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onLostPointerCapture={() => { dragRef.current = null; setPanning(false) }}
        onDoubleClick={(event) => {
          if (event.target.closest?.('[data-kds-graph-overlay]')) return
          const nodeEl = event.target.closest?.('[data-kds-graph-node]')
          if (!nodeEl) return
          const node = nodeById.get(nodeEl.getAttribute('data-kds-node-id'))
          if (node) onOpenTable?.(node)
        }}
      >
        <div className="kds-graph-canvas" style={{ width: layout.worldW, height: layout.worldH, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          {layout.clusters.map((cluster) => (
            <div key={cluster.id} className="kds-graph-cluster" style={{ left: cluster.x, top: cluster.y, width: cluster.w, height: cluster.h, '--cluster-color': cluster.color }}>
              <div className="kds-graph-cluster-head">
                <i style={{ background: cluster.color }} />
                <strong title={cluster.name}>{cluster.name}</strong>
                <span>{tr('graphTableCount', { count: cluster.count })}</span>
              </div>
            </div>
          ))}

          <svg className="kds-graph-edges" width={layout.worldW} height={layout.worldH} viewBox={`0 0 ${layout.worldW} ${layout.worldH}`} aria-hidden="true">
            <defs>
              {KIND_ORDER.map((kind) => (
                <marker key={kind} id={`kds-graph-arrow-${kind}`} viewBox="0 0 8 6" refX="7.3" refY="3" markerWidth="7" markerHeight="5" orient="auto-start-reverse" markerUnits="strokeWidth">
                  <path d="M0,0 L8,3 L0,6 Z" style={{ fill: KIND_META[kind].color }} />
                </marker>
              ))}
            </defs>
            {filteredEdges.map((edge) => {
              const dim = Boolean(focus && !focus.edgeIds.has(edge.id))
                || Boolean(searchMatchIds && !searchMatchIds.has(edge.fromId) && !searchMatchIds.has(edge.toId))
              const active = activeRelId === edge.id
              const labelWidth = Math.max(34, edge.tag.length * 5.7 + 12)
              return (
                <g key={edge.id} data-kds-graph-edge="true" className={`kds-graph-edge ${active ? 'is-active' : ''} ${dim ? 'is-dim' : ''}`}
                  onPointerDown={stopPointer} onPointerEnter={() => setHoverRelId(edge.id)} onPointerLeave={() => setHoverRelId('')}
                  onClick={(event) => { event.stopPropagation(); selectRelation(edge.id) }} style={{ '--edge-color': edge.color, color: edge.color }}>
                  <path className="kds-graph-edge-hit" d={edge.path} fill="none" stroke="transparent" strokeWidth="14" />
                  <path className="kds-graph-edge-line" d={edge.path} fill="none" markerEnd={`url(#kds-graph-arrow-${edge.kind || 'inferred'})`} strokeDasharray={edge.dash} />
                  <g className="kds-graph-edge-tag" transform={`translate(${r2(edge.labelX - labelWidth / 2)}, ${r2(edge.labelY - 9)})`}>
                    <rect width={labelWidth} height="18" rx="5" />
                    <text x={labelWidth / 2} y="12.4" textAnchor="middle">{edge.tag}</text>
                  </g>
                </g>
              )
            })}
          </svg>

          {nodes.map((node) => {
            const dim = Boolean(focus && !focus.nodeIds.has(node.id))
              || Boolean(searchMatchIds && !searchMatchIds.has(node.id))
              || Boolean(kindNodeIds && !kindNodeIds.has(node.id))
            return (
              <div
                key={node.id} data-kds-graph-node="true" data-kds-node-id={node.id} tabIndex={0}
                className={`kds-graph-node ${selectedNodeId === node.id ? 'is-selected' : ''} ${dim ? 'is-dim' : ''}`}
                style={{ left: node.x, top: node.y, width: node.w, height: node.h, '--node-color': node.color }}
                role="button" aria-label={`${node.dbName} · ${node.table}`}
                title={`${node.dbName} · ${node.table}${node.rowCount != null ? ` · ${node.rowCount.toLocaleString()} ${tr('graphRows')}` : ''}`}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedNodeId(node.id); setSelectedRelId('') } }}
              >
                <div className="kds-graph-node-head">
                  <span className="kds-graph-node-mark"><Icon name="table" size={13} /></span>
                  <span className="kds-graph-node-title"><strong>{node.table}</strong><small>{node.dbName}</small></span>
                </div>
                <div className="kds-graph-node-cols">
                  {node.visibleColumns.map((column) => (
                    <div key={column.name} className={`kds-graph-col ${column.isEndpoint ? 'is-endpoint' : ''}`}>
                      <span className="kds-graph-col-glyph">
                        {column.pk ? <Icon name="key" size={10} /> : column.fk ? <Icon name="link" size={10} /> : <i />}
                      </span>
                      <span className="kds-graph-col-name" title={column.name}>{column.name}</span>
                      {column.isEndpoint ? <span className="kds-graph-col-role">{column.outgoing && column.incoming ? '↔' : column.outgoing ? '→' : '←'}</span> : null}
                      {column.pk ? <span className="kds-graph-col-pk">PK</span> : null}
                      <span className="kds-graph-col-type">{shortType(column.type)}</span>
                    </div>
                  ))}
                </div>
                {node.hiddenCount ? <div className="kds-graph-node-foot">{tr('graphMoreColumns', { count: node.hiddenCount })}</div> : null}
              </div>
            )
          })}
        </div>

        <div className="kds-graph-hint">拖动画布平移 · 滚轮缩放 · 拖动表卡片调整位置 · 点击节点或连线查看详情</div>
        {!layout.relationships.length ? <div className="kds-graph-no-rel">{tr('graphNoRelationshipsGraph')}</div> : null}
        <div className="kds-graph-zoom" data-kds-graph-overlay onPointerDown={stopPointer}>
          <button type="button" aria-label={tr('graphZoomOut')} title={tr('graphZoomOut')} onClick={() => zoomBy(1 / 1.2)}>−</button>
          <span title={tr('graphZoomLevel')}>{zoomPercent}%</span>
          <button type="button" aria-label={tr('graphZoomIn')} title={tr('graphZoomIn')} onClick={() => zoomBy(1.2)}>+</button>
          <button type="button" className="kds-graph-fit" onClick={fitView} title={tr('graphFitView')}>{tr('graphFitView')}</button>
        </div>

        {selectedNode || selectedRel ? (
          <aside className="kds-graph-inspector" data-kds-graph-overlay onPointerDown={stopPointer}>
            <div className="kds-graph-inspector-head">
              {selectedRel ? <span className="kds-graph-inspector-kicker">{tr('graphRelationshipDetails')}</span> : <span className="kds-graph-inspector-kicker">{tr('graphTableDetails')}</span>}
              <button type="button" className="kds-graph-inspector-close" aria-label={tr('close')} onClick={() => { setSelectedNodeId(''); setSelectedRelId('') }}><Icon name="close" size={14} /></button>
            </div>
            {selectedNode && !selectedRel ? (
              <>
                <div className="kds-graph-inspector-title"><span className="kds-graph-node-mark"><Icon name="table" size={14} /></span><strong>{selectedNode.table}</strong></div>
                <div className="kds-graph-inspector-sub">{selectedNode.dbName} · {selectedNode.columns.length} {tr('graphColumns').toLowerCase()}{selectedNode.rowCount != null ? ` · ${selectedNode.rowCount.toLocaleString()} ${tr('graphRows')}` : ''}</div>
                <div className="kds-graph-inspector-actions">
                  <Button size="sm" kind="primary" icon="table" onClick={() => onOpenTable?.(selectedNode)}>{tr('graphOpenData')}</Button>
                </div>
                <div className="kds-graph-inspector-section">{tr('graphColumns')}<span>{selectedNode.columns.length}</span></div>
                <div className="kds-graph-inspector-cols">
                  {selectedNode.columns.map((column) => (
                    <div key={column.name} className={`kds-graph-inspector-col ${column.pk ? 'is-pk' : ''}`}>
                      <span className="kds-graph-col-name" title={column.name}>{column.name}</span>
                      {column.pk ? <span className="kds-graph-col-pk">PK</span> : null}
                      {column.fk ? <span className="kds-graph-col-pk is-fk">FK</span> : null}
                      <span className="kds-graph-col-type">{column.type || ''}</span>
                    </div>
                  ))}
                </div>
                <div className="kds-graph-inspector-section">{tr('graphRelationships')}<span>{incident.length}</span></div>
                {incident.length ? (
                  <div className="kds-graph-inspector-rels">
                    {incident.map((rel) => {
                      const other = rel.fromId === selectedNode.id ? nodeById.get(rel.toId) : nodeById.get(rel.fromId)
                      return (
                        <button key={rel.id} type="button" className="kds-graph-inspector-rel" onClick={() => selectRelation(rel.id)} style={{ '--edge-color': metaFor(rel.kind).color }}>
                          <i />
                          <span><strong>{other?.table || '?'}</strong><small>{rel.from?.column || '?'} → {rel.to?.column || '?'}</small></span>
                          <em>{tr(metaFor(rel.kind).labelKey)}</em>
                        </button>
                      )
                    })}
                  </div>
                ) : <div className="kds-graph-inspector-empty">{tr('graphNoIncident')}</div>}
              </>
            ) : null}
            {selectedRel ? (() => {
              const fromNode = nodeById.get(selectedRel.fromId)
              const toNode = nodeById.get(selectedRel.toId)
              const meta = metaFor(selectedRel.kind)
              return (
                <>
                  <div className="kds-graph-inspector-title"><i className="kds-graph-kind-dot" style={{ background: meta.color }} /><strong>{tr(meta.labelKey)}</strong><Pill tone="neutral">{selectedRel.crossDatabase ? tr('crossDatabase') : tr('graphSameSource')}</Pill></div>
                  <div className="kds-graph-inspector-kv"><span>{tr('graphCardinality')}</span><strong>{CARDINALITY_GLYPH[selectedRel.cardinality] || selectedRel.cardinality || '—'}</strong></div>
                  {Number.isFinite(Number(selectedRel.confidence)) && selectedRel.kind !== 'foreign_key' ? <div className="kds-graph-inspector-kv"><span>{tr('graphConfidence')}</span><strong>{Math.round(Number(selectedRel.confidence) * 100)}%</strong></div> : null}
                  {selectedRel.via ? <div className="kds-graph-inspector-via"><span>{tr('graphVia')}</span><code>{selectedRel.via.table}</code><small>{selectedRel.via.columns?.join(' + ')}</small></div> : null}
                  <div className="kds-graph-inspector-endpoint">
                    <small>{tr('graphFrom')}</small>
                    <strong>{fromNode?.table}.{selectedRel.from?.column}</strong>
                    <span>{fromNode?.dbName}</span>
                    {fromNode ? <button type="button" onClick={() => onOpenTable?.(fromNode)}>{tr('graphOpenData')} <Icon name="chevronRight" size={11} /></button> : null}
                  </div>
                  <div className="kds-graph-inspector-arrow"><Icon name="chevronRight" size={15} /></div>
                  <div className="kds-graph-inspector-endpoint">
                    <small>{tr('graphTo')}</small>
                    <strong>{toNode?.table}.{selectedRel.to?.column}</strong>
                    <span>{toNode?.dbName}</span>
                    {toNode ? <button type="button" onClick={() => onOpenTable?.(toNode)}>{tr('graphOpenData')} <Icon name="chevronRight" size={11} /></button> : null}
                  </div>
                </>
              )
            })() : null}
          </aside>
        ) : null}
        {searchMatchIds && !searchCount ? <div className="kds-graph-no-match">{tr('graphNoMatches')}</div> : null}
      </div>
    </div>
  )
}
