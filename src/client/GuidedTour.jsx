import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Icon, IconButton } from './ui.jsx'
import { TOUR_STEPS, TOUR_UI, fillTourText, tourAutoDisabled } from './tour-steps.js'
import { placeTourCard, sameTourRect, spotlightRect } from './tour-geometry.js'

function readViewport() {
  return { width: window.innerWidth, height: window.innerHeight }
}

function targetRectFor(selector) {
  if (!selector) return null
  const el = document.querySelector(selector)
  if (!el) return null
  const rect = el.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) return null
  return spotlightRect(rect, readViewport(), 8)
}

function samePosition(a, b) {
  return a.centered === b.centered && a.left === b.left && a.top === b.top
}

/**
 * Spotlight-and-card product tour rendered in a document-level portal so it can
 * dim the whole DSH window while Data Studio is docked in the right sidebar.
 * Step data and workspace preparation stay in the caller; this component owns
 * the visual layer, placement, keyboard support and focus management.
 */
export default function GuidedTour({ open, isZh, onPrepare, onClose }) {
  const titleId = useId()
  const bodyId = useId()
  const lang = isZh ? 'zh' : 'en'
  const copy = TOUR_UI[lang]
  const [index, setIndex] = useState(0)
  const [target, setTarget] = useState(null)
  const [position, setPosition] = useState({ centered: true, left: 0, top: 0 })
  const [measuring, setMeasuring] = useState(false)
  const [optOut, setOptOut] = useState(false)
  const cardRef = useRef(null)
  const previousFocusRef = useRef(null)
  const navRef = useRef(0)
  const openRef = useRef(open)
  const prepareRef = useRef(onPrepare)
  const closeRef = useRef(onClose)
  const indexRef = useRef(0)
  openRef.current = open
  prepareRef.current = onPrepare
  closeRef.current = onClose
  indexRef.current = index
  const step = TOUR_STEPS[index]
  const last = index === TOUR_STEPS.length - 1

  function closeWith(result = {}) {
    closeRef.current?.({ ...result, optOut })
  }

  function goTo(next) {
    const bounded = Math.max(0, Math.min(TOUR_STEPS.length - 1, next))
    if (bounded !== indexRef.current) setIndex(bounded)
  }

  // Reset on open and restore focus to the launching control on close.
  useEffect(() => {
    if (!open) return undefined
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    navRef.current += 1
    setIndex(0)
    indexRef.current = 0
    setTarget(null)
    setMeasuring(Boolean(TOUR_STEPS[0].selector))
    setPosition({ centered: true, left: 0, top: 0 })
    setOptOut(tourAutoDisabled())
    const frame = requestAnimationFrame(() => {
      try { cardRef.current?.focus({ preventScroll: true }) } catch { /* not focusable yet */ }
    })
    return () => {
      cancelAnimationFrame(frame)
      navRef.current += 1
      const previous = previousFocusRef.current
      previousFocusRef.current = null
      if (previous && document.contains(previous) && previous.getClientRects().length) {
        try { previous.focus({ preventScroll: true }) } catch { /* the trigger disappeared */ }
      }
    }
  }, [open])

  // Prepare the workspace view for each step, then wait for its target to mount.
  useEffect(() => {
    if (!open) return undefined
    const current = TOUR_STEPS[index]
    const token = ++navRef.current
    let cancelled = false
    let frame = 0
    setMeasuring(Boolean(current.selector))
    const run = async () => {
      try { await prepareRef.current?.(current, index) } catch { /* show the card centred if the view could not be prepared */ }
      if (cancelled || token !== navRef.current || !openRef.current) return
      if (!current.selector) {
        setTarget(null)
        setMeasuring(false)
        return
      }
      const started = performance.now()
      const scan = () => {
        if (cancelled || token !== navRef.current || !openRef.current) return
        const rect = targetRectFor(current.selector)
        if (rect) {
          setTarget((previous) => (sameTourRect(previous, rect) ? previous : rect))
          setMeasuring(false)
          return
        }
        if (performance.now() - started > 2600) {
          setTarget(null)
          setMeasuring(false)
          return
        }
        frame = requestAnimationFrame(scan)
      }
      frame = requestAnimationFrame(scan)
    }
    run()
    return () => { cancelled = true; cancelAnimationFrame(frame) }
  }, [open, index])

  // Keep the spotlight in sync with async data loads and window resizes.
  useEffect(() => {
    if (!open || measuring || !step.selector) return undefined
    const refresh = () => {
      const rect = targetRectFor(step.selector)
      setTarget((previous) => (sameTourRect(previous, rect) ? previous : rect))
    }
    const timers = [setTimeout(refresh, 450), setTimeout(refresh, 1100)]
    window.addEventListener('resize', refresh)
    return () => {
      timers.forEach((timer) => clearTimeout(timer))
      window.removeEventListener('resize', refresh)
    }
  }, [open, measuring, step.selector])

  // Position the card from its rendered size. When measuring a new target we
  // keep the previous position so step changes glide rather than jump.
  useLayoutEffect(() => {
    if (!open) return undefined
    const compute = () => {
      if (measuring && target) return
      const card = cardRef.current
      if (!card) return
      const next = placeTourCard(target, { width: card.offsetWidth || 400, height: card.offsetHeight || 300 }, readViewport())
      setPosition((previous) => (samePosition(previous, next) ? previous : next))
    }
    compute()
    window.addEventListener('resize', compute)
    return () => window.removeEventListener('resize', compute)
  }, [open, index, target, measuring, optOut, lang])

  // Keyboard: Escape closes, arrow keys navigate, Tab is trapped in the card.
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeWith({ reason: 'escape' })
        return
      }
      if (event.key === 'Tab') {
        const card = cardRef.current
        if (!card) return
        const items = [...card.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
          .filter((el) => el.getClientRects().length)
        if (!items.length) return
        const first = items[0]
        const lastItem = items[items.length - 1]
        if (event.shiftKey && (document.activeElement === first || document.activeElement === card)) {
          event.preventDefault()
          lastItem.focus()
        } else if (!event.shiftKey && document.activeElement === lastItem) {
          event.preventDefault()
          first.focus()
        }
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const active = document.activeElement
      if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName || '')) return
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        if (indexRef.current < TOUR_STEPS.length - 1) goTo(indexRef.current + 1)
        else closeWith({ completed: true, reason: 'finish' })
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        if (indexRef.current > 0) goTo(indexRef.current - 1)
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, optOut])

  if (!open) return null

  const copyForStep = step.copy[lang]
  const showSpotlight = Boolean(target) && !position.centered
  return createPortal(
    <div className="kds-tour-overlay" data-kds-tour="overlay" data-tour-step={step.id}>
      {showSpotlight ? (
        <div className="kds-tour-spotlight" aria-hidden="true"
          style={{ left: `${target.x}px`, top: `${target.y}px`, width: `${target.w}px`, height: `${target.h}px` }} />
      ) : <div className="kds-tour-backdrop" aria-hidden="true" />}
      <section ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId}
        className={`kds-tour-card ${position.centered ? 'is-centered' : ''}`}
        style={position.centered ? undefined : { left: `${position.left}px`, top: `${position.top}px` }}>
        <div className="kds-tour-head">
          <div className="kds-tour-kicker">
            <b>{fillTourText(copy.progress, { n: index + 1, total: TOUR_STEPS.length })}</b>
            <span className="kds-tour-sep" aria-hidden="true" />
            <span>{copy.kicker}</span>
          </div>
          <IconButton icon="close" label={copy.close} onClick={() => closeWith({ reason: 'close' })} />
        </div>
        <div className="kds-tour-heading">
          <span className="kds-tour-icon" aria-hidden="true"><Icon name={step.icon} size={20} /></span>
          <h2 id={titleId} className="kds-tour-title" aria-live="polite">{copyForStep.title}</h2>
        </div>
        <p id={bodyId} className="kds-tour-body" aria-live="polite">{copyForStep.body}</p>
        <div className="kds-tour-dots" role="group" aria-label={copy.dotsLabel}>
          {TOUR_STEPS.map((item, i) => (
            <button key={item.id} type="button" className={`kds-tour-dot ${i === index ? 'is-active' : ''}`}
              aria-label={fillTourText(copy.stepAria, { n: i + 1, title: item.copy[lang].title })}
              aria-current={i === index ? 'step' : undefined}
              onClick={() => goTo(i)} />
          ))}
        </div>
        <label className="kds-tour-optout">
          <input type="checkbox" checked={optOut} onChange={(event) => setOptOut(event.target.checked)} />
          <span>{copy.optOut}</span>
        </label>
        <div className="kds-tour-actions">
          <Button size="sm" kind="ghost" onClick={() => closeWith({ reason: 'skip' })}>{copy.skip}</Button>
          <div className="kds-tour-nav">
            <Button size="sm" disabled={index === 0} onClick={() => goTo(index - 1)}>{copy.back}</Button>
            <Button size="sm" kind="primary" onClick={() => (last ? closeWith({ completed: true, reason: 'finish' }) : goTo(index + 1))}>
              {last ? copy.finish : copy.next}
            </Button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  )
}
