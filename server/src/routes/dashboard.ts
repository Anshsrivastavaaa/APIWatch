import { Types } from 'mongoose'
import type { Control } from '../monitoring/control.js'
import { Check, checkView, Service } from '../models/index.js'
import { Incident, summary } from '../models/incident.js'

type Sample = InstanceType<typeof Check>

export function metrics(passed: number, samples: number) {
  return { passed, samples, passRate: samples ? passed / samples : null }
}

// Bound each lookup independently. A busy service cannot displace another service's observations.
export async function serviceRows(control: Control, owner: string, limit: 1 | 100, name?: RegExp) {
  const rows = await Service.aggregate<{ samples: Sample[] }>([
    { $match: { ownerId: new Types.ObjectId(owner), archivedAt: null, ...(name && { name }) } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $lookup: {
      from: Check.collection.name, localField: '_id', foreignField: 'serviceId',
      let: { since: '$configSince' },
      pipeline: [
        { $match: { expiresAt: { $gt: new Date(control.now()) }, $expr: { $gte: ['$checkedAt', '$$since'] } } },
        { $sort: { checkedAt: -1, _id: -1 } },
        { $limit: limit },
      ],
      as: 'samples',
    } },
  ])
  return rows.map(({ samples, ...raw }) => ({
    service: { ...control.view(Service.hydrate(raw)), latest: samples[0] ? checkView(samples[0]) : null },
    samples,
  }))
}

const priority = { down: 0, degraded: 1, stale: 2, unknown: 3, healthy: 4, paused: 5 } as const

export async function dashboard(control: Control, owner: string) {
  const rows = await serviceRows(control, owner, 100)
  const names = new Map(rows.map(({ service }) => [service.id, service.name]))
  const filter = { serviceId: { $in: [...names.keys()] } }
  const [active, recent] = await Promise.all([
    Incident.find({ ...filter, active: true }).select('-timeline').sort({ openedAt: -1 }),
    Incident.find(filter).select('-timeline').sort({ openedAt: -1, _id: -1 }).limit(5),
  ])
  const describe = (item: InstanceType<typeof Incident>) => ({
    ...summary(item), serviceName: names.get(String(item.serviceId)),
  })
  const services = rows.map(({ service, samples }) => {
    const passed = samples.filter(sample => sample.passed).length
    return {
      ...service, metrics: metrics(passed, samples.length),
      outcomes: samples.map(sample => sample.passed),
    }
  }).sort((a, b) => priority[a.state] - priority[b.state])
  const passed = services.reduce((sum, row) => sum + row.metrics.passed, 0)
  const samples = services.reduce((sum, row) => sum + row.metrics.samples, 0)
  return {
    totals: { services: services.length, down: services.filter(s => s.state === 'down').length,
      openIncidents: active.length },
    metrics: metrics(passed, samples), services, activeIncidents: active.map(describe), recentIncidents: recent.map(describe),
  }
}
