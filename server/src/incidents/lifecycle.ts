import { randomUUID } from 'node:crypto'
import type { ClientSession } from 'mongoose'
import { Problem } from '../middleware/access.js'
import { Incident, type IncidentDoc, type statuses } from '../models/incident.js'
import type { Check, Service } from '../models/index.js'
import type { Control } from '../monitoring/control.js'

type ServiceDoc = InstanceType<typeof Service>
type Status = typeof statuses[number]

export function event(item: IncidentDoc, at: Date, kind: string, text: string,
    details: { from?: string, to?: string, runId?: string, visibility?: 'private' | 'public' } = {}) {
  item.timeline.push({ id: randomUUID(), at, kind, text, visibility: 'private',
    actor: details.runId ? 'system' : 'owner', ...details })
}

export async function observeIncident(service: ServiceDoc, check: InstanceType<typeof Check>,
    current: IncidentDoc | null, session: ClientSession) {
  const { checkedAt, runId } = check
  if (!current) {
    if (service.failureStreak < 3) return null
    const opened = new Incident({
      serviceId: service._id, source: 'automatic', title: service.name + ' failed three checks',
      severity: 'high', openedAt: checkedAt,
    })
    event(opened, checkedAt, 'opened', 'Three consecutive checks failed. Latest reason was ' + check.reason + '.',
      { to: 'investigating', runId })
    return opened.save({ session })
  }
  if (check.passed && !current.recoveredAt) {
    event(current, checkedAt, 'recovery', 'A check passed. Confirm the recovery before resolving.',
      { from: current.status, to: 'monitoring', runId })
    current.recoveredAt = checkedAt
    current.status = 'monitoring'
  } else if (!check.passed && current.recoveredAt) {
    event(current, checkedAt, 'regression', 'A check failed again before resolution.',
      { from: current.status, to: 'investigating', runId })
    current.recoveredAt = null
    current.status = 'investigating'
  } else return current
  return current.save({ session })
}

const manualTransitions: Record<Status, Status[]> = {
  investigating: ['identified'], identified: ['monitoring', 'investigating'],
  monitoring: ['resolved', 'investigating'], resolved: [],
}

export function transitions(item: IncidentDoc, service: ServiceDoc, control: Control): Status[] {
  if (!item.active) return []
  if (item.source === 'manual') return manualTransitions[item.status]
  if (item.status === 'investigating') return ['identified']
  if (item.status === 'monitoring' && item.recoveredAt && service.enabled && service.health === 'healthy' &&
      service.lastCheckedAt && service.lastCheckedAt >= item.recoveredAt && !control.stale(service.lastCheckedAt)) {
    return ['resolved']
  }
  return []
}

export function transition(item: IncidentDoc, service: ServiceDoc, control: Control, status: Status, reason: string) {
  if (!transitions(item, service, control).includes(status)) {
    throw new Problem(409, 'INVALID_TRANSITION', 'This incident cannot make that transition right now.')
  }
  const at = new Date(control.now())
  event(item, at, status === 'resolved' ? 'resolved' : 'status', reason, { from: item.status, to: status })
  item.status = status
  if (status === 'resolved') {
    item.active = false
    item.resolvedAt = at
  }
}
