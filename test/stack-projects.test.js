import test from 'node:test'
import assert from 'node:assert/strict'
import projects from '../public/stack-projects.json' with { type: 'json' }
import { upstream } from '../tools/stack-projects.mjs'

const packageNames = {
  npm: /^(?:@[a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9._-]*$/,
  pypi: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  cargo: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
}

test('the stack index has one row per GitHub repository and one upstream per normalized package', () => {
  assert.ok(Array.isArray(projects) && projects.length)
  const seen = new Set()
  let previous = ''
  for (const row of projects) {
    assert.match(row.repo, /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9][a-z0-9._-]{0,99}$/i)
    assert.doesNotMatch(row.repo, /\.git$/i)
    const repo = row.repo.toLowerCase()
    assert.ok(repo > previous, 'Unsorted or duplicate project ' + repo)
    previous = repo
    const { repo: _, ...groups } = row
    assert.ok(Object.keys(groups).length > 0)
    for (const [registry, names] of Object.entries(groups)) {
      assert.ok(Object.hasOwn(packageNames, registry), registry)
      assert.ok(Array.isArray(names) && names.length)
      assert.deepEqual(names, names.toSorted())
      for (const name of names) {
        assert.match(name, packageNames[registry])
        const id = registry + ':' + name
        assert.ok(!seen.has(id), 'Duplicate package ' + id)
        seen.add(id)
      }
    }
  }
})

test('the same name can resolve differently across registries and packages can share one source', () => {
  const repo = (kind, name) => projects.find((row) => row[kind]?.includes(name))?.repo
  assert.equal(repo('npm', 'uuid'), 'uuidjs/uuid')
  assert.equal(repo('cargo', 'uuid'), 'uuid-rs/uuid')
  assert.equal(repo('npm', 'react-dom'), 'react/react')
  assert.equal(repo('npm', 'react'), 'react/react')
  assert.equal(repo('npm', '@playwright/test'), 'microsoft/playwright')
  assert.equal(repo('npm', 'lucide-preact'), 'lucide-icons/lucide')
  assert.equal(repo('pypi', 'polars'), 'pola-rs/polars')
  assert.equal(repo('cargo', 'polars'), 'pola-rs/polars')
  assert.equal(repo('cargo', 'serde-json'), 'serde-rs/json')
})

test('registry checks use declared sources, reject ambiguity and account for public transfers', () => {
  const npm = (repository) => upstream('npm', 'pkg', { name: 'pkg', repository })
  assert.equal(npm({ url: 'git+https://github.com/facebook/react.git' }), 'react/react')
  assert.equal(npm('vercel/next.js'), 'vercel/next.js')
  assert.equal(npm('https://github.com.invalid/team/project'), undefined)
  assert.equal(npm('https://user@github.com/team/project'), undefined)
  assert.equal(upstream('npm', 'a', { name: 'b', repository: 'org/project' }), undefined)
  const python = (links) =>
    upstream('pypi', 'python-tool', { info: { name: 'Python._Tool', project_urls: links } })
  const source = { Code: 'https://github.com/Org/Tool', Sponsor: 'https://github.com/sponsors/Org' }
  assert.equal(python(source), 'org/tool')
  assert.equal(python({ ...source, Project: 'https://github.com/other/tool' }), undefined)
  assert.equal(
    upstream('cargo', 'a-lib', {
      crate: { name: 'a_lib', repository: 'https://github.com/launchbadge/sqlx' },
    }),
    'transact-rs/sqlx',
  )
})
