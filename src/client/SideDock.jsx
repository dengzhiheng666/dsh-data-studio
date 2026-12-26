import { useCallback, useEffect, useState } from 'react'
import { Icon } from './ui.jsx'

const STORE_PREFIX = 'dsh-data-studio.side-dock.'
const memory = new Map()

function readCollapsed(key) {
  const storageKey = STORE_PREFIX + key
  try {
    const value = window.localStorage.getItem(storageKey)
    if (value != null) return value === '1'
  } catch { /* storage may be unavailable in privacy-restricted hosts */ }
  return memory.get(storageKey) === true
}

function writeCollapsed(key, value) {
  const storageKey = STORE_PREFIX + key
  memory.set(storageKey, value)
  try { window.localStorage.setItem(storageKey, value ? '1' : '0') } catch { /* keep the in-memory preference */ }
}

/**
 * Per-workspace right-dock state. Preferences live in localStorage so switching
 * tabs, HMR reloads and reopening the right sidebar keep the chosen layout.
 */
export function useSideDock(key) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(key))
  useEffect(() => { writeCollapsed(key, collapsed) }, [key, collapsed])
  const toggle = useCallback(() => setCollapsed((value) => !value), [])
  return [collapsed, toggle]
}

/** Small arrow button that collapses an expanded dock; the collapsed dock shows a vertical expand tab. */
export function DockToggle({ collapsed, onToggle, label, tr }) {
  const actionLabel = collapsed ? tr('expandSettingsPanel') : tr('collapseSettingsPanel')
  return (
    <button type="button" className={`kds-dock-toggle ${collapsed ? 'is-collapsed' : ''}`} onClick={onToggle} aria-label={actionLabel} aria-expanded={!collapsed} title={actionLabel}>
      <Icon name="chevronRight" size={14} className="kds-dock-chevron" />
      {collapsed ? <span className="kds-dock-rail-label">{label}</span> : null}
    </button>
  )
}
