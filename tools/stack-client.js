// Inlined into stack-page.html by build-stack.mjs. No automatic lookups,
// telemetry, file system traversal, third-party scripts, storage or cookies.
function showStack({ readManifest, manifestNames }, stack, snapshot) {
  const by = (id) => document.getElementById(id)
  by('save').hidden = location.protocol === 'file:'
  const local = 'https://opentoken2.vercel.app'
  const origin = location.protocol === 'file:' ? local : location.origin
  const onSite = (link) => (link.startsWith(local + '/') ? origin + link.slice(local.length) : link)
  const humanDate = (date) =>
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(date + 'T00:00:00Z'))
  const edition = humanDate(snapshot.date)
  by('edition').textContent = 'GitHub snapshot · ' + edition + ' · Check status before you start.'
  by('about').textContent =
    'The offline directory matches ' +
    stack.packages +
    ' package names across ' +
    stack.projects.length +
    ' public projects. It reads ' +
    manifestNames +
    '. Choose one UTF-8 file up to 1 MiB and 1,500 dependencies. Local paths, Git URLs and some complex declarations are skipped.'
  by('method').textContent =
    'We checked ' +
    snapshot.checked.length +
    ' repositories on ' +
    edition +
    '. We show up to three recently active issues per project marked “good first issue” or “help wanted” that were open and unassigned at the time.'
  const create = (kind, cls, text) => {
    const item = document.createElement(kind)
    if (cls) item.className = cls
    if (text !== undefined) item.textContent = text
    return item
  }
  const link = (href, text, cls, external = true) => {
    const a = create('a', cls, text)
    a.href = onSite(href)
    a.rel = 'noopener noreferrer'
    if (external) a.target = '_blank'
    return a
  }
  const names = { npm: 'npm', pypi: 'PyPI', cargo: 'Cargo' }
  const selected = new Set()
  const results = by('results'),
    query = by('query'),
    label = by('label')
  const typeButtons = Array.from(document.querySelectorAll('[data-type]'))
  const matched = by('matches'),
    info = by('fileInfo'),
    notice = by('notice')
  let current = null,
    type = 'all',
    shown = 7,
    reading = 0,
    revision = 0
  const clearList = () => {
    selected.clear()
    updateList()
  }
  function updateList() {
    revision++
    by('share').hidden = selected.size === 0
    by('number').textContent = selected.size + ' of 6 selected'
    by('manual').value = ''
    by('manual').hidden = true
    by('copy').textContent = 'Copy link'
    by('shareDetails').textContent = Array.from(selected).join('  ·  ')
    if (!selected.size) {
      by('shareDetails').hidden = true
      by('review').setAttribute('aria-expanded', 'false')
    }
    for (const button of document.querySelectorAll('button[data-task]')) {
      const key = button.dataset.task
      const saved = selected.has(key)
      button.setAttribute('aria-pressed', String(saved))
      button.disabled = !saved && selected.size >= 6
      button.textContent = saved ? '✓ Added' : '+ Shortlist'
      button.setAttribute(
        'aria-label',
        (saved ? 'Remove ' : 'Add ') + key + (saved ? ' from' : ' to') + ' shortlist',
      )
    }
  }
  by('clear').onclick = clearList
  by('review').onclick = () => {
    const panel = by('shareDetails')
    panel.hidden = !panel.hidden
    by('review').setAttribute('aria-expanded', String(!panel.hidden))
  }
  by('copy').onclick = async () => {
    const issueLink = stack.links([...selected])
    if (!issueLink) return
    const url = onSite(issueLink),
      stamp = revision
    try {
      await navigator.clipboard.writeText(url)
      if (stamp === revision) by('copy').textContent = 'Copied'
    } catch {
      if (stamp !== revision) return
      const el = by('manual')
      el.value = url
      el.hidden = false
      el.focus()
      el.select()
    }
  }
  function card(issue, entry) {
    const item = create('li', 'task')
    const title = create('div')
    const sub = create('div', 'subline')
    const badge = create('span', 'dot')
    badge.setAttribute('aria-hidden', 'true')
    sub.append(badge)
    if (entry) {
      const packages = entry.matches || entry.packages
      const pack =
        packages.find(
          (row) => query.value.trim() && row.name.toLowerCase().includes(query.value.toLowerCase().trim()),
        ) || packages[0]
      const chosen = create('span', 'pkg', pack.name)
      chosen.title = names[pack.type]
      sub.append(chosen)
    }
    sub.append(link(issue.github, issue.repo + '#' + issue.number + ' ↗', 'repo'))
    title.append(sub)
    const description = create('h3')
    description.dir = 'auto'
    description.append(link(issue.github, issue.title || 'Check this issue on GitHub'))
    title.append(description)
    const badges = create('div', 'badges')
    if (issue.labels) {
      for (const tag of issue.labels)
        badges.append(create('span', tag === 'good first issue' ? 'first' : '', tag))
      badges.append(create('span', 'age', 'Updated ' + humanDate(issue.updated)))
    } else badges.append(create('small', 'repo', 'Outside this snapshot. The issue may have closed.'))
    title.append(badges)
    const actions = create('div', 'buttons')
    if (issue.title) {
      const toggle = create('button', 'selectTask')
      toggle.type = 'button'
      toggle.dataset.task = issue.key
      toggle.onclick = () => {
        if (selected.has(issue.key)) selected.delete(issue.key)
        else if (selected.size < 6) selected.add(issue.key)
        updateList()
      }
      actions.append(toggle)
    }
    const action = issue.title
      ? link(issue.review, 'Review task →', 'open')
      : link(issue.github, 'Check on GitHub ↗', 'open')
    action.setAttribute('aria-label', (issue.title ? 'Review task ' : 'Check ') + issue.key)
    actions.append(action)
    item.append(title, actions)
    return item
  }
  function render(reset = true) {
    if (reset) shown = 7
    const q = query.value.trim().toLowerCase()
    const rows = [],
      extra = []
    for (const entry of current?.list || stack.projects) {
      const packs = entry.matches || entry.packages
      if (type !== 'all' && !packs.some((p) => p.type === type)) continue
      const hit =
        entry.repo.toLowerCase().includes(q) || packs.some((p) => p.name.toLowerCase().includes(q))
      const list = entry.issues.filter(
        (issue) =>
          (!label.value || issue.labels.includes(label.value)) &&
          (hit || issue.title.toLowerCase().includes(q) || String(issue.number) === q.replace(/^#/, '')),
      )
      if (!list.length && hit && !label.value && !entry.issues.length) extra.push(entry)
      // Alternate projects before showing a second task from the same repo.
      list.forEach((issue, rank) => rows.push({ issue, rank, entry }))
    }
    rows.sort(
      (a, b) =>
        a.rank - b.rank ||
        b.issue.updated.localeCompare(a.issue.updated) ||
        a.issue.key.localeCompare(b.issue.key),
    )
    const count = rows.length
    by('boardTitle').textContent = current ? 'Tasks in your dependencies' : 'Issues marked for help'
    for (const tab of typeButtons) tab.setAttribute('aria-pressed', String(tab.dataset.type === type))
    by('listStatus').textContent = count === 1 ? '1 task' : count + ' tasks'
    const last = results.children.length
    results.replaceChildren(...rows.slice(0, shown).map(({ issue, entry }) => card(issue, entry)))
    by('empty').hidden = count > 0
    by('hint').textContent =
      current && !current.matched
        ? 'None of those packages are in this directory. Try looking up a public repo below.'
        : extra.length
          ? 'There are no matching issues in this snapshot. Check the projects below for recent requests.'
          : 'Try a different package or issue label.'
    by('more').hidden = count <= shown
    const other = by('other')
    other.hidden = !extra.length || (!current && !q)
    other.open = !!extra.length && !count
    other.querySelector('summary').textContent =
      extra.length + (extra.length === 1 ? ' project' : ' projects') + ' without a listed task'
    other
      .querySelector('.otherList')
      .replaceChildren(
        ...extra.map((row) =>
          row.checked
            ? link(local + '/help#' + row.repo, row.repo + ' ↗')
            : link('https://github.com/' + row.repo, row.repo + ' on GitHub ↗'),
        ),
      )
    updateList()
    if (!reset) results.children[last]?.querySelector('a')?.focus()
  }
  function resetFilters() {
    type = 'all'
    query.value = ''
    label.value = ''
    render()
  }
  function resetFile() {
    reading++
    current = null
    notice.textContent = ''
    info.textContent = ''
    matched.hidden = true
    by('file').value = ''
    resetFilters()
  }
  function shared() {
    const list = stack.incoming(location.hash)
    const pane = by('shared')
    pane.hidden = !list
    by('saved').replaceChildren(...(list || []).map((issue) => card(issue)))
    if (!list && location.hash)
      notice.textContent = 'This shortlist is incomplete or contains an unknown project.'
    else notice.textContent = ''
    updateList()
  }
  by('closeList').onclick = () => {
    try {
      history.replaceState(null, '', location.pathname + location.search)
    } catch {
      location.hash = ''
    }
    resetFile()
    shared()
    query.focus({ preventScroll: true })
    by('board').scrollIntoView()
  }
  window.addEventListener('hashchange', () => {
    shared()
    if (!by('shared').hidden) {
      by('shared').querySelector('h2').focus({ preventScroll: true })
      by('shared').scrollIntoView()
    }
  })
  by('reset').onclick = () => {
    resetFile()
    by('choose').focus()
  }
  by('showAll').onclick = () => {
    resetFile()
    query.focus()
  }
  for (const tab of typeButtons)
    tab.onclick = () => {
      type = tab.dataset.type
      render()
    }
  query.oninput = () => render()
  label.onchange = () => render()
  by('more').onclick = () => {
    shown += 10
    render(false)
  }
  const messages = {
    unsupported: 'Choose a supported project file. ' + manifestNames + '.',
    invalid: 'Couldn’t read that project file. Check its format and try again.',
    empty: 'No direct package names found in this file. Try another file.',
    limit: 'Choose a single file up to 1 MiB with at most 1,500 packages.',
  }
  async function choose(files) {
    const file = files.length === 1 ? files[0] : null
    resetFile()
    clearList()
    const ticket = reading
    if (!file || file.size > 1048576) {
      notice.textContent = messages.limit
      return
    }
    try {
      const bytes = await file.arrayBuffer()
      if (ticket !== reading) return
      const data = readManifest(file.name, new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      if (!data.packages.length) {
        notice.textContent = messages[data.status] || messages.empty
        return
      }
      current = stack.match(data.packages)
      const count = current.matched,
        total = data.packages.length
      info.textContent =
        'Matched ' +
        count +
        ' of ' +
        total +
        (total === 1 ? ' package' : ' packages') +
        ' on this device.' +
        (data.status === 'partial' ? ' Some declarations were skipped.' : '')
      matched.hidden = false
      render()
      if (innerWidth <= 760) matched.scrollIntoView({ block: 'start' })
    } catch {
      if (ticket === reading) {
        resetFile()
        notice.textContent = messages.invalid
      }
    }
  }
  by('choose').onclick = () => by('file').click()
  by('file').onchange = (event) => choose(Array.from(event.target.files))
  const drop = by('drop')
  document.addEventListener('dragover', (e) => {
    e.preventDefault()
    drop.classList.add('dragging')
  })
  document.addEventListener('dragleave', () => drop.classList.remove('dragging'))
  document.addEventListener('drop', (e) => {
    e.preventDefault()
    drop.classList.remove('dragging')
    if (e.dataTransfer?.files?.length) choose(Array.from(e.dataTransfer.files))
  })
  render()
  shared()
}
