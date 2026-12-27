import { expect, test } from 'vitest'
import { labels, measure, texts } from '../accuracy/measure'

const rows = labels(), postings = texts()

test('the labels are complete', () => {
  expect(rows).toHaveLength(120)
  expect(new Set(rows.map((r) => r.key)).size).toBe(120)
  for (const r of rows) expect(r.level, r.key).toMatch(/^(?:intern|fresher|junior|mid|senior|-|\?)$/)
})

// Needs the postings' text, which isn't in the repository. `npm run accuracy -- --load` fetches it.
test.skipIf(!postings)('reading real postings stays accurate', () => {
  const m = measure(rows, postings!)
  expect(m.found.f1).toBeGreaterThan(0.98)
  expect(m.must.f1).toBeGreaterThan(0.94)
  expect(m.years).toBeGreaterThan(0.97)
  expect(m.scoreError).toBeLessThan(0.025)
})
