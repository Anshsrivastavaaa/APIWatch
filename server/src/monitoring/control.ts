import { randomUUID } from 'node:crypto'
import type { Config } from '../config/env.js'
import type { Modes } from '../demo/fixture.js'
import { Problem } from '../middleware/access.js'
import { Service, serviceView } from '../models/index.js'

export function notFound() {
  return new Problem(404, 'NOT_FOUND', 'Service not found.')
}

export async function ownedService(id: string, ownerId: string) {
  const service = await Service.findOne({ _id: id, ownerId, archivedAt: null })
  if (!service) throw notFound()
  return service
}

export function createControl(config: Config, now = Date.now) {
  const modes: Modes = new Map()
  const busy = new Set<string>()
  const retryAfter = new Map<string, number>()
  const stale = (date: Date | null | undefined) =>
    !!date && now() - date.getTime() > 2 * config.CHECK_INTERVAL_MS + config.CHECK_TIMEOUT_MS

  function view(service: InstanceType<typeof Service>) {
    const data = serviceView(service)
    const isStale = stale(data.lastCheckedAt)
    const state = !data.enabled ? 'paused' as const : data.health !== 'unknown' && isStale ? 'stale' as const : data.health
    return { ...data, state, stale: isStale,
      demoMode: config.DEMO_MODE && data.targetId === 'demo-courses' ? modes.get(data.id) ?? 'healthy' : null }
  }

  // The owner is part of the key so a foreign ID cannot reveal another owner's in-flight work.
  async function exclusive<T>(id: string, ownerId: string, work: () => Promise<T>) {
    const key = ownerId + '/' + id.toLowerCase()
    if (busy.has(key)) throw new Problem(409, 'CHECK_IN_PROGRESS', 'Service is busy. Try again shortly.')
    busy.add(key)
    try {
      return await work()
    } finally {
      busy.delete(key)
    }
  }

  function backoff(id: string) {
    retryAfter.set(id, now() + 10000)
    console.error('Pulse could not persist a check. Retry delayed. Request', randomUUID())
  }
  return { config, now, modes, stale, view, exclusive, retryAfter, backoff }
}

export type Control = ReturnType<typeof createControl>
