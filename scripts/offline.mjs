import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((x) => x.isFile() && x.name !== 'sw.js')
  .map((x) => (x.parentPath + '/' + x.name).replaceAll('\\', '/').replace(/^dist\//, ''))
  .sort()
const hash = createHash('sha256')
for (const name of files) hash.update(name).update(await readFile('dist/' + name))
const cache = 'elm-' + hash.digest('hex').slice(0, 16)
await writeFile(
  'dist/sw.js',
  `const name=${JSON.stringify(cache)}
const assets=${JSON.stringify(files)}
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(assets))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('elm-')&&k!==name)await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return
 const path=e.request.mode==='navigate'?'index.html':new URL(e.request.url).pathname.slice(new URL(self.registration.scope).pathname.length)
 if(!assets.includes(path))return
 e.respondWith(caches.open(name).then(c=>c.match(path)).then(hit=>hit||fetch(e.request)))
})`,
)
