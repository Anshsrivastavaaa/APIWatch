import { Router } from 'express'
import { z } from 'zod'
import { event, transition, transitions } from '../incidents/lifecycle.js'
import { Problem } from '../middleware/access.js'
import { Incident, incidentView, severities, statuses, summary, type IncidentDoc } from '../models/incident.js'
import { Service } from '../models/index.js'
import { type Control, ownedService } from '../monitoring/control.js'
import { literal, objectId, pagination, search } from './validation.js'

const note = z.string().trim().min(1, 'Enter a message.').max(1000)
const severity = z.enum(severities)
const status = z.enum(statuses)
const create = z.strictObject({
  serviceId: objectId, title: z.string().trim().min(1, 'Enter a title.').max(120), severity, description: note,
})
const filter = z.strictObject({
  ...pagination, serviceId: objectId.optional(), severity: severity.optional(), status: status.optional(), q: search,
})
const change = z.union([
  z.strictObject({ severity }), z.strictObject({ status, reason: note }),
])
const update = z.union([
  z.strictObject({ text: note, visibility: z.literal('private').default('private') }),
  z.strictObject({ text: note, visibility: z.literal('public'), confirmed: z.literal(true) }),
])

function missing() {
  return new Problem(404, 'NOT_FOUND', 'Incident not found.')
}

async function parentId(id: string, ownerId: string) {
  const ids = await Service.find({ ownerId }).distinct('_id')
  const row = await Incident.findOne({ _id: id, serviceId: { $in: ids } }).select('serviceId')
  if (!row) throw missing()
  return String(row.serviceId)
}

export function incidentRoutes(control: Control) {
  const router = Router()
  function detail(item: IncidentDoc, service: InstanceType<typeof Service>) {
    return { ...incidentView(item), serviceName: service.name, serviceArchived: !!service.archivedAt,
      publicLabel: service.published ? service.publicLabel : null,
      allowedStatuses: transitions(item, service, control) }
  }
  async function mutate(id: string, owner: string, apply: (item: IncidentDoc, service: InstanceType<typeof Service>) => void) {
    const serviceId = await parentId(id, owner)
    return control.exclusive(serviceId, owner, async () => {
      const service = await ownedService(serviceId, owner)
      const item = await Incident.findOne({ _id: id, serviceId })
      if (!item) throw missing()
      if (!item.active) throw new Problem(409, 'RESOLVED', 'This incident has been resolved.')
      apply(item, service)
      await item.save()
      return detail(item, service)
    })
  }

  router.post('/', async (req, res) => {
    const owner = res.locals.owner
    const { serviceId, severity, title, description } = create.parse(req.body)
    const data = await control.exclusive(serviceId, owner, async () => {
      const service = await ownedService(serviceId, owner)
      const openedAt = new Date(control.now())
      const item = new Incident({ serviceId, severity, title, source: 'manual', openedAt })
      event(item, openedAt, 'opened', description, { to: 'investigating' })
      await item.save()
      return detail(item, service)
    })
    res.status(201).json({ data })
  })
  router.get('/', async (req, res) => {
    const { page, limit, serviceId, severity, status, q } = filter.parse(req.query)
    const services = await Service.find({ ownerId: res.locals.owner, ...(serviceId && { _id: serviceId }) })
      .select('name').lean()
    if (serviceId && !services.length) throw missing()
    const names = new Map(services.map(service => [String(service._id), service.name]))
    const query = { serviceId: { $in: services.map(s => s._id) }, ...(severity && { severity }),
      ...(status && { status }), ...(q && { title: literal(q) }) }
    const [rows, total] = await Promise.all([
      Incident.find(query).select('-timeline').sort({ openedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      Incident.countDocuments(query),
    ])
    const data = rows.map(item => ({ ...summary(item), serviceName: names.get(String(item.serviceId)) }))
    res.json({ data, meta: { page, limit, total } })
  })
  router.get('/:id', async (req, res) => {
    const id = objectId.parse(req.params.id)
    const serviceId = await parentId(id, res.locals.owner)
    const service = await Service.findOne({ _id: serviceId, ownerId: res.locals.owner })
    const item = await Incident.findOne({ _id: id, serviceId })
    if (!item || !service) throw missing()
    res.json({ data: detail(item, service) })
  })
  router.patch('/:id', async (req, res) => {
    const input = change.parse(req.body)
    const data = await mutate(objectId.parse(req.params.id), res.locals.owner, (item, service) => {
      if ('status' in input) transition(item, service, control, input.status, input.reason)
      else {
        if (item.severity === input.severity) throw new Problem(409, 'UNCHANGED', 'Severity is unchanged.')
        event(item, new Date(control.now()), 'severity', 'Severity changed.',
          { from: item.severity, to: input.severity })
        item.severity = input.severity
      }
    })
    res.json({ data })
  })
  router.post('/:id/updates', async (req, res) => {
    const { text, visibility } = update.parse(req.body)
    const data = await mutate(objectId.parse(req.params.id), res.locals.owner, (item, service) => {
      if (visibility === 'public' && (!service.published || !service.publicLabel)) {
        throw new Problem(409, 'UNPUBLISHED', 'Publish the service before sharing an update.')
      }
      event(item, new Date(control.now()), 'note', text, { visibility })
    })
    res.status(201).json({ data })
  })
  return router
}
