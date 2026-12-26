import assert from 'node:assert/strict'
import { test } from 'node:test'
import { manifestNames, readManifest } from '../src/stack-files.js'

const expected = (type, names, status = 'ok') => ({
  status,
  packages: names.map((name) => ({ type, name })),
})
const npm = (pkg) => readManifest('package.json', JSON.stringify(pkg))
const python = (text) => readManifest('pyproject.toml', text)
const cargo = (text) => readManifest('Cargo.toml', text)

test('npm selects only direct registry entries, once per package', () => {
  const pkg = {
    name: 'my-local-app',
    private: true,
    scripts: { preinstall: 'throw Error("do not run this")' },
    dependencies: { preact: '^10.24.2', '@types/node': '>= 18.1 <24', 'chart.js': '4.x' },
    peerDependencies: { preact: '^10 || ^11', vite: '~5.3.2 || ^6' },
    devDependencies: { 'test-runner': 'next' },
    optionalDependencies: { native: '1.0.0-rc.2+build.5' },
    overrides: { indirect: '1' },
    workspaces: ['packages/*'],
  }
  assert.deepEqual(
    npm(pkg),
    expected('npm', ['preact', '@types/node', 'chart.js', 'test-runner', 'vite', 'native']),
  )
})

test('npm omits links, aliases, local workspaces, non-names and conflicting sources', () => {
  const pkg = {
    dependencies: {
      keep: '*',
      both: '^2',
      'bad scope': '*',
      'a/b': '1',
      '@wrong/scope/extra': '1',
      '.file': '1',
      ['x'.repeat(215)]: '1',
      absolute: '/private/project',
      local: 'file:../private',
      workspace: 'workspace:*',
      link: 'link:../a',
      fork: 'github:person/secret',
      owner: 'org/repo#HEAD',
      ssh: 'git+ssh://git@host/repo.git',
      remote: 'https://example.test/pkg.tgz',
      alias: 'npm:@company/private@1.2.3',
      invalid: { version: '1' },
    },
    optionalDependencies: { both: 'file:./local' },
  }
  assert.deepEqual(npm(pkg), expected('npm', ['keep'], 'partial'))
})

test('requirements lists keep normalized names only, with PEP extras, markers and comments', () => {
  const text = `\uFEFF# a comment
    Requests[Socks, security]>=2.3, <3.0   # note
    abc_._Foo-Bar ~= 1.0.2; python_version >= "3.11" and os_name != "nt"
    ABC-foo_bar
    Pillow (==10.*)
    tqdm
    MyPackage!=1.0a1,>=0.7
  `.replaceAll('\n', '\r\n')
  for (const file of ['requirements.txt', 'requirements-dev.txt', 'requirements-ci-test.txt'])
    assert.deepEqual(
      readManifest(file, text),
      expected('pypi', ['requests', 'abc-foo-bar', 'pillow', 'tqdm', 'mypackage']),
    )
})

test('requirements ignore options, includes, paths, direct sources and continuation text', () => {
  const lines = [
    'numpy==2.0.0',
    '--extra-index-url https://user:token@example.test',
    '-c other.txt',
    '-r requirements-dev.txt',
    '-e ./repo',
    'git+https://example.test/lib.git#egg=direct',
    'a_name @ file:///secret',
    'https://local.test/artifact.whl',
    'local.whl',
    'local.tar.gz',
    'local.tar.xz; python_version < "3.11"',
    'private.txt',
    '../data',
    '/private/file',
    'missing ; oops',
    'foo [bad extra]',
    'ignored==0.1 \\',
    '    --hash=sha256:123',
    '--find-links \\',
    'a-filename',
    'PlainName # @mention',
    'my_lib',
    'MY-LIB[url] @ https://private.test/one',
  ]
  assert.deepEqual(
    readManifest('requirements.txt', lines.join('\n')),
    expected('pypi', ['numpy', 'plainname'], 'partial'),
  )
})

test('pyproject parses project, optional and development arrays without inferring build tools', () => {
  assert.deepEqual(
    python(`
    [build-system]
    requires = ['setuptools']
    [project]
    name = "private-project"
    dependencies = [
      'Requests>=2', # "ignored"
      "httpx[http2]>=0.23 ; python_version >= '3.8'",
      'num_py',
    ]
    [project.optional-dependencies]
    docs = ["Sphinx", "num.py"]
    [dependency-groups]
    dev = ["coverage", "pytest"]
    [tool.example]
    dependencies = ['unused']
  `),
    expected('pypi', ['requests', 'httpx', 'num-py', 'sphinx', 'coverage', 'pytest']),
  )
})

test('Poetry honors Python restrictions, groups and explicit nonregistry sources', () => {
  assert.deepEqual(
    python(`
    [project]
    dependencies = ["sub_lib", "overridden", "tool @ https://example.test/artifact.whl"]
    [tool.poetry.dependencies]
    python = "^3.11"
    requests = "^2.0"
    "pkg.One" = { version = ">=1.3, <2", extras = ["io","csv"], optional = true }
    local = { path = "../private" }
    remote = { git = 'https://example.test/one' }
    sub-lib = { source = 'private', version = '*' }
    [tool.poetry.group.dev.dependencies]
    pytest = "*"
    [tool.uv.sources]
    overridden = { workspace = true }
    [[tool.poetry.source]]
    name = "private"
    url = "https://company.test/index#foo"
  `),
    expected('pypi', ['requests', 'pkg-one', 'pytest'], 'partial'),
  )
})

test('Cargo collects registry dependencies across features, tables and targets', () => {
  assert.deepEqual(
    cargo(`
    [package]
    name = "private"
    version = "0.1.0"
    authors = ["Somebody"]
    [dependencies]
    serde_json = { version="1.0", default-features=false, features=["std", "rust"] }
    "named-crate" = ">=0.3, <0.9"
    [dependencies.tokio]
    version = "1"
    features = ["macros", "rt"]
    [dev-dependencies]
    serde-json = "^1"
    [build-dependencies]
    cc = "1.*"
    [target.'cfg(target_os = "linux")'.dependencies]
    libc = "0.2"
    [[bin]]
    name = "ignore"
    path = "src/main.rs"
  `),
    expected('cargo', ['serde-json', 'named-crate', 'tokio', 'cc', 'libc']),
  )
})

test('Cargo patches, replacement, path, git, explicit registries, aliases and inheritance stay out', () => {
  assert.deepEqual(
    cargo(`
    [dependencies]
    ok = "1"
    gone = "1"
    replaced = "1"
    alias = { version="1", package="real" }
    local = { version="1", path="../crate" }
    private = { version="1", registry="company" }
    gitlib = { git="https://example.test/lib", version="1" }
    inherited.workspace = true
    [workspace.dependencies]
    inherited = "1"
    [patch.crates-io]
    gone = { path = "../gone" }
    [replace]
    "replaced:1.0.0" = { path="../private" }
  `),
    expected('cargo', ['ok'], 'partial'),
  )
})

test('Malformed, unsupported, empty and tricky files never echo inputs or invent package names', () => {
  assert.equal(typeof manifestNames, 'string')
  for (const [name, text, status] of [
    ['package-lock.json', '{"name":"secret"}', 'unsupported'],
    ['../package.json', '{}', 'unsupported'],
    ['setup.py', 'import private', 'unsupported'],
    ['package.json', '{"secret"', 'invalid'],
    ['package.json', '{"dependencies":[]}', 'invalid'],
    ['package.json', '[]', 'invalid'],
    ['package.json', null, 'invalid'],
    ['package.json', '{"private":true}', 'empty'],
    ['requirements.txt', '# just comments', 'empty'],
    ['requirements.txt', '\0secret', 'invalid'],
    ['pyproject.toml', '[project]\ndependencies = ["ok" "secret"]', 'invalid'],
    ['pyproject.toml', '[project]\ndynamic = ["dependencies"]', 'partial'],
    ['Cargo.toml', '[package]\ndescription = """\n[dependencies]\nsecret = "1"\n"""', 'unsupported'],
    ['Cargo.toml', '[dependencies]\nkeep = "1"\nkeep = "secret"', 'invalid'],
    ['Cargo.toml', 'x = ' + '['.repeat(100) + ']'.repeat(100), 'unsupported'],
    ['Cargo.toml', '[package.metadata.dependencies]\nsecret = "1"', 'empty'],
  ])
    assert.deepEqual(readManifest(name, text), { status, packages: [] })
})

test('Enforces one MiB of UTF-8 data and 1500 distinct packages without partial truncation', () => {
  const max = 1024 * 1024
  assert.deepEqual(readManifest('requirements.txt', '#' + 'a'.repeat(max - 1)), {
    status: 'empty',
    packages: [],
  })
  for (const text of ['x'.repeat(max + 1), '한'.repeat(max / 2)])
    assert.deepEqual(readManifest('package.json', text), { status: 'limit', packages: [] })
  const many = Array.from({ length: 1500 }, (_, i) => 'pkg' + i)
  assert.deepEqual(readManifest('requirements.txt', [...many, 'pkg0'].join('\n')), expected('pypi', many))
  assert.deepEqual(readManifest('requirements.txt', [...many, 'another'].join('\n')), {
    status: 'limit',
    packages: [],
  })
})
