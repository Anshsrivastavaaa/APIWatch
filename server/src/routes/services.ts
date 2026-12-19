import { Router } from 'express'
import { z } from 'zod'
import type { Config } from '../config/env.js'
import { rule, targets } from '../config/targets.js'
import { limit } from '../middleware/access.js'
import { Check, checkView, Service, serviceView } from '../models/index.js'
import { createRunner, ownedService } from '../monitoring/runCheck.js'

const serviceId = z.string().regex(/^[a-f\d]{24}$/i)
const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}
const listQuery = z.strictObject({ ...pagination, q: z.string().trim().max(80).optional() })
const historyQuery = z.strictObject(pagination)

export function serviceRoutes(config: Config) {
  const router = Router()
  const runCheck = createRunner(config)
  const input = z.strictObject({
    name: z.string().trim().min(1, 'Enter a service name.').max(80),
    targetId: z.string().refine(id => targets(config).some(t => t.id === id), 'Choose a configured target.'),
    expectedStatus: z.number().int().min(200).max(299).default(200),
    rule: rule.nullish(),
  })

  router.get('/targets', (_req, res) => {
    const data = targets(config).map(({ id, label }) => ({ id, label }))
    res.json({ data, meta: { total: data.length } })
  })
  router.post('/services', async (req, res) => {
    const { name, targetId, expectedStatus, rule } = input.parse(req.body)
    const createdAt = new Date()
    const service = await Service.create({
      ownerId: res.locals.owner, name, targetId, expectedStatus, rule,
      createdAt, configSince: createdAt, nextCheckAt: createdAt,
    })
    res.status(201).json({ data: serviceView(service) })
  })
  router.get('/services', async (req, res) => {
    const { page, limit, q } = listQuery.parse(req.query)
    const filter = { ownerId: res.locals.owner, archivedAt: null,
      ...(q && { name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }) }
    const [rows, total] = await Promise.all([
      Service.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      Service.countDocuments(filter),
    ])
    res.json({ data: rows.map(serviceView), meta: { page, limit, total } })
  })
  router.get('/services/:id', async (req, res) => {
    const service = await ownedService(serviceId.parse(req.params.id), res.locals.owner)
    res.json({ data: serviceView(service) })
  })
  router.post('/services/:id/checks', limit(30), async (req, res) => {
    z.strictObject({}).parse(req.body)
    const data = await runCheck(serviceId.parse(req.params.id), { kind: 'manual', ownerId: res.locals.owner })
    res.status(201).json({ data })
  })
  router.get('/services/:id/checks', async (req, res) => {
    const service = await ownedService(serviceId.parse(req.params.id), res.locals.owner)
    const { page, limit } = historyQuery.parse(req.query)
    const filter = { serviceId: service._id, expiresAt: { $gt: new Date() }, checkedAt: { $gte: service.configSince } }
    const [rows, total] = await Promise.all([
      Check.find(filter).sort({ checkedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      Check.countDocuments(filter),
    ])
    res.json({ data: rows.map(checkView), meta: { page, limit, total } })
  })
  return router
}
