import { createServer } from 'node:http'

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
