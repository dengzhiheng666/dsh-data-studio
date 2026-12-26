import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSqlCompletion, referencedSqlTables, tokenizeSql } from '../src/shared/sql-completion.js'

const source = {
  kind: 'sqlite',
  tables: [
    {
      name: 'insurance_sales', schema: 'main', rowCount: 1440,
      columns: [
        { name: 'month', type: 'TEXT' }, { name: 'month_num', type: 'INTEGER' },
        { name: 'product_line', type: 'TEXT' }, { name: 'policies_new', type: 'INTEGER' },
        { name: 'policies_renewal', type: 'INTEGER' }, { name: 'premium_m', type: 'REAL' },
        { name: 'policies_renewal', type: 'INTEGER' },
      ],
    },
    { name: 'product_targets', schema: 'main', columns: [{ name: 'product_line', type: 'TEXT' }, { name: 'annual_target', type: 'REAL' }, { name: 'owner', type: 'TEXT' }] },
    { name: 'claims_events', schema: 'audit', columns: [{ name: 'claim_id', type: 'TEXT' }, { name: 'paid_amount', type: 'REAL' }] },
  ],
}

test('SQL completion proposes columns after SELECT with prefix even before FROM is typed', () => {
  const text = 'SELECT p\nFROM insurance_sales'
  const pos = text.indexOf('p\n') + 1
  const result = buildSqlCompletion(text, pos, source)
  assert.ok(result)
  assert.equal(result.from, pos - 1)
  const labels = result.options.map((option) => option.label)
  const startsWithP = labels.filter((label) => label.toLowerCase().startsWith('p'))
  assert.ok(startsWithP.includes('product_line'))
  assert.ok(startsWithP.includes('policies_new'))
  assert.ok(startsWithP.includes('policies_renewal'))
  assert.ok(startsWithP.includes('premium_m'))
  assert.ok(!startsWithP.includes('month'))
  const option = result.options.find((item) => item.label === 'product_line')
  assert.equal(option.type, 'property')
  assert.equal(option.detail, 'insurance_sales · TEXT')
  assert.equal(typeof option.boost, 'number')
})

test('SQL completion proposes tables after FROM and table list commas', () => {
  const afterFrom = 'SELECT * FROM '
  const result = buildSqlCompletion(afterFrom, afterFrom.length, source)
  assert.ok(result)
  assert.deepEqual(result.options.map((option) => option.label).sort(), ['claims_events', 'insurance_sales', 'product_targets'])
  const afterPrefix = 'SELECT * FROM ins'
  const prefixed = buildSqlCompletion(afterPrefix, afterPrefix.length, source)
  assert.ok(prefixed.options.some((option) => option.label === 'insurance_sales' && /1440 rows/.test(option.detail)))
  const afterComma = 'SELECT * FROM insurance_sales, pro'
  const comma = buildSqlCompletion(afterComma, afterComma.length, source)
  assert.equal(comma.from, afterComma.length - 3)
  assert.ok(comma.options.some((option) => option.label === 'product_targets'))
})

test('SQL completion resolves FROM aliases and qualified tables', () => {
  const text = 'SELECT s.p FROM insurance_sales s'
  const pos = text.indexOf('p FROM') + 1
  const result = buildSqlCompletion(text, pos, source)
  assert.ok(result)
  assert.ok(result.options.length > 0)
  assert.ok(result.options.every((option) => option.label !== 'owner'))
  assert.equal(result.options.find((option) => option.label === 'premium_m').detail, 's · REAL')
  const tableQualified = 'SELECT product_line FROM product_targets'
  const pos2 = tableQualified.indexOf('product_line') + 'product_line'.length
  const result2 = buildSqlCompletion(tableQualified, pos2, source)
  assert.ok(result2)
  assert.ok(result2.options.some((option) => option.label === 'product_line'))
  const afterAliasDot = 'SELECT s. FROM insurance_sales s'
  const pos3 = afterAliasDot.indexOf('s.') + 2
  const result3 = buildSqlCompletion(afterAliasDot, pos3, source)
  assert.ok(result3)
  assert.ok(result3.options.every((option) => option.type === 'property'))
})

test('SQL completion follows columns into WHERE, GROUP BY and ORDER BY', () => {
  const where = 'SELECT month FROM insurance_sales WHERE prod'
  const whereResult = buildSqlCompletion(where, where.length, source)
  assert.ok(whereResult.options.some((option) => option.label === 'product_line'))
  const order = 'SELECT month FROM insurance_sales ORDER BY mo'
  const orderResult = buildSqlCompletion(order, order.length, source)
  assert.ok(orderResult.options.some((option) => option.label === 'month'))
  const group = 'SELECT month FROM insurance_sales GROUP BY p'
  const groupResult = buildSqlCompletion(group, group.length, source)
  assert.ok(groupResult.options.some((option) => option.label === 'premium_m'))
})

test('SQL completion stays quiet inside strings/comments and after AS aliases', () => {
  const stringSql = "SELECT 'prem"
  assert.equal(buildSqlCompletion(stringSql, stringSql.length, source), null)
  const commentSql = 'SELECT p -- prem'
  assert.equal(buildSqlCompletion(commentSql, commentSql.length, source), null)
  const aliasSql = 'SELECT p AS price FROM insurance_sales'
  const aliasPos = aliasSql.indexOf('price') + 5
  assert.equal(buildSqlCompletion(aliasSql, aliasPos, source), null)
  const emptySelect = 'SELECT '
  assert.equal(buildSqlCompletion(emptySelect, emptySelect.length, source), null)
  assert.ok(buildSqlCompletion(emptySelect, emptySelect.length, source, { explicit: true }))
})

test('SQL lexer and table reference extractor preserve aliases and quoted identifiers', () => {
  const tokens = tokenizeSql('SELECT [s].[month], "p" FROM [insurance_sales] AS s JOIN "product_targets" t ON s.id = t.id -- note')
  assert.ok(tokens.some((token) => token.type === 'comment'))
  assert.ok(tokens.some((token) => token.type === 'identifier' && token.value === 'insurance_sales'))
  const refs = referencedSqlTables(tokens, source)
  assert.equal(refs.length, 2)
  assert.equal(refs[0].table.name, 'insurance_sales')
  assert.equal(refs[0].alias, 's')
  assert.equal(refs[1].table.name, 'product_targets')
  assert.equal(refs[1].alias, 't')
})

test('SQL completion supports schema-qualified table suggestions and quoted-column insertion', () => {
  const text = 'SELECT * FROM audit.claim'
  const result = buildSqlCompletion(text, text.length, source)
  assert.ok(result.options.some((option) => option.label === 'claims_events'))
  assert.ok(result.options.some((option) => option.apply === 'claims_events'))
  const custom = { ...source, tables: [{ name: 't', columns: [{ name: 'order date', type: 'TEXT' }] }] }
  const q = 'SELECT ord FROM t'
  const pos = q.indexOf('ord') + 3
  const quoted = buildSqlCompletion(q, pos, custom)
  const option = quoted.options.find((item) => item.label === 'order date')
  assert.ok(option)
  assert.equal(option.apply, '"order date"')
})
