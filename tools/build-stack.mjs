import { readFileSync, writeFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { createHash } from 'node:crypto'
import { stackIndex } from '../src/stack.js'

const load = (name) => readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
const icon = Buffer.from(load('../public/assets/opentoken-favicon.svg')).toString('base64')
const template = load('./stack-page.html').replaceAll('__ICON__', icon)
const marker = '/* @offline-stack */'
const moduleText = (name) => load(name).replace(/^export (?=(?:function|const) )/gm, '')
const files = moduleText('../src/stack-files.js')
const directory = moduleText('../src/stack.js')
const client = load('./stack-client.js')
const data = JSON.parse(load('../public/stack-projects.json'))
const snapshot = JSON.parse(load('../public/stack-issues.json'))
const index = stackIndex(data, snapshot)
if (!index.issues.size || template.split(marker).length !== 2)
  throw Error('No issues or invalid offline page')
// No data in HTML, script source or attributes. Decode the escaped JSON as data.
const encode = (data) =>
  JSON.stringify(JSON.stringify(data)).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')
const js = [
  "'use strict';",
  client,
  'const parser=(()=>{',
  files,
  'return {readManifest,manifestNames}})();',
  'const directory=(()=>{',
  directory,
  'return stackIndex})();',
  'const data=JSON.parse(' + encode(data) + ');',
  'const current=JSON.parse(' + encode(snapshot) + ');',
  'showStack(parser,directory(data,current),current);',
].join('\n')
if (/<\/?script|<!--|-->/i.test(js)) throw Error('Unexpected tag in offline source.')
new Script(js)
let page = template.replace(marker, () => js)
for (const tag of ['style', 'script']) {
  const parts = page.split('<' + tag + '>')
  if (parts.length !== 2) throw Error('Expected one ' + tag)
  const content = parts[1].split('</' + tag + '>')[0]
  const hash = createHash('sha256').update(content).digest('base64')
  page = page.replace('__' + tag.toUpperCase() + '_HASH__', hash)
}
writeFileSync(new URL('../public/stack.html', import.meta.url), page)
console.log(
  index.packages +
    ' packages · ' +
    index.projects.length +
    ' repositories · ' +
    index.issues.size +
    ' issues · ' +
    Buffer.byteLength(page) +
    ' bytes',
)
