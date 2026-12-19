import { randomUUID } from 'node:crypto'
import mongoose, { type ClientSession } from 'mongoose'
import { rule, targets } from '../config/targets.js'
import type { Config } from '../config/env.js'
import { Problem } from '../middleware/access.js'
import { Check, checkView, Service, serviceView } from '../models/index.js'
import { probe } from './probe.js'

const running = new Set<string>()
const retentionMs = 7 * 24 * 60 * 60 * 1000

export async function ownedService(id: string, ownerId: string, session?: ClientSession) {
  const service = await Service.findOne({ _id: id, ownerId, archivedAt: null }).session(session ?? null)
  if (!service) throw new Problem(404, 'NOT_FOUND', 'Service not found.')
  return service
}

type Trigger = { kind: 'manual', ownerId: string }

export function createRunner(config: Config) {
  return async function runCheck(serviceId: string, trigger: Trigger) {
    const service = await ownedService(serviceId, trigger.ownerId)
    const target = targets(config).find(item => item.id === service.targetId)
    if (!target) throw new Problem(409, 'TARGET_DISABLED', 'This target is unavailable.')
    const id = String(service._id)
    if (running.has(id)) throw new Problem(409, 'BUSY', 'A check is already running.')
    running.add(id)
    try {
      const runId = randomUUID()
      const expected = service.rule ? rule.parse(service.toObject().rule) : null
      const observation = await probe(target.url, service.expectedStatus, expected, config.CHECK_TIMEOUT_MS)
      const checkedAt = new Date()
      // A transaction retry must reuse the same observation and never repeat the HTTP request.
      return await mongoose.connection.transaction(async session => {
        const current = await ownedService(id, trigger.ownerId, session)
        current.failureStreak = observation.passed ? 0 : current.failureStreak + 1
        current.health = observation.passed ? 'healthy' : current.failureStreak >= 3 ? 'down' : 'degraded'
        current.lastLatencyMs = observation.latencyMs
        current.lastCheckedAt = checkedAt
        await current.save({ session })
        const check = await new Check({
          serviceId: current._id, runId, trigger: trigger.kind, ...observation, checkedAt,
          expiresAt: new Date(checkedAt.getTime() + retentionMs),
        }).save({ session })
        return { service: serviceView(current), check: checkView(check) }
      })
    } finally {
      running.delete(id)
    }
  }
}
