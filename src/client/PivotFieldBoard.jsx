import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Icon, Select, TextInput } from './ui.jsx'

const ZONES = ['rows', 'columns', 'values', 'filters']
const FILTER_OPS = ['contains', 'equals', 'notEquals', 'gt', 'gte', 'lt', 'lte', 'notEmpty', 'isEmpty']

function zoneField(item) { return typeof item === 'string' ? item : item?.field }

/**
 * Excel-style PivotTable fields board. Field rows and zone chips are dragged
 * with pointer events (mouse, pen or touch); dropping a chip on another chip
 * inserts before/after it, dropping on a zone appends. The same board is used
 * by the Pivot tab and by the Pivot Chart fields dialog.
 */
export default function PivotFieldBoard({ pivot, columns = [], kinds = {}, onPatch, tr, pushToast, modal = false }) {
  const [query, setQuery] = useState('')
  const [drag, setDrag] = useState(null)
  const [dropHint, setDropHint] = useState(null)
  const [filterDraft, setFilterDraft] = useState({ field: '', op: 'contains', value: '' })
  const dragRef = useRef(null)
  const dropHintRef = useRef(null)
  const applyDropRef = useRef(null)

  const rows = pivot?.rows || []
  const colFields = pivot?.columns || []
  const values = pivot?.values || []
  const filters = pivot?.filters || []
  const visibleFields = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle ? columns.filter((field) => String(field).toLowerCase().includes(needle)) : columns
  }, [columns, query])

  function clearDrag() {
    dragRef.current = null
    dropHintRef.current = null
    setDrag(null)
    setDropHint(null)
  }

  function applyDrop(payload, toZone, targetIndex = null, after = false) {
    if (!payload?.field || !ZONES.includes(toZone)) { clearDrag(); return }
    const field = payload.field
    const next = {
      rows: [...rows], columns: [...colFields],
      values: values.map((item) => ({ ...item })), filters: filters.map((item) => ({ ...item })),
    }
    const sourceZone = payload.fromZone
    const fromIndex = Number.isInteger(payload.fromIndex) ? payload.fromIndex : -1
    let sourceItem = null
    if (sourceZone !== 'fields' && ZONES.includes(sourceZone)) {
      const sourceArray = next[sourceZone]
      let index = fromIndex
      if (index < 0 || index >= sourceArray.length || zoneField(sourceArray[index]) !== field) {
        index = sourceArray.findIndex((entry) => zoneField(entry) === field)
      }
      if (index >= 0) sourceItem = sourceArray.splice(index, 1)[0]
    }

    if (toZone === 'rows' && next.rows.length >= 4 && !next.rows.includes(field)) { pushToast?.(tr('maxRows'), 'info'); clearDrag(); return }
    if (toZone === 'columns' && next.columns.length >= 3 && !next.columns.includes(field)) { pushToast?.(tr('maxCols'), 'info'); clearDrag(); return }

    let index = Number.isInteger(targetIndex) ? targetIndex : null
    if (sourceZone === toZone && fromIndex >= 0 && index != null && fromIndex < index) index -= 1
    const insertAt = index == null ? next[toZone].length : index + (after ? 1 : 0)

    if (toZone === 'rows' || toZone === 'columns') {
      if (!next[toZone].includes(field)) next[toZone].splice(Math.max(0, Math.min(insertAt, next[toZone].length)), 0, field)
    } else if (toZone === 'values') {
      if (!next.values.some((item) => item.field === field)) {
        const item = sourceZone === 'values' && sourceItem ? sourceItem : { field, agg: kinds[field] === 'num' ? 'sum' : 'count' }
        next.values.splice(Math.max(0, Math.min(insertAt, next.values.length)), 0, item)
      }
    } else if (toZone === 'filters') {
      const item = sourceZone === 'filters' && sourceItem ? sourceItem : { field, op: 'contains', value: '' }
      next.filters.splice(Math.max(0, Math.min(insertAt, next.filters.length)), 0, item)
    }
    onPatch(next)
    clearDrag()
  }
  applyDropRef.current = applyDrop

  useEffect(() => {
    if (!drag) return undefined
    const onMove = (event) => {
      const payload = dragRef.current
      if (!payload) return
      event.preventDefault()
      const element = document.elementFromPoint(event.clientX, event.clientY)
      let hint = null
      const chip = element?.closest?.('[data-kds-pivot-chip]')
      if (chip) {
        const zone = chip.getAttribute('data-kds-pivot-chip')
        const index = Number(chip.getAttribute('data-kds-pivot-index'))
        const rect = chip.getBoundingClientRect()
        hint = { zone, index, after: event.clientY > rect.top + rect.height / 2 }
      } else {
        const zoneEl = element?.closest?.('[data-kds-pivot-zone]')
        if (zoneEl) hint = { zone: zoneEl.getAttribute('data-kds-pivot-zone'), index: null, after: false }
      }
      dropHintRef.current = hint
      setDropHint((previous) => {
        if (!previous && !hint) return previous
        if (previous && hint && previous.zone === hint.zone && previous.index === hint.index && previous.after === hint.after) return previous
        return hint
      })
      setDrag((previous) => previous ? { ...previous, x: event.clientX, y: event.clientY } : previous)
    }
    const onUp = () => {
      const payload = dragRef.current
      const hint = dropHintRef.current
      if (payload && hint?.zone) applyDropRef.current?.(payload, hint.zone, hint.index, hint.after)
      else clearDrag()
    }
    const onKey = (event) => { if (event.key === 'Escape') clearDrag() }
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [drag?.field, drag?.fromZone, drag?.fromIndex])

  if (!pivot) return null

  function beginPointerDrag(event, payload) {
    if (event.button !== 0) return
    if (event.target.closest?.('button, input, select, textarea, a, option')) return
    event.preventDefault()
    dragRef.current = payload
    setDrag({ ...payload, x: event.clientX, y: event.clientY })
    setDropHint(null)
  }

  function removeAt(zone, index) { onPatch({ [zone]: (pivot[zone] || []).filter((_, i) => i !== index) }) }

  function setValueAgg(index, agg) { onPatch({ values: values.map((item, i) => i === index ? { ...item, agg } : item) }) }
  function patchFilter(index, patch) { onPatch({ filters: filters.map((item, i) => i === index ? { ...item, ...patch } : item) }) }

  function addFilter() {
    if (!filterDraft.field) return
    const op = filterDraft.op
    const emptyOp = ['notEmpty', 'isEmpty'].includes(op)
    if (!emptyOp && filterDraft.value.trim() === '') { pushToast?.(tr('filterValue'), 'info'); return }
    const next = { field: filterDraft.field, op }
    if (!emptyOp) next.value = filterDraft.value
    onPatch({ filters: [...filters, next] })
    setFilterDraft((previous) => ({ ...previous, value: '' }))
  }

  function chipClass(zone, index, base) {
    const hint = dropHint?.zone === zone && dropHint?.index === index
    return `${base} ${hint ? (dropHint.after ? 'is-drop-after' : 'is-drop-before') : ''} ${drag ? 'is-drag-active' : ''}`
  }

  function dragProps(payload) {
    return { onPointerDown: (event) => beginPointerDrag(event, payload) }
  }

  const dropProps = (zone) => ({ 'data-kds-pivot-zone': zone })

  return (
    <div className={`kds-pivot-board ${modal ? 'is-modal' : ''} ${drag ? 'is-dragging' : ''}`}>
      <div className="kds-pivot-board-fields">
        <div className="kds-panel-head">
          <span>{tr('fields')}</span>
          <span className="kds-panel-count">{query.trim() ? `${visibleFields.length}/${columns.length}` : columns.length}</span>
        </div>
        <div className="kds-pivot-field-search">
          <Icon name="search" size={13} />
          <TextInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr('fieldSearchPlaceholder')} aria-label={tr('fieldSearchPlaceholder')} />
          {query ? <button type="button" aria-label={tr('close')} onClick={() => setQuery('')}><Icon name="close" size={11} /></button> : null}
        </div>
        <div className="kds-field-list">
          {visibleFields.map((field) => (
            <div key={field} className="kds-field-row kds-draggable-field" title={tr('dragFieldHint')} {...dragProps({ field, fromZone: 'fields' })}>
              <span className="kds-pivot-grip" aria-hidden="true">⋮⋮</span>
              <span className={`kds-field-kind kds-kind-${kinds[field] || 'text'}`} title={kinds[field]}>{kinds[field] === 'num' ? '#' : kinds[field] === 'date' ? 'D' : 'T'}</span>
              <span className="kds-field-name" title={field}>{field}</span>
              <div className="kds-field-actions">
                <button type="button" title={tr('addToRows')} onClick={() => applyDrop({ field, fromZone: 'fields' }, 'rows')}>{tr('rowShort')}</button>
                <button type="button" title={tr('addToColumns')} onClick={() => applyDrop({ field, fromZone: 'fields' }, 'columns')}>{tr('columnShort')}</button>
                <button type="button" title={tr('addToValues')} onClick={() => applyDrop({ field, fromZone: 'fields' }, 'values')}>Σ</button>
              </div>
            </div>
          ))}
          {!columns.length ? <div className="kds-side-hint">{tr('runQueryForFields')}</div> : null}
          {columns.length > 0 && !visibleFields.length ? <div className="kds-side-hint">{tr('noMatchingFields')}</div> : null}
        </div>
      </div>

      <div className="kds-pivot-board-zones kds-pivot-zones">
        <div className={`kds-zone ${dropHint?.zone === 'rows' ? 'is-dragover' : ''}`} {...dropProps('rows')}>
          <div className="kds-zone-title"><span>{tr('rowsZone')}</span><small>{tr('pivotRowsCount', { count: rows.length, max: 4 })}</small></div>
          {rows.length ? rows.map((field, index) => (
            <div key={field} className={chipClass('rows', index, 'kds-zone-chip')} data-kds-pivot-chip="rows" data-kds-pivot-index={index} {...dragProps({ field, fromZone: 'rows', fromIndex: index })}>
              <span className="kds-pivot-grip" aria-hidden="true">⋮⋮</span><span title={field}>{field}</span>
              <button type="button" aria-label={tr('remove')} onClick={() => removeAt('rows', index)}><Icon name="close" size={11} /></button>
            </div>
          )) : <div className="kds-zone-empty">{tr('dropRowsHint')}</div>}
        </div>

        <div className={`kds-zone ${dropHint?.zone === 'columns' ? 'is-dragover' : ''}`} {...dropProps('columns')}>
          <div className="kds-zone-title"><span>{tr('columnsZone')}</span><small>{tr('pivotColumnsCount', { count: colFields.length, max: 3 })}</small></div>
          {colFields.length ? colFields.map((field, index) => (
            <div key={field} className={chipClass('columns', index, 'kds-zone-chip')} data-kds-pivot-chip="columns" data-kds-pivot-index={index} {...dragProps({ field, fromZone: 'columns', fromIndex: index })}>
              <span className="kds-pivot-grip" aria-hidden="true">⋮⋮</span><span title={field}>{field}</span>
              <button type="button" aria-label={tr('remove')} onClick={() => removeAt('columns', index)}><Icon name="close" size={11} /></button>
            </div>
          )) : <div className="kds-zone-empty">{tr('dropColumnsHint')}</div>}
        </div>

        <div className={`kds-zone ${dropHint?.zone === 'values' ? 'is-dragover' : ''}`} {...dropProps('values')}>
          <div className="kds-zone-title"><span>{tr('valuesZone')}</span><small>{values.length}</small></div>
          {values.length ? values.map((value, index) => (
            <div key={`${value.field}:${index}`} className={chipClass('values', index, 'kds-value-chip')} data-kds-pivot-chip="values" data-kds-pivot-index={index} {...dragProps({ field: value.field, fromZone: 'values', fromIndex: index })}>
              <span className="kds-pivot-grip" aria-hidden="true">⋮⋮</span><span title={value.field}>{value.field}</span>
              <select value={value.agg || 'sum'} onChange={(event) => setValueAgg(index, event.target.value)} aria-label={tr('aggregation')}>{['sum', 'avg', 'count', 'min', 'max', 'countDistinct'].map((agg) => <option key={agg} value={agg}>{tr('agg_' + agg)}</option>)}</select>
              <button type="button" aria-label={tr('remove')} onClick={() => removeAt('values', index)}><Icon name="close" size={11} /></button>
            </div>
          )) : <div className="kds-zone-empty">{tr('dropValuesHint')}</div>}
        </div>

        <div className={`kds-zone ${dropHint?.zone === 'filters' ? 'is-dragover' : ''}`} {...dropProps('filters')}>
          <div className="kds-zone-title"><span>{tr('filtersZone')}</span><small>{filters.length}</small></div>
          {filters.length ? filters.map((filter, index) => (
            <div key={`${filter.field}:${index}`} className={chipClass('filters', index, 'kds-pivot-filter-item')} data-kds-pivot-chip="filters" data-kds-pivot-index={index} {...dragProps({ field: filter.field, fromZone: 'filters', fromIndex: index })}>
              <div className="kds-pivot-filter-line">
                <span className="kds-pivot-grip" aria-hidden="true">⋮⋮</span><span className="kds-pivot-filter-field" title={filter.field}>{filter.field}</span>
                <button type="button" aria-label={tr('remove')} onClick={() => removeAt('filters', index)}><Icon name="close" size={11} /></button>
              </div>
              <div className="kds-pivot-filter-line">
                <Select value={filter.op || 'contains'} onChange={(event) => patchFilter(index, { op: event.target.value })} aria-label={tr('filterOperator')}>{FILTER_OPS.map((op) => <option key={op} value={op}>{tr('pivotop_' + op)}</option>)}</Select>
                {!['notEmpty', 'isEmpty'].includes(filter.op || 'contains') ? <TextInput value={filter.value ?? ''} placeholder={tr('filterValue')} onChange={(event) => patchFilter(index, { value: event.target.value })} aria-label={tr('filterValue')} /> : null}
              </div>
            </div>
          )) : <div className="kds-zone-empty">{tr('dropFiltersHint')}</div>}
          <div className="kds-filter-add">
            <Select value={filterDraft.field} onChange={(event) => setFilterDraft((previous) => ({ ...previous, field: event.target.value }))} aria-label={tr('filterField')}><option value="">{tr('filterField')}</option>{columns.map((field) => <option key={field} value={field}>{field}</option>)}</Select>
            <Select value={filterDraft.op} onChange={(event) => setFilterDraft((previous) => ({ ...previous, op: event.target.value }))} aria-label={tr('filterOperator')}>{FILTER_OPS.map((op) => <option key={op} value={op}>{tr('pivotop_' + op)}</option>)}</Select>
            {!['notEmpty', 'isEmpty'].includes(filterDraft.op) ? <TextInput value={filterDraft.value} placeholder={tr('filterValue')} onChange={(event) => setFilterDraft((previous) => ({ ...previous, value: event.target.value }))} aria-label={tr('filterValue')} /> : null}
            <Button size="sm" icon="plus" onClick={addFilter} disabled={!filterDraft.field}>{tr('add')}</Button>
          </div>
        </div>

        <div className="kds-pivot-drag-hint"><Icon name="info" size={11} /><span>{tr('pivotDragHint')}</span></div>
      </div>
      {drag ? (
        <div className="kds-pivot-drag-ghost" style={{ left: drag.x + 14, top: drag.y + 14 }}>
          <span className="kds-pivot-grip" aria-hidden="true">⋮⋮</span>{drag.field}
        </div>
      ) : null}
    </div>
  )
}
