import { randomUUID } from 'node:crypto'
import { targets } from '../config/targets.js'
import { Service } from '../models/index.js'
import type { Control } from './control.js'
import { createRunner } from './runCheck.js'

export function createScheduler(control: Control) {
  const runCheck = createRunner(control)
  const active = new Map<string, Promise<void>>()
  let timer: NodeJS.Timeout | undefined
  let scanning: Promise<void> | undefined
  let stopped = false
  let scanAfter = 0

  async function scan() {
    const now = control.now()
    if (stopped || now < scanAfter || active.size >= 4) return
    for (const [id, until] of control.retryAfter) {
      if (until <= now) control.retryAfter.delete(id)
    }
    try {
      const due = await Service.find({
        enabled: true, archivedAt: null, nextCheckAt: { $lte: new Date(now) },
        targetId: { $in: targets(control.config).map(target => target.id) },
        _id: { $nin: [...active.keys(), ...control.retryAfter.keys()] },
      }).select('ownerId').sort({ nextCheckAt: 1, _id: 1 }).limit(4 - active.size).lean()
      if (stopped) return
      for (const row of due) {
        const id = String(row._id)
        const task = runCheck(id, { kind: 'scheduled', ownerId: String(row.ownerId) })
          .then(() => undefined)
          .catch(() => {
            if (!control.retryAfter.has(id)) control.backoff(id)
          })
          .finally(() => { active.delete(id) })
        active.set(id, task)
      }
    } catch {
      scanAfter = control.now() + 10000
      console.error('Pulse scheduler scan failed. Retry delayed. Request', randomUUID())
    }
  }

  function tick() {
    scanning ??= scan().finally(() => { scanning = undefined })
    return scanning
  }
  async function idle() {
    await scanning
    await Promise.all(active.values())
  }
  return {
    tick, idle,
    start() {
      if (timer) return
      stopped = false
      timer = setInterval(tick, 1000)
      void tick()
    },
    async stop() {
      stopped = true
      clearInterval(timer)
      timer = undefined
      await idle()
    },
  }
}
