const START = '<!-- pinax:start -->'
const END = '<!-- pinax:end -->'
const UNSAFE = /<script|<foreignObject|javascript:|<[^>]*\son\w+\s*=/i

const escape = (text) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char])

/** Refuses anything unexpected, so a broken or hacked server can't write other files or scripts. */
export function checkPanels(panels) {
  if (!Array.isArray(panels) || panels.length < 1 || panels.length > 20) throw new Error('The server sent no usable pictures.')
  const names = new Set()
  for (const { name, alt, light, dark } of panels) {
    if (!/^[a-z0-9-]{1,40}$/.test(name) || names.has(name)) throw new Error('The server sent a bad picture name.')
    names.add(name)
    if (typeof alt !== 'string') throw new Error('The server sent a picture without a description.')
    for (const image of [light, dark]) {
      if (typeof image !== 'string' || image.length > 500_000 || !image.startsWith('<svg ') || UNSAFE.test(image)) {
        throw new Error(`The server sent an unsafe picture: ${name}.`)
      }
    }
  }
  return panels
}

const picture = ({ name, alt }) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/pinax/${name}.dark.svg">
  <img width="100%" src="assets/pinax/${name}.light.svg" alt="${escape(alt.replace(/\s+/g, ' '))}">
</picture>`

/** Replaces only the text between our markers. Everything else in the README stays as it is. */
export function updateReadme(readme, panels) {
  const block = [START, ...panels.map(picture), END].join('\n')
  const start = readme.indexOf(START)
  const end = readme.indexOf(END)
  if (start === -1 && end === -1) return readme ? `${block}\n\n${readme}` : `${block}\n`
  if (start === -1 || end < start) throw new Error(`README.md needs one ${START} followed by one ${END}. Fix or delete both, then run again.`)
  return readme.slice(0, start) + block + readme.slice(end + END.length)
}
