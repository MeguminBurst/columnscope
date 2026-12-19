import test from 'node:test'
import assert from 'node:assert/strict'
import { Profile, Csv, sniff, fixture, modes } from '../src/core.ts'
const rows = (s: string, w = 5, d = ',') => {
  const r: string[][] = []
  const parser = new Csv(d, (row) => r.push(row))
  for (let i = 0; i < s.length; i += w) parser.push(s.slice(i, i + w))
  parser.finish()
  return r
}
const profile = (s: string) => {
  const p = new Profile()
  rows(s).forEach((row) => p.read(row))
  return p.result()
}
test('BOM and CRLF boundaries', () =>
  assert.deepEqual(rows('\uFEFFa,b\r\n1,2\r\n', 1), [
    ['a', 'b'],
    ['1', '2'],
  ]))
test('embedded quotes and multiline values', () =>
  assert.deepEqual(rows('1,"a""b\r\nx",', 1), [['1', 'a"b\r\nx', '']]))
test('empty quoted value', () => assert.deepEqual(rows('""'), [['']]))
test('single header', () => assert.equal(profile('id,name').rows, 0))
test('ragged rows are excluded', () => {
  const p = profile('a,b\n1,2\n2,5,8\n4\n5,7')
  assert.deepEqual([p.rows, p.bad, p.columns[0].numeric?.mean], [4, 2, 3])
  assert.equal(p.otherWidths[0].row, 3)
})
test('date validity and leading zero', () => {
  const a = profile('a,b\n2024-02-29,001\n2023-02-29,010')
  assert.equal(a.columns[0].mixed, 1)
  assert.equal(a.columns[1].main, '文本')
})
test('trim, missing, population standard deviation', () => {
  const c = profile('a\n 2 \n\n4').columns[0]
  assert.equal(c.numeric?.sd, 1)
  assert.equal(c.pad, 1)
  assert.equal(c.missing, 1)
})
test('invalid quotes', () => {
  for (const s of ['a"', '"abc', '"text"q']) assert.throws(() => rows(s))
})
test('width, field and tracking limits', () => {
  assert.throws(() => rows('x'.repeat(65537)))
  assert.throws(() => rows(','.repeat(256)))
  const c = profile('id\n' + Array.from({ length: 720 }, (_, i) => String(i)).join('\n')).columns[0]
  assert.ok(c.limited)
  assert.equal(c.distinct, 512)
})
test('sniff ignores quoted delimiters', () => assert.equal(sniff('"field;;|","a,b"\n'), ','))
test('header warning', () => assert.equal(profile('id,id,').warnings.length, 2))
test('demo', () => {
  const d = profile(fixture())
  assert.equal(d.rows, 2400)
  assert.equal(d.bad, 5)
  assert.ok(d.columns[3].mixed > 0)
})
test('round trips 320 reproducible quoted documents', () => {
  let seed = 6913
  const pick = (n: number) => (seed = (seed * 16807) % 2147483647) % n
  for (let i = 0; i < 320; i++) {
    const d = modes[i % 4]
    const values = ['a,b', 'x"y', '\n', '甲', '🌱', '\r', '', '\r\n', ' ;', d]
    const a = Array.from({ length: 10 }, () =>
      Array.from({ length: 5 }, () => values[pick(values.length)]),
    )
    const src = a.map((row) => row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(d)).join('\r\n')
    assert.deepEqual(rows(src, 1 + pick(15), d), a)
  }
})

import { spawnSync } from 'node:child_process'
test('CLI strict gate', () => {
  for (const [target, opts, exit] of [
    ['harbour.csv', [], 0],
    ['harbour.csv', ['--strict'], 2],
    ['valid.tsv', ['--strict', '--delimiter=tab'], 0],
    ['nonexistent.csv', [], 1],
  ] as const) {
    const r = spawnSync(process.execPath, ['dist/columnscope.mjs', 'examples/' + target, ...opts], {
      encoding: 'utf8',
    })
    assert.equal(r.status, exit, r.stderr)
    if (exit !== 1) assert.equal(JSON.parse(r.stdout).columns.length, target === 'valid.tsv' ? 2 : 3)
  }
})
