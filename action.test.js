import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkPanels, updateReadme } from './lib.js'

const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
const panel = { name: 'hello', alt: 'Hello "you"', light: svg, dark: svg }

test('README text outside the markers never changes', () => {
  const mine = '# Me\n\nCosts $& and $1\n'
  const once = updateReadme(mine, [panel])
  assert.ok(once.endsWith(mine))
  assert.equal(updateReadme(once, [panel]), once)
  const moved = `top\n${once}bottom`
  const changed = updateReadme(moved, [{ ...panel, name: 'other', alt: '$&' }])
  assert.ok(changed.startsWith('top\n') && changed.endsWith(`${mine}bottom`) && !changed.includes('hello.light'))
  assert.throws(() => updateReadme('<!-- pinax:start --> no end', [panel]))
  assert.throws(() => updateReadme('<!-- pinax:end --><!-- pinax:start -->', [panel]))
})

test('unsafe answers from the server are refused', () => {
  assert.doesNotThrow(() => checkPanels([panel]))
  for (const bad of [null, [], [panel, panel], [{ ...panel, name: '../../x' }], [{ ...panel, alt: 1 }], [{ ...panel, dark: 'text' }],
    ...['<script>', '<foreignObject>', '<rect onload="x"/>', '<a href="javascript:x"/>'].map((code) => [{ ...panel, light: `<svg >${code}</svg>` }])]) {
    assert.throws(() => checkPanels(bad))
  }
})

test('a full run commits and pushes once, then has nothing to do', async (t) => {
  const seen = []
  let panels = [panel]
  let status = 200
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    seen.push({ url: request.url, auth: request.headers.authorization, body })
    if (request.url.startsWith('/token')) return response.end('{"value":"signed"}')
    response.statusCode = status
    response.end(status === 200 ? JSON.stringify({ panels }) : 'Pinax is down')
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  t.after(() => server.close())
  const address = `http://127.0.0.1:${server.address().port}`

  const root = mkdtempSync(join(tmpdir(), 'pinax-'))
  const repo = join(root, 'repo')
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(root, 'remote')])
  execFileSync('git', ['clone', '-q', join(root, 'remote'), repo], { stdio: 'ignore' })
  writeFileSync(join(repo, 'README.md'), '# Me\n')
  git('checkout', '-q', '-B', 'main')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first')
  git('push', '-q', '-u', 'origin', 'main')

  const run = () => new Promise((done) => execFile(process.execPath, [join(import.meta.dirname, 'index.js')], {
    cwd: repo,
    env: { ...process.env, GITHUB_TOKEN: 'secret-token', INPUT_TEMPLATE: 'hello', INPUT_TIMEZONE: 'Asia/Kolkata', INPUT_SERVER: address,
      ACTIONS_ID_TOKEN_REQUEST_URL: `${address}/token?v=1`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'key' },
  }, (error, output) => done({ code: error?.code ?? 0, output })))
  const commits = () => git('rev-list', '--count', 'origin/main').trim()

  assert.deepEqual(await run(), { code: 0, output: 'Your profile is updated.\n' })
  assert.equal(commits(), '2')
  assert.match(git('show', 'origin/main:README.md'), /hello\.dark\.svg[\s\S]*# Me\n$/)
  assert.deepEqual(seen, [
    { url: '/token?v=1&audience=pinaxma', auth: 'Bearer key', body: '' },
    { url: '/api/render', auth: 'Bearer signed', body: '{"template":"hello","options":{"timezone":"Asia/Kolkata","tagline":""}}' },
  ])

  assert.deepEqual(await run(), { code: 0, output: 'Already up to date.\n' })
  assert.equal(commits(), '2')

  panels = [{ ...panel, name: 'new' }]
  assert.equal((await run()).code, 0)
  assert.equal(existsSync(join(repo, 'assets/pinax/hello.light.svg')), false)

  const before = readFileSync(join(repo, 'README.md'), 'utf8')
  panels = [{ ...panel, light: '<svg ><script></svg>' }]
  const refused = await run()
  assert.equal(refused.code, 1)
  assert.match(refused.output, /^::error::The server sent an unsafe picture/)
  assert.equal(readFileSync(join(repo, 'README.md'), 'utf8'), before)
  assert.equal(git('status', '--porcelain'), '')

  // Pinax is down: the profile keeps its last pictures.
  status = 503
  const total = commits()
  assert.deepEqual(await run(), { code: 1, output: `::error::127.0.0.1:${server.address().port} answered 503. \n` })
  assert.equal(readFileSync(join(repo, 'README.md'), 'utf8'), before)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(commits(), total)
})
