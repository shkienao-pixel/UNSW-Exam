// Build a portable copy from the already reviewed gallery. No server or browser is required.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'

if (!process.argv[2] || extname(process.argv[2]).toLowerCase() !== '.html')
  throw Error('Pass a new .html path for the exported gallery.')
const target = resolve(process.argv[2])
const dir = new URL('../../docs/preview/', import.meta.url)
const read = (file) => readFile(new URL(file, dir), 'utf8')
const data = async (file, mime) => {
  const bytes = await readFile(new URL(file, dir))
  return 'data:' + mime + ';base64,' + bytes.toString('base64')
}
const assets = {}
for (const name of (await readdir(new URL('screens/', dir))).sort()) {
  if (!/^[a-z0-9-]+-(phone|desktop)\.webp$/.test(name)) continue
  assets[name] = await data('screens/' + name, 'image/webp')
}
const [html, css, list, js, icon] = await Promise.all([
  read('index.html'),
  read('gallery.css'),
  read('screens.js'),
  read('gallery.js'),
  data('mark.svg', 'image/svg+xml'),
])
if (!Object.keys(assets).length || /<\/script/i.test(list + js) || /<\/style/i.test(css))
  throw Error('Check the source files before exporting.')
const output = html
  .replaceAll('mark.svg', icon)
  .replace('<link rel="stylesheet" href="gallery.css" />', () => '<style>\n' + css + '\n</style>')
  .replace('<script defer src="screens.js"></script>', '')
  .replace('<script defer src="gallery.js"></script>', '')
  .replace(' src="screens/landing-desktop.webp"', '')
  .replace('</body>', () =>
    [
      '<script>window.examAssets = ' + JSON.stringify(assets) + '</script>',
      '<script>\n' + list + '\n</script>',
      '<script>\n' + js + '\n</script>',
      '</body>',
    ].join('\n'),
  )
if (/<(?:link|script|img)\b[^>]*\b(?:href|src)="(?!data:)/i.test(output))
  throw Error('The exported page still needs local files.')
await writeFile(target, output, { flag: 'wx' })
console.log('Wrote', Object.keys(assets).length, 'images to', target)
