// Run "node tools/stack-issues.mjs" with gh signed in to github.com.
// Only the project's public repository list is queried. No visitor manifests,
// issue bodies, comments, identities or model calls. Titles are display text.
// Inspect the most recently updated open issues for each exact label. The
// checks can't detect claims made in comments or guarantee ongoing availability.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const labels = ['good first issue', 'help wanted']
const project = /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_][a-z\d_.-]{0,99}$/i
const recent = 90 * 86400000
const limit = 12
const metadata = 'nameWithOwner visibility isArchived isDisabled hasIssuesEnabled'
const details = `fragment Candidate on Issue {
  __typename number title updatedAt state locked
  repository { nameWithOwner visibility }
  assignees(first:1) { totalCount }
  labels(first:30) { pageInfo { hasNextPage } nodes { name } }
  closedByPullRequestsReferences(first:1, includeClosedPrs:false) { totalCount }
  timelineItems(first:10, itemTypes:[CONNECTED_EVENT,CROSS_REFERENCED_EVENT]) {
    pageInfo { hasNextPage }
    nodes {
      __typename
      ... on ConnectedEvent { subject { __typename ... on PullRequest { state } } }
      ... on CrossReferencedEvent { source { __typename ... on PullRequest { state } } }
    }
  }
}`

function github(query) {
  const env = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }
  for (const k of ['PATH', 'HOME', 'USER', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_CONFIG_DIR', 'XDG_CONFIG_HOME'])
    if (process.env[k]) env[k] = process.env[k]
  const response = spawnSync('gh', ['api', 'graphql', '--hostname', 'github.com', '--input', '-'], {
    env,
    input: JSON.stringify({ query }),
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
  })
  const result = JSON.parse(response.stdout)
  if (response.status !== 0 && !result.errors?.length) throw Error()
  return result
}

function query(repos, issues) {
  const lists = issues
    ? labels
        .map(
          (label, i) => `l${i}:issues(
    first:${limit}, states:[OPEN], labels:[${JSON.stringify(label)}],
    orderBy:{field:UPDATED_AT,direction:DESC}
  ) { nodes { ...Candidate } }`,
        )
        .join('\n')
    : ''
  const fields = repos.map((repo, i) => {
    const [owner, name] = repo.split('/')
    return `r${i}:repository(owner:"${owner}", name:"${name}") { ${metadata} ${lists} }`
  })
  return `query Stack { rateLimit { remaining cost } ${fields.join('\n')} } ${issues ? details : ''}`
}

const matches = (record, repo) =>
  record?.visibility === 'PUBLIC' && record.nameWithOwner?.toLowerCase() === repo.toLowerCase()
const active = (record, repo) =>
  matches(record, repo) &&
  record.isArchived === false &&
  record.isDisabled === false &&
  record.hasIssuesEnabled === true
const complete = (connection) =>
  connection?.pageInfo?.hasNextPage === false && Array.isArray(connection.nodes)

function unclaimed(issue) {
  if (issue.assignees?.totalCount !== 0 || issue.closedByPullRequestsReferences?.totalCount !== 0)
    return false
  // Even an unlinked PR can already be working on this. Skip busy or
  // ambiguous histories, including references that aren't fully visible.
  const events = issue.timelineItems
  return (
    complete(events) &&
    events.nodes.every((event) => {
      const ref =
        event?.__typename === 'ConnectedEvent'
          ? event.subject
          : event?.__typename === 'CrossReferencedEvent'
            ? event.source
            : null
      return (
        ref?.__typename === 'Issue' ||
        (ref?.__typename === 'PullRequest' && ['CLOSED', 'MERGED'].includes(ref.state))
      )
    })
  )
}

const sensitive =
  /\b(?:secur(?:ity|e)|insecure|cve|cwe|ghsa|xss|sqli|ssrf|csrf|rce|dos|ddos|redos|vuln\w*|exploit\w*|attack\w*|malicious|malware|phishing|injection|privilege|permission\w*|bypass|traversal|unsafe|untrusted|secrets?|credentials?|passwords?|auth\w*|oauth|tokens?|jwt|private key|api key|tls|ssl|crypto\w*|privacy|pii|abuse|disclosure|leak\w*)\b/i
const unavailable =
  /\b(?:stale|blocked|duplicate|invalid|wontfix|wont fix|not planned|do not work|on hold|claimed|assigned|in progress|wip|has pr|pr (?:sent|open|pending)|pull request|needs triage)\b/i
const clean = (text) =>
  text
    .replace(/\p{Cf}/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()
function select(row, repo, requested, now) {
  if (
    row?.__typename !== 'Issue' ||
    row.state !== 'OPEN' ||
    row.locked !== false ||
    !matches(row.repository, repo) ||
    !Number.isSafeInteger(row.number) ||
    row.number < 1 ||
    !unclaimed(row) ||
    !complete(row.labels) ||
    typeof row.title !== 'string' ||
    typeof row.updatedAt !== 'string'
  )
    return null
  const time = Date.parse(row.updatedAt)
  if (
    !Number.isFinite(time) ||
    time < now - recent ||
    time > now ||
    new Date(time).toISOString().replace('.000Z', 'Z') !== row.updatedAt.replace('.000Z', 'Z')
  )
    return null
  const tags = row.labels.nodes.map((it) => it?.name?.toLowerCase())
  if (tags.some((tag) => !tag) || !tags.includes(requested)) return null
  const title = clean(row.title)
  if (!title || /@|https?:|www\.|\/(?:home|Users)\/|<script\b|\p{Cs}/iu.test(title)) return null
  const context = clean([title, ...tags].join(' ')).replace(/[_:/.-]+/g, ' ')
  if (sensitive.test(context) || unavailable.test(context)) return null
  return {
    time,
    repo,
    number: row.number,
    title:
      title.length <= 115
        ? title
        : title
            .slice(0, 114)
            .replace(/[\ud800-\udbff]$/, '')
            .trimEnd() + '…',
    labels: labels.filter((label) => tags.includes(label)),
    updated: row.updatedAt.slice(0, 10),
  }
}

function shortlist(record, repo, now) {
  const seen = new Map()
  for (const [i, label] of labels.entries()) {
    const nodes = record['l' + i]?.nodes
    if (!Array.isArray(nodes) || nodes.length > limit) throw Error()
    for (const row of nodes) {
      if (!row) throw Error()
      const issue = select(row, repo, label, now)
      const prior = seen.get(row.number)
      // Never combine conflicting versions of the same issue.
      const conflict = seen.has(row.number) && JSON.stringify(prior) !== JSON.stringify(issue)
      seen.set(row.number, conflict ? null : issue)
    }
  }
  return [...seen.values()]
    .filter(Boolean)
    .sort(
      (a, b) =>
        labels.indexOf(a.labels[0]) - labels.indexOf(b.labels[0]) || b.time - a.time || b.number - a.number,
    )
    .slice(0, 3)
    .map(({ time, ...issue }) => issue)
}

export function collect(projects, request = github, now = Date.now()) {
  const repos = projects.map((p) => p?.repo)
  if (
    !repos.length ||
    repos.length > 280 ||
    repos.some((r) => typeof r !== 'string' || !project.test(r)) ||
    new Set(repos.map((r) => r.toLowerCase())).size !== repos.length
  )
    throw Error()
  const snapshot = { date: new Date(now).toISOString().slice(0, 10), checked: [], issues: [] }
  const stats = { calls: 0, points: 0, skipped: 0 }
  let remaining = Infinity
  function ask(batch, issues = false) {
    // Leave room for the next query and for other projects sharing gh.
    const reserve = issues ? 8 : 2
    if (remaining < 1200 + reserve || stats.points + reserve > 600 || stats.calls >= 72) return null
    stats.calls++
    const { data, errors } = request(query(batch, issues))
    const rate = data?.rateLimit
    // A GitHub internal error can affect one repository in a batch. Discard
    // that whole response, charge the reserve, and split to isolate it.
    if (
      issues &&
      errors?.length &&
      errors.every((e) => /^Something went wrong while executing your query/.test(e?.message))
    ) {
      stats.points += Math.max(reserve, rate?.cost ?? 0)
      remaining = Math.min(remaining - reserve, rate?.remaining ?? Infinity)
      if (!Number.isSafeInteger(stats.points) || !Number.isSafeInteger(remaining)) throw Error()
      if (remaining < 1200 || stats.points > 600) return null
      if (batch.length === 1) {
        stats.skipped++
        return [null]
      }
      const mid = Math.ceil(batch.length / 2)
      const first = ask(batch.slice(0, mid), true)
      const last = first && ask(batch.slice(mid), true)
      return last && first.concat(last)
    }
    if (
      errors?.length ||
      !Number.isSafeInteger(rate?.cost) ||
      rate.cost < 0 ||
      !Number.isSafeInteger(rate?.remaining) ||
      rate.remaining < 0
    )
      throw Error()
    remaining = rate.remaining
    stats.points += rate.cost
    if (remaining < 1200 || stats.points > 600) return null
    return batch.map((repo, i) => {
      const record = data['r' + i]
      if (!record) throw Error()
      return active(record, repo) ? record : null
    })
  }
  if (!ask([])) return { stats }
  // Preflight visibility before requesting any issues, then check it again.
  const eligible = []
  for (let i = 0; i < repos.length; i += 60) {
    const batch = repos.slice(i, i + 60)
    const records = ask(batch)
    if (!records) return { stats }
    eligible.push(...batch.filter((repo, j) => records[j]))
  }
  for (let i = 0; i < eligible.length; i += 5) {
    const batch = eligible.slice(i, i + 5)
    const records = ask(batch, true)
    if (!records) return { stats }
    for (const [j, repo] of batch.entries()) {
      if (!records[j]) continue
      snapshot.checked.push(repo)
      snapshot.issues.push(...shortlist(records[j], repo, now))
    }
  }
  return { snapshot, stats }
}

export function serialize(snapshot) {
  const escape = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026' }
  return JSON.stringify(snapshot).replace(/[<>&]/g, (ch) => escape[ch]) + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const source = process.argv[2] ?? new URL('../public/stack-projects.json', import.meta.url)
    const { snapshot, stats } = collect(JSON.parse(readFileSync(source, 'utf8')))
    if (!snapshot) {
      console.error('Stopped at the GitHub budget. Previous snapshot unchanged.')
      process.exitCode = 1
    } else {
      if (!snapshot.checked.length) throw Error()
      writeFileSync(new URL('../public/stack-issues.json', import.meta.url), serialize(snapshot))
      console.log(
        snapshot.checked.length,
        'public repositories checked,',
        snapshot.issues.length,
        'issues,',
        new Set(snapshot.issues.map((r) => r.repo)).size,
        'with matches,',
        stats.calls,
        'requests,',
        stats.points,
        'points including error reserves,',
        stats.skipped,
        'skipped due to GitHub errors.',
      )
    }
  } catch {
    console.error('Could not refresh. Check the project list, gh authentication and GitHub availability.')
    process.exitCode = 1
  }
}
