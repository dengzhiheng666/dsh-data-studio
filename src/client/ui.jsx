import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { StudioContext } from './studio-context.js'

const PATHS = {
  studio: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v5c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 11v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5',
  sql: 'M5 7 2 12l3 5M19 7l3 5-3 5M14 5l-4 14',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  pivot: 'M4 5h16v14H4zM10 5v14M4 12h16',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  dashboard: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  analysis: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  knowledge: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v13c-3-1-6-1-8 1-2-2-5-2-8-1V5ZM12 6v14',
  automation: 'M12 7v5l3 2M21 12a9 9 0 1 1-9-9',
  play: 'M7 5l12 7-12 7z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  copy: 'M8 8h11v12H8zM5 16V4h11',
  refresh: 'M20 7v5h-5M4 17v-5h5M18.4 9A7.5 7.5 0 0 0 5 6.5M5.6 15A7.5 7.5 0 0 0 19 17.5',
  sparkles: 'm12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z',
  chevron: 'm8 10 4 4 4-4',
  chevronRight: 'm10 7 5 5-5 5',
  download: 'M12 3v12M7 11l5 5 5-5M5 20h14',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16.5 16.5 21 21',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z',
  edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  undo: 'M8 7H4V3M4 7a8 8 0 1 1 2 10',
  redo: 'M16 7h4V3M20 7a8 8 0 1 0-2 10',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7h.01',
  warning: 'M12 3 2.5 20h19L12 3ZM12 9v5M12 17h.01',
  check: 'm5 12 4.5 4.5L19 7',
  chat: 'M4 5h16v11H9l-5 4z',
  save: 'M5 4h12l3 3v13H5zM8 4v6h8V4M8 20v-6h8v6',
  folder: 'M3 6h7l2 2h9v11H3zM3 10h18',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1.5-1.5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  external: 'M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  file: 'M6 3h9l4 4v14H6zM15 3v4h4',
  key: 'M15 7a4 4 0 1 1-3.5 5.9L4 20H2v-2l7.5-7.5A4 4 0 0 1 15 7Z',
  agent: 'M8 3h8v4h3v7a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6V7h3zM9 12h.01M15 12h.01M9 16c1.5 1 4.5 1 6 0',
  compass: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM16.5 7.5l-2.6 6.4-6.4 2.6 2.6-6.4 6.4-2.6Z',
}

export function Icon({ name, size = 16, strokeWidth = 1.7, className = '' }) {
  const d = PATHS[name] ?? PATHS.info
  return (
    <svg className={`kds-icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export function Button({ kind = 'default', size = 'md', icon, children, className = '', ...rest }) {
  return (
    <button type="button" className={`kds-btn kds-btn-${kind} kds-btn-${size} ${className}`} {...rest}>
      {icon ? <Icon name={icon} size={size === 'sm' ? 13 : 15} /> : null}
      {children != null && children !== false ? <span className="kds-btn-label">{children}</span> : null}
    </button>
  )
}

export function IconButton({ icon, label, ...rest }) {
  return (
    <button type="button" className="kds-iconbtn" aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={16} />
    </button>
  )
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`kds-field ${className}`}>
      {label ? <span className="kds-field-label">{label}</span> : null}
      {children}
      {hint ? <span className="kds-field-hint">{hint}</span> : null}
      {error ? <span className="kds-field-error" role="alert">{error}</span> : null}
    </label>
  )
}

export function TextInput({ className = '', ...rest }) {
  return <input type="text" className={`kds-input ${className}`} spellCheck="false" {...rest} />
}

/** Inline, clearly-editable asset name used beside asset switchers. */
export function NameField({ className = '', ...rest }) {
  return (
    <span className={`kds-name-field ${className}`}>
      <Icon name="edit" size={12} />
      <input type="text" className="kds-input kds-query-name" spellCheck="false" {...rest} />
    </span>
  )
}

export function TextArea({ className = '', ...rest }) {
  return <textarea className={`kds-input kds-textarea ${className}`} spellCheck="false" {...rest} />
}

export function Select({ className = '', children, ...rest }) {
  return <select className={`kds-input kds-select ${className}`} {...rest}>{children}</select>
}

export function Pill({ tone = 'neutral', children, title }) {
  return <span className={`kds-pill kds-pill-${tone}`} title={title}>{children}</span>
}

export function Empty({ icon = 'database', title, children, action }) {
  return (
    <div className="kds-empty">
      <div className="kds-empty-icon"><Icon name={icon} size={24} /></div>
      <div className="kds-empty-title">{title}</div>
      {children ? <div className="kds-empty-body">{children}</div> : null}
      {action ? <div className="kds-empty-action">{action}</div> : null}
    </div>
  )
}

export function Spinner({ label }) {
  const studio = useContext(StudioContext)
  return <span className="kds-spinner" role="status" aria-label={label || studio?.tr?.('loading') || 'Loading'}><span /><span /><span /></span>
}

export function Tabs({ tabs, value, onChange, className = '' }) {
  return (
    <div className={`kds-tabs ${className}`} role="tablist">
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={value === tab.id}
          className={`kds-tab ${value === tab.id ? 'is-active' : ''}`} onClick={() => onChange(tab.id)}>
          {tab.icon ? <Icon name={tab.icon} size={14} /> : null}
          <span>{tab.label}</span>
          {tab.count != null ? <span className="kds-tab-count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function Modal({ title, subtitle, onClose, children, footer, size = 'md' }) {
  const studio = useContext(StudioContext)
  const titleId = useId()
  const boxRef = useRef(null)
  useEffect(() => {
    const previous = document.activeElement
    const box = boxRef.current
    if (box) {
      const first = box.querySelector('input:not([type=hidden]),select,textarea,button:not([disabled])')
      if (first) { try { first.focus() } catch {} }
    }
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose?.() }
      if (e.key === 'Tab' && box) {
        const nodes = [...box.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null)
        if (!nodes.length) return
        const first = nodes[0], last = nodes[nodes.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('keydown', key, true)
      try { if (previous && previous.focus) previous.focus() } catch {}
    }
  }, [onClose])
  return createPortal(
    <div className="kds-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div ref={boxRef} className={`kds-modal kds-modal-${size}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="kds-modal-head">
          <div>
            <h2 id={titleId} className="kds-modal-title">{title}</h2>
            {subtitle ? <p className="kds-modal-subtitle">{subtitle}</p> : null}
          </div>
          <IconButton icon="close" label={studio?.tr?.('close') || 'Close'} onClick={onClose} />
        </div>
        <div className="kds-modal-body">{children}</div>
        {footer ? <div className="kds-modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmModal({ title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose, t }) {
  return (
    <Modal title={title} onClose={onClose} size="sm"
      footer={<><Button onClick={onClose}>{t ? t('cancel') : 'Cancel'}</Button><Button kind={danger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button></>}>
      <p className="kds-confirm-message">{message}</p>
    </Modal>
  )
}

export function ToastHost({ toasts, onDismiss }) {
  const studio = useContext(StudioContext)
  if (!toasts.length) return null
  return createPortal(
    <div className="kds-toast-host" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`kds-toast kds-toast-${toast.kind || 'info'}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <Icon name={toast.kind === 'error' ? 'warning' : toast.kind === 'success' ? 'check' : 'info'} size={15} />
          <span className="kds-toast-text">{toast.message}</span>
          <button type="button" className="kds-toast-close" aria-label={studio?.tr?.('dismiss') || 'Dismiss'} onClick={() => onDismiss(toast.id)}><Icon name="close" size={12} /></button>
        </div>
      ))}
    </div>,
    document.body,
  )
}

export function useToast() {
  const [toasts, setToasts] = useState([])
  const idRef = useRef(0)
  const dismiss = useCallback((id) => setToasts((items) => items.filter((toast) => toast.id !== id)), [])
  const push = useCallback((message, kind = 'info', ms = 3600) => {
    const id = ++idRef.current
    setToasts((items) => [...items.slice(-3), { id, message: String(message ?? ''), kind }])
    if (ms > 0) setTimeout(() => dismiss(id), ms)
    return id
  }, [dismiss])
  return { toasts, push, dismiss }
}

export function Section({ title, subtitle, actions, children, className = '' }) {
  return (
    <section className={`kds-section ${className}`}>
      {(title || actions) ? (
        <div className="kds-section-head">
          <div>
            {title ? <h3 className="kds-section-title">{title}</h3> : null}
            {subtitle ? <p className="kds-section-subtitle">{subtitle}</p> : null}
          </div>
          {actions ? <div className="kds-section-actions">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function ErrorNote({ children, action }) {
  return (
    <div className="kds-error-note" role="alert">
      <Icon name="warning" size={15} />
      <span>{children}</span>
      {action}
    </div>
  )
}

export function Skeleton({ rows = 3 }) {
  return <div className="kds-skeleton">{Array.from({ length: rows }, (_, i) => <span key={i} style={{ width: `${78 - (i % 3) * 13}%` }} />)}</div>
}

export function downloadText(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
