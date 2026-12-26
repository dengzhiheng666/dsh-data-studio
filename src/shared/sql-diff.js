/**
 * Deterministic SQL diff primitives for the inline-reference review panel.
 * The UI renders removed rows red, added rows green, and (when a replacement
 * block has the same number of lines) highlights changed tokens within lines.
 */

function splitLines(text) {
  const value = String(text ?? '').replace(/\r\n?/g, '\n')
  const lines = value.split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function tokenizeSqlLine(text) {
  return String(text ?? '').match(/[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*|\d+(?:\.\d+)?|\s+|[^\sA-Za-z0-9_$\u0080-\uFFFF]/g) || []
}

function lcsDiff(a, b, equal) {
  const n = a.length
  const m = b.length
  if (n * m > 250000) {
    return [
      ...a.map((_, ai) => ({ type: 'remove', ai })),
      ...b.map((_, bi) => ({ type: 'add', bi })),
    ]
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = equal(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (equal(a[i], b[j]) && dp[i][j] === dp[i + 1][j + 1] + 1) {
      ops.push({ type: 'equal', ai: i, bi: j })
      i += 1; j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'remove', ai: i })
      i += 1
    } else {
      ops.push({ type: 'add', bi: j })
      j += 1
    }
  }
  while (i < n) { ops.push({ type: 'remove', ai: i }); i += 1 }
  while (j < m) { ops.push({ type: 'add', bi: j }); j += 1 }
  return ops
}

function pushSegment(list, text, changed) {
  const last = list[list.length - 1]
  if (last && last.changed === changed) last.text += text
  else list.push({ text, changed })
}

function inlineLineDiff(before, after) {
  const oldTokens = tokenizeSqlLine(before)
  const newTokens = tokenizeSqlLine(after)
  const oldSegments = []
  const newSegments = []
  for (const op of lcsDiff(oldTokens, newTokens, (left, right) => left === right)) {
    if (op.type === 'equal') {
      pushSegment(oldSegments, oldTokens[op.ai], false)
      pushSegment(newSegments, newTokens[op.bi], false)
    } else if (op.type === 'remove') {
      pushSegment(oldSegments, oldTokens[op.ai], true)
    } else {
      pushSegment(newSegments, newTokens[op.bi], true)
    }
  }
  return { before: oldSegments, after: newSegments }
}

/**
 * Produce unified-diff rows:
 * {type:'equal'|'remove'|'add', oldNo:number|null, newNo:number|null, text:string, segments?:{text,changed}[]}
 */
export function computeSqlDiff(before, after) {
  const oldLines = splitLines(before)
  const newLines = splitLines(after)
  const ops = lcsDiff(oldLines, newLines, (left, right) => left === right).map((op) => {
    const text = op.bi === undefined ? oldLines[op.ai] : newLines[op.bi]
    return {
      ...op, text,
      oldNo: op.ai === undefined ? null : op.ai + 1,
      newNo: op.bi === undefined ? null : op.bi + 1,
    }
  })
  const rows = []
  let index = 0
  while (index < ops.length) {
    const op = ops[index]
    if (op.type === 'equal') {
      rows.push({ type: 'equal', oldNo: op.oldNo, newNo: op.newNo, text: op.text, segments: null })
      index += 1
      continue
    }
    const removed = []
    const added = []
    while (index < ops.length && ops[index].type !== 'equal') {
      if (ops[index].type === 'remove') removed.push(ops[index])
      else added.push(ops[index])
      index += 1
    }
    if (removed.length > 0 && added.length > 0) {
      const pairs = Math.min(removed.length, added.length)
      for (let pair = 0; pair < pairs; pair += 1) {
        const inline = inlineLineDiff(removed[pair].text, added[pair].text)
        rows.push({ type: 'remove', oldNo: removed[pair].oldNo, newNo: null, text: removed[pair].text, segments: inline.before })
        rows.push({ type: 'add', oldNo: null, newNo: added[pair].newNo, text: added[pair].text, segments: inline.after })
      }
      for (let index = pairs; index < removed.length; index += 1) rows.push({ type: 'remove', oldNo: removed[index].oldNo, newNo: null, text: removed[index].text, segments: null })
      for (let index = pairs; index < added.length; index += 1) rows.push({ type: 'add', oldNo: null, newNo: added[index].newNo, text: added[index].text, segments: null })
    } else {
      for (const item of removed) rows.push({ type: 'remove', oldNo: item.oldNo, newNo: null, text: item.text, segments: null })
      for (const item of added) rows.push({ type: 'add', oldNo: null, newNo: item.newNo, text: item.text, segments: null })
    }
  }
  return rows
}

function makeReviewUnit(type, oldStart, oldEnd, newStart, newEnd, oldLines, newLines, inline = false) {
  const removed = oldLines.slice(oldStart, oldEnd).map((text, index) => ({ lineNo: oldStart + index + 1, text, segments: null }))
  const added = newLines.slice(newStart, newEnd).map((text, index) => ({ lineNo: newStart + index + 1, text, segments: null }))
  if (inline && removed.length && removed.length === added.length) {
    for (let index = 0; index < removed.length; index += 1) {
      const segments = inlineLineDiff(removed[index].text, added[index].text)
      removed[index].segments = segments.before
      added[index].segments = segments.after
    }
  }
  return { type, oldFrom: oldStart, oldTo: oldEnd, newFrom: newStart, newTo: newEnd, removed, added }
}

/**
 * Line-level review units. Unchanged lines are context; each changed line (or
 * an indivisible block when line counts differ) is one independently
 * acceptable/rejectable change. Unit ids are display-order indexes and may
 * change after a decision; callers resolve a unit using the current review.
 */
export function computeSqlLineReview(before, after) {
  const oldLines = splitLines(before)
  const newLines = splitLines(after)
  const ops = lcsDiff(oldLines, newLines, (left, right) => left === right)
  const entries = []
  const changes = []
  let oldCursor = 0
  let newCursor = 0
  let index = 0
  const push = (type, oldStart, oldEnd, newStart, newEnd, inline = false) => {
    const unit = { id: `change-${changes.length}`, ...makeReviewUnit(type, oldStart, oldEnd, newStart, newEnd, oldLines, newLines, inline) }
    changes.push(unit)
    entries.push({ kind: 'change', changeId: unit.id })
  }
  while (index < ops.length) {
    const op = ops[index]
    if (op.type === 'equal') {
      entries.push({ kind: 'context', oldNo: oldCursor + 1, newNo: newCursor + 1, text: oldLines[oldCursor] })
      oldCursor += 1; newCursor += 1; index += 1
      continue
    }
    const oldStart = oldCursor
    const newStart = newCursor
    let removedCount = 0
    let addedCount = 0
    while (index < ops.length && ops[index].type !== 'equal') {
      if (ops[index].type === 'remove') { oldCursor += 1; removedCount += 1 }
      else { newCursor += 1; addedCount += 1 }
      index += 1
    }
    if (removedCount === 0) {
      for (let line = 0; line < addedCount; line += 1) push('insert', oldStart, oldStart, newStart + line, newStart + line + 1)
    } else if (addedCount === 0) {
      for (let line = 0; line < removedCount; line += 1) push('delete', oldStart + line, oldStart + line + 1, newStart, newStart)
    } else if (removedCount === addedCount) {
      for (let line = 0; line < removedCount; line += 1) push('replace', oldStart + line, oldStart + line + 1, newStart + line, newStart + line + 1, true)
    } else {
      push('block', oldStart, oldCursor, newStart, newCursor)
    }
  }
  return { oldLines, newLines, entries, changes }
}

/**
 * Apply one review decision immediately:
 * - accept splices the unit's added lines into the working/base SQL;
 * - reject restores the unit's removed lines into the proposal SQL.
 * Both texts remain aligned so the next review only shows undecided changes.
 */
export function resolveSqlReviewUnit(before, after, unitId, decision) {
  const oldLines = splitLines(before)
  const newLines = splitLines(after)
  const review = computeSqlLineReview(before, after)
  const unit = review.changes.find((item) => item.id === unitId)
  if (!unit) throw new Error('This SQL review change is no longer available.')
  let nextBase = oldLines.join('\n')
  let nextProposed = newLines.join('\n')
  if (decision === 'accept') {
    nextBase = [
      ...oldLines.slice(0, unit.oldFrom),
      ...newLines.slice(unit.newFrom, unit.newTo),
      ...oldLines.slice(unit.oldTo),
    ].join('\n')
  } else if (decision === 'reject') {
    nextProposed = [
      ...newLines.slice(0, unit.newFrom),
      ...oldLines.slice(unit.oldFrom, unit.oldTo),
      ...newLines.slice(unit.newTo),
    ].join('\n')
  } else {
    throw new Error(`Unknown SQL review decision: ${decision}`)
  }
  const pending = nextBase !== nextProposed
  return { baseSql: nextBase, proposedSql: pending ? nextProposed : nextBase, pending }
}

export default { computeSqlDiff, computeSqlLineReview, resolveSqlReviewUnit }
