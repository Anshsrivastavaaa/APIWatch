import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/config/database.js'
import { loadConfig, testUri } from '../src/config/env.js'
import { fixture, type DemoMode } from '../src/demo/fixture.js'
import { Check, Service, User } from '../src/models/index.js'
import { Incident } from '../src/models/incident.js'
import { createControl } from '../src/monitoring/control.js'
import { createRunner } from '../src/monitoring/runCheck.js'
import { createScheduler } from '../src/monitoring/scheduler.js'

const config = { ...loadConfig(), DEMO_MODE: true, APP_ORIGIN: 'http://127.0.0.1:5173',
  CHECK_INTERVAL_MS: 10000, CHECK_TIMEOUT_MS: 350, SESSION_SECRET: randomUUID(), TRUSTED_TARGET_URL: undefined }
const headers = { Origin: config.APP_ORIGIN, 'X-Pulse': '1' }
const demo = { name: 'Courses API', targetId: 'demo-courses', rule: { field: 'courses', type: 'array' } }
let time = Date.now()
const control = createControl(config, () => time)
const server = fixture(control.modes, config.CHECK_TIMEOUT_MS)
const runCheck = createRunner(control)
const hits: string[] = []
server.on('request', req => hits.push(req.url!))
let app: Awaited<ReturnType<typeof createApp>>
let agent: ReturnType<typeof request.agent>
let owner: string
let id: string
let path: string
const owners: string[] = []

async function account() {
  const agent = request.agent(app)
  const { body } = await agent.post('/api/auth/register').set(headers)
    .send({ email: randomUUID() + '@example.test', password: randomUUID() }).expect(201)
  owners.push(body.data.id)
  return { agent, owner: body.data.id }
}
async function add() {
  const result = await agent.post('/api/services').set(headers).send(demo).expect(201)
  return result.body.data.id as string
}
async function mode(mode: DemoMode) {
  const result = await agent.patch(path + '/demo').set(headers).send({ mode }).expect(200)
  expect(result.body.data.mode).toBe(mode)
}
const run = () => agent.post(path + '/checks').set(headers).send({})
const edit = (change: object) => agent.patch(path).set(headers).send(change)
const archive = () => agent.delete(path).set(headers).send({})
const history = (query = '') => agent.get(path + '/checks' + query).expect(200)
async function tick(scheduler = createScheduler(control)) {
  await scheduler.tick()
  await scheduler.idle()
}
async function observe(value: DemoMode) {
  time += 100
  await mode(value)
  return (await run().expect(201)).body.data
}

beforeAll(async () => {
  await connectDatabase(testUri(config, 'monitoring'))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  config.DEMO_PORT = (server.address() as AddressInfo).port
})

beforeEach(async () => {
  time = Date.now()
  hits.length = 0
  app = await createApp(config, control)
  const user = await account()
  agent = user.agent
  owner = user.owner
  id = await add()
  path = '/api/services/' + id
})

afterEach(async () => {
  vi.restoreAllMocks()
  const ids = await Service.find({ ownerId: { $in: owners } }).distinct('_id')
  await Incident.deleteMany({ serviceId: { $in: ids } })
  await Check.deleteMany({ serviceId: { $in: ids } })
  await Service.deleteMany({ _id: { $in: ids } })
  await User.deleteMany({ _id: { $in: owners } })
  owners.length = 0
  control.modes.clear()
  control.retryAfter.clear()
})
afterAll(async () => {
  server.close()
  server.closeAllConnections()
  await mongoose.disconnect()
})

it('A03 and A04 isolate demo modes, require approved targets and record explicit null', async () => {
  const other = await add()
  await edit({ targetId: 'https://example.test' }).expect(400)
  await edit({ rule: { field: 'x.y', type: 'boolean' } }).expect(400)
  await edit({ published: true }).expect(400)
  await edit({}).expect(400)
  await agent.patch(path + '/demo').set(headers).send({ mode: 'fake' }).expect(400)
  await mode('wrong_type')
  expect(hits).toEqual([])
  expect((await history()).body.data).toEqual([])
  const { check } = (await run().expect(201)).body.data
  expect(check).toMatchObject({ httpStatus: 200, reason: 'WRONG_TYPE', observedType: 'null', passed: false })
  const good = await runCheck(other, { kind: 'manual', ownerId: owner })
  expect(good?.check).toMatchObject({ passed: true, observedType: 'array' })
  expect((await observe('healthy')).service.failureStreak).toBe(0)
  const noDemo = await createApp({ ...config, DEMO_MODE: false })
  const otherApp = request.agent(noDemo)
  await otherApp.post('/api/auth/register').set(headers)
    .send({ email: randomUUID() + '@example.test', password: randomUUID() }).expect(201)
    .then(result => owners.push(result.body.data.id))
  await otherApp.patch(path + '/demo').set(headers).send({ mode: 'healthy' }).expect(404)
})

it('A05 stores one result for each HTTP, timeout and connection failure then recovers', async () => {
  expect((await observe('unavailable')).check).toMatchObject({ httpStatus: 503, reason: 'HTTP_STATUS' })
  expect((await observe('slow')).check).toMatchObject({ httpStatus: null, reason: 'TIMEOUT' })
  const closed = fixture()
  closed.listen(0, '127.0.0.1')
  await once(closed, 'listening')
  const port = (closed.address() as AddressInfo).port
  await new Promise<void>(resolve => closed.close(() => resolve()))
  const offline = createRunner(createControl({ ...config, DEMO_PORT: port }, () => ++time))
  expect((await offline(id, { kind: 'manual', ownerId: owner }))?.check.reason).toBe('NETWORK')
  expect((await observe('healthy')).service).toMatchObject({ health: 'healthy', failureStreak: 0 })
  expect((await history()).body.data.map((c: { reason: string }) => c.reason)).toEqual(
    [null, 'NETWORK', 'TIMEOUT', 'HTTP_STATUS'])
})

it('A10 shares a guard between schedule, manual, edit, pause and archive, even for uppercase IDs', async () => {
  await mode('slow')
  const scheduler = createScheduler(control)
  const sent = once(server, 'request')
  await scheduler.tick()
  await sent
  const blocked = await run().expect(409)
  expect(blocked.body.error.code).toBe('CHECK_IN_PROGRESS')
  await edit({ enabled: false }).expect(409)
  await archive().expect(409)
  await agent.patch('/api/services/' + id.toUpperCase()).set(headers).send({ name: 'New' }).expect(409)
  expect(await runCheck(id, { kind: 'scheduled', ownerId: owner })).toBeUndefined()
  await scheduler.idle()
  expect(hits).toEqual(['/courses/' + id])
  expect((await history()).body.data).toMatchObject([{ reason: 'TIMEOUT', trigger: 'scheduled' }])
  await observe('healthy')
  expect((await history()).body.meta.total).toBe(2)
})

it('caps scheduling at four across scans and checks due times inside the guard', async () => {
  const ids = [id]
  for (let i = 0; i < 4; i++) ids.push(await add())
  ids.forEach(key => control.modes.set(key, 'slow'))
  const scheduler = createScheduler(control)
  await scheduler.tick()
  await scheduler.tick()
  await scheduler.idle()
  expect(hits).toHaveLength(4)
  control.modes.clear()
  await tick(scheduler)
  expect(hits).toHaveLength(5)
  expect(await runCheck(id, { kind: 'scheduled', ownerId: owner })).toBeUndefined()
  expect(hits).toHaveLength(5)
})

it('A11 preserves history on rename, skips paused and archived services, and never backfills', async () => {
  await observe('wrong_type')
  const paused = await edit({ enabled: false }).expect(200)
  expect(paused.body.data.failureStreak).toBe(0)
  time += 60000
  await run().expect(409)
  await tick()
  expect(hits).toHaveLength(1)
  await mode('healthy')
  expect((await edit({ enabled: true }).expect(200)).body.data.health).toBe('unknown')
  await tick()
  expect(hits).toHaveLength(2)
  await edit({ name: 'New name' }).expect(200)
  expect((await history('?page=2&limit=1')).body.meta.metrics).toEqual({ samples: 2, passed: 1, passRate: 0.5 })
  time += 90000
  const restarted = createScheduler(control)
  await tick(restarted)
  await tick(restarted)
  expect((await history()).body.meta.total).toBe(3)
  expect((await Service.findById(id).orFail()).nextCheckAt.getTime()).toBe(time + 10000)
  const edited = await edit({ rule: null }).expect(200)
  expect(edited.body.data).toMatchObject({ health: 'unknown', lastCheckedAt: null, lastLatencyMs: null })
  expect((await history()).body.meta.metrics).toEqual({ passed: 0, samples: 0, passRate: null })
  expect(await Check.countDocuments({ serviceId: id })).toBe(3)
  await tick()
  expect((await history()).body.meta.total).toBe(1)
  await archive().expect(204)
  time += 20000
  await tick()
  await run().expect(404)
  expect(hits).toHaveLength(4)
  expect((await agent.get('/api/services')).body.data).toEqual([])
  expect(await Check.countDocuments({ serviceId: id })).toBe(4)
})

const incidentPath = (key: string) => '/api/incidents/' + key
async function manual(title = 'Delay [v1]') {
  const result = await agent.post('/api/incidents').set(headers).send({
    serviceId: id, title, severity: 'medium', description: 'Private investigation',
  }).expect(201)
  return result.body.data
}
const update = (key: string, changes: object) => agent.patch(incidentPath(key)).set(headers).send(changes)
const move = (key: string, status: string) => update(key, { status, reason: 'Verified by owner' })
const detail = async (key: string) => (await agent.get(incidentPath(key)).expect(200)).body.data
async function openAutomatic() {
  await observe('wrong_type')
  await observe('wrong_type')
  return (await observe('wrong_type')).incident
}

it('A02 denies foreign demo, edit, archive, incident, note and transition operations', async () => {
  const active = await openAutomatic()
  const { agent: other } = await account()
  const url = incidentPath(active.id)
  await other.get(path).expect(404)
  await other.get(path + '/checks').expect(404)
  await other.post(path + '/checks').set(headers).send({}).expect(404)
  await other.patch(path).set(headers).send({ enabled: false }).expect(404)
  await other.patch(path + '/demo').set(headers).send({ mode: 'healthy' }).expect(404)
  await other.delete(path).set(headers).send({}).expect(404)
  await other.get(url).expect(404)
  await other.patch(url).set(headers).send({ severity: 'low' }).expect(404)
  await other.post(url + '/updates').set(headers).send({ text: 'denied' }).expect(404)
  await other.post('/api/incidents').set(headers).send({
    serviceId: id, title: 'Example', severity: 'low', description: 'denied',
  }).expect(404)
  await other.get('/api/incidents?serviceId=' + id).expect(404)
  expect((await other.get('/api/incidents')).body.meta.total).toBe(0)
  expect((await other.get('/api/services')).body.meta.total).toBe(0)
  expect(hits).toHaveLength(3)
  expect((await detail(active.id)).timeline).toHaveLength(1)
  await request(app).get(url).expect(401)
  await agent.patch(url).set({ ...headers, Origin: 'https://elsewhere.test' }).send({ severity: 'low' }).expect(403)
})

it('A06 resets two failures on success and does not open an incident', async () => {
  for (const streak of [1, 2, 0, 1, 2]) {
    const data = await observe(streak ? 'wrong_type' : 'healthy')
    expect(data.service.failureStreak).toBe(streak)
    expect(data.service.health).toBe(streak ? 'degraded' : 'healthy')
    expect(data.incident).toBeNull()
  }
  expect(await Incident.countDocuments({ serviceId: id })).toBe(0)
})

it('A07 and A08 store eight checks with one opening, two recoveries, one regression and one closure', async () => {
  const sequence = ['healthy', 'wrong_type', 'wrong_type', 'wrong_type', 'wrong_type',
    'healthy', 'wrong_type', 'healthy'] as const
  const results: Awaited<ReturnType<typeof observe>>[] = []
  for (const value of sequence) results.push(await observe(value))
  expect(results.map(result => result.service.failureStreak)).toEqual([0, 1, 2, 3, 4, 0, 1, 0])
  expect(results.map(result => result.service.health)).toEqual(
    ['healthy', 'degraded', 'degraded', 'down', 'down', 'healthy', 'degraded', 'healthy'])
  expect(results[3]).toMatchObject({ check: { httpStatus: 200, reason: 'WRONG_TYPE' },
    incident: { source: 'automatic', severity: 'high', status: 'investigating' } })
  const key = results[3].incident.id
  expect(results.map(result => result.incident?.id ?? null)).toEqual([null, null, null, key, key, key, key, key])
  expect(results[5].incident).toMatchObject({ active: true, status: 'monitoring', recoveredAt: results[5].check.checkedAt })
  expect(results[6].incident).toMatchObject({ active: true, status: 'investigating', recoveredAt: null })
  expect(results[7].incident.recoveredAt).toBe(results[7].check.checkedAt)
  await move(key, 'resolved').expect(200)
  await move(key, 'resolved').expect(409)
  const item = await detail(key)
  expect(item).toMatchObject({ active: false, status: 'resolved', resolvedAt: new Date(time).toISOString() })
  expect(item.timeline.map((entry: { kind: string }) => entry.kind)).toEqual(
    ['opened', 'recovery', 'regression', 'recovery', 'resolved'])
  expect(item.timeline.slice(0, 4).map((entry: { runId: string }) => entry.runId))
    .toEqual([3, 5, 6, 7].map(index => results[index].check.runId))
  expect(new Set(item.timeline.map((entry: { id: string }) => entry.id)).size).toBe(5)
  expect(await Incident.countDocuments({ serviceId: id })).toBe(1)
  expect((await history()).body.meta.total).toBe(8)
  expect((await agent.get(path)).body.data.health).toBe('healthy')
  expect((await openAutomatic()).id).not.toBe(key)
})

it('A08 rejects premature, paused or stale closure and keeps only the first recovery event', async () => {
  const { id: key } = await openAutomatic()
  await move(key, 'resolved').expect(409)
  await move(key, 'monitoring').expect(409)
  await move(key, 'identified').expect(200)
  await move(key, 'monitoring').expect(409)
  await edit({ expectedStatus: 201 }).expect(409)
  await edit({ rule: null }).expect(409)
  await edit({ name: 'Renamed' }).expect(200)
  await archive().expect(409)
  const recovered = await observe('healthy')
  await observe('healthy')
  expect((await detail(key)).recoveredAt).toBe(recovered.check.checkedAt)
  expect((await detail(key)).timeline).toHaveLength(3)
  time += 20351
  expect((await agent.get(path)).body.data.stale).toBe(true)
  await move(key, 'resolved').expect(409)
  await observe('healthy')
  await edit({ enabled: false }).expect(200)
  await move(key, 'resolved').expect(409)
  await edit({ enabled: true }).expect(200)
  await move(key, 'resolved').expect(409)
  await observe('healthy')
  await move(key, 'resolved').expect(200)
  expect((await detail(key)).timeline).toHaveLength(4)
})

it('A09 separates manual decisions, enforces transitions, literal filters, and private notes', async () => {
  const auto = await openAutomatic()
  const item = await manual()
  const second = await manual('Second issue')
  const key = item.id
  expect(item.timeline[0]).toMatchObject({ actor: 'owner', text: 'Private investigation', visibility: 'private' })
  await move(key, 'monitoring').expect(409)
  await move(key, 'resolved').expect(409)
  await move(key, 'investigating').expect(409)
  await update(key, { status: 'identified', reason: ' ' }).expect(400)
  await update(key, { severity: 'invalid' }).expect(400)
  await update(key, { severity: 'critical' }).expect(200)
  await update(key, { severity: 'critical' }).expect(409)
  const notes = incidentPath(key) + '/updates'
  for (const invalid of [{ text: ' ' }, { text: 'x'.repeat(1001) }, { text: 'x', visibility: 'public' }]) {
    await agent.post(notes).set(headers).send(invalid).expect(400)
  }
  await agent.post(notes).set(headers).send({ text: 'Owner only' }).expect(201)
  const found = await agent.get('/api/incidents?severity=critical&status=investigating&q=%5Bv1%5D&limit=1&serviceId=' + id)
    .expect(200)
  expect(found.body.data).toMatchObject([{ id: key }])
  expect(found.body.meta.total).toBe(1)
  expect(found.body.data[0]).not.toHaveProperty('timeline')
  await agent.get('/api/incidents?limit=101').expect(400)
  for (const status of ['identified', 'investigating', 'identified', 'monitoring', 'investigating']) {
    await move(key, status).expect(200)
  }
  await observe('healthy')
  expect((await detail(key)).status).toBe('investigating')
  expect((await detail(auto.id)).status).toBe('monitoring')
  await move(auto.id, 'resolved').expect(200)
  await archive().expect(409)
  for (const manualId of [key, second.id]) {
    await move(manualId, 'identified').expect(200)
    await move(manualId, 'resolved').expect(409)
    await move(manualId, 'monitoring').expect(200)
    await move(manualId, 'identified').expect(409)
    await move(manualId, 'resolved').expect(200)
    await move(manualId, 'investigating').expect(409)
  }
  const closed = await detail(key)
  expect(closed.timeline.every((row: { visibility: string }) => row.visibility === 'private')).toBe(true)
  expect(closed.timeline[2]).toMatchObject({ kind: 'note', text: 'Owner only' })
  expect((await agent.get(path)).body.data.health).toBe('healthy')
  await archive().expect(204)
  expect((await detail(key)).timeline).toEqual(closed.timeline)
})

it('verifies the partial unique index and enforces it independently of the runner', async () => {
  expect(await Incident.collection.indexes()).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: { serviceId: 1, openedAt: -1 } }),
    expect.objectContaining({ key: { serviceId: 1 }, unique: true,
      partialFilterExpression: { source: 'automatic', active: true } }),
  ]))
  await openAutomatic()
  await expect(Incident.create({ serviceId: id, source: 'automatic', severity: 'high',
    title: 'Duplicate', openedAt: new Date(time) })).rejects.toMatchObject({ code: 11000 })
  expect(await Incident.countDocuments({ serviceId: id })).toBe(1)
})

it('A12 rolls back after insert and after service save, backs off and retries without a false incident', async () => {
  await observe('wrong_type')
  await observe('wrong_type')
  const snapshot = await Service.findById(id).lean()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const inserts = vi.spyOn(Check.collection, 'insertOne')
  vi.spyOn(Service.collection, 'updateOne').mockRejectedValueOnce(new Error('sensitive internal error'))
  const failed = await run().expect(503)
  expect(failed.text).not.toContain('sensitive')
  expect(inserts).toHaveBeenCalledOnce()
  expect(await Check.countDocuments({ serviceId: id })).toBe(2)
  expect(await Service.findById(id).lean()).toEqual(snapshot)
  expect(await Incident.countDocuments({ serviceId: id })).toBe(0)
  time += 10000
  vi.spyOn(Incident.collection, 'insertOne').mockRejectedValueOnce(new Error('sensitive internal error'))
  await tick()
  expect(await Check.countDocuments({ serviceId: id })).toBe(2)
  expect(await Service.findById(id).lean()).toEqual(snapshot)
  expect(await Incident.countDocuments({ serviceId: id })).toBe(0)
  expect(log).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(log.mock.calls)).not.toContain('sensitive')
  time += 9999
  await tick()
  expect(hits).toHaveLength(4)
  time += 1
  await tick()
  expect(hits).toHaveLength(5)
  expect(await Check.countDocuments({ serviceId: id })).toBe(3)
  expect(await Incident.countDocuments({ serviceId: id })).toBe(1)
  expect((await observe('healthy')).incident.status).toBe('monitoring')
})

it('A03 keeps the configured HTTPS address private and rejects demo controls on other targets', async () => {
  const external = await createApp({ ...config, TRUSTED_TARGET_URL: 'https://example.test/private-path' })
  const owner = request.agent(external)
  const registered = await owner.post('/api/auth/register').set(headers)
    .send({ email: randomUUID() + '@example.test', password: randomUUID() }).expect(201)
  owners.push(registered.body.data.id)
  const targets = await owner.get('/api/targets').expect(200)
  expect(targets.body.data).toContainEqual({ id: 'trusted', label: 'Configured HTTPS endpoint' })
  expect(targets.text).not.toContain('private-path')
  const created = await owner.post('/api/services').set(headers).send({ ...demo, targetId: 'trusted' }).expect(201)
  expect(created.body.data.demoMode).toBeNull()
  await owner.patch('/api/services/' + created.body.data.id + '/demo').set(headers).send({ mode: 'slow' }).expect(409)
  expect(hits).toHaveLength(0)
})

it('A10 locks owner transitions and updates while a slow scheduled check is in flight', async () => {
  const incident = await manual()
  await mode('slow')
  const scheduler = createScheduler(control)
  const sent = once(server, 'request')
  await scheduler.tick()
  await sent
  await move(incident.id, 'identified').expect(409)
  await agent.post(incidentPath(incident.id) + '/updates').set(headers).send({ text: 'wait' }).expect(409)
  await scheduler.idle()
  expect((await detail(incident.id)).timeline).toHaveLength(1)
  await move(incident.id, 'identified').expect(200)
})

it('A12 retries a transient transaction with a single observation and run ID', async () => {
  const transient = new mongoose.mongo.MongoServerError({ message: 'Write conflict', code: 112 })
  transient.addErrorLabel('TransientTransactionError')
  const inserted = vi.spyOn(Check.collection, 'insertOne')
  vi.spyOn(Service.collection, 'updateOne').mockRejectedValueOnce(transient)
  const result = await observe('healthy')
  expect(hits).toHaveLength(1)
  expect(inserted.mock.calls.map(([row]) => row.runId)).toEqual([result.check.runId, result.check.runId])
  expect(await Check.countDocuments({ serviceId: id })).toBe(1)
})

it('limits pass rate to 100 current samples across pages and keeps incidents after check expiry', async () => {
  const record = await manual()
  const expiry = new Date(time + 604800000)
  await Check.insertMany(Array.from({ length: 101 }, (_, i) => ({
    serviceId: id, runId: randomUUID(), checkedAt: new Date(time + i), trigger: 'manual',
    passed: i % 2 === 0, latencyMs: 10, expiresAt: expiry,
  })))
  time += 101
  const first = await history('?page=1&limit=5')
  const last = await history('?page=20&limit=5')
  expect(first.body.meta.metrics).toEqual({ samples: 100, passed: 50, passRate: 0.5 })
  expect(last.body.meta.metrics).toEqual(first.body.meta.metrics)
  expect((await history('?page=21&limit=5')).body.data).toHaveLength(0)
  time = expiry.getTime()
  expect((await history()).body.meta.total).toBe(0)
  expect((await detail(record.id)).timeline).toHaveLength(1)
})
