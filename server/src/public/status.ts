import { Router } from 'express'
import { z } from 'zod'
import type { Types } from 'mongoose'
import { Problem } from '../middleware/access.js'
import { Incident } from '../models/incident.js'
import { Service, User } from '../models/index.js'
import type { Control } from '../monitoring/control.js'

type StatusInput = Pick<InstanceType<typeof Service>, '_id' | 'publicLabel' | 'enabled' | 'health' | 'lastCheckedAt'>
type Update = { text: string, at: Date }
type Activity = { serviceId: Types.ObjectId, active: boolean, updates: Update[] }

function deriveStatus(row: StatusInput, active: boolean, control: Control) {
  if (!row.enabled) return 'paused'
  if (!row.lastCheckedAt || control.stale(row.lastCheckedAt)) return 'unknown'
  if (row.health === 'down') return 'unavailable'
  if (row.health === 'degraded') return 'degraded'
  if (row.health !== 'healthy') return 'unknown'
  return active ? 'monitoring' : 'operational'
}

// Owner previews use the same projection as anonymous reads. No private DTO is serialized here.
export async function statusRows(services: StatusInput[], control: Control) {
  const activity = await Incident.aggregate<Activity>([
    { $match: { serviceId: { $in: services.map(row => row._id) } } },
    { $project: {
      _id: 0, serviceId: 1, active: 1,
      updates: { $map: {
        input: { $filter: { input: '$timeline', as: 'entry', cond: { $and: [
          { $eq: ['$$entry.visibility', 'public'] }, { $eq: ['$$entry.actor', 'owner'] },
          { $eq: ['$$entry.kind', 'note'] },
        ] } } },
        as: 'entry', in: { text: '$$entry.text', at: '$$entry.at' },
      } },
    } },
  ])
  const open = new Set<string>()
  const notes = new Map<string, Update[]>()
  for (const entry of activity) {
    const id = String(entry.serviceId)
    if (entry.active) open.add(id)
    const list = notes.get(id) ?? []
    for (const update of entry.updates) list.push({ text: update.text, at: update.at })
    notes.set(id, list)
  }
  return services.map(row => ({
    publicLabel: row.publicLabel, status: deriveStatus(row, open.has(String(row._id)), control),
    lastCheckedAt: row.lastCheckedAt,
    updates: (notes.get(String(row._id)) ?? []).sort((a, b) => b.at.getTime() - a.at.getTime()),
  }))
}

function missing() {
  return new Problem(404, 'NOT_FOUND', 'Status page unavailable.')
}

export function publicRoutes(control: Control) {
  const router = Router()
  router.get('/status/:slug', async (req, res) => {
    if (!z.uuid().safeParse(req.params.slug).success) throw missing()
    const owner = await User.findOne({ statusSlug: req.params.slug }).select('_id')
    if (!owner) throw missing()
    const services = await Service.find({
      ownerId: owner._id, archivedAt: null, published: true, publicLabel: { $type: 'string', $ne: '' },
    }).select('publicLabel enabled health lastCheckedAt').sort({ publicLabel: 1 })
    if (!services.length) throw missing()
    res.json({ data: { services: await statusRows(services, control) } })
  })
  return router
}
