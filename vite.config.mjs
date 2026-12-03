import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const offlinePublicFiles = [
  'map-land-50m.svg',
  'map-license.txt',
  'offline-icon-192.png',
  'offline-icon-512.png',
  'trailnote.svg',
  'trailnote.webmanifest',
]

function sha256(value) {
  return createHash('sha256').update(value).digest('base64')
}

/** Precache only known build outputs and the explicitly enumerated public assets. */
function trailnoteOffline() {
  return {
    name: 'trailnote-offline',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [{ tag: 'link', attrs: { rel: 'manifest', href: './trailnote.webmanifest' }, injectTo: 'head' }],
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const entries = new Map()
        for (const [file, entry] of Object.entries(bundle)) {
          if (file === 'index.html' || /\.(?:css|m?js|wasm|woff2?|svg|png|webp|avif)$/i.test(file)) {
            entries.set(file, sha256(entry.type === 'chunk' ? entry.code : entry.source))
          }
        }
        if (!entries.has('index.html')) throw new Error('TrailNote offline build requires a generated index.html.')
        for (const file of offlinePublicFiles) {
          entries.set(file, sha256(readFileSync(new URL(`./public/${file}`, import.meta.url))))
        }
        const assets = [...entries].sort(([left], [right]) => left.localeCompare(right))
        const definition = JSON.stringify(assets)
        const worker = readFileSync(new URL('./public/offline-worker.js', import.meta.url))
        const version = createHash('sha256').update(worker).update(definition).digest('hex').slice(0, 20)
        this.emitFile({
          type: 'asset',
          fileName: 'offline-assets.js',
          source: `self.TRAILNOTE_OFFLINE = ${JSON.stringify({ version, assets })};\n`,
        })
      },
    },
  }
}

export default defineConfig({ base: './', plugins: [react(), trailnoteOffline()] })
