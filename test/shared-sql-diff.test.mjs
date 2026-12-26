import test from 'node:test'
import assert from 'node:assert/strict'
import { computeSqlDiff, computeSqlLineReview, resolveSqlReviewUnit } from '../src/shared/sql-diff.js'

test('SQL diff returns equal rows with old/new line numbers for unchanged SQL', () => {
  const rows = computeSqlDiff('SELECT *\nFROM sales;\n', 'SELECT *\nFROM sales;')
  assert.equal(rows.length, 2)
  assert.ok(rows.every((row) => row.type === 'equal' && row.segments === null))
  assert.deepEqual(rows.map((row) => [row.oldNo, row.newNo]), [[1, 1], [2, 2]])
})

test('SQL diff marks removed rows red and added rows green with token-level changes', () => {
  const before = 'SELECT region, SUM(premium_m)\nFROM insurance_sales\nWHERE year = 2025\nLIMIT 100;'
  const after = 'SELECT region, SUM(premium_m)\nFROM insurance_sales\nWHERE year = 2026\nORDER BY region\nLIMIT 100;'
  const rows = computeSqlDiff(before, after)
  const removed = rows.filter((row) => row.type === 'remove')
  const added = rows.filter((row) => row.type === 'add')
  assert.equal(removed.length, 1)
  assert.equal(added.length, 2)
  assert.equal(removed[0].text, 'WHERE year = 2025')
  assert.equal(removed[0].oldNo, 3)
  assert.equal(removed[0].newNo, null)
  assert.ok(removed[0].segments.some((segment) => segment.changed && segment.text.includes('2025')))
  assert.equal(added[0].text, 'WHERE year = 2026')
  assert.equal(added[0].newNo, 3)
  assert.ok(added[0].segments.some((segment) => segment.changed && segment.text.includes('2026')))
  assert.equal(added[1].text, 'ORDER BY region')
  assert.equal(added[1].oldNo, null)
  assert.ok(rows.some((row) => row.type === 'equal' && row.text === 'FROM insurance_sales'))
})

test('SQL diff handles insertion blocks without inventing token highlights and normalizes CRLF', () => {
  const rows = computeSqlDiff('SELECT a\r\nFROM t;', 'SELECT a\n, b\nFROM t;')
  assert.equal(rows.filter((row) => row.type === 'add').length, 1)
  assert.equal(rows.filter((row) => row.type === 'remove').length, 0)
  const addition = rows.find((row) => row.type === 'add')
  assert.equal(addition.text, ', b')
  assert.equal(addition.segments, null)
  assert.equal(addition.newNo, 2)
  assert.ok(rows.every((row) => row.text.indexOf('\r') === -1))
})

test('SQL diff handles replacing a block with a different number of lines as whole rows', () => {
  const rows = computeSqlDiff('SELECT a\nFROM t\nWHERE a = 1;', 'SELECT a\n, b\n, c\nFROM t\nWHERE a = 1;')
  assert.deepEqual(rows.map((row) => row.type), ['equal', 'add', 'add', 'equal', 'equal'])
  assert.ok(rows.filter((row) => row.type === 'add').every((row) => row.newNo !== null && row.oldNo === null))
})

const reviewBase = `SELECT month,
       ROUND(SUM(premium_m), 1) AS premium_m,
       ROUND(SUM(claims_m), 1) AS claims_m,
       ROUND(SUM(claims_paid) * 100.0 / SUM(total_premium), 1) AS loss_ratio_pct,
       ROUND(SUM(total_premium) * 100.0 / SUM(target_premium), 1) AS target_attainment_pct,
       ROUND((SUM(total_premium) - SUM(prior_year_premium)) * 100.0 / SUM(prior_year_premium), 1) AS yoy_growth_pct,
       SUM(policies_new + policies_renewal) AS policies
FROM insurance_sales GROUP BY month ORDER BY month`
const reviewAfter = `SELECT month,
       ROUND(SUM(premium_m), 1) AS premium_m,
       ROUND(SUM(claims_m), 1) AS claims_m,
       ROUND(SUM(claims_paid) * 100.0 / NULLIF(SUM(total_premium), 0), 1) AS loss_ratio_pct,
       ROUND(SUM(total_premium) * 100.0 / NULLIF(SUM(target_premium), 0), 1) AS target_attainment_pct,
       ROUND((SUM(total_premium) - SUM(prior_year_premium)) * 100.0 / NULLIF(SUM(prior_year_premium), 0), 1) AS yoy_growth_pct,
       SUM(COALESCE(policies_new, 0) + COALESCE(policies_renewal, 0)) AS policies
FROM insurance_sales GROUP BY month ORDER BY month`

test('line review splits equivalent replacement lines into individual red/green decisions', () => {
  const review = computeSqlLineReview(reviewBase, reviewAfter)
  assert.equal(review.changes.length, 4)
  assert.ok(review.changes.every((unit) => unit.type === 'replace' && unit.removed.length === 1 && unit.added.length === 1))
  assert.ok(review.changes.every((unit) => [...unit.removed[0].segments, ...unit.added[0].segments].some((segment) => segment.changed)))
  assert.ok(review.changes[0].added[0].text.includes('NULLIF(SUM(total_premium), 0)'))
  assert.equal(review.entries.filter((entry) => entry.kind === 'context').length, 4)
})

test('accepting one change splices only that line into base SQL and keeps other changes pending', () => {
  const review = computeSqlLineReview(reviewBase, reviewAfter)
  const step = resolveSqlReviewUnit(reviewBase, reviewAfter, review.changes[0].id, 'accept')
  const expectedLine = review.changes[0].added[0].text
  assert.ok(step.baseSql.includes(expectedLine))
  assert.ok(!step.baseSql.includes('NULLIF(SUM(target_premium), 0)'))
  assert.equal(step.pending, true)
  assert.equal(computeSqlLineReview(step.baseSql, step.proposedSql).changes.length, 3)
  assert.ok(step.proposedSql.includes(expectedLine))
})

test('rejecting one change restores only that line in the proposal and keeps base SQL unchanged', () => {
  const review = computeSqlLineReview(reviewBase, reviewAfter)
  const step = resolveSqlReviewUnit(reviewBase, reviewAfter, review.changes[1].id, 'reject')
  assert.equal(step.baseSql, reviewBase)
  assert.ok(step.proposedSql.includes('SUM(target_premium), 1) AS target_attainment_pct'))
  assert.ok(step.proposedSql.includes('NULLIF(SUM(total_premium), 0)'))
  assert.equal(step.pending, true)
  assert.equal(computeSqlLineReview(step.baseSql, step.proposedSql).changes.length, 3)
})

test('line review can accept and reject changes one by one until no differences remain', () => {
  let base = reviewBase
  let proposed = reviewAfter
  // Accept the first change and reject the next one.
  let review = computeSqlLineReview(base, proposed)
  let step = resolveSqlReviewUnit(base, proposed, review.changes[0].id, 'accept')
  base = step.baseSql; proposed = step.proposedSql
  review = computeSqlLineReview(base, proposed)
  step = resolveSqlReviewUnit(base, proposed, review.changes[1].id, 'reject')
  base = step.baseSql; proposed = step.proposedSql
  review = computeSqlLineReview(base, proposed)
  assert.equal(review.changes.length, 2)
  // Reject the remaining changes; the saved SQL retains the accepted line.
  let guard = 0
  while (review.changes.length && guard++ < 10) {
    step = resolveSqlReviewUnit(base, proposed, review.changes[0].id, 'reject')
    base = step.baseSql; proposed = step.proposedSql
    review = computeSqlLineReview(base, proposed)
  }
  assert.equal(review.changes.length, 0)
  assert.ok(base.includes('NULLIF(SUM(total_premium), 0)'))
  assert.ok(!base.includes('NULLIF(SUM(target_premium), 0)'))
  assert.equal(base, proposed)
})

test('line review falls back to one block decision when a structural rewrite changes line count', () => {
  const review = computeSqlLineReview('SELECT a\nFROM t', 'SELECT a\n, b\nFROM t')
  assert.equal(review.changes.length, 1)
  assert.equal(review.changes[0].type, 'insert')
  const accepted = resolveSqlReviewUnit('SELECT a\nFROM t', 'SELECT a\n, b\nFROM t', review.changes[0].id, 'accept')
  assert.equal(accepted.baseSql, 'SELECT a\n, b\nFROM t')
  assert.equal(accepted.pending, false)
})
