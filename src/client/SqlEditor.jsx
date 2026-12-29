import { useEffect, useRef, useState } from 'react'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { sql, SQLite, PostgreSQL, MySQL, MSSQL, PLSQL, StandardSQL } from '@codemirror/lang-sql'
import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, completionStatus } from '@codemirror/autocomplete'
import { HighlightStyle, syntaxHighlighting, indentUnit, bracketMatching, indentOnInput, syntaxTree, ensureSyntaxTree } from '@codemirror/language'
import { linter, lintGutter } from '@codemirror/lint'
import { tags } from '@lezer/highlight'
import { Icon } from './ui.jsx'
import { validateSourceSql, scanSql } from '../engine/sql-guard.js'
import { buildSqlCompletion } from '../shared/sql-completion.js'
import { computeSqlLineReview } from '../shared/sql-diff.js'

const DIALECTS = {
  sqlite: SQLite, file: SQLite, parquet: SQLite, access: SQLite,
  duckdb: PostgreSQL,
  postgres: PostgreSQL, mysql: MySQL, sqlserver: MSSQL, oracle: PLSQL, trino: StandardSQL,
}

const sqlHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.controlKeyword, tags.definitionKeyword], color: 'var(--kds-sql-keyword)', fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--kds-sql-string)' },
  { tag: [tags.number, tags.integer, tags.float, tags.bool, tags.null], color: 'var(--kds-sql-number)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: 'var(--kds-sql-comment)', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.className, tags.macroName], color: 'var(--kds-sql-type)' },
  { tag: [tags.propertyName, tags.attributeName, tags.variableName], color: 'var(--kds-sql-name)' },
  { tag: [tags.operator, tags.punctuation, tags.paren, tags.bracket], color: 'var(--kds-sql-punc)' },
  { tag: tags.invalid, color: 'var(--kds-danger)' },
])

const editorTheme = EditorView.theme({
  '&': { height: '100%', color: 'var(--kds-text)', backgroundColor: 'var(--kds-surface)', fontSize: '12.5px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace', lineHeight: '1.65', overflow: 'auto' },
  '.cm-content': { padding: '9px 0', caretColor: 'var(--kds-accent)' },
  '.cm-line': { padding: '0 12px 0 8px' },
  '.cm-gutters': { minWidth: '34px', borderRight: '1px solid color-mix(in srgb, var(--kds-border) 64%, transparent)', backgroundColor: 'transparent', color: 'color-mix(in srgb, var(--kds-text-2) 62%, transparent)' },
  '.cm-gutterElement': { padding: '0 7px 0 9px', minWidth: '28px' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--kds-accent) 4.5%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--kds-text)' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--kds-accent) 18%, transparent)' },
  '.cm-cursor': { borderLeftColor: 'var(--kds-accent)', borderLeftWidth: '2px' },
  '.cm-matchingBracket': { backgroundColor: 'var(--kds-accent-soft)', outline: '1px solid var(--kds-accent-line)' },
  '.cm-tooltip': { border: '1px solid var(--kds-border)', borderRadius: '8px', backgroundColor: 'var(--kds-surface)', color: 'var(--kds-text)', boxShadow: '0 10px 30px rgba(0,0,0,.14)' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', fontSize: '12px', maxHeight: '210px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--kds-accent-soft)', color: 'var(--kds-text)' },
  '.cm-completionLabel': { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' },
  '.cm-completionDetail': { color: 'var(--kds-text-2)', fontSize: '10px' },
  '.cm-lintRange-error': { textDecoration: 'underline wavy var(--kds-danger)', textDecorationSkipInk: 'none', textUnderlineOffset: '3px' },
  '.cm-tooltip-lint': { fontSize: '11.5px', maxWidth: '360px' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--kds-danger)' },
})

function reviewModelFrom(proposals, currentSql) {
  const cards = (proposals || []).map((proposal) => {
    const review = computeSqlLineReview(proposal.baseSql || '', proposal.proposedSql || '')
    return { proposal, review, stale: String(currentSql ?? '') !== String(proposal.baseSql ?? '') }
  })
  const changes = []
  for (const card of cards) {
    if (card.stale || !card.review.changes.length) continue
    for (const unit of card.review.changes) {
      changes.push({ proposalId: card.proposal.id, unitId: unit.id, unit, index: changes.length, stale: false })
    }
  }
  return { cards, changes }
}

function reviewSignature(proposals) {
  return (proposals || []).map((proposal) => JSON.stringify([proposal.id, proposal.baseSql, proposal.proposedSql, proposal.summary, proposal.updatedAt])).join('\u241e')
}

function appendCodeSegments(code, line) {
  if (line.segments?.length) {
    for (const segment of line.segments) {
      const span = document.createElement('span')
      if (segment.changed) span.className = 'kds-inline-review-token'
      span.textContent = segment.text || ' '
      code.append(span)
    }
  } else {
    code.textContent = line.text || ' '
  }
}

function makeReviewButton(label, title, className, onClick) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `kds-inline-review-btn ${className}`
  button.textContent = label
  button.title = title
  button.setAttribute('aria-label', label)
  button.addEventListener('mousedown', (event) => event.preventDefault())
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    onClick()
  })
  return button
}

class InlineReviewHeaderWidget extends WidgetType {
  constructor(payload) { super(); this.payload = payload }
  eq(other) { return other instanceof InlineReviewHeaderWidget && other.payload.key === this.payload.key }
  ignoreEvent() { return true }
  toDOM() {
    const { title, summary, added, removed, pendingLabel, labels, proposalId, refs, key } = this.payload
    const root = document.createElement('div')
    root.className = 'kds-inline-review-header'
    root.contentEditable = 'false'
    root.dataset.reviewHeader = key
    const mark = document.createElement('span')
    mark.className = 'kds-inline-review-header-mark'
    mark.setAttribute('aria-hidden', 'true')
    mark.textContent = '✦'
    const copy = document.createElement('div')
    copy.className = 'kds-inline-review-header-copy'
    const strong = document.createElement('strong')
    strong.textContent = title
    const description = document.createElement('span')
    description.textContent = summary
    copy.append(strong, description)
    const stats = document.createElement('span')
    stats.className = 'kds-inline-review-header-stats'
    const plus = document.createElement('span'); plus.className = 'is-added'; plus.textContent = `+${added}`
    const minus = document.createElement('span'); minus.className = 'is-removed'; minus.textContent = `−${removed}`
    const pill = document.createElement('span'); pill.className = 'kds-inline-review-pill'; pill.textContent = pendingLabel
    stats.append(plus, minus, pill)
    const actions = document.createElement('span')
    actions.className = 'kds-inline-review-all-actions'
    const rejectAll = makeReviewButton(labels.rejectAll, labels.rejectAll, 'is-reject is-all', () => refs.current?.decideAll?.(proposalId, 'reject'))
    const acceptAll = makeReviewButton(labels.acceptAll, labels.acceptAll, 'is-accept is-all', () => refs.current?.decideAll?.(proposalId, 'accept'))
    actions.append(rejectAll, acceptAll)
    root.append(mark, copy, stats, actions)
    return root
  }
}

class InlineReviewChangeWidget extends WidgetType {
  constructor(payload) { super(); this.payload = payload }
  eq(other) {
    return other instanceof InlineReviewChangeWidget
      && other.payload.key === this.payload.key
      && other.payload.selected === this.payload.selected
      && other.payload.total === this.payload.total
  }
  ignoreEvent() { return true }
  toDOM() {
    const { proposalId, unitId, index, total, unit, selected, labels, refs, key } = this.payload
    const root = document.createElement('div')
    root.className = `kds-inline-review${selected ? ' is-selected' : ''}`
    root.dataset.reviewIndex = String(index)
    root.dataset.reviewKey = key
    root.contentEditable = 'false'
    root.addEventListener('mousedown', (event) => {
      const target = event.target
      if (target instanceof Element && target.closest('button')) return
      refs.current?.select?.(index)
    })
    const bar = document.createElement('div')
    bar.className = 'kds-inline-review-bar'
    const position = document.createElement('span')
    position.className = 'kds-inline-review-position'
    position.textContent = labels.position
    bar.append(position)
    if (unit.type === 'block') {
      const tag = document.createElement('span')
      tag.className = 'kds-inline-review-tag'
      tag.textContent = labels.block
      bar.append(tag)
    }
    const stats = document.createElement('span')
    stats.className = 'kds-inline-review-stats'
    const plus = document.createElement('span'); plus.className = 'is-added'; plus.textContent = `+${unit.added.length}`
    const minus = document.createElement('span'); minus.className = 'is-removed'; minus.textContent = `−${unit.removed.length}`
    stats.append(minus, plus)
    bar.append(stats)
    const spacer = document.createElement('span')
    spacer.className = 'kds-inline-review-spacer'
    bar.append(spacer)
    const reject = makeReviewButton(labels.reject, `${labels.position} · Alt+R`, 'is-reject', () => refs.current?.decide?.(proposalId, unitId, 'reject'))
    const accept = makeReviewButton(labels.accept, `${labels.position} · Alt+A`, 'is-accept', () => refs.current?.decide?.(proposalId, unitId, 'accept'))
    bar.append(reject, accept)
    root.append(bar)
    if (unit.added.length) {
      const lines = document.createElement('div')
      lines.className = 'kds-inline-review-lines'
      for (const line of unit.added) {
        const row = document.createElement('div')
        row.className = 'kds-inline-review-line is-add'
        const sign = document.createElement('span'); sign.className = 'kds-inline-review-sign'; sign.textContent = '+'
        const number = document.createElement('span'); number.className = 'kds-inline-review-no'; number.textContent = String(line.lineNo)
        const code = document.createElement('code')
        appendCodeSegments(code, line)
        row.append(sign, number, code)
        lines.append(row)
      }
      root.append(lines)
    }
    return root
  }
}

class InlineReviewStaleWidget extends WidgetType {
  constructor(payload) { super(); this.payload = payload }
  eq(other) { return other instanceof InlineReviewStaleWidget && other.payload.key === this.payload.key }
  ignoreEvent() { return true }
  toDOM() {
    const { proposalId, message, dismissLabel, refs, key } = this.payload
    const root = document.createElement('div')
    root.className = 'kds-inline-review-stale'
    root.contentEditable = 'false'
    root.dataset.reviewStale = key
    const mark = document.createElement('span')
    mark.setAttribute('aria-hidden', 'true')
    mark.textContent = '⚠'
    const copy = document.createElement('span')
    copy.textContent = message
    const dismiss = makeReviewButton(dismissLabel, dismissLabel, 'is-dismiss', () => refs.current?.dismiss?.(proposalId))
    root.append(mark, copy, dismiss)
    return root
  }
}

function buildInlineReviewDecorations(state, reviewModel, selectedIndex, tr, refs) {
  if (!reviewModel.cards.length) return Decoration.none
  const ranges = []
  const docText = state.doc.toString()
  const activeCards = []
  for (const card of reviewModel.cards) {
    const stale = docText !== String(card.proposal.baseSql ?? '')
    if (stale) {
      ranges.push(Decoration.widget({
        widget: new InlineReviewStaleWidget({
          proposalId: card.proposal.id, message: tr('sqlProposalStale'), dismissLabel: tr('sqlProposalDismiss'), refs,
          key: JSON.stringify([card.proposal.id, card.proposal.baseSql, card.proposal.proposedSql]),
        }),
        block: true, side: -1,
      }).range(0))
    } else if (card.review.changes.length) {
      activeCards.push(card)
    }
  }
  if (!activeCards.length) return Decoration.set(ranges, true)
  const total = activeCards.reduce((count, card) => count + card.review.changes.length, 0)
  const safeSelected = Math.max(0, Math.min(Number.isFinite(selectedIndex) ? selectedIndex : 0, total - 1))
  const main = activeCards[0]
  const added = activeCards.reduce((count, card) => count + card.review.changes.reduce((sum, unit) => sum + unit.added.length, 0), 0)
  const removed = activeCards.reduce((count, card) => count + card.review.changes.reduce((sum, unit) => sum + unit.removed.length, 0), 0)
  ranges.push(Decoration.widget({
    widget: new InlineReviewHeaderWidget({
      title: tr('sqlProposalTitle'), summary: main.proposal.summary || tr('sqlProposalDefaultSummary'),
      added, removed, pendingLabel: tr('sqlProposalPendingCount', { count: total }),
      labels: { acceptAll: tr('sqlReviewAcceptAll'), rejectAll: tr('sqlReviewRejectAll') },
      proposalId: main.proposal.id, refs,
      key: JSON.stringify(activeCards.map((card) => [card.proposal.id, card.proposal.baseSql, card.proposal.proposedSql, card.proposal.summary])),
    }),
    block: true, side: -1,
  }).range(0))
  let index = 0
  for (const card of activeCards) {
    for (const unit of card.review.changes) {
      const selected = index === safeSelected
      for (let lineIndex = unit.oldFrom; lineIndex < unit.oldTo; lineIndex += 1) {
        const line = state.doc.line(lineIndex + 1)
        ranges.push(Decoration.line({
          class: `kds-inline-review-old${selected ? ' is-selected' : ''}`,
          attributes: { 'data-review-line-index': String(index) },
        }).range(line.from))
      }
      const boundary = unit.oldTo < state.doc.lines ? state.doc.line(unit.oldTo + 1).from : state.doc.length
      ranges.push(Decoration.widget({
        widget: new InlineReviewChangeWidget({
          proposalId: card.proposal.id, unitId: unit.id, index, total, unit, selected, refs,
          labels: { position: tr('sqlReviewChangeLabel', { index: index + 1, total }), block: tr('sqlReviewBlockLabel'), accept: tr('sqlReviewAccept'), reject: tr('sqlReviewReject') },
          key: JSON.stringify([card.proposal.id, unit.id, unit.type, unit.removed, unit.added]),
        }),
        block: true, side: 1,
      }).range(boundary))
      index += 1
    }
  }
  return Decoration.set(ranges, true)
}

const setSqlReviewEffect = StateEffect.define()

export default function SqlEditor({ value, onChange, onRun, onReferenceSelection, source, disabled = false, allowWrite = false, tr, placeholderText, ariaLabel, reviewProposals = [], onReviewDecision, onReviewDecisionAll, onReviewDismiss }) {
  const containerRef = useRef(null)
  const viewRef = useRef(null)
  const onChangeRef = useRef(onChange)
  const onRunRef = useRef(onRun)
  const onReferenceSelectionRef = useRef(onReferenceSelection)
  const onReviewDecisionRef = useRef(onReviewDecision)
  const onReviewDecisionAllRef = useRef(onReviewDecisionAll)
  const onReviewDismissRef = useRef(onReviewDismiss)
  const suppressRef = useRef(false)
  const sourceRef = useRef(source)
  const reviewRefs = useRef({})
  const reviewFieldRef = useRef(null)
  if (reviewFieldRef.current === null) {
    reviewFieldRef.current = StateField.define({
      create: () => ({ model: { cards: [], changes: [] }, selectedIndex: 0, trFn: null, refs: reviewRefs, decorations: Decoration.none }),
      update(value, transaction) {
        let next = value
        let payloadChanged = false
        for (const effect of transaction.effects) {
          if (effect.is(setSqlReviewEffect)) { next = effect.value; payloadChanged = true }
        }
        if (!payloadChanged && !transaction.docChanged) return value
        const decorations = next.trFn
          ? buildInlineReviewDecorations(transaction.state, next.model, next.selectedIndex, next.trFn, next.refs)
          : Decoration.none
        return { ...next, decorations }
      },
      provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
    })
  }
  const liveReviewRef = useRef({})
  const reviewModel = reviewModelFrom(reviewProposals, value || '')
  const signature = reviewSignature(reviewProposals)
  const [reviewIndex, setReviewIndex] = useState(0)
  const safeReviewIndex = reviewModel.changes.length ? Math.max(0, Math.min(reviewIndex, reviewModel.changes.length - 1)) : 0
  liveReviewRef.current = { changes: reviewModel.changes, safeIndex: safeReviewIndex }
  reviewRefs.current = {
    decide: (proposalId, unitId, decision) => onReviewDecisionRef.current?.(proposalId, unitId, decision),
    decideAll: (proposalId, decision) => onReviewDecisionAllRef.current?.(proposalId, decision),
    dismiss: (proposalId) => onReviewDismissRef.current?.(proposalId),
    select: (index) => setReviewIndex(Number.isFinite(index) ? Math.max(0, index) : 0),
  }
  const [cursor, setCursor] = useState({ line: 1, col: 1, selected: 0 })
  const [lintStatus, setLintStatus] = useState(null)
  onChangeRef.current = onChange
  onRunRef.current = onRun
  onReferenceSelectionRef.current = onReferenceSelection
  onReviewDecisionRef.current = onReviewDecision
  onReviewDecisionAllRef.current = onReviewDecisionAll
  onReviewDismissRef.current = onReviewDismiss
  sourceRef.current = source

  const sqlCompletion = (context) => buildSqlCompletion(context.state.doc.toString(), context.pos, sourceRef.current, { explicit: context.explicit })

  function emitReferenceSelection(view = viewRef.current) {
    const target = view || viewRef.current
    if (!target) return
    const selection = target.state.selection.main
    if (selection.empty) { onReferenceSelectionRef.current?.(null); return }
    const text = target.state.sliceDoc(selection.from, selection.to)
    const fromLine = target.state.doc.lineAt(selection.from).number
    const toLine = target.state.doc.lineAt(Math.max(selection.from, selection.to - 1)).number
    onReferenceSelectionRef.current?.({ text, fromLine, toLine })
  }

  const kind = String(source?.kind || 'sqlite').toLowerCase()
  const dialect = DIALECTS[kind] || SQLite
  const dialectLabel = source?.dialect || ({ sqlite: 'SQLite', file: 'SQLite', duckdb: 'DuckDB', parquet: 'Parquet → SQLite', access: 'Access → SQLite', postgres: 'PostgreSQL', mysql: 'MySQL', sqlserver: 'SQL Server', oracle: 'Oracle', trino: 'Trino' }[kind]) || kind
  const dialectKey = kind

  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined

    const lintSource = (view) => {
      const text = view.state.doc.toString()
      const diagnostics = []
      if (!text.trim()) { setLintStatus({ count: 0, checked: true }); return diagnostics }
      try {
        validateSourceSql(text, { dialect: dialectKey, allowWrite })
      } catch (error) {
        diagnostics.push({ from: 0, to: Math.max(1, text.length), severity: 'error', message: String(error?.message ?? error) })
        setLintStatus({ count: 1, checked: true, message: diagnostics[0].message })
        return diagnostics
      }
      try {
        const scanned = scanSql(text, { dialect: dialectKey })
        const code = String(scanned?.code ?? '')
        let depth = 0
        let firstParen = -1
        let unexpectedAt = -1
        for (let index = 0; index < code.length; index += 1) {
          if (code[index] === '(') { if (firstParen < 0) firstParen = index; depth += 1 }
          else if (code[index] === ')') { depth -= 1; if (depth < 0 && unexpectedAt < 0) unexpectedAt = index }
        }
        if (depth > 0) diagnostics.push({ from: Math.max(0, firstParen), to: text.length, severity: 'error', message: tr('sqlUnclosedParen') })
        else if (depth < 0 || unexpectedAt >= 0) diagnostics.push({ from: Math.max(0, unexpectedAt), to: Math.min(text.length, unexpectedAt + 1), severity: 'error', message: tr('sqlUnexpectedParen') })
        const cleaned = code.replace(/;\s*$/, '').trimEnd()
        const trailing = /(?:^|\s)(FROM|WHERE|GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT|OFFSET|JOIN|LEFT(?:\s+JOIN)?|RIGHT(?:\s+JOIN)?|FULL(?:\s+JOIN)?|INNER(?:\s+JOIN)?|ON|UNION(?:\s+ALL)?|AND|OR|SELECT|ASC|DESC|AS|LIKE|IN|IS|BETWEEN|WHEN|THEN|ELSE)$/i.exec(cleaned)
        if (trailing) diagnostics.push({ from: Math.max(0, cleaned.length - trailing[1].length), to: text.length, severity: 'error', message: tr('sqlIncompleteClause', { keyword: trailing[1].toUpperCase() }) })
      } catch { /* lightweight syntax hints are best-effort; the Host query guard still runs on execute */ }
      try {
        const tree = ensureSyntaxTree(view.state, view.state.doc.length, 120) || syntaxTree(view.state)
        tree.iterate({
          enter(node) {
            if (diagnostics.length >= 20) return false
            if (node.type.isError && !diagnostics.some((item) => item.message === tr('sqlUnclosedParen') || item.message === tr('sqlUnexpectedParen'))) {
              diagnostics.push({ from: node.from, to: Math.max(node.to, node.from + 1), severity: 'error', message: tr('sqlSyntaxError') })
            }
            return undefined
          },
        })
      } catch { /* parser diagnostics are optional */ }
      setLintStatus({ count: diagnostics.length, checked: true, message: diagnostics[0]?.message || '' })
      return diagnostics
    }

    const runKeymap = keymap.of([
      {
        key: 'Mod-Enter',
        run(view) {
          const selection = view.state.selection.main
          const selectedText = selection.empty ? '' : view.state.sliceDoc(selection.from, selection.to)
          onRunRef.current?.(selectedText || null)
          return true
        },
      },
      {
        key: 'Mod-Shift-i',
        run(view) {
          emitReferenceSelection(view)
          return true
        },
      },
      ...closeBracketsKeymap,
      ...completionKeymap,
      {
        key: 'Tab',
        run(view) {
          if (completionStatus(view.state) === 'active' && acceptCompletion(view)) return true
          return indentWithTab.run(view)
        },
      },
      ...historyKeymap,
      ...defaultKeymap,
      indentWithTab,
    ])

    const state = EditorState.create({
      doc: value || '',
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        dropCursor(),
        history(),
        indentOnInput(),
        indentUnit.of('  '),
        EditorState.tabSize.of(2),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ activateOnTyping: true, maxRenderedOptions: 30 }),
        sql({ dialect, upperCaseKeywords: true }),
        EditorState.languageData.of(() => [{ autocomplete: sqlCompletion }]),
        syntaxHighlighting(sqlHighlight),
        linter(lintSource, { delay: 420 }),
        lintGutter(),
        editorTheme,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': ariaLabel || 'SQL editor', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' }),
        placeholder(placeholderText || ''),
        reviewFieldRef.current,
        EditorView.domEventHandlers({
          mousedown(event) {
            const target = event.target
            if (!(target instanceof Element) || target.closest('.kds-inline-review')) return false
            const line = target.closest('[data-review-line-index]')
            if (line) reviewRefs.current?.select?.(Number(line.getAttribute('data-review-line-index')))
            return false
          },
        }),
        EditorState.readOnly.of(Boolean(disabled)),
        EditorView.editable.of(!disabled),
        runKeymap,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !suppressRef.current) onChangeRef.current?.(update.state.doc.toString())
          if (update.docChanged || update.selectionSet) {
            const selection = update.state.selection.main
            const line = update.state.doc.lineAt(selection.head)
            setCursor({ line: line.number, col: selection.head - line.from + 1, selected: selection.to - selection.from })
          }
        }),
      ],
    })
    const view = new EditorView({ state, parent: container })
    viewRef.current = view
    const selection = state.selection.main
    const line = state.doc.lineAt(selection.head)
    setCursor({ line: line.number, col: selection.head - line.from + 1, selected: 0 })
    return () => {
      if (viewRef.current === view) viewRef.current = null
      view.destroy()
    }
    // Recreate only when the query/source context changes; caret and lint state stay in the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, source?.id, placeholderText, ariaLabel, disabled, allowWrite])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === (value || '')) return
    suppressRef.current = true
    view.dispatch({ changes: { from: 0, to: current.length, insert: value || '' } })
    suppressRef.current = false
  }, [value])

  useEffect(() => {
    if (reviewIndex > reviewModel.changes.length - 1) {
      setReviewIndex(Math.max(0, reviewModel.changes.length - 1))
    }
  }, [reviewModel.changes.length, reviewIndex])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: setSqlReviewEffect.of({ model: reviewModel, selectedIndex: safeReviewIndex, trFn: tr, refs: reviewRefs }),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, value, safeReviewIndex])

  useEffect(() => {
    const host = containerRef.current
    const selected = host?.querySelector(`[data-review-index="${safeReviewIndex}"]`)
    if (selected?.scrollIntoView) selected.scrollIntoView({ block: 'nearest' })
  }, [safeReviewIndex, reviewModel.changes.length])

  useEffect(() => {
    const onGlobalKey = (event) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (!['a', 'r', 'arrowdown', 'arrowup'].includes(key)) return
      const state = liveReviewRef.current
      if (!state.changes?.length) return
      event.preventDefault()
      event.stopPropagation()
      if (key === 'arrowdown' || key === 'arrowup') {
        const count = state.changes.length
        setReviewIndex((current) => {
          const index = Math.max(0, Math.min(current, count - 1))
          return (index + (key === 'arrowdown' ? 1 : -1) + count) % count
        })
        return
      }
      const entry = state.changes[state.safeIndex]
      if (entry) onReviewDecisionRef.current?.(entry.proposalId, entry.unitId, key === 'a' ? 'accept' : 'reject')
    }
    window.addEventListener('keydown', onGlobalKey, true)
    return () => window.removeEventListener('keydown', onGlobalKey, true)
  }, [])

  const ok = lintStatus?.checked && lintStatus.count === 0
  const hasIssue = Boolean(lintStatus?.count)

  return (
    <div className={`kds-code-editor ${disabled ? 'is-disabled' : ''}`}>
      <div className="kds-code-editor-host" ref={containerRef} />
      <div className="kds-sql-statusbar">
        <span className="kds-sql-dialect" title={tr('sqlDialectAuto')}><Icon name="database" size={11} />{dialectLabel}</span>
        <span className={`kds-sql-access ${allowWrite ? 'is-writable' : ''}`} title={tr(allowWrite ? 'sourceReadwriteHint' : 'sourceReadonlyHint')}><Icon name={allowWrite ? 'edit' : 'key'} size={11} />{tr(allowWrite ? 'sourceReadwriteShort' : 'sourceReadonlyShort')}</span>
        {lintStatus == null ? <span className="kds-sql-lint"><Icon name="clock" size={11} />{tr('sqlSyntaxChecking')}</span>
          : hasIssue ? <span className="kds-sql-lint is-error" title={lintStatus.message}><Icon name="warning" size={11} />{tr('sqlLintIssues', { count: lintStatus.count })}</span>
            : <span className="kds-sql-lint is-ok"><Icon name="check" size={11} />{ok ? tr('sqlSyntaxOk') : ''}</span>}
        <span className="kds-sql-cursor">Ln {cursor.line}, Col {cursor.col}{cursor.selected ? ` · ${cursor.selected} ${tr('sqlSelectedChars')}` : ''}</span>
        {cursor.selected ? <button type="button" className="kds-sql-reference-btn" title={tr('sqlReferenceHint')} onClick={() => emitReferenceSelection()} disabled={disabled}><Icon name="chat" size={11} />{tr('sqlReferenceAction')}<kbd>Ctrl+Shift+I</kbd></button> : null}
        <span className="kds-toolbar-spacer" />
        <span className={`kds-sql-shortcuts ${reviewModel.changes.length ? 'is-review' : ''}`}>{reviewModel.changes.length ? tr('sqlReviewInlineHint') : tr('sqlEditorShortcuts')}</span>
      </div>
    </div>
  )
}
