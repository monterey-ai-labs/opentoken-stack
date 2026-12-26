// Optional terminal interface, only the single file named by the caller.
// No package manager, dependency installation, repository checkout or API calls.
import { closeSync, constants, fstatSync, openSync, readSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { readManifest, manifestNames } from '../src/stack-files.js'
import { stackIndex } from '../src/stack.js'

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const usage = () =>
  console.log('node tools/stack.mjs <project-file>\nSupported files include ' + manifestNames + '.')
function read(path) {
  const flags = constants.O_RDONLY | (constants.O_NONBLOCK || 0)
  const fd = openSync(path, flags)
  try {
    const st = fstatSync(fd),
      max = 1048576
    if (!st.isFile() || st.size > max) return { status: 'limit' }
    const bytes = Buffer.allocUnsafe(max + 1)
    let n = 0
    for (;;) {
      const got = readSync(fd, bytes, n, max + 1 - n, null)
      if (!got) break
      n += got
      if (n > max) return { status: 'limit' }
    }
    return readManifest(
      basename(path),
      new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, n)),
    )
  } finally {
    closeSync(fd)
  }
}
function run(args) {
  if (!args.length || args[0] === '--help') {
    usage()
    return
  }
  if (args.length !== 1 || args[0].startsWith('-')) {
    usage()
    process.exitCode = 2
    return
  }
  const data = read(args[0])
  if (!data.packages?.length) {
    const msg = {
      empty: 'No direct dependencies found.',
      partial: 'No supported registry declarations found.',
      unsupported: 'Unsupported file or format.',
      limit: 'Choose one regular file of at most 1 MiB and 1,500 dependencies.',
      invalid: 'Invalid project file.',
    }
    console.error(msg[data.status] || msg.invalid)
    process.exitCode = 2
    return
  }
  const snapshot = load('../public/stack-issues.json')
  const index = stackIndex(load('../public/stack-projects.json'), snapshot)
  const { matched, list } = index.match(data.packages)
  console.log(
    'Matched ' +
      matched +
      ' of ' +
      data.packages.length +
      ' packages locally. Issue snapshot from ' +
      snapshot.date +
      '.',
  )
  if (data.status === 'partial') console.log('Skipped some declarations.')
  for (const entry of list) {
    console.log('\n' + entry.repo + ' · ' + entry.matches.map((p) => p.name).join(', '))
    if (!entry.issues.length)
      console.log('  No tasks listed. Check https://github.com/' + entry.repo + '/issues')
    for (const issue of entry.issues) {
      console.log('  #' + issue.number + ' ' + issue.title.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' '))
      console.log('    ' + issue.github + '\n    ' + issue.review)
    }
  }
  if (list.length)
    console.log('\nCheck GitHub for current status, assignment and contribution policies before starting.')
}
try {
  run(process.argv.slice(2))
} catch {
  console.error('Unable to read the project file or offline directory.')
  process.exitCode = 2
}
