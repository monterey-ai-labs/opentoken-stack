import test from 'node:test'
import assert from 'node:assert/strict'
import { stackIndex } from '../src/stack.js'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const rows = [
  { repo: 'org/tools', npm: ['@org/tools', 'dep'], cargo: ['dep-new'] },
  { repo: 'org/py', pypi: ['pack-name'] },
]
const snapshot = {
  date: '2026-12-24',
  checked: ['org/tools'],
  issues: [
    {
      repo: 'org/tools',
      number: 14,
      title: '</script><img src="https://example.invalid/">',
      labels: ['help wanted'],
      updated: '2026-12-23',
    },
  ],
}
const data = stackIndex(rows, snapshot)
const at = (path) => new URL(path, import.meta.url)
test('Registry and public name both have to match and monorepos appear once', () => {
  const input = [
    { type: 'npm', name: '@org/tools' },
    { type: 'npm', name: 'dep' },
    { type: 'npm', name: 'dep' },
    { type: 'cargo', name: 'dep_new' },
    { type: 'pypi', name: 'Pack.NAME' },
    { type: 'pypi', name: 'dep' },
    { type: 'npm', name: 'private-never-match' },
    { type: 'npm', name: '__proto__' },
  ]
  const result = data.match(input)
  assert.equal(result.list.length, 2)
  assert.equal(result.matched, 4)
  assert.deepEqual(
    result.list[0].matches.map((p) => p.name),
    ['@org/tools', 'dep', 'dep-new'],
  )
  assert.doesNotMatch(JSON.stringify(result), /private-never-match|Pack\.NAME|__proto__/)
  assert.equal(data.packages, 4)
})
test('Share only chosen public issue references, without titles, package names, or arbitrary destinations', () => {
  const url = data.links(['org/tools#14'])
  assert.equal(url, 'https://opentoken2.vercel.app/stack#v1/org/tools~14')
  assert.deepEqual(data.incoming(new URL(url).hash), [data.issues.get('org/tools#14')])
  assert.equal(data.incoming('#v1/org/py~123')[0].github, 'https://github.com/org/py/issues/123')
  for (const value of [
    null,
    [],
    [null],
    ['org/tools#14', 'org/tools#14'],
    ['org/py#123'],
    ['org/tools#14?private'],
  ])
    assert.equal(data.links(value), undefined)
  for (const hash of [
    '#v1/org/tools~14~x',
    '#v1/org/tools~01',
    '#v1/org/tools~0',
    '#v1/org/tools~1.1',
    '#v1/org/tools~14?x',
    '#v1/org/tools~9007199254740992',
    '#v1/org/tools~1,Org/tools~1',
    '#v1/org/tools%2F~1',
    '#v1/evil.com/foo~14',
    '#v1/other/project~1',
    '#v1/' + [1, 2, 3, 4, 5, 6, 7].map((n) => 'org/tools~' + n).join(','),
  ])
    assert.equal(data.incoming(hash), undefined)
})
test('Refuse malformed snapshots before publication', () => {
  for (const input of [
    [...rows, rows[0]],
    [...rows, { repo: 'evil/..', npm: ['test'] }],
    [...rows, { repo: 'org/ok', npm: ['dep'] }],
    [{ repo: 'org/unsafe?x', cargo: ['dep'] }],
  ])
    assert.throws(() => stackIndex(input, snapshot))
  for (const key of [
    { repo: 'org/other' },
    { number: 0 },
    { number: '5' },
    { labels: ['none'] },
    { updated: 'unknown' },
  ])
    assert.throws(() => stackIndex(rows, { ...snapshot, issues: [{ ...snapshot.issues[0], ...key }] }))
})
test('Terminal output stays within the offline issue list and never prints a private path or a parse error', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'opentoken-private-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'package.json'),
    script = fileURLToPath(at('../tools/stack.mjs'))
  const exec = (arg) => spawnSync(process.execPath, [script, arg], { cwd: dir, encoding: 'utf8', env: {} })
  const index = JSON.parse(readFileSync(at('../public/stack-projects.json')))
  const name = index.find((p) => p.npm?.length)?.npm[0]
  assert.ok(name)
  writeFileSync(
    path,
    JSON.stringify({
      name: 'private-never-print',
      dependencies: { [name]: '^1.0.0', 'private-never-print': '1.0.0' },
    }),
  )
  const ok = exec(path)
  assert.equal(ok.status, 0)
  assert.match(ok.stdout, /Matched 1 of 2 packages/)
  assert.doesNotMatch(ok.stdout, /private-never-print|opentoken-private-/)
  writeFileSync(path, '{"name":"private-never-print')
  for (const arg of [path, dir, join(dir, 'private-never-print')]) {
    const bad = exec(arg)
    assert.equal(bad.status, 2)
    assert.doesNotMatch(bad.stdout + bad.stderr, /private-never-print|opentoken-private-/)
  }
})
