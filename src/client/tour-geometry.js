// Pure geometry helpers for the guided tour. Kept dependency-free so they can
// be unit-tested in Node and reused by the React overlay.

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/** Clip a DOMRect-like target to the viewport and expand it by a small halo. */
export function spotlightRect(rect, viewport, pad = 8) {
  if (!rect || !viewport) return null
  const { width: vw, height: vh } = viewport
  if (!(vw > 0) || !(vh > 0)) return null
  const left = clamp(Number(rect.left) || 0, 0, vw)
  const top = clamp(Number(rect.top) || 0, 0, vh)
  const right = clamp((Number(rect.left) || 0) + (Number(rect.width) || 0), 0, vw)
  const bottom = clamp((Number(rect.top) || 0) + (Number(rect.height) || 0), 0, vh)
  if (right - left < 4 || bottom - top < 4) return null
  const x = Math.max(0, Math.round(left - pad))
  const y = Math.max(0, Math.round(top - pad))
  return {
    x,
    y,
    w: Math.max(4, Math.round(right + pad) - x),
    h: Math.max(4, Math.round(bottom + pad) - y),
  }
}

/**
 * Place the tour card beside a spotlight target. Prefer right, left, below and
 * above, in that order. When the target occupies too much room, fall back to
 * the bottom-right corner inside the viewport. Narrow layouts centre the card.
 */
export function placeTourCard(target, card, viewport, options = {}) {
  const gap = options.gap ?? 18
  const margin = options.margin ?? 16
  const vw = viewport.width
  const vh = viewport.height
  const cw = Math.min(card.width, vw - margin * 2)
  const ch = Math.min(card.height, vh - margin * 2)
  if (!target || vw <= (options.narrowAt ?? 680)) return { centered: true, left: 0, top: 0 }
  const centerX = clamp(target.x + target.w / 2 - cw / 2, margin, vw - cw - margin)
  const sideY = clamp(target.y + target.h / 2 - ch / 2, margin, vh - ch - margin)
  const candidates = [
    { left: target.x + target.w + gap, top: sideY },
    { left: target.x - cw - gap, top: sideY },
    { left: centerX, top: target.y + target.h + gap },
    { left: centerX, top: target.y - ch - gap },
  ]
  const fits = candidates.find((candidate) =>
    candidate.left >= margin && candidate.top >= margin &&
    candidate.left + cw <= vw - margin && candidate.top + ch <= vh - margin)
  if (fits) return { centered: false, left: Math.round(fits.left), top: Math.round(fits.top) }
  return { centered: false, left: Math.round(vw - cw - margin), top: Math.round(vh - ch - margin) }
}

/** Stable comparison so the overlay does not re-render for pixel jitter. */
export function sameTourRect(a, b, tolerance = 1) {
  if (!a || !b) return a === b
  return Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.w - b.w) <= tolerance && Math.abs(a.h - b.h) <= tolerance
}
