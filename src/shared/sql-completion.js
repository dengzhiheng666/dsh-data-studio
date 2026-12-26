/**
 * Context-aware SQL autocomplete for CodeMirror.
 *
 * The stock @codemirror/lang-sql schema completer exposes a namespace tree
 * (table names at the root), not "SELECT p → columns starting with p". This
 * small scanner understands the clause around the caret, referenced tables and
 * aliases, and proposes columns or tables for the actual SQL position.
 */

const WORD_CHAR = /[\p{L}\p{N}_$]/u
const IDENTIFIER = /^[A-Za-z_\u0080-\uFFFF][\w$\u0080-\uFFFF]*$/
const RESERVED_ALIAS = new Set([
  'WHERE', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'FOR', 'UNION', 'EXCEPT', 'INTERSECT',
  'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'NATURAL', 'ON', 'USING', 'SET', 'VALUES',
  'RETURNING', 'WINDOW', 'WHEN', 'THEN', 'ELSE', 'END', 'INTO', 'FROM', 'AS', 'SELECT', 'DELETE', 'UPDATE',
])
const CLAUSE_KEYWORDS = {
  SELECT: 'select', FROM: 'from', JOIN: 'from', UPDATE: 'update', INTO: 'into',
  WHERE: 'where', ON: 'on', USING: 'using', GROUP: 'group', ORDER: 'order', HAVING: 'having',
  SET: 'set', RETURNING: 'returning',
}
const COLUMN_CLAUSES = new Set(['select', 'where', 'on', 'using', 'group', 'order', 'having', 'set', 'returning'])
const TABLE_CLAUSES = new Set(['from', 'update', 'into'])
const CLAUSE_BREAKERS = new Set(['WHERE', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'UNION', 'EXCEPT', 'INTERSECT', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'NATURAL', 'ON', 'USING'])

/**
 * A tiny SQL lexer that preserves offsets. Strings and comments are returned
 * as tokens so callers can avoid completing inside them. Double quotes,
 * backticks and brackets are identifier quotes and expose their unquoted value.
 */
export function tokenizeSql(text) {
  const value = String(text ?? '')
  const tokens = []
  let index = 0
  const push = (type, start, end, decoded = null) => {
    const raw = value.slice(start, end)
    tokens.push({ type, start, end, value: decoded ?? raw, upper: raw.toUpperCase() })
  }
  while (index < value.length) {
    const char = value[index]
    const next = value[index + 1]
    if (/\s/.test(char)) { index += 1; continue }
    if (char === '-' && next === '-') {
      const start = index
      index += 2
      while (index < value.length && value[index] !== '\n') index += 1
      push('comment', start, index)
      continue
    }
    if (char === '/' && next === '*') {
      const start = index
      index += 2
      while (index < value.length && !(value[index] === '*' && value[index + 1] === '/')) index += 1
      index = Math.min(value.length, index + 2)
      push('comment', start, index)
      continue
    }
    if (char === "'") {
      const start = index
      index += 1
      while (index < value.length) {
        if (value[index] === "'") {
          if (value[index + 1] === "'") { index += 2; continue }
          index += 1; break
        }
        index += 1
      }
      push('string', start, index)
      continue
    }
    if (char === '"' || char === '`' || char === '[') {
      const start = index
      const closing = char === '[' ? ']' : char
      index += 1
      let decoded = ''
      while (index < value.length) {
        if (value[index] === closing) {
          if (value[index + 1] === closing) { decoded += closing; index += 2; continue }
          index += 1; break
        }
        decoded += value[index]
        index += 1
      }
      push('identifier', start, index, decoded)
      continue
    }
    if (WORD_CHAR.test(char)) {
      const start = index
      index += 1
      while (index < value.length && WORD_CHAR.test(value[index])) index += 1
      push('word', start, index)
      continue
    }
    push('punct', index, index + 1)
    index += 1
  }
  return tokens
}

function isIdentifierToken(token) {
  return Boolean(token && (token.type === 'word' || token.type === 'identifier'))
}

function readIdentifier(tokens, index) {
  const token = tokens[index]
  if (!isIdentifierToken(token)) return null
  return { value: token.value, type: token.type, end: index + 1 }
}

function clauseBefore(tokens, from) {
  const stack = [null]
  for (const token of tokens) {
    if (token.end > from) break
    if (token.type === 'punct') {
      if (token.value === '(') stack.push(null)
      else if (token.value === ')' && stack.length > 1) stack.pop()
      continue
    }
    if (token.type !== 'word') continue
    if (Object.prototype.hasOwnProperty.call(CLAUSE_KEYWORDS, token.upper)) {
      stack[stack.length - 1] = CLAUSE_KEYWORDS[token.upper]
    }
  }
  for (let i = stack.length - 1; i >= 0; i -= 1) if (stack[i]) return stack[i]
  return 'unknown'
}

function lower(value) { return String(value ?? '').toLowerCase() }

function findTable(source, reference) {
  const tables = Array.isArray(source?.tables) ? source.tables : []
  const name = lower(reference.name)
  const schema = lower(reference.schema)
  return tables.find((table) => lower(table.name) === name && (!schema || lower(table.schema) === schema))
    || tables.find((table) => lower(table.name) === name)
    || null
}

function parseTableRef(tokens, index) {
  let at = index
  const first = readIdentifier(tokens, at)
  if (!first || (first.type === 'word' && RESERVED_ALIAS.has(tokens[at].upper))) return null
  at = first.end
  let schema = ''
  let name = first.value
  if (tokens[at]?.value === '.') {
    const second = readIdentifier(tokens, at + 1)
    if (!second) return null
    schema = first.value
    name = second.value
    at = second.end
  }
  return { schema, name, end: at }
}

/** Extract simple FROM/JOIN table refs and their aliases from a statement. */
export function referencedSqlTables(tokens, source) {
  const result = []
  const seen = new Set()
  const add = (table, alias) => {
    if (!table) return
    const key = `${table.id || table.name}::${lower(alias || table.name)}`
    if (seen.has(key)) return
    seen.add(key)
    result.push({ table, alias: alias || table.name })
  }
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.type !== 'word' || !['FROM', 'JOIN', 'UPDATE', 'INTO'].includes(token.upper)) continue
    let at = index + 1
    while (at < tokens.length) {
      const ref = parseTableRef(tokens, at)
      if (!ref) break
      at = ref.end
      let alias = ''
      if (tokens[at]?.type === 'word' && tokens[at].upper === 'AS') {
        const aliasToken = readIdentifier(tokens, at + 1)
        if (aliasToken) { alias = aliasToken.value; at = aliasToken.end }
      } else if (isIdentifierToken(tokens[at])) {
        const candidate = tokens[at]
        if (candidate.type === 'identifier' || !RESERVED_ALIAS.has(candidate.upper)) { alias = candidate.value; at += 1 }
      }
      add(findTable(source, ref), alias)
      if (token.upper === 'FROM' && tokens[at]?.value === ',') { at += 1; continue }
      break
    }
  }
  return result
}

function quoteIdentifier(kind, name) {
  const raw = String(name)
  if (kind === 'sqlserver') return `[${raw.replaceAll(']', ']]')}]`
  if (kind === 'mysql') return `\`${raw.replaceAll('`', '``')}\``
  return `"${raw.replaceAll('"', '""')}"`
}

function identifierOption(kind, name) {
  if (IDENTIFIER.test(String(name))) return String(name)
  return quoteIdentifier(kind, name)
}

function tableOptions(source, qualifier = null) {
  const kind = source?.kind || 'sqlite'
  const local = ['sqlite', 'file', 'parquet', 'access'].includes(kind)
  return (Array.isArray(source?.tables) ? source.tables : [])
    .filter((table) => !qualifier || lower(table.schema || 'main') === lower(qualifier))
    .map((table) => {
      const columns = Array.isArray(table.columns) ? table.columns : []
      const schema = table.schema && table.schema !== 'main' ? table.schema : ''
      const apply = (!local && schema) ? `${quoteIdentifier(kind, schema)}.${quoteIdentifier(kind, table.name)}` : identifierOption(kind, table.name)
      return {
        label: table.name,
        apply,
        type: 'class',
        detail: `${schema ? `${schema} · ` : ''}${columns.length} columns${table.rowCount != null ? ` · ${table.rowCount} rows` : ''}`,
        info: columns.length ? columns.slice(0, 30).map((column) => `${column.name}${column.type ? ` ${column.type}` : ''}`).join(', ') + (columns.length > 30 ? ', …' : '') : 'Table',
        boost: 55,
      }
    })
}

function columnOptions(source, refs, qualifier = null) {
  const kind = source?.kind || 'sqlite'
  const chosen = qualifier
    ? refs.filter((item) => lower(item.alias) === lower(qualifier) || lower(item.table.name) === lower(qualifier))
    : refs
  const options = []
  const seen = new Set()
  for (const { table, alias } of chosen) {
    for (const column of Array.isArray(table.columns) ? table.columns : []) {
      if (!column?.name) continue
      const label = String(column.name)
      const detail = `${alias || table.name} · ${column.type || 'column'}`
      const key = `${label}::${detail}`
      if (seen.has(key)) continue
      seen.add(key)
      options.push({
        label,
        apply: identifierOption(kind, label),
        type: 'property',
        detail,
        info: `${table.schema && table.schema !== 'main' ? `${table.schema}.` : ''}${table.name}.${label}${column.type ? ` (${column.type})` : ''}`,
        boost: 75,
      })
    }
  }
  return options
}

/**
 * Build a CodeMirror CompletionResult for the current SQL prefix/position.
 * Returns null where completion should stay quiet (strings/comments, unknown
 * qualifiers, non-column/table clauses).
 */
export function buildSqlCompletion(text, pos, source, options = {}) {
  const tokens = tokenizeSql(text)
  if (tokens.some((token) => (token.type === 'string' || token.type === 'comment') && pos > token.start && pos <= token.end)) return null
  if (tokens.some((token) => token.type === 'identifier' && pos > token.start && pos <= token.end)) return null
  const beforeText = String(text).slice(0, pos)
  const prefixMatch = /[\p{L}\p{N}_$]+$/u.exec(beforeText)
  const prefix = prefixMatch ? prefixMatch[0] : ''
  const from = pos - prefix.length
  const before = tokens.filter((token) => token.end <= from)
  const previous = before[before.length - 1]
  if (previous?.type === 'word' && previous.upper === 'AS') return null
  let qualifier = null
  if (previous?.type === 'punct' && previous.value === '.') {
    const qualifierToken = before[before.length - 2]
    if (isIdentifierToken(qualifierToken)) qualifier = qualifierToken.value
  }
  const clause = clauseBefore(tokens, from)
  const statementStart = (() => {
    let start = 0
    for (const token of tokens) {
      if (token.start >= pos) break
      if (token.type === 'punct' && token.value === ';') start = token.end
    }
    return start
  })()
  const statementEnd = (() => {
    for (const token of tokens) if (token.type === 'punct' && token.value === ';' && token.start >= pos) return token.start
    return text.length
  })()
  const statementTokens = tokens.filter((token) => token.start >= statementStart && token.end <= statementEnd)
  const refs = referencedSqlTables(statementTokens, source)
  const allTables = Array.isArray(source?.tables) ? source.tables : []
  const fallback = allTables.length ? [{ table: allTables[0], alias: allTables[0].name }] : []
  const columnRefs = refs.length ? refs : fallback
  const explicit = options.explicit === true

  if (qualifier) {
    if (TABLE_CLAUSES.has(clause) && tableOptions(source, qualifier).length) {
      return { from, options: tableOptions(source, qualifier), validFor: /^[\p{L}\p{N}_$]*$/u }
    }
    const columns = columnOptions(source, columnRefs, qualifier)
    if (columns.length) return { from, options: columns, validFor: /^[\p{L}\p{N}_$]*$/u }
    return null
  }
  if (TABLE_CLAUSES.has(clause)) {
    const tables = tableOptions(source)
    if (!tables.length) return null
    return { from, options: tables, validFor: /^[\p{L}\p{N}_$]*$/u }
  }
  if (COLUMN_CLAUSES.has(clause)) {
    const columns = columnOptions(source, columnRefs)
    if (!columns.length) return null
    if (!explicit && !prefix && previous?.value !== '.') {
      // Let the editor show the table options after FROM/UPDATE immediately;
      // for column clauses wait for at least one typed character so a blank
      // SELECT list does not open a noisy popup on every space.
      return null
    }
    return { from, options: columns, validFor: /^[\p{L}\p{N}_$]*$/u }
  }
  return null
}

export default { tokenizeSql, referencedSqlTables, buildSqlCompletion }
