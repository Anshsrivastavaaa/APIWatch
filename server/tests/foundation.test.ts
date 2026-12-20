import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/config/database.js'
import { loadConfig, testUri } from '../src/config/env.js'
import { fixture } from '../src/demo/fixture.js'
import { Check, Service, User } from '../src/models/index.js'

const config = { ...loadConfig(), DEMO_MODE: true, APP_ORIGIN: 'http://127.0.0.1:5173',
  SESSION_SECRET: randomUUID(), TRUSTED_TARGET_URL: undefined }
const uri = testUri(config)
const headers = { Origin: config.APP_ORIGIN, 'X-Pulse': '1' }
const demo = { name: 'Courses API', targetId: 'demo-courses', rule: { field: 'courses', type: 'array' } }
const loopback = fixture()
let hits = 0
loopback.on('request', () => { hits++ })
let app: Awaited<ReturnType<typeof createApp>>
type Agent = ReturnType<typeof request.agent>
const emails: string[] = []

function credentials() {
  const email = randomUUID() + '@example.test'
  emails.push(email)
  return { email, password: randomUUID() }
}

async function account(server = app) {
  const agent = request.agent(server)
  await agent.post('/api/auth/register').set(headers).send(credentials()).expect(201)
  return agent
}

async function add(agent: Agent, changes: object = {}) {
  const { body } = await agent.post('/api/services').set(headers).send({ ...demo, ...changes }).expect(201)
  return '/api/services/' + body.data.id
}

const run = (agent: Agent, path: string) => agent.post(path + '/checks').set(headers).send({})

beforeAll(async () => {
  await connectDatabase(uri)
  loopback.listen(0, '127.0.0.1')
  await once(loopback, 'listening')
  config.DEMO_PORT = (loopback.address() as AddressInfo).port
  app = await createApp(config)
})

afterEach(() => vi.restoreAllMocks())

afterAll(async () => {
  loopback.close()
  loopback.closeAllConnections()
  try {
    if (mongoose.connection.readyState === 1 && emails.length) {
      const owners = await User.find({ email: { $in: emails } }).distinct('_id')
      const ids = await Service.find({ ownerId: { $in: owners } }).distinct('_id')
      await Check.deleteMany({ serviceId: { $in: ids } })
      await Service.deleteMany({ _id: { $in: ids } })
      await User.deleteMany({ _id: { $in: owners } })
    }
  } finally {
    await mongoose.disconnect()
  }
})

it('F02 reports readiness and creates the required indexes before serving', async () => {
  await request(app).get('/api/health').expect(200, { data: { ready: true } })
  const index = (key: Record<string, number>, options = {}) => expect.objectContaining({ key, ...options })
  expect(await User.collection.indexes()).toEqual(expect.arrayContaining([
    index({ email: 1 }, { unique: true }), index({ statusSlug: 1 }, { unique: true }),
  ]))
  expect(await Service.collection.indexes()).toEqual(expect.arrayContaining([
    index({ ownerId: 1, archivedAt: 1 }), index({ enabled: 1, archivedAt: 1, nextCheckAt: 1 }),
  ]))
  expect(await Check.collection.indexes()).toEqual(expect.arrayContaining([
    index({ serviceId: 1, checkedAt: -1 }), index({ runId: 1 }, { unique: true }),
    index({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]))
  expect(await mongoose.connection.db!.collection('sessions').indexes()).toContainEqual(
    index({ expires: 1 }, { expireAfterSeconds: 0 }))
  vi.spyOn(mongoose.connection.db!, 'admin').mockImplementationOnce(() => { throw new Error('private') })
  const unavailable = await request(app).get('/api/health').expect(503)
  expect(unavailable.text).not.toContain('private')
})

it('A01 rotates and invalidates sessions, normalizes email and never returns a hash', async () => {
  const agent = request.agent(app)
  const user = credentials()
  const result = await agent.post('/api/auth/register').set(headers)
    .send({ ...user, email: ' ' + user.email.toUpperCase() + ' ' }).expect(201)
  const cookie = result.headers['set-cookie']![0]!
  expect(cookie).toMatch(/pulse\.sid=.*Expires=.*HttpOnly.*SameSite=Lax/)
  expect(Object.keys(result.body.data).sort()).toEqual(['email', 'id', 'statusSlug'])
  expect(result.body.data.email).toBe(user.email)
  const dbUser = await User.findById(result.body.data.id).select('+passwordHash').orFail()
  expect(dbUser.passwordHash.startsWith('$argon2id$')).toBe(true)
  const me = await agent.get('/api/auth/me').expect(200)
  expect(me.body).toEqual(result.body)
  await agent.post('/api/auth/logout').set(headers).send({}).expect(204)
  await agent.get('/api/services').expect(401)
  await agent.post('/api/auth/login').set(headers).send({ ...user, password: randomUUID() }).expect(401)
  const login = await agent.post('/api/auth/login').set(headers).send(user).expect(200)
  expect(login.body).toEqual(result.body)
  const fresh = login.headers['set-cookie']![0]!
  expect(fresh === cookie).toBe(false)
  await request(app).get('/api/auth/me').set('Cookie', cookie.split(';')[0]!).expect(401)
  await agent.get('/api/auth/me').expect(200)
  await agent.post('/api/auth/login').set(headers).send(user).expect(200)
  await request(app).get('/api/auth/me').set('Cookie', fresh.split(';')[0]!).expect(401)
  await request(app).post('/api/auth/register').set(headers).send(user).expect(409)
})

it('A02 isolates owners on the list, detail, history and run routes before any probe', async () => {
  const a = await account()
  const b = await account()
  const path = await add(a)
  await run(a, path).expect(201)
  const before = hits
  await b.get(path).expect(404)
  await b.get(path + '/checks').expect(404)
  await run(b, path).expect(404)
  expect((await b.get('/api/services').expect(200)).body.data).toEqual([])
  expect((await a.get(path + '/checks').expect(200)).body.meta.total).toBe(1)
  expect(hits).toBe(before)
  for (const url of ['/api/auth/me', '/api/services', '/api/targets', path, path + '/checks']) {
    await request(app).get(url).expect(401)
  }
  await run(request.agent(app), path).expect(401)
})

it('F01 rejects malformed, unapproved and privileged input without issuing a request', async () => {
  const owner = await account()
  const before = hits
  const fetch = vi.spyOn(globalThis, 'fetch')
  for (const invalid of [
    { name: '   ' }, { name: 'a'.repeat(81) }, { targetId: 'https://example.test' },
    { targetId: 'unknown' }, { url: 'http://127.0.0.1' }, { published: true }, { ownerId: randomUUID() },
    { expectedStatus: 199 }, { expectedStatus: 300 }, { expectedStatus: '200' },
    { rule: { field: 'data.courses', type: 'array' } }, { rule: { ...demo.rule, type: 'null' } },
    { rule: { ...demo.rule, extra: 'invalid' } },
  ]) {
    const response = await owner.post('/api/services').set(headers).send({ ...demo, ...invalid }).expect(400)
    expect(response.body.error).toMatchObject({ code: 'INVALID', fields: expect.any(Object) })
  }
  await owner.get('/api/services/invalid').expect(400)
  await owner.post('/api/services/invalid/checks').set(headers).send({}).expect(400)
  expect((await owner.get('/api/services')).body.data).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
  expect(hits).toBe(before)
})

it('F02 creates a private service, probes once and stores only safe observation data for seven days', async () => {
  const owner = await account()
  expect((await owner.get('/api/targets').expect(200)).body.data).toEqual([
    { id: 'demo-courses', label: 'Courses API (demo)' },
  ])
  const path = await add(owner, { name: '  Courses API  ' })
  const { data: initial } = (await owner.get(path).expect(200)).body
  expect(initial).toMatchObject({ ...demo, expectedStatus: 200, health: 'unknown', failureStreak: 0,
    lastCheckedAt: null, lastLatencyMs: null, enabled: true })
  const doc = await Service.findById(initial.id).orFail()
  expect(doc.toObject()).toMatchObject({ published: false, publicLabel: null, archivedAt: null,
    configSince: doc.createdAt, nextCheckAt: doc.createdAt })
  const before = hits
  const response = await run(owner, path).expect(201)
  expect(hits).toBe(before + 1)
  const { check, service } = response.body.data
  expect(check).toMatchObject({ httpStatus: 200, passed: true, reason: null, trigger: 'manual', observedType: 'array' })
  expect(check.latencyMs).toBeGreaterThanOrEqual(0)
  expect(service).toMatchObject({ health: 'healthy', failureStreak: 0,
    lastCheckedAt: check.checkedAt, lastLatencyMs: check.latencyMs })
  const stored = await Check.findById(check.id).orFail()
  expect(stored.expiresAt.getTime() - stored.checkedAt.getTime()).toBe(604800000)
  expect(stored.runId).toBe(check.runId)
  expect(Object.keys(stored.toObject()).sort()).toEqual(['__v','_id','checkedAt','expiresAt','httpStatus',
    'latencyMs','observedType','passed','reason','runId','serviceId','trigger'])
  expect(response.text).not.toMatch(/password|ownerId|127\.0\.0\.1|\[\]|"body"/)
  expect((await owner.get('/api/services?q=Courses')).body.data).toEqual([service])
  expect((await owner.get('/api/services?q=.*')).body.data).toEqual([])
  expect((await owner.get(path + '/checks')).body).toEqual({
    data: [check], meta: { total: 1, page: 1, limit: 25, metrics: { passed: 1, samples: 1, passRate: 1 } },
  })
  await owner.get(path + '/checks?limit=101').expect(400)
  await run(owner, path).expect(201)
  expect((await owner.get(path + '/checks?limit=1&page=2')).body.data).toEqual([check])
  await Check.updateOne({ _id: stored._id }, { expiresAt: new Date(0) })
  expect((await owner.get(path + '/checks?limit=100')).body.meta.total).toBe(1)
})

it('F03 rolls back a service update on a real duplicate check insert, then accepts the next run', async () => {
  const owner = await account()
  const path = await add(owner)
  const { check } = (await run(owner, path).expect(201)).body.data
  const before = await Service.findById(check.serviceId).lean()
  const snapshot = await Check.find({ serviceId: check.serviceId }).lean()
  const original = Check.collection.insertOne.bind(Check.collection)
  // Keep the driver, transaction and server-side unique index real. Change only the outgoing run ID.
  const insert = vi.spyOn(Check.collection, 'insertOne').mockImplementationOnce((doc, options) =>
    original({ ...doc, runId: check.runId }, options))
  const result = await run(owner, path).expect(503)
  expect(result.body.error.code).toBe('UNAVAILABLE')
  expect(insert).toHaveBeenCalledOnce()
  expect(await Service.findById(check.serviceId).lean()).toEqual(before)
  expect(await Check.find({ serviceId: check.serviceId }).lean()).toEqual(snapshot)
  insert.mockRestore()
  await run(owner, path).expect(201)
  expect((await owner.get(path + '/checks')).body.meta.total).toBe(2)
})

it('stores failed HTTP and field checks as completed observations', async () => {
  const owner = await account()
  const path = await add(owner, { expectedStatus: 201, rule: null })
  const result = await run(owner, path).expect(201)
  expect(result.body.data.check).toMatchObject({ passed: false, reason: 'HTTP_STATUS', httpStatus: 200 })
  expect(result.body.data.service).toMatchObject({ health: 'degraded', failureStreak: 1 })
  expect((await owner.get(path + '/checks')).body.data).toEqual([result.body.data.check])
  const wrong = await add(owner, { rule: { field: 'courses', type: 'object' } })
  const { data } = (await run(owner, wrong).expect(201)).body
  expect(data.check).toMatchObject({ passed: false, reason: 'WRONG_TYPE', observedType: 'array' })
})

it('rejects overlapping requests for one service and releases the lock', async () => {
  const blocking = createServer()
  blocking.listen(0, '127.0.0.1')
  await once(blocking, 'listening')
  const dedicated = await createApp({ ...config, DEMO_PORT: (blocking.address() as AddressInfo).port })
  const concurrent = await account(dedicated)
  const route = await add(concurrent)
  try {
    const arrived = once(blocking, 'request')
    const first = run(concurrent, route).then(result => result.status)
    const [, response] = await arrived
    await run(concurrent, route).expect(409)
    response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"courses":[]}')
    expect(await first).toBe(201)
    expect((await concurrent.get(route + '/checks')).body.meta.total).toBe(1)
    blocking.on('request', (_req, res) => res.writeHead(500).end())
    await run(concurrent, route).expect(201)
    expect((await concurrent.get(route + '/checks')).body.meta.total).toBe(2)
  } finally {
    blocking.close()
    blocking.closeAllConnections()
  }
})

it('rejects wrong origins, missing custom header, non-JSON and forged input on authentication', async () => {
  const post = () => request(app).post('/api/auth/login')
  await post().set({ ...headers, Origin: 'https://elsewhere.test' }).send({}).expect(403)
  await post().set('Origin', config.APP_ORIGIN).send({}).expect(403)
  await post().set(headers).type('form').send({ email: 'x' }).expect(403)
  await post().set(headers).send({ ...credentials(), ownerId: 'x' }).expect(400)
  const denied = await request(app).options('/api/auth/login').set('Origin', 'https://elsewhere.test').expect(403)
  expect(denied.headers['access-control-allow-origin']).toBeUndefined()
})

it('hides the disabled demo target and limits authentication and Run now', async () => {
  const disabled = await createApp({ ...config, DEMO_MODE: false })
  const owner = await account(disabled)
  expect((await owner.get('/api/targets')).body.data).toEqual([])
  await owner.post('/api/services').set(headers).send(demo).expect(400)
  for (let i = 1; i < 15; i++) await request(disabled).post('/api/auth/login').set(headers).send({}).expect(400)
  await request(disabled).post('/api/auth/login').set(headers).send({}).expect(429)
  const missing = '/api/services/' + new mongoose.Types.ObjectId()
  for (let i = 0; i < 30; i++) await run(owner, missing).expect(404)
  await run(owner, missing).expect(429)
})
