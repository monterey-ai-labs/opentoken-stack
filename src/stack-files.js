// Pure, offline extraction. A bare registry name is a candidate, never proof
// of public availability. No project metadata or error detail leaves here.
export const manifestNames =
  'package.json, requirements.txt, requirements-*.txt, pyproject.toml and Cargo.toml'
const limit = 'limit'
const unsupported = 'unsupported'
const invalid = 'invalid'
const table = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const npmName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
const pythonName = /^[a-zA-Z0-9](?:[a-zA-Z0-9_.-]*[a-zA-Z0-9])?$/
const cargoName = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/
const normalize = (type, name) => {
  if (typeof name !== 'string' || name.length > 214) return ''
  if (type === 'npm') return npmName.test(name) ? name : ''
  if (type === 'cargo') return cargoName.test(name) ? name.toLowerCase().replaceAll('_', '-') : ''
  return pythonName.test(name) ? name.toLowerCase().replace(/[-_.]+/g, '-') : ''
}

// Accept ordinary versions/ranges and npm distribution tags. Deliberately
// leave out aliases and any protocol, path, repository or workspace syntax.
const constraint =
  /^(?:\^|~=?|[<>]=?|==?|!=)?v?(?:\d+|[x*])(?:\.(?:\d+|[x*])){0,3}(?:[-a-z][\w.-]*)?(?:\+[\w.-]+)?$/i
function version(value, type) {
  if (typeof value !== 'string' || !value.trim()) return false
  if (type === 'npm' && /^[a-zA-Z][a-zA-Z0-9._-]*$/.test(value)) return true
  return value.split(/\|\||,/).every((range) => {
    const words = range
      .trim()
      .replace(/([<>=!~^])\s+/g, '$1')
      .split(/\s+/)
    if (words.length === 3 && words[1] === '-') words.splice(1, 1)
    return words.every((part) => constraint.test(part))
  })
}

function requirement(line) {
  const [spec, marker, extra] = line.split(';', 3)
  if (
    /[\n\r\u2028\u2029]/.test(line) ||
    /\.(?:whl|zip|tar|tar\.(?:gz|bz2|xz)|tgz|egg|txt)$/i.test(spec.trim())
  )
    return ''
  if (
    extra !== undefined ||
    (marker !== undefined &&
      (!/^[a-zA-Z0-9_.<>=!~()'" ,+-]+$/.test(marker) || !/(?:[<>=!]|\bin\b)/.test(marker)))
  )
    return ''
  const match = /^([a-zA-Z0-9_.-]+)\s*(?:\[([^\]]+)\])?\s*(.*)$/.exec(spec.trim())
  if (!match || (match[2] && !match[2].split(',').every((name) => pythonName.test(name.trim())))) return ''
  let range = match[3]
  if (range.startsWith('(') && range.endsWith(')')) range = range.slice(1, -1)
  if (range && !range.split(',').every((r) => /^(?:[!=]=|===|~=|[<>]=?)\s*v?\d[\w.+!*-]*$/i.test(r.trim())))
    return ''
  return match[1]
}

// A small TOML subset. Track quoted keys, comments, arrays and inline
// tables even in unrelated sections so example text can't become metadata.
// Fail closed on unfamiliar syntax instead of guessing where a table ends.
function toml(text) {
  let i = 0
  function take(token) {
    if (!text.startsWith(token, i)) return false
    i += token.length
    return true
  }
  function match(re) {
    re.lastIndex = i
    const part = re.exec(text)
    if (!part) throw unsupported
    i = re.lastIndex
    return part[0]
  }
  function space() {
    while (text[i] === ' ' || text[i] === '\t') i++
  }
  function lines() {
    do {
      space()
      if (take('#')) while (i < text.length && text[i] !== '\n') i++
    } while (take('\n'))
  }
  function string() {
    if (text[i] !== '"' && text[i] !== "'") return null
    if (text.startsWith(text[i].repeat(3), i)) throw unsupported
    return text[i] === "'" ? match(/'[^'\n]*'/y).slice(1, -1) : JSON.parse(match(/"(?:[^"\\\n]|\\.)*"/y))
  }
  function path() {
    const keys = []
    do {
      space()
      keys.push(string() ?? match(/[a-zA-Z0-9_-]+/y))
      if (keys.length > 16) throw unsupported
      space()
    } while (take('.'))
    return keys
  }
  function section(parent, keys) {
    for (const key of keys) {
      if (!Object.hasOwn(parent, key)) parent[key] = Object.create(null)
      parent = parent[key]
      if (!table(parent)) throw invalid
    }
    return parent
  }
  function set(parent, depth) {
    const keys = path()
    const key = keys.pop()
    const target = section(parent, keys)
    if (Object.hasOwn(target, key) || !take('=')) throw invalid
    space()
    target[key] = value(depth)
  }
  function value(depth) {
    if (depth > 10) throw unsupported
    const word = string()
    if (word !== null) return word
    const array = take('[')
    if (!array && !take('{')) {
      if (take('true')) return true
      if (take('false')) return false
      match(/[+-]?[0-9][0-9_.]*/y)
      return null
    }
    const result = array ? [] : Object.create(null)
    const end = array ? ']' : '}'
    for (;;) {
      if (array) lines()
      else space()
      if (take(end)) return result
      if (array) result.push(value(depth + 1))
      else set(result, depth + 1)
      if (array) lines()
      else space()
      if (take(end)) return result
      if (!take(',')) throw invalid
    }
  }
  const root = Object.create(null)
  const declared = new Set()
  let current = root
  lines()
  while (i < text.length) {
    if (take('[')) {
      const repeated = take('[')
      const keys = path()
      if (!take(repeated ? ']]' : ']')) throw invalid
      if (repeated) {
        const key = keys.pop()
        const parent = section(root, keys)
        if (!Object.hasOwn(parent, key)) parent[key] = []
        if (!Array.isArray(parent[key])) throw invalid
        current = Object.create(null)
        parent[key].push(current)
      } else {
        current = section(root, keys)
        if (declared.has(current)) throw invalid
        declared.add(current)
      }
    } else set(current, 0)
    space()
    if (i < text.length && text[i] !== '#' && text[i] !== '\n') throw invalid
    lines()
  }
  return root
}

export function readManifest(fileName, text) {
  const none = (status) => ({ status, packages: [] })
  if (typeof fileName !== 'string') return none(unsupported)
  const file = fileName.toLowerCase()
  const requirements = /^requirements(?:-[a-z0-9_-]+)?\.txt$/.test(file)
  if (!requirements && !['package.json', 'pyproject.toml', 'cargo.toml'].includes(file))
    return none(unsupported)
  if (typeof text !== 'string') return none(invalid)
  const maxBytes = 1024 * 1024
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) return none(limit)
  if (text.includes('\0')) return none(invalid)
  const type = file === 'package.json' ? 'npm' : file === 'cargo.toml' ? 'cargo' : 'pypi'
  const names = new Set()
  const excluded = new Set()
  let partial = false
  function add(raw) {
    const name = normalize(type, raw)
    if (name) names.add(name)
    else partial = true
    if (names.size > 1500) throw limit
  }
  function skip(raw) {
    excluded.add(normalize(type, raw))
    partial = true
  }
  function each(group, visit) {
    if (group === undefined) return
    if (!table(group)) throw invalid
    for (const [key, value] of Object.entries(group)) visit(key, value)
  }
  function group(entries) {
    const allowed =
      type === 'pypi'
        ? ['version', 'extras', 'optional', 'markers', 'python', 'platform', 'allow-prereleases']
        : ['version', 'features', 'optional', 'default-features', 'default_features']
    each(entries, (name, spec) => {
      if (type === 'pypi' && name === 'python') return
      if (type !== 'npm' && table(spec) && Object.keys(spec).every((k) => allowed.includes(k)))
        spec = spec.version
      if (version(spec, type)) add(name)
      else skip(name)
    })
  }
  function python(line) {
    if (line.includes('@')) skip(line.split('@', 1)[0].split('[', 1)[0].trim())
    else add(requirement(line.trim()))
  }
  function pythonList(list, groups = false) {
    if (list === undefined) return
    if (!Array.isArray(list)) throw invalid
    for (const req of list) {
      if (groups && table(req)) partial = true
      else if (typeof req === 'string') python(req)
      else throw invalid
    }
  }
  try {
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    if (type === 'npm') {
      const pkg = JSON.parse(text)
      if (!table(pkg)) throw invalid
      for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'])
        group(pkg[key])
    } else if (requirements) {
      let continued = false
      for (const row of text.split('\n')) {
        const line = row.trim()
        const skipLine = continued
        continued = line.endsWith('\\')
        if (!line || line.startsWith('#')) continue
        if (skipLine || continued || line.startsWith('-')) partial = true
        else python(line.split(/\s#/, 1)[0])
      }
    } else {
      const pkg = toml(text)
      if (type === 'pypi') {
        pythonList(pkg.project?.dependencies)
        each(pkg.project?.['optional-dependencies'], (_, list) => pythonList(list))
        each(pkg['dependency-groups'], (_, list) => pythonList(list, true))
        if (
          pkg.project?.dynamic?.some?.((key) => key === 'dependencies' || key === 'optional-dependencies')
        )
          partial = true
        const poetry = pkg.tool?.poetry
        group(poetry?.dependencies)
        group(poetry?.['dev-dependencies'])
        each(poetry?.group, (_, item) => group(item.dependencies))
        each(pkg.tool?.uv?.sources, skip)
      } else {
        function cargo(item) {
          for (const key of ['dependencies', 'dev-dependencies', 'build-dependencies']) group(item[key])
        }
        cargo(pkg)
        each(pkg.target, (_, item) => cargo(item))
        if (pkg.workspace?.dependencies) partial = true
        each(pkg.patch, (_, entries) =>
          each(entries, (name, spec) => {
            skip(name)
            if (spec?.package) skip(spec.package)
          }),
        )
        each(pkg.replace, (name) => skip(name.split(':')[0]))
      }
    }
    const packages = [...names].filter((name) => !excluded.has(name)).map((name) => ({ type, name }))
    return { status: partial ? 'partial' : packages.length ? 'ok' : 'empty', packages }
  } catch (err) {
    return none(err === limit || err === unsupported ? err : invalid)
  }
}
