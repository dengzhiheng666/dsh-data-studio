// Pure schedule helpers shared by the Host automation runner and the Client editor.

export function parseTime(value, fallback = '08:00') {
  const m = String(value || fallback).trim().match(/^(\d{1,2}):(\d{2})$/)
  const hour = m ? Math.min(23, Math.max(0, Number(m[1]))) : 8
  const minute = m ? Math.min(59, Math.max(0, Number(m[2]))) : 0
  return { hour, minute }
}

/**
 * Compute the next due time strictly after `from` (ms). Manual triggers return null.
 * trigger: {type:'manual'|'interval'|'daily'|'weekly'|'monthly', everyMinutes?, time?, days?, day?}
 */
export function computeNextRun(trigger, from = Date.now()) {
  const t = trigger && typeof trigger === 'object' ? trigger : {}
  const base = new Date(from)
  if (t.type === 'interval') {
    const minutes = Math.max(5, Math.min(10080, Number(t.everyMinutes) || 60))
    return new Date(from + minutes * 60000).toISOString()
  }
  if (!['daily', 'weekly', 'monthly'].includes(t.type)) return null
  const { hour, minute } = parseTime(t.time)
  const candidate = new Date(base.getTime())
  candidate.setHours(hour, minute, 0, 0)
  if (t.type === 'daily') {
    if (candidate.getTime() <= from) candidate.setDate(candidate.getDate() + 1)
    return candidate.toISOString()
  }
  if (t.type === 'weekly') {
    const days = (Array.isArray(t.days) ? t.days : [1, 2, 3, 4, 5]).map(Number).filter((d) => d >= 1 && d <= 7)
    const picked = days.length ? [...new Set(days)].sort((a, b) => a - b) : [1, 2, 3, 4, 5]
    for (let offset = 0; offset < 8; offset += 1) {
      const c = new Date(candidate.getTime())
      c.setDate(candidate.getDate() + offset)
      const jsDay = c.getDay() === 0 ? 7 : c.getDay()
      if (picked.includes(jsDay) && c.getTime() > from) return c.toISOString()
    }
    return null
  }
  const day = Math.max(1, Math.min(28, Number(t.day) || 1))
  candidate.setDate(day)
  if (candidate.getTime() <= from) {
    candidate.setDate(1)
    candidate.setMonth(candidate.getMonth() + 1)
    candidate.setDate(day)
  }
  return candidate.toISOString()
}

export function describeTrigger(trigger) {
  const t = trigger && typeof trigger === 'object' ? trigger : {}
  if (t.type === 'interval') return `every ${Math.max(5, Math.min(10080, Number(t.everyMinutes) || 60))} min`
  if (t.type === 'daily') return `daily ${t.time || '08:00'}`
  if (t.type === 'weekly') return `weekly ${(t.days || [1, 2, 3, 4, 5]).join(',')} ${t.time || '08:00'}`
  if (t.type === 'monthly') return `monthly day ${t.day || 1} ${t.time || '08:00'}`
  return 'manual'
}

export default { computeNextRun, parseTime, describeTrigger }
