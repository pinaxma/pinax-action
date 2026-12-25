import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { checkPanels, updateReadme } from './lib.js'

const FOLDER = 'assets/pinax'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })

async function getJson(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}. ${body.error ?? ''}`)
  return body
}

async function main() {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: tokenUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: tokenKey } = process.env
  if (!tokenUrl) throw new Error('The workflow file needs "id-token: write" under "permissions".')

  // 1. Ask GitHub for a signed note saying which repo this is.
  const { value: identity } = await getJson(`${tokenUrl}&audience=pinaxma`, { headers: { Authorization: `Bearer ${tokenKey}` } })

  // 2. Show it to Pinax and get the pictures back. GITHUB_TOKEN is never sent.
  const { panels } = await getJson(new URL('/api/render', process.env.INPUT_SERVER), {
    method: 'POST',
    headers: { Authorization: `Bearer ${identity}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      template: process.env.INPUT_TEMPLATE,
      options: { timezone: process.env.INPUT_TIMEZONE || 'UTC', tagline: process.env.INPUT_TAGLINE || '' },
    }),
  })

  // 3. Check everything before changing any file.
  checkPanels(panels)
  const readmeFile = readdirSync('.').find((file) => file.toLowerCase() === 'readme.md') ?? 'README.md'
  const readme = updateReadme(existsSync(readmeFile) ? readFileSync(readmeFile, 'utf8') : '', panels)

  // 4. Save. The folder is ours, so pictures from an older theme are removed.
  rmSync(FOLDER, { recursive: true, force: true })
  mkdirSync(FOLDER, { recursive: true })
  for (const { name, light, dark } of panels) {
    writeFileSync(`${FOLDER}/${name}.light.svg`, light)
    writeFileSync(`${FOLDER}/${name}.dark.svg`, dark)
  }
  writeFileSync(readmeFile, readme)

  // 5. Commit only if something changed.
  git('add', '--', readmeFile, FOLDER)
  if (!git('diff', '--cached', '--name-only')) return console.log('Already up to date.')
  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit', '-m', 'Update Pinax theme')
  git('push')
  console.log('Your profile is updated.')
}

main().catch((error) => {
  console.log(`::error::${error.message.replace(/\s+/g, ' ')}`)
  process.exitCode = 1
})
