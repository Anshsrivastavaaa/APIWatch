import { Schema, model } from 'mongoose'
import { randomUUID } from 'node:crypto'

export const User = model('User', new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  statusSlug: { type: String, default: () => randomUUID(), unique: true },
}, { timestamps: true }))

const service = new Schema({
  ownerId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true },
  targetId: { type: String, required: true },
  expectedStatus: { type: Number, default: 200 },
  rule: { type: new Schema({
    field: { type: String, required: true },
    type: { type: String, required: true },
  }, { _id: false }), default: null },
  enabled: { type: Boolean, default: true },
  health: { type: String, enum: ['unknown', 'healthy', 'degraded', 'down'], default: 'unknown' },
  failureStreak: { type: Number, default: 0 },
  lastCheckedAt: { type: Date, default: null },
  nextCheckAt: { type: Date, default: Date.now },
  configSince: { type: Date, default: Date.now },
  lastLatencyMs: { type: Number, default: null },
  published: { type: Boolean, default: false },
  publicLabel: { type: String, default: null },
  archivedAt: { type: Date, default: null },
}, { timestamps: true })
service.index({ ownerId: 1, archivedAt: 1 })
service.index({ enabled: 1, archivedAt: 1, nextCheckAt: 1 })
export const Service = model('Service', service)

const check = new Schema({
  serviceId: { type: Schema.Types.ObjectId, required: true },
  runId: { type: String, unique: true, required: true },
  trigger: { type: String, enum: ['manual', 'scheduled'], required: true },
  checkedAt: { type: Date, required: true },
  httpStatus: { type: Number, default: null },
  latencyMs: { type: Number, required: true },
  passed: { type: Boolean, required: true },
  reason: { type: String, default: null },
  observedType: { type: String, default: null },
  expiresAt: { type: Date, required: true, expires: 0 },
})
check.index({ serviceId: 1, checkedAt: -1 })
export const Check = model('Check', check)

export function serviceView(s: InstanceType<typeof Service>) {
  return { id: String(s._id), name: s.name, targetId: s.targetId,
    expectedStatus: s.expectedStatus, rule: s.toObject().rule ?? null,
    enabled: s.enabled, health: s.health, failureStreak: s.failureStreak,
    lastCheckedAt: s.lastCheckedAt, lastLatencyMs: s.lastLatencyMs,
    nextCheckAt: s.nextCheckAt, configSince: s.configSince,
    published: s.published, publicLabel: s.publicLabel }
}

export function checkView(c: InstanceType<typeof Check>) {
  return { id: String(c._id), serviceId: String(c.serviceId), runId: c.runId,
    trigger: c.trigger, checkedAt: c.checkedAt, httpStatus: c.httpStatus,
    latencyMs: c.latencyMs, passed: c.passed, reason: c.reason, observedType: c.observedType }
}
