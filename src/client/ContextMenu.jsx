import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './ui.jsx'
import { menuThemeVars } from './ColumnFilterMenu.jsx'

/**
 * Small accessible context menu used by the Data explorer.
 * It is portaled to <body> (so scroll containers never clip it), closes on
 * Escape/outside-click/window blur, and supports Up/Down/Enter navigation.
 */
export default function ContextMenu({ x, y, items = [], label = '', onClose }) {
  const menuRef = useRef(null)
  const [position, setPosition] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const rect = menuRef.current?.getBoundingClientRect()
    if (!rect) return
    const margin = 8
    setPosition({
      left: Math.max(margin, Math.min(x, window.innerWidth - rect.width - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - rect.height - margin)),
    })
  }, [x, y, items])

  useEffect(() => {
    const onPointerDown = (event) => { if (!menuRef.current?.contains(event.target)) onClose?.() }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose?.(); return }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const buttons = [...(menuRef.current?.querySelectorAll('button:not(:disabled)') || [])]
      if (!buttons.length) return
      event.preventDefault()
      const current = buttons.indexOf(document.activeElement)
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const next = current < 0 ? (delta > 0 ? 0 : buttons.length - 1) : (current + delta + buttons.length) % buttons.length
      buttons[next].focus()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  useEffect(() => {
    const first = menuRef.current?.querySelector('button:not(:disabled)')
    if (first) first.focus({ preventScroll: true })
  }, [])

  const menu = (
    <div
      ref={menuRef}
      className="kds-context-menu"
      role="menu"
      aria-label={label}
      style={{ left: position.left, top: position.top, ...menuThemeVars() }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) => {
        if (item.separator) return <div key={`separator-${index}`} className="kds-context-separator" role="separator" />
        if (item.heading) return <div key={`heading-${index}`} className="kds-context-heading" title={item.heading}>{item.heading}</div>
        return (
          <button
            key={item.id || `${item.label}-${index}`}
            type="button"
            role="menuitem"
            className={`kds-context-item ${item.primary ? 'is-primary' : ''} ${item.danger ? 'is-danger' : ''}`}
            disabled={item.disabled}
            title={item.hint || ''}
            onClick={() => { onClose?.(); item.onSelect?.() }}
          >
            <span className="kds-context-icon">{item.icon ? <Icon name={item.icon} size={13} /> : null}</span>
            <span className="kds-context-label">{item.label}</span>
            {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
          </button>
        )
      })}
    </div>
  )
  return createPortal(menu, document.body)
}
