import { createServer } from 'node:http'
import { z } from 'zod'

export const demoMode = z.enum(['healthy', 'wrong_type', 'unavailable', 'slow'])
export type DemoMode = z.infer<typeof demoMode>
export type Modes = Map<string, DemoMode>

export function fixture(modes: Modes = new Map(), timeoutMs = 3000) {
  return createServer((request, response) => {
    const match = /^\/courses\/([a-f0-9]{24})$/.exec(request.url ?? '')
    if (request.method !== 'GET' || !match) {
      response.writeHead(404).end()
      return
    }
    const mode = modes.get(match[1]!) ?? 'healthy'
    function reply() {
      response.writeHead(mode === 'unavailable' ? 503 : 200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(mode === 'unavailable' ? { error: 'unavailable' }
        : { courses: mode === 'wrong_type' ? null : [] }))
    }
    if (mode === 'slow') {
      const timer = setTimeout(reply, timeoutMs + 1000)
      response.once('close', () => clearTimeout(timer))
    } else reply()
  })
}
