// For maintainers only. Check the public list, never a visitor's file.
// node tools/stack-projects.mjs --verify [owner/repo ...]
// Only fixed registry endpoints are requested. Repository URLs are data.
// Review mismatches manually before editing public/stack-projects.json.
import { setTimeout as pause } from 'node:timers/promises'
import projects from '../public/stack-projects.json' with { type: 'json' }

const registries = {
  npm: (id) => 'https://registry.npmjs.org/' + id + '/latest',
  pypi: (id) => 'https://pypi.org/pypi/' + id + '/json',
  cargo: (id) => 'https://crates.io/api/v1/crates/' + id,
}

// GitHub transfers confirmed against the public repositories. Published
// releases of eslint-plugin-react-hooks and sqlx still use the older paths.
const transfers = new Map([
  ['facebook/react', 'react/react'],
  ['launchbadge/sqlx', 'transact-rs/sqlx'],
])

function github(value) {
  if (typeof value !== 'string') return
  const match =
    /^(?:git\+)?(?:https?|git|ssh):\/\/(?:git@)?github\.com\/([a-z0-9-]+\/[a-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(
      value,
    )
  const repo = match?.[1].toLowerCase()
  if (repo && !repo.startsWith('sponsors/')) return transfers.get(repo) || repo
}

export function upstream(registry, name, metadata) {
  if (registry === 'npm' && metadata.name === name) {
    const repo = metadata.repository?.url ?? metadata.repository
    if (typeof repo === 'string' && /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repo))
      return github('https://github.com/' + repo)
    return github(repo)
  }
  if (registry === 'pypi' && metadata.info?.name?.toLowerCase().replace(/[-_.]+/g, '-') === name) {
    const candidates = new Set(
      Object.values(metadata.info.project_urls || {})
        .map(github)
        .filter(Boolean),
    )
    if (candidates.size === 1) return [...candidates][0]
  }
  if (registry === 'cargo' && metadata.crate?.name?.toLowerCase().replaceAll('_', '-') === name)
    return github(metadata.crate.repository)
}

async function verify([flag, ...requested]) {
  if (flag !== '--verify' || requested.some((id) => !projects.some((row) => row.repo === id)))
    throw Error('Use --verify with optional owner/repo names from the public index.')
  const rows = projects.filter((row) => !requested.length || requested.includes(row.repo))
  let checked = 0
  for (const [registry, url] of Object.entries(registries)) {
    for (const row of rows) {
      for (const name of row[registry] || []) {
        const response = await fetch(url(encodeURIComponent(name)), {
          headers: { 'User-Agent': 'OpenToken package index/1.0 (https://opentoken2.vercel.app/)' },
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
        })
        if (!response.ok) throw Error(registry + ' ' + name + ' returned HTTP ' + response.status)
        const repo = upstream(registry, name, await response.json())
        if (repo !== row.repo.toLowerCase()) {
          console.error('Review', registry, name, row.repo, 'registry reports', repo || 'no unique source')
          process.exitCode = 1
        } else checked++
        await pause(registry === 'cargo' ? 1100 : 200)
      }
    }
  }
  console.log(checked, 'package mappings confirmed from public metadata.')
}

if (import.meta.main) await verify(process.argv.slice(2))
