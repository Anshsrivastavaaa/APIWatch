import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { rule, targets } from '../config/targets.js'
import { Problem } from '../middleware/access.js'
import { observeIncident } from '../incidents/lifecycle.js'
import { Incident, summary } from '../models/incident.js'
import { Check, checkView, Service } from '../models/index.js'
import { type Control, notFound } from './control.js'
import { probe } from './probe.js'

const retentionMs = 7 * 24 * 60 * 60 * 1000
type Trigger = { kind: 'manual' | 'scheduled', ownerId: string }

export function createRunner(control: Control) {
  const { config, now } = control
  return async function runCheck(serviceId: string, trigger: Trigger) {
    const scheduled = trigger.kind === 'scheduled'
    const id = serviceId.toLowerCase()
    const filter = { _id: id, ownerId: trigger.ownerId, archivedAt: null }
    try {
      return await control.exclusive(id, trigger.ownerId, async () => {
        const service = await Service.findOne(filter)
        if (!service) {
          if (scheduled) return
          throw notFound()
        }
        if (!service.enabled) {
          if (scheduled) return
          throw new Problem(409, 'PAUSED', 'Resume monitoring before running a check.')
        }
        if (scheduled && (service.nextCheckAt.getTime() > now() || (control.retryAfter.get(id) ?? 0) > now())) return
        const target = targets(config).find(item => item.id === service.targetId)
        if (!target) throw new Problem(409, 'TARGET_DISABLED', 'This target is unavailable.')
        const url = target.id === 'demo-courses' ? target.url + '/' + id : target.url
        const runId = randomUUID()
        const expected = service.rule ? rule.parse(service.toObject().rule) : null
        const observation = await probe(url, service.expectedStatus, expected, config.CHECK_TIMEOUT_MS)
        const checkedAt = new Date(Math.max(now(), service.configSince.getTime()))

        // Driver retries only repeat the writes. A run always has one HTTP observation.
        const result = await mongoose.connection.transaction(async session => {
          const current = await Service.findOne(filter).session(session)
          if (!current || !current.enabled) throw notFound()
          const active = await Incident.findOne({ serviceId: id, active: true, source: 'automatic' }).session(session)
          const check = await new Check({
            serviceId: current._id, runId, trigger: trigger.kind, ...observation, checkedAt,
            expiresAt: new Date(checkedAt.getTime() + retentionMs),
          }).save({ session })
          current.failureStreak = observation.passed ? 0 : current.failureStreak + 1
          current.health = observation.passed ? 'healthy' : current.failureStreak >= 3 ? 'down' : 'degraded'
          current.lastLatencyMs = observation.latencyMs
          current.lastCheckedAt = checkedAt
          current.nextCheckAt = new Date(checkedAt.getTime() + config.CHECK_INTERVAL_MS)
          await current.save({ session })
          const incident = await observeIncident(current, check, active, session)
          const latest = checkView(check)
          return { service: { ...control.view(current), latest }, check: latest, incident: incident && summary(incident) }
        })
        control.retryAfter.delete(id)
        return result
      })
    } catch (error) {
      if (error instanceof Problem) {
        if (scheduled && error.code === 'CHECK_IN_PROGRESS') return
      } else control.backoff(id)
      throw error
    }
  }
}
