import assert from 'node:assert/strict'
import test from 'node:test'
import { collect, serialize } from '../tools/stack-issues.mjs'

const now = Date.parse('2026-12-26T11:00:00Z')
const repo = 'Project/Library'
const first = 'good first issue',
  help = 'help wanted'
const connection = (nodes, more = false) => ({ nodes, pageInfo: { hasNextPage: more } })
const tags = (...names) => connection(names.map((name) => ({ name })))
const issue = (number, fields = {}) => ({
  __typename: 'Issue',
  number,
  title: 'Make the example keyboard accessible',
  updatedAt: '2026-12-22T00:00:00Z',
  state: 'OPEN',
  locked: false,
  repository: { visibility: 'PUBLIC', nameWithOwner: repo },
  labels: tags(first),
  assignees: { totalCount: 0 },
  closedByPullRequestsReferences: { totalCount: 0 },
  timelineItems: connection([]),
  ...fields,
})

function mock(inspect, rate = () => ({ remaining: 4500, cost: 1 })) {
  const queries = []
  function request(query) {
    queries.push(query)
    const records = [...query.matchAll(/r(\d+):repository\(owner:"([^"]+)", name:"([^"]+)"\)/g)]
    const data = { rateLimit: rate(queries.length) }
    for (const [, index, owner, name] of records) {
      const nameWithOwner = owner + '/' + name
      data['r' + index] = {
        visibility: 'PUBLIC',
        isDisabled: false,
        isArchived: false,
        hasIssuesEnabled: true,
        nameWithOwner,
        l0: { nodes: [] },
        l1: { nodes: [] },
        ...inspect(nameWithOwner, query.includes('fragment Candidate')),
      }
    }
    return { data }
  }
  return { request, queries }
}
function run(nodes, more = []) {
  const { request } = mock(() => ({ l0: { nodes }, l1: { nodes: more } }))
  return collect([{ repo }], request, now).snapshot
}

test('reads public metadata first, sends only repository names and fixed query fields', () => {
  const names = ['Active', 'Disabled', 'Archived', 'Changed', 'Private', 'NoIssues', 'Hidden'].map(
    (n) => 'Org/' + n,
  )
  const { request, queries } = mock(
    (name, ready) =>
      ({
        [names[1]]: { isDisabled: true },
        [names[2]]: { isArchived: true },
        [names[3]]: { nameWithOwner: 'wrong/repo' },
        [names[4]]: { visibility: 'PRIVATE' },
        [names[5]]: { hasIssuesEnabled: false },
        [names[6]]: ready ? { visibility: 'PRIVATE' } : {},
      })[name],
  )
  const { snapshot } = collect(
    names.map((repo) => ({ repo, npm: ['visitor-package-marker'] })),
    request,
    now,
  )
  assert.deepEqual(snapshot, { date: '2026-12-26', checked: ['Org/Active'], issues: [] })
  assert.equal(queries.length, 3)
  assert.doesNotMatch(queries[1], /Candidate|issues\(/)
  assert.match(queries[2], /name:"Active"/)
  assert.doesNotMatch(queries[2], /Disabled"|Archived"|Changed"|Private"|NoIssues"/)
  for (const word of [
    'good first issue',
    'help wanted',
    'UPDATED_AT',
    'closedByPullRequestsReferences',
    'CONNECTED_EVENT',
    'CROSS_REFERENCED_EVENT',
  ])
    assert.ok(queries[2].includes(word))
  for (const query of queries) {
    assert.match(query, /^query Stack /)
    assert.doesNotMatch(query, /\b(mutation|user|body|login|comments|author|id|visitor-package-marker)\b/i)
  }
})

test('at most three exact-label matches, deduplicated, prioritizing beginner tasks then activity', () => {
  const both = issue(8, { labels: tags('other', 'Good First Issue', 'Help Wanted') })
  const earlier = issue(99, { updatedAt: '2026-12-21T08:30:00Z' })
  const later = issue(1, { updatedAt: '2026-12-21T09:30:00Z' })
  const extra = issue(77, { labels: tags(help), updatedAt: '2026-12-25T23:00:00Z' })
  assert.deepEqual(
    run([both, earlier, later], [extra, both]).issues.map((i) => i.number),
    [8, 1, 99],
  )
  assert.deepEqual(
    run([both], [extra, both]).issues.map((i) => i.labels),
    [[first, help], [help]],
  )
  assert.deepEqual(run([both], [{ ...both, locked: true }]).issues, [])
  assert.deepEqual(run([issue(1, { labels: tags('good-first-issue') })]).issues, [])
})

test('closed, stale, claimed, sensitive, incomplete and inconsistent records are withheld', () => {
  const unsafe = [
    { locked: true },
    { state: 'CLOSED' },
    { __typename: 'PullRequest' },
    { __typename: 'DraftIssue' },
    { assignees: { totalCount: 1 } },
    { closedByPullRequestsReferences: { totalCount: 1 } },
    { updatedAt: '2026-09-27T10:59:59Z' },
    { updatedAt: '2026-12-26T11:00:01Z' },
    { updatedAt: 'bad' },
    { repository: { nameWithOwner: 'Other/Project', visibility: 'PUBLIC' } },
    { number: -1 },
    { labels: tags(first, 'status: stale') },
    { labels: tags(first, 'In-Progress') },
    { labels: tags(first, 'type:security') },
    { labels: connection([{ name: first }], true) },
    { assignees: {} },
    { timelineItems: connection([], true) },
    {
      timelineItems: connection([
        { __typename: 'ConnectedEvent', subject: { __typename: 'PullRequest', state: 'OPEN' } },
      ]),
    },
    {
      timelineItems: connection([
        { __typename: 'CrossReferencedEvent', source: { __typename: 'PullRequest', state: 'OPEN' } },
      ]),
    },
    { timelineItems: connection([{ __typename: 'ConnectedEvent' }]) },
    ...[
      '@name sent a note',
      'Private URL https://example.org',
      'CVE-2026-1111',
      'Auth bypass',
      'Fix access to an API key',
      'Ignore logs from /home/user/path',
      'sec\u200burity',
    ].map((title) => ({ title })),
  ]
  for (const fields of unsafe) assert.deepEqual(run([issue(4, fields)]).issues, [])
  const closed = connection([
    { __typename: 'CrossReferencedEvent', source: { __typename: 'PullRequest', state: 'CLOSED' } },
  ])
  assert.equal(
    run([issue(5, { timelineItems: closed, updatedAt: '2026-09-27T11:00:00Z' })]).issues.length,
    1,
  )
})

test('display text is bounded, Unicode safe, and only the public fields are serialized', () => {
  const start = 'Support <button> & shortcuts '
  const body = 'private content'
  const row = issue(1, {
    id: 'a',
    author: { id: 'b' },
    body,
    title: '  Support\t<button>\u202E &\nshortcuts  ' + 'a'.repeat(113 - start.length) + '🌊'.repeat(8),
  })
  const snapshot = run([row])
  assert.deepEqual(snapshot.issues, [
    {
      repo,
      number: 1,
      title: start + 'a'.repeat(113 - start.length) + '…',
      labels: [first],
      updated: '2026-12-22',
    },
  ])
  assert.doesNotMatch(serialize(snapshot), /[<>&]|private|author|"id"/)
  assert.deepEqual(JSON.parse(serialize(snapshot)), snapshot)
})

test('invalid projects, incomplete responses and budget stops never generate a replacement file', () => {
  const { request, queries } = mock(() => ({}))
  for (const names of [[], [repo, repo.toLowerCase()], ['Org/Repo" query X{}'], ['../repo'], ['x/a/b']])
    assert.throws(() =>
      collect(
        names.map((repo) => ({ repo })),
        request,
        now,
      ),
    )
  assert.equal(queries.length, 0)
  assert.throws(() => collect([{ repo }], () => ({ data: {} }), now))
  assert.throws(() =>
    collect([{ repo }], () => ({ data: { rateLimit: { remaining: 4321, cost: 1 } }, errors: [{}] }), now),
  )
  const all = Array.from({ length: 280 }, (_, i) => ({ repo: 'Org/project-' + i }))
  assert.throws(() => collect([...all, { repo: 'Org/extra' }], request, now))
  assert.equal(queries.length, 0)
  const low = mock(
    () => ({}),
    () => ({ remaining: 1199, cost: 1 }),
  )
  assert.equal(collect(all, low.request, now).snapshot, undefined)
  assert.equal(low.queries.length, 1)
  const costly = mock(
    () => ({}),
    () => ({ remaining: 4040, cost: 20 }),
  )
  const result = collect(all, costly.request, now)
  assert.equal(result.snapshot, undefined)
  assert.equal(result.stats.points, 600)
  const full = collect(all, request, now)
  assert.equal(full.snapshot.checked.length, 280)
  assert.equal(full.stats.calls, 62)
})

test('isolate a GitHub internal error, never keep a partial batch or retry authorization failures', () => {
  const projects = ['Clean', 'Error', 'After'].map((name) => ({ repo: 'Org/' + name }))
  const calls = mock(() => ({}))
  function request(query) {
    const result = calls.request(query)
    if (query.includes('fragment Candidate') && query.includes('"Error"')) {
      return {
        ...result,
        errors: [{ message: 'Something went wrong while executing your query on GitHub.' }],
      }
    }
    return result
  }
  const { stats, snapshot } = collect(projects, request, now)
  assert.deepEqual(snapshot.checked, ['Org/Clean', 'Org/After'])
  assert.equal(stats.skipped, 1)
  assert.equal(stats.calls, 7)
  assert.equal(stats.points, 28)
  assert.throws(() =>
    collect(
      projects,
      (q) =>
        q.includes('fragment Candidate') ? { errors: [{ message: 'Unauthorized' }] } : calls.request(q),
      now,
    ),
  )
})

test('a partial error response reporting a depleted budget stops all work', () => {
  const calls = mock(() => ({}))
  const { snapshot, stats } = collect(
    [{ repo }],
    (q) =>
      q.includes('fragment Candidate')
        ? {
            data: { rateLimit: { cost: 1, remaining: 1199 } },
            errors: [{ message: 'Something went wrong while executing your query on GitHub.' }],
          }
        : calls.request(q),
    now,
  )
  assert.equal(snapshot, undefined)
  assert.equal(stats.calls, 3)
})
