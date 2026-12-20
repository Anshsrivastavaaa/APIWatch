import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/config/database.js'
import { loadConfig, testUri } from '../src/config/env.js'
import { fixture, type DemoMode } from '../src/demo/fixture.js'
import { Incident } from '../src/models/incident.js'
import { Check, Service, User } from '../src/models/index.js'
import { createControl } from '../src/monitoring/control.js'

const config = { ...loadConfig(), APP_ORIGIN: 'http://127.0.0.1:5173', SESSION_SECRET: randomUUID(),
  DEMO_MODE: true, CHECK_INTERVAL_MS: 10000, CHECK_TIMEOUT_MS: 350, TRUSTED_TARGET_URL: undefined }
let now = Date.now()
const control = createControl(config, () => now)
const fixtureServer = fixture(control.modes, config.CHECK_TIMEOUT_MS)
const owners: string[] = []
const headers = { Origin: config.APP_ORIGIN, 'X-Pulse': '1' }
const publish = { published: true, publicLabel: 'Catalog', confirmed: true }
const privateTitle = 'Internal ticket ' + randomUUID()
const marker = 'PRIVATE-' + randomUUID()
let app: Awaited<ReturnType<typeof createApp>>
let agent: ReturnType<typeof request.agent>
let owner: { id: string, email: string, statusSlug: string }
let id: string
let path: string
let url: string

async function account() {
  const agent = request.agent(app)
  const result = await agent.post('/api/auth/register').set(headers)
    .send({ email: randomUUID() + '@example.test', password: randomUUID() }).expect(201)
  owners.push(result.body.data.id)
  return { agent, user: result.body.data }
}
async function service(name = 'Internal service') {
  const result = await agent.post('/api/services').set(headers).send({
    name, targetId: 'demo-courses', rule: { field: 'courses', type: 'array' },
  }).expect(201)
  return result.body.data.id as string
}
async function check(mode: DemoMode, key = id) {
  now += 100
  control.modes.set(key, mode)
  const result = await agent.post('/api/services/' + key + '/checks').set(headers).send({}).expect(201)
  return result.body.data
}
async function manual() {
  const result = await agent.post('/api/incidents').set(headers).send({
    title: privateTitle, serviceId: id, severity: 'high', description: marker,
  }).expect(201)
  return '/api/incidents/' + result.body.data.id
}
const dashboard = async () => (await agent.get('/api/dashboard').expect(200)).body.data
const edit = (data: object) => agent.patch(path).set(headers).send(data)
const publicPage = () => request(app).get(url).expect('Cache-Control', 'no-store')
const status = async () => (await publicPage().expect(200)).body.data.services[0].status

beforeAll(async () => {
  await connectDatabase(testUri(config))
  fixtureServer.listen(0, '127.0.0.1')
  await once(fixtureServer, 'listening')
  config.DEMO_PORT = (fixtureServer.address() as AddressInfo).port
})
beforeEach(async () => {
  now = Date.now()
  app = await createApp(config, control)
  const session = await account()
  agent = session.agent
  owner = session.user
  id = await service()
  path = '/api/services/' + id
  url = '/api/public/status/' + owner.statusSlug
})
afterAll(async () => {
  fixtureServer.close()
  fixtureServer.closeAllConnections()
  try {
    const keys = await Service.find({ ownerId: { $in: owners } }).distinct('_id')
    await Incident.deleteMany({ serviceId: { $in: keys } })
    await Check.deleteMany({ serviceId: { $in: keys } })
    await Service.deleteMany({ _id: { $in: keys } })
    await User.deleteMany({ _id: { $in: owners } })
  } finally {
    await mongoose.disconnect()
  }
})

it('A02 scopes lists, aggregates, previews, notes and publishing to the session owner', async () => {
  await request(app).get('/api/dashboard').expect(401)
  const incident = await manual()
  await check('healthy')
  const b = await account()
  const result = await b.agent.get('/api/dashboard').expect(200)
  expect(result.body.data).toEqual({ totals: { services: 0, down: 0, openIncidents: 0 },
    metrics: { samples: 0, passed: 0, passRate: null }, services: [], activeIncidents: [], recentIncidents: [] })
  await b.agent.get(path + '/public-preview').expect(404)
  await b.agent.patch(path).set(headers).send(publish).expect(404)
  await b.agent.post(incident + '/updates').set(headers).send({ text: 'x', visibility: 'public', confirmed: true }).expect(404)
  await publicPage().expect(404)
  await request(app).get('/api/public/status/' + randomUUID()).expect(404)
  await request(app).get('/api/public/status/invalid').expect(404)
  await agent.get('/api/dashboard?ownerId=' + b.user.id).expect(400)
})

it('A13 excludes expired observations and resets the window when the rule changes', async () => {
  expect((await dashboard()).metrics).toEqual({ passed: 0, samples: 0, passRate: null })
  await check('healthy')
  await check('wrong_type')
  await check('healthy')
  const result = await dashboard()
  expect(result.metrics).toEqual({ samples: 3, passed: 2, passRate: 2 / 3 })
  expect(result.services[0].outcomes).toEqual([true, false, true])
  expect(result.services[0].latest).toMatchObject({ passed: true, httpStatus: 200 })
  now += 604800000
  expect(await Check.countDocuments({ serviceId: id })).toBe(3)
  expect((await dashboard()).metrics.samples).toBe(0)
  expect((await agent.get('/api/services?health=stale')).body.meta.total).toBe(1)
  await check('healthy')
  await edit({ expectedStatus: 201 }).expect(200)
  expect((await dashboard()).metrics.passRate).toBeNull()
})

it('U01 combines unequal windows, including paused samples, independently of list and history pages', async () => {
  const second = await service('Other')
  await check('healthy')
  await check('healthy', second)
  await check('unavailable', second)
  await check('slow', second)
  await service('No checks')
  await edit({ enabled: false }).expect(200)
  const expected = { passed: 2, samples: 4, passRate: 0.5 }
  const data = await dashboard()
  expect(data.totals.services).toBe(3)
  expect(data.metrics).toEqual(expected)
  expect(data.services[0].latest.reason).toBe('TIMEOUT')
  expect((await agent.get('/api/services?health=paused')).body.data[0].id).toBe(id)
  expect((await agent.get('/api/services?health=degraded&q=Other')).body.data[0].id).toBe(second)
  await agent.get('/api/services?health=bogus').expect(400)
  await agent.get('/api/services?limit=1&page=2').expect(200)
  await agent.get('/api/services/' + second + '/checks?page=2&limit=1').expect(200)
  expect((await dashboard()).metrics).toEqual(expected)
  await agent.delete(path).set(headers).send({}).expect(204)
  expect((await dashboard()).metrics).toEqual({ passed: 1, samples: 3, passRate: 1 / 3 })
})

it('U01 bounds each service independently before combining the sample counts', async () => {
  const other = await service()
  await check('healthy', other)
  await Check.insertMany(Array.from({ length: 102 }, (_, i) => ({
    serviceId: id, runId: randomUUID(), checkedAt: new Date(now + i), trigger: 'manual',
    passed: i < 2, latencyMs: 5, expiresAt: new Date(now + 604800000),
  })))
  now += 102
  expect((await dashboard()).metrics).toEqual({ passed: 1, samples: 101, passRate: 1 / 101 })
})

it('A14 and U04 return exactly the approved fields, retain the preview, and remove the last published row', async () => {
  await service('Unpublished neighbor')
  const incident = await manual()
  const note = (data: object) => agent.post(incident + '/updates').set(headers).send(data)
  const approved = { text: 'Restored <strong>access</strong>', visibility: 'public', confirmed: true }
  await note({ text: marker }).expect(201)
  await note(approved).expect(409)
  for (const input of [
    { published: true }, { published: true, publicLabel: 'Catalog' },
    { ...publish, publicLabel: '  ' }, { ...publish, publicLabel: 'a'.repeat(81) }, { ...publish, extra: true },
  ]) await edit(input).expect(400)
  await publicPage().expect(404)
  await edit({ ...publish, publicLabel: ' Catalog  ' }).expect(200)
  await edit({ publicLabel: 'Silent rename' }).expect(400)
  await note({ text: marker, visibility: 'public' }).expect(400)
  await note({ ...approved, text: ' ' }).expect(400)
  await note({ ...approved, text: 'a'.repeat(1001) }).expect(400)
  const result = await check('wrong_type')
  await note(approved).expect(201)
  const updates = [{ text: approved.text, at: new Date(now).toISOString() }]
  const response = await publicPage().expect(200)
  expect(response.headers['set-cookie']).toBeUndefined()
  expect(response.body).toEqual({ data: { services: [{
    publicLabel: 'Catalog', status: 'degraded', lastCheckedAt: result.check.checkedAt, updates,
  }] } })
  for (const secret of [owner.email, owner.id, owner.statusSlug, id, marker, privateTitle, result.check.id,
    'Internal service', 'Unpublished neighbor', 'demo-courses', '127.0.0.1', 'WRONG_TYPE']) {
    expect(response.text.includes(secret)).toBe(false)
  }
  await edit({ published: false }).expect(200)
  await publicPage().expect(404)
  await note(approved).expect(409)
  expect((await agent.get(path + '/public-preview').expect(200)).body.data.updates).toEqual(updates)
  await edit(publish).expect(200)
  expect((await publicPage().expect(200)).body.data.services[0].updates).toEqual(updates)
  await edit({ published: false }).expect(200)
  await publicPage().expect(404)
})

it('U02 applies precedence through a real recovery with an unresolved manual incident', async () => {
  await edit(publish).expect(200)
  expect(await status()).toBe('unknown')
  await check('healthy')
  expect(await status()).toBe('operational')
  const incident = await manual()
  expect(await status()).toBe('monitoring')
  await check('wrong_type')
  expect(await status()).toBe('degraded')
  await check('wrong_type')
  const down = await check('wrong_type')
  expect(await status()).toBe('unavailable')
  expect((await dashboard()).totals).toEqual({ services: 1, down: 1, openIncidents: 2 })
  await check('healthy')
  await agent.patch('/api/incidents/' + down.incident.id).set(headers)
    .send({ status: 'resolved', reason: 'Verified' }).expect(200)
  expect((await dashboard()).activeIncidents).toHaveLength(1)
  expect(await status()).toBe('monitoring')
  now += 20350
  expect(await status()).toBe('monitoring')
  now++
  expect(await status()).toBe('unknown')
  await edit({ enabled: false }).expect(200)
  expect(await status()).toBe('paused')
  await edit({ enabled: true }).expect(200)
  expect(await status()).toBe('unknown')
  for (const status of ['identified', 'monitoring', 'resolved']) {
    await agent.patch(incident).set(headers).send({ status, reason: 'Reviewed' }).expect(200)
  }
  await check('healthy')
  expect(await status()).toBe('operational')
})

it('U04 excludes archives even while another service remains published', async () => {
  const other = await service('Unlisted')
  await edit(publish).expect(200)
  await agent.patch('/api/services/' + other).set(headers).send({ ...publish, publicLabel: 'Other' }).expect(200)
  await agent.delete(path).set(headers).send({}).expect(204)
  expect((await publicPage().expect(200)).body.data.services).toEqual([
    { publicLabel: 'Other', status: 'unknown', lastCheckedAt: null, updates: [] },
  ])
  expect((await Service.findById(id).orFail()).published).toBe(false)
})
