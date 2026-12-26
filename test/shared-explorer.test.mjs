import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSelectTopSql, qualifiedTableName, sourceConnectionLabel } from '../src/shared/explorer.js'

test('Select Top builder uses each SQL dialect syntax', () => {
  assert.equal(buildSelectTopSql({ kind: 'sqlite', ref: '"insurance_sales"' }), 'SELECT *\nFROM "insurance_sales"\nLIMIT 1000;')
  assert.equal(buildSelectTopSql({ kind: 'postgres', ref: '"public"."sales"' }), 'SELECT *\nFROM "public"."sales"\nLIMIT 1000;')
  assert.equal(buildSelectTopSql({ kind: 'mysql', ref: '`sales`' }), 'SELECT *\nFROM `sales`\nLIMIT 1000;')
  assert.equal(buildSelectTopSql({ kind: 'trino', ref: '"sales"' }), 'SELECT *\nFROM "sales"\nLIMIT 1000;')
  assert.equal(buildSelectTopSql({ kind: 'sqlserver', ref: '[dbo].[insurance_sales]' }), 'SELECT TOP (1000) *\nFROM [dbo].[insurance_sales];')
  assert.equal(buildSelectTopSql({ kind: 'oracle', ref: '"SALES"."POLICIES"' }), 'SELECT *\nFROM "SALES"."POLICIES"\nFETCH FIRST 1000 ROWS ONLY;')
})

test('Select Top builder handles columns, distinct, filters, ordering and limits', () => {
  assert.equal(
    buildSelectTopSql({ kind: 'sqlserver', ref: '[insurance_sales]', select: '[product_line]', distinct: true, where: '[product_line] IS NOT NULL', orderBy: '[product_line] ASC', limit: 1000 }),
    'SELECT DISTINCT TOP (1000) [product_line]\nFROM [insurance_sales]\nWHERE [product_line] IS NOT NULL\nORDER BY [product_line] ASC;',
  )
  assert.equal(
    buildSelectTopSql({ kind: 'oracle', ref: '"sales"', orderBy: '"region" DESC', limit: 100 }),
    'SELECT *\nFROM "sales"\nORDER BY "region" DESC\nFETCH FIRST 100 ROWS ONLY;',
  )
  assert.equal(
    buildSelectTopSql({ kind: 'sqlite', ref: '"sales"', select: '"region"', where: '"region" IS NOT NULL', orderBy: '"region" ASC' }),
    'SELECT "region"\nFROM "sales"\nWHERE "region" IS NOT NULL\nORDER BY "region" ASC\nLIMIT 1000;',
  )
  assert.match(buildSelectTopSql({ kind: 'sqlite', ref: '"sales"', limit: 0 }), /LIMIT 1000;/)
  assert.match(buildSelectTopSql({ kind: 'sqlserver', ref: '[sales]', limit: 2.9 }), /TOP \(2\)/)
})

test('explorer name helpers produce qualified table and connection labels', () => {
  assert.equal(qualifiedTableName({ schema: 'main', name: 'sales' }), 'sales')
  assert.equal(qualifiedTableName({ schema: 'dbo', name: 'insurance_sales' }), 'dbo.insurance_sales')
  assert.equal(sourceConnectionLabel({ kind: 'sqlite', path: 'C:/workspace/demo.db' }), 'C:/workspace/demo.db')
  assert.equal(sourceConnectionLabel({ host: 'db.internal', port: 5432, database: 'analytics' }), 'db.internal:5432/analytics')
  assert.equal(sourceConnectionLabel({ kind: 'postgres', name: 'Warehouse' }), 'Warehouse')
})
