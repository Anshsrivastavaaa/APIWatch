import { Router } from 'express'
import { z } from 'zod'
import { rule, targets } from '../config/targets.js'
import { demoMode } from '../demo/fixture.js'
import { limit, Problem } from '../middleware/access.js'
import { Check, checkView, Service } from '../models/index.js'
import { Incident } from '../models/incident.js'
import { type Control, ownedService } from '../monitoring/control.js'
import { createRunner } from '../monitoring/runCheck.js'
import { literal, objectId, pagination, search } from './validation.js'
import { dashboard, metrics, serviceRows } from './dashboard.js'
import { statusRows } from '../public/status.js'

const listQuery = z.strictObject({ ...pagination, q: search,
  health: z.enum(['healthy', 'degraded', 'down', 'unknown', 'paused', 'stale']).optional() })
const historyQuery = z.strictObject(pagination)
const publicLabel = z.string().trim().min(1, 'Enter a public label.').max(80)
const sharing = z.union([
  z.strictObject({ published: z.literal(true), publicLabel, confirmed: z.literal(true) }),
  z.strictObject({ published: z.literal(false) }),
  z.strictObject({ publicLabel, confirmed: z.literal(true).optional() }),
])

export function serviceRoutes(control: Control) {
  const { config, now, view } = control
  const router = Router()
  const runCheck = createRunner(control)
  const settings = {
    name: z.string().trim().min(1, 'Enter a service name.').max(80),
    targetId: z.string().refine(id => targets(config).some(t => t.id === id), 'Choose a configured target.'),
    expectedStatus: z.number().int().min(200).max(299),
    rule: rule.nullish(),
  }
  const input = z.strictObject({ ...settings, expectedStatus: settings.expectedStatus.default(200) })
  const edit = z.strictObject(settings).partial().extend({ enabled: z.boolean().optional() })
    .refine(data => Object.keys(data).length > 0, 'Choose at least one setting.')

  router.get('/targets', (_req, res) => {
    const data = targets(config).map(({ id, label }) => ({ id, label }))
    res.json({ data, meta: { total: data.length } })
  })
  router.post('/services', async (req, res) => {
    const { name, targetId, expectedStatus, rule } = input.parse(req.body)
    const createdAt = new Date(now())
    const service = await Service.create({
      ownerId: res.locals.owner, name, targetId, expectedStatus, rule,
      createdAt, configSince: createdAt, nextCheckAt: createdAt,
    })
    res.status(201).json({ data: view(service) })
  })
  router.get('/dashboard', async (req, res) => {
    z.strictObject({}).parse(req.query)
    res.json({ data: await dashboard(control, res.locals.owner) })
  })
  router.get('/services', async (req, res) => {
    const { page, limit, q, health } = listQuery.parse(req.query)
    const rows = await serviceRows(control, res.locals.owner, 1, q ? literal(q) : undefined)
    const matching = rows.map(row => row.service).filter(row => !health || row.state === health)
    res.json({ data: matching.slice((page - 1) * limit, page * limit), meta: { page, limit, total: matching.length } })
  })
  router.get('/services/:id', async (req, res) => {
    const service = await ownedService(objectId.parse(req.params.id), res.locals.owner)
    res.json({ data: view(service) })
  })
  router.get('/services/:id/public-preview', async (req, res) => {
    const service = await ownedService(objectId.parse(req.params.id), res.locals.owner)
    const [data] = await statusRows([service], control)
    res.json({ data })
  })
  router.patch('/services/:id', async (req, res) => {
    const id = objectId.parse(req.params.id)
    const owner = res.locals.owner
    const publication = req.body && ('published' in req.body || 'publicLabel' in req.body)
      ? sharing.parse(req.body) : undefined
    const changes = publication ? {} : edit.parse(req.body)
    const data = await control.exclusive(id, owner, async () => {
      const service = await ownedService(id, owner)
      if (publication) {
        if ('publicLabel' in publication) {
          if (service.published && !publication.confirmed) {
            throw new Problem(400, 'CONFIRM', 'Confirm the new label before publishing.')
          }
          service.publicLabel = publication.publicLabel
        }
        if ('published' in publication) service.published = publication.published
        await service.save()
        return view(service)
      }
      const targetChanged = changes.targetId !== undefined && changes.targetId !== service.targetId
      const changed = targetChanged ||
        (changes.expectedStatus !== undefined && changes.expectedStatus !== service.expectedStatus) ||
        (changes.rule !== undefined && (changes.rule?.type !== service.rule?.type || changes.rule?.field !== service.rule?.field))
      const resumed = changes.enabled === true && !service.enabled
      if (changed) {
        if (await Incident.exists({ serviceId: id, source: 'automatic', active: true })) {
          throw new Problem(409, 'ACTIVE_AUTOMATIC', 'Resolve the automatic incident before changing the check.')
        }
        // Exclude an older sample even if the edit and that sample share a millisecond.
        service.configSince = new Date(Math.max(now(), service.configSince.getTime() + 1,
          (service.lastCheckedAt?.getTime() ?? 0) + 1))
        service.lastCheckedAt = null
        service.lastLatencyMs = null
      }
      if (changed || resumed) {
        service.health = 'unknown'
        service.failureStreak = 0
        service.nextCheckAt = new Date(now())
      }
      if (changes.enabled === false) service.failureStreak = 0
      if (changes.name !== undefined) service.name = changes.name
      if (changes.targetId !== undefined) service.targetId = changes.targetId
      if (changes.expectedStatus !== undefined) service.expectedStatus = changes.expectedStatus
      if (changes.rule !== undefined) service.rule = changes.rule
      if (changes.enabled !== undefined) service.enabled = changes.enabled
      await service.save()
      if (changed || resumed) control.retryAfter.delete(id)
      if (targetChanged) control.modes.delete(id)
      return view(service)
    })
    res.json({ data })
  })
  router.delete('/services/:id', async (req, res) => {
    const id = objectId.parse(req.params.id)
    z.strictObject({}).parse(req.body)
    await control.exclusive(id, res.locals.owner, async () => {
      const service = await ownedService(id, res.locals.owner)
      if (await Incident.exists({ serviceId: id, active: true })) {
        throw new Problem(409, 'ACTIVE_INCIDENT', 'Resolve open incidents before archiving.')
      }
      service.enabled = false
      service.published = false
      service.archivedAt = new Date(now())
      await service.save()
      control.retryAfter.delete(id)
      control.modes.delete(id)
    })
    res.sendStatus(204)
  })
  if (config.DEMO_MODE) router.patch('/services/:id/demo', async (req, res) => {
    const id = objectId.parse(req.params.id)
    const { mode } = z.strictObject({ mode: demoMode }).parse(req.body)
    const service = await ownedService(id, res.locals.owner)
    if (service.targetId !== 'demo-courses') throw new Problem(409, 'NOT_DEMO', 'Choose a demo service.')
    control.modes.set(id, mode)
    res.json({ data: { mode } })
  })
  router.post('/services/:id/checks', limit(30), async (req, res) => {
    z.strictObject({}).parse(req.body)
    const data = await runCheck(objectId.parse(req.params.id), { kind: 'manual', ownerId: res.locals.owner })
    res.status(201).json({ data })
  })
  router.get('/services/:id/checks', async (req, res) => {
    const service = await ownedService(objectId.parse(req.params.id), res.locals.owner)
    const { page, limit } = historyQuery.parse(req.query)
    const filter = { serviceId: service._id, expiresAt: { $gt: new Date(now()) }, checkedAt: { $gte: service.configSince } }
    const rows = await Check.find(filter).sort({ checkedAt: -1, _id: -1 }).limit(100)
    const total = rows.length
    const passed = rows.filter(row => row.passed).length
    const data = rows.slice((page - 1) * limit, page * limit).map(checkView)
    res.json({ data, meta: { page, limit, total, metrics: metrics(passed, total) } })
  })
  return router
}
