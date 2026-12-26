// Public directory and an issue-number-only share format. No file contents,
// package versions, search queries or dependency lists in links.
export function stackIndex(projects, snapshot) {
  const types = ['npm', 'pypi', 'cargo']
  const base = 'https://opentoken2.vercel.app'
  const valid = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/
  const group = new Map(),
    byPackage = new Map(),
    byKey = new Map()
  const check = (x) => {
    if (!x) throw Error('Unexpected public directory format')
  }
  const slug = (type, name) => {
    if (typeof name !== 'string' || !types.includes(type)) return null
    return (
      type +
      ':' +
      (type === 'pypi'
        ? name.toLowerCase().replace(/[-_.]+/g, '-')
        : type === 'cargo'
          ? name.toLowerCase().replaceAll('_', '-')
          : name)
    )
  }
  const date = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s))
  check(
    Array.isArray(projects) &&
      date(snapshot?.date) &&
      Array.isArray(snapshot.checked) &&
      Array.isArray(snapshot.issues),
  )
  for (const row of projects) {
    const repo = row.repo
    check(
      typeof repo === 'string' &&
        valid.test(repo) &&
        !/(?:\/{1}\.{1,2}$|--|-\/)/.test(repo) &&
        !group.has(repo.toLowerCase()),
    )
    const packages = []
    const item = { repo, packages, issues: [], checked: false }
    group.set(repo.toLowerCase(), item)
    for (const type of types)
      for (const name of row[type] || []) {
        const key = slug(type, name)
        check(
          key &&
            typeof name === 'string' &&
            /^(?:@[\w.-]+\/)?[\w.-]{1,214}$/.test(name) &&
            !byPackage.has(key),
        )
        packages.push({ type, name })
        byPackage.set(key, item)
      }
    check(packages.length > 0)
  }
  for (const name of snapshot.checked) {
    const item = group.get(name.toLowerCase())
    check(item)
    item.checked = true
  }
  function ref(repo, number) {
    const key = repo + '#' + number
    return {
      key,
      repo,
      number,
      github: 'https://github.com/' + repo + '/issues/' + number,
      review: base + '/contribute/' + repo + '/issues/' + number,
    }
  }
  for (const { repo, number, title, updated, labels } of snapshot.issues) {
    const item = group.get(repo.toLowerCase())
    check(
      item?.checked &&
        Number.isSafeInteger(number) &&
        number > 0 &&
        date(updated) &&
        Array.isArray(labels) &&
        labels.length &&
        labels.every((l) => l === 'help wanted' || l === 'good first issue') &&
        typeof title === 'string' &&
        title.trim() &&
        title.length <= 240,
    )
    const entry = { ...ref(item.repo, number), title, updated, labels }
    check(!byKey.has(entry.key))
    byKey.set(entry.key, entry)
    item.issues.push(entry)
  }

  function match(packages) {
    const found = new Map()
    for (const { type, name } of packages) {
      const item = byPackage.get(slug(type, name))
      if (!item) continue
      if (!found.has(item.repo)) found.set(item.repo, { ...item, matches: [] })
      // Only public package names from the directory are shown.
      const result = found.get(item.repo)
      const actual = item.packages.find((p) => slug(p.type, p.name) === slug(type, name))
      if (actual && !result.matches.includes(actual)) result.matches.push(actual)
    }
    const list = [...found.values()]
    return { list, matched: list.reduce((s, item) => s + item.matches.length, 0) }
  }
  function links(keys) {
    if (!Array.isArray(keys) || !keys.length || keys.length > 6 || new Set(keys).size !== keys.length)
      return
    const joined = []
    for (const key of keys) {
      const row = byKey.get(key)
      if (!row) return
      joined.push(row.repo + '~' + row.number)
    }
    return base + '/stack#v1/' + joined.join(',')
  }
  function incoming(hash) {
    if (typeof hash !== 'string' || !hash.startsWith('#v1/') || hash.length > 1024) return
    const parts = hash.slice(4).split(',')
    if (!parts.length || parts.length > 6) return
    const result = [],
      seen = new Set()
    for (const part of parts) {
      const [name, num, extra] = part.split('~')
      const item = group.get(name.toLowerCase())
      if (
        !item ||
        extra !== undefined ||
        !/^\d{1,16}$/.test(num) ||
        num !== String(+num) ||
        Number(num) < 1 ||
        !Number.isSafeInteger(+num)
      )
        return
      const row = ref(item.repo, +num)
      if (seen.has(row.key)) return
      seen.add(row.key)
      result.push(byKey.get(row.key) || row)
    }
    return result
  }
  return { projects: [...group.values()], issues: byKey, packages: byPackage.size, match, links, incoming }
}
