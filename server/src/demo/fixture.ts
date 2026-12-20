import { createServer } from 'node:http'
import { z } from 'zod'

export const demoMode = z.enum(['healthy', 'wrong_type', 'unavailable', 'slow'])
export type DemoMode = z.infer<typeof demoMode>
export type Modes = Map<string, DemoMode>

export function fixture() {
  return createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/courses') {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ courses: [] }))
  })
}
