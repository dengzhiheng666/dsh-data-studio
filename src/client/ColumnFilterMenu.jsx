import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Icon, Select, Spinner } from './ui.jsx'

const TEXT_OPS = ['contains', 'notContains', 'startsWith', 'endsWith', 'eq', 'neq', 'isNull', 'notNull']
const RANGE_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'isNull', 'notNull']
const NO_VALUE_OPS = new Set(['isNull', 'notNull'])

function valueKey(value) {
  if (value === null || value === undefined) return '\u0000NULL'
  return `${typeof value}:${String(value)}`
}

function valueLabel(value, tr) {
  if (value === null || value === undefined) return tr('filterBlanks')
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  return String(value)
}

function filterSummary(filter, tr) {
  if (!filter) return ''
  if (filter.op === 'in') return tr('filterValueCount', { count: filter.values?.length || 0 })
  if (filter.op === 'between') return `${filter.value ?? ''} ${tr('and')} ${filter.value2 ?? ''}`
  if (NO_VALUE_OPS.has(filter.op)) return tr('filterop_' + filter.op)
  return `${tr('filterop_' + filter.op)} ${filter.value ?? ''}`.trim()
}

export function menuThemeVars() {
  const roots = Array.from(document.querySelectorAll('.kds-root[data-kds-root="true"]'))
  const root = roots.find((node) => node.getBoundingClientRect().width > 0) || roots[0]
  if (!root) return {}
  const computed = getComputedStyle(root)
  const vars = {}
  for (const name of ['--kds-bg', '--kds-surface', '--kds-surface-2', '--kds-border', '--kds-border-strong', '--kds-text', '--kds-text-2', '--kds-accent', '--kds-accent-soft', '--kds-accent-line', '--kds-danger']) {
    const value = computed.getPropertyValue(name).trim()
    if (value) vars[name] = value
  }
  return vars
}

/**
 * Excel-style column filter: searchable checklist of distinct values, quick
 * A→Z / Z→A sorting, a collapsible advanced operator editor, and a footer with
 * Clear / Apply. Rendered in a portal so wide tables never clip the menu.
 */
export default function ColumnFilterMenu({ anchor, column, isNumeric, isDate, filter, sortDir, loadValues, onApply, onClear, onSort, onClose, tr }) {
  const menuRef = useRef(null)
  const searchRef = useRef(null)
  const selectAllRef = useRef(null)
  const touchedRef = useRef(false)
  const initialValueFilter = filter && filter.op === 'in' ? filter : null
  const [valueSearch, setValueSearch] = useState('')
  const [options, setOptions] = useState([])
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [retryTick, setRetryTick] = useState(0)
  const [selectedKeys, setSelectedKeys] = useState(() => new Set((initialValueFilter?.values || []).map(valueKey)))
  const [selectedMap, setSelectedMap] = useState(() => new Map((initialValueFilter?.values || []).map((value) => [valueKey(value), value])))
  const [touched, setTouched] = useState(false)
  const advancedInitial = filter && filter.op !== 'in' ? filter : null
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(advancedInitial))
  const [advancedOp, setAdvancedOp] = useState(advancedInitial?.op || ((isNumeric || isDate) ? 'eq' : 'contains'))
  const [advancedValue, setAdvancedValue] = useState(advancedInitial?.value ?? '')
  const [advancedValue2, setAdvancedValue2] = useState(advancedInitial?.value2 ?? '')
  const [advancedError, setAdvancedError] = useState('')
  const ops = useMemo(() => ((isNumeric || isDate) ? RANGE_OPS : TEXT_OPS), [isNumeric, isDate])
  const [position, setPosition] = useState(() => ({ left: 8, top: 8 }))
  const WIDTH = 344

  useEffect(() => {
    touchedRef.current = false
    setTouched(false)
    const node = searchRef.current
    if (node) node.focus()
  }, [])

  useEffect(() => {
    const place = () => {
      const width = Math.min(WIDTH, window.innerWidth - 16)
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor?.left ?? 8))
      const estimated = 460
      let top = (anchor?.bottom ?? 8) + 4
      if (top + estimated > window.innerHeight - 8 && (anchor?.top ?? 0) - estimated - 4 >= 8) top = (anchor?.top ?? 0) - estimated - 4
      setPosition({ left, top: Math.max(8, top) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor?.left, anchor?.top, anchor?.bottom])

  useEffect(() => {
    const onPointerDown = (event) => {
      if (menuRef.current?.contains(event.target)) return
      if (event.target.closest?.('[data-kds-filter-trigger]')) return
      onClose()
    }
    const onKeyDown = (event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  useEffect(() => {
    let alive = true
    setLoading(true); setLoadError('')
    const timer = setTimeout(async () => {
      try {
        const result = await loadValues(column, valueSearch)
        if (!alive) return
        const values = Array.isArray(result?.values) ? result.values : []
        setOptions(values)
        setTruncated(Boolean(result?.truncated))
        if (!touchedRef.current && !initialValueFilter) {
          setSelectedKeys(new Set(values.map(valueKey)))
          setSelectedMap(new Map(values.map((value) => [valueKey(value), value])))
        } else {
          setSelectedMap((previous) => {
            const next = new Map(previous)
            for (const value of values) {
              const key = valueKey(value)
              if (next.has(key)) next.set(key, value)
            }
            return next
          })
        }
      } catch (error) {
        if (alive) { setLoadError(String(error?.message ?? error)); setOptions([]) }
      } finally {
        if (alive) setLoading(false)
      }
    }, valueSearch.trim() ? 240 : 0)
    return () => { alive = false; clearTimeout(timer) }
  }, [valueSearch, retryTick, loadValues, initialValueFilter, column])

  const optionKeys = useMemo(() => options.map(valueKey), [options])
  const allVisibleSelected = options.length > 0 && optionKeys.every((key) => selectedKeys.has(key))
  const someVisibleSelected = optionKeys.some((key) => selectedKeys.has(key))
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = !allVisibleSelected && someVisibleSelected
  }, [allVisibleSelected, someVisibleSelected])

  function toggleOption(value) {
    const key = valueKey(value)
    touchedRef.current = true
    setTouched(true)
    setSelectedKeys((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
    setSelectedMap((previous) => {
      const next = new Map(previous)
      if (next.has(key)) next.delete(key)
      else next.set(key, value)
      return next
    })
  }

  function toggleAllVisible() {
    touchedRef.current = true
    setTouched(true)
    setSelectedKeys((previous) => {
      const next = new Set(previous)
      for (const value of options) {
        const key = valueKey(value)
        if (allVisibleSelected) next.delete(key)
        else next.add(key)
      }
      return next
    })
    setSelectedMap((previous) => {
      const next = new Map(previous)
      for (const value of options) {
        const key = valueKey(value)
        if (allVisibleSelected) next.delete(key)
        else next.set(key, value)
      }
      return next
    })
  }

  function applyValues() {
    if (!touchedRef.current) {
      if (initialValueFilter) { onClose(); return }
      onClear(); return
    }
    if (!valueSearch.trim() && !truncated && options.length > 0 && options.every((value) => selectedKeys.has(valueKey(value))) && selectedKeys.size === options.length) {
      onClear(); return
    }
    const values = []
    for (const key of selectedKeys) {
      if (selectedMap.has(key)) values.push(selectedMap.get(key))
    }
    onApply({ op: 'in', values })
  }

  function applyAdvanced() {
    const needsValue = !NO_VALUE_OPS.has(advancedOp)
    if (needsValue && String(advancedValue).trim() === '') { setAdvancedError(tr('filterValueRequired')); return }
    if (advancedOp === 'between' && String(advancedValue2).trim() === '') { setAdvancedError(tr('filterValueRequired')); return }
    setAdvancedError('')
    onApply({ op: advancedOp, value: needsValue ? advancedValue : '', value2: advancedOp === 'between' ? advancedValue2 : '' })
  }

  const menu = (
    <div ref={menuRef} className="kds-filter-menu" style={{ left: position.left, top: position.top, width: Math.min(WIDTH, window.innerWidth - 16), ...menuThemeVars() }} role="dialog" aria-label={tr('filterByColumn', { column })}>
      <div className="kds-filter-menu-head">
        <div className="kds-filter-menu-title"><Icon name="filter" size={13} /><strong title={column}>{column}</strong></div>
        <button type="button" className="kds-filter-menu-close" onClick={onClose} aria-label={tr('close')} title={tr('close')}><Icon name="close" size={14} /></button>
      </div>
      <div className="kds-filter-sort-row">
        <button type="button" className={`kds-filter-sort ${sortDir === 1 ? 'is-active' : ''}`} onClick={() => onSort(1)}><span className="kds-filter-sort-glyph">A→Z</span><span>{tr('sortAscending')}</span></button>
        <button type="button" className={`kds-filter-sort ${sortDir === -1 ? 'is-active' : ''}`} onClick={() => onSort(-1)}><span className="kds-filter-sort-glyph">Z→A</span><span>{tr('sortDescending')}</span></button>
      </div>
      <div className="kds-filter-menu-divider" />
      <div className="kds-filter-values-head">
        <span>{tr('filterByValues')}</span>
        {filter ? <span className="kds-filter-current" title={filterSummary(filter, tr)}>{filterSummary(filter, tr)}</span> : null}
      </div>
      <div className="kds-filter-value-search">
        <Icon name="search" size={13} />
        <input ref={searchRef} value={valueSearch} onChange={(event) => setValueSearch(event.target.value)} placeholder={tr('filterSearchValues')} aria-label={tr('filterSearchValues')} />
        {loading ? <Spinner /> : valueSearch ? <button type="button" aria-label={tr('close')} onClick={() => setValueSearch('')}><Icon name="close" size={11} /></button> : null}
      </div>
      <div className="kds-filter-value-actions">
        <label className="kds-check">
          <input ref={selectAllRef} type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} disabled={!options.length || loading} />
          <span>{tr('filterSelectAll')}</span>
        </label>
        <span className="kds-filter-selected-count">{touched ? tr('filterSelectedCount', { count: selectedKeys.size }) : (initialValueFilter ? filterSummary(filter, tr) : tr('filterAllValues'))}</span>
      </div>
      <div className="kds-filter-value-list" role="group" aria-label={tr('filterByValues')}>
        {loadError ? <div className="kds-filter-value-error"><span>{loadError}</span><Button size="sm" kind="ghost" icon="refresh" onClick={() => setRetryTick((value) => value + 1)}>{tr('retry')}</Button></div> : null}
        {!loadError && loading && !options.length ? <div className="kds-filter-value-loading"><Spinner /><span>{tr('loading')}</span></div> : null}
        {!loadError && !loading && !options.length ? <div className="kds-filter-value-loading">{tr('filterNoValues')}</div> : null}
        {!loadError && options.map((value) => {
          const key = valueKey(value)
          return (
            <label key={key} className="kds-filter-value-option" title={valueLabel(value, tr)}>
              <input type="checkbox" checked={selectedKeys.has(key)} onChange={() => toggleOption(value)} />
              <span className="kds-filter-value-text">{valueLabel(value, tr)}</span>
            </label>
          )
        })}
      </div>
      {truncated ? <div className="kds-filter-value-note">{tr('filterValuesTruncated', { count: options.length })}</div> : null}
      <div className="kds-filter-value-footer">
        <Button size="sm" kind="ghost" icon="close" onClick={onClear} disabled={!filter}>{tr('clearFilter')}</Button>
        <div className="kds-toolbar-spacer" />
        <Button size="sm" kind="ghost" onClick={onClose}>{tr('cancel')}</Button>
        <Button size="sm" kind="primary" icon="check" onClick={applyValues} disabled={loading && !options.length}>{tr('applyFilter')}</Button>
      </div>
      <div className="kds-filter-menu-divider" />
      <button type="button" className="kds-filter-advanced-toggle" onClick={() => setAdvancedOpen((value) => !value)} aria-expanded={advancedOpen}>
        <Icon name="chevronRight" size={13} className={advancedOpen ? 'kds-rot-90' : ''} />
        <span>{tr('filterAdvanced')}</span>
        <small>{tr('filterAdvancedHint')}</small>
      </button>
      {advancedOpen ? (
        <div className="kds-filter-advanced">
          <div className="kds-filter-advanced-row">
            <Select value={advancedOp} onChange={(event) => { setAdvancedOp(event.target.value); setAdvancedError('') }} aria-label={tr('filterOperator')}>{ops.map((op) => <option key={op} value={op}>{tr('filterop_' + op)}</option>)}</Select>
            {!NO_VALUE_OPS.has(advancedOp) ? <input className="kds-input" type={isNumeric ? 'number' : 'text'} value={advancedValue} placeholder={tr('filterValue')} onChange={(event) => { setAdvancedValue(event.target.value); setAdvancedError('') }} aria-label={tr('filterValue')} /> : null}
            {advancedOp === 'between' ? <input className="kds-input" type={isNumeric ? 'number' : 'text'} value={advancedValue2} placeholder={tr('and')} onChange={(event) => { setAdvancedValue2(event.target.value); setAdvancedError('') }} aria-label={tr('and')} /> : null}
          </div>
          {advancedError ? <div className="kds-filter-advanced-error">{advancedError}</div> : null}
          <div className="kds-toolbar-spacer" />
          <Button size="sm" kind="primary" onClick={applyAdvanced}>{tr('applyFilter')}</Button>
        </div>
      ) : null}
    </div>
  )
  return createPortal(menu, document.body)
}

export { filterSummary }
