import { model, Schema } from 'mongoose'

export const severities = ['low', 'medium', 'high', 'critical'] as const
export const statuses = ['investigating', 'identified', 'monitoring', 'resolved'] as const

const event = new Schema({
  id: { type: String, required: true },
  at: { type: Date, required: true },
  kind: { type: String, required: true },
  actor: { type: String, enum: ['owner', 'system'], required: true },
  text: { type: String, required: true },
  visibility: { type: String, enum: ['private', 'public'], default: 'private' },
  from: String, to: String, runId: String,
}, { _id: false })

const incident = new Schema({
  serviceId: { type: Schema.Types.ObjectId, required: true },
  source: { type: String, enum: ['manual', 'automatic'], required: true },
  title: { type: String, required: true, maxlength: 120 },
  severity: { type: String, enum: severities, required: true },
  status: { type: String, enum: statuses, default: 'investigating' },
  active: { type: Boolean, default: true },
  openedAt: { type: Date, required: true },
  recoveredAt: { type: Date, default: null },
  resolvedAt: { type: Date, default: null },
  timeline: [event],
}, { versionKey: 'version', optimisticConcurrency: true })

incident.index({ serviceId: 1, openedAt: -1 })
incident.index({ serviceId: 1 }, { unique: true, partialFilterExpression: { source: 'automatic', active: true } })
export const Incident = model('Incident', incident)
export type IncidentDoc = InstanceType<typeof Incident>

export async function verifyIncidentIndex() {
  const indexes = await Incident.collection.indexes()
  const ready = indexes.some(index => index.unique && index.key.serviceId === 1 &&
    Object.keys(index.key).length === 1 && index.partialFilterExpression?.source === 'automatic' &&
    index.partialFilterExpression?.active === true && Object.keys(index.partialFilterExpression).length === 2)
  if (!ready) throw new Error('Missing active automatic incident index.')
}

export function summary(item: IncidentDoc) {
  return {
    id: String(item._id), serviceId: String(item.serviceId), source: item.source, title: item.title,
    severity: item.severity, status: item.status, active: item.active, openedAt: item.openedAt,
    recoveredAt: item.recoveredAt, resolvedAt: item.resolvedAt, version: item.get('version') as number,
  }
}

export function incidentView(item: IncidentDoc) {
  const timeline = item.timeline.map(({ id, at, kind, actor, text, visibility, from, to, runId }) =>
    ({ id, at, kind, actor, text, visibility, from, to, runId }))
  return { ...summary(item), timeline }
}
