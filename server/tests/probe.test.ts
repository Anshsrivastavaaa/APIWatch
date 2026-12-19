import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { probe, validateResponse } from '../src/monitoring/probe.js'

const expected = { field: 'courses', type: 'array' } as const
let origin: string
let headers: IncomingHttpHeaders
let redirected = false
const server = createServer((req, res) => {
  headers = req.headers
  res.setHeader('content-type', 'application/json')
  switch (req.url) {
    case '/redirect': return res.writeHead(302, { Location: '/untouched' }).end()
    case '/untouched': redirected = true; return res.end()
    case '/slow': return res.write('{"courses":')
    case '/large': res.write('A'.repeat(65536)); return res.end('B')
    case '/max': return res.end('A'.repeat(65536))
    case '/disconnect': return req.socket.destroy()
    case '/invalid': return res.end('not JSON')
    case '/text': return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('{"courses":[]}')
    case '/status': return res.writeHead(503).end()
    default: return res.writeHead(200, { 'Content-Type': 'application/vnd.pulse+json; charset=utf-8' })
      .end('{"courses":[]}')
  }
})
beforeAll(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})
afterAll(() => {
  server.close()
  server.closeAllConnections()
})

it('measures a real GET without credentials and accepts a JSON suffix and empty array', async () => {
  const result = await probe(origin, 200, expected, 3000)
  expect(result).toMatchObject({ httpStatus: 200, reason: null, observedType: 'array', passed: true })
  expect(headers.cookie).toBeUndefined()
  expect(headers.authorization).toBeUndefined()
})
it.each([
  ['/redirect', 'REDIRECT'], ['/disconnect', 'NETWORK'], ['/large', 'BODY_LIMIT'],
  ['/invalid', 'INVALID_JSON'], ['/text', 'CONTENT_TYPE'], ['/status', 'HTTP_STATUS'],
])('classifies %s without storing the body', async (path, reason) => {
  const result = await probe(origin + path, 200, expected, 3000)
  expect(result).toMatchObject({ passed: false, reason })
  expect(result).not.toHaveProperty('body')
  expect(redirected).toBe(false)
})
it('includes the streamed response body in the deadline', async () => {
  const result = await probe(origin + '/slow', 200, expected, 250)
  expect(result).toMatchObject({ passed: false, httpStatus: 200, reason: 'TIMEOUT' })
  expect(result.latencyMs).toBeGreaterThanOrEqual(220)
  expect(result.latencyMs).toBeLessThan(2000)
})
it('enforces the inclusive 64 KiB limit even without a JSON rule', async () => {
  expect((await probe(origin + '/max', 200, null, 3000)).passed).toBe(true)
  expect((await probe(origin + '/large', 200, null, 3000)).reason).toBe('BODY_LIMIT')
  expect((await probe(origin + '/invalid', 200, null, 3000)).passed).toBe(true)
})
it('distinguishes missing, inherited, null and mismatched values', () => {
  for (const input of ['null', '[]', '{}', '{"data":{"courses":[]}}']) {
    expect(validateResponse(input, expected).reason).toBe('MISSING_FIELD')
  }
  expect(validateResponse('{}', { field: 'constructor', type: 'object' }).reason).toBe('MISSING_FIELD')
  expect(validateResponse('{"courses":null}', expected)).toEqual({ reason: 'WRONG_TYPE', observedType: 'null' })
  expect(validateResponse('{"courses":{}}', expected)).toEqual({ reason: 'WRONG_TYPE', observedType: 'object' })
})
it.each([['array', []], ['object', {}], ['boolean', false], ['string', ''], ['number', 0]] as const)(
  'supports a top-level %s', (type, value) => {
    expect(validateResponse(JSON.stringify({ courses: value }), { ...expected, type })).toEqual({
      reason: null, observedType: type,
    })
  },
)
