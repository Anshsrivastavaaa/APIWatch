import { QueryClient } from '@tanstack/react-query'

export type User = { id: string, email: string, statusSlug: string }
export type Target = { id: string, label: string }
export type Service = {
  id: string, name: string, targetId: string, expectedStatus: number,
  rule: { field: string, type: string } | null, health: string,
  failureStreak: number, lastCheckedAt: string | null, lastLatencyMs: number | null,
  enabled: boolean, stale: boolean, demoMode: string | null, nextCheckAt: string, configSince: string,
}
export type Check = {
  id: string, checkedAt: string, httpStatus: number | null, latencyMs: number,
  passed: boolean, reason: string | null, observedType: string | null, trigger: string,
}
export type Page<T> = { data: T[], meta: { page: number, limit: number, total: number } }
export type History = Page<Check> & {
  meta: { metrics: { passed: number, samples: number, passRate: number | null } }
}
export type Incident = {
  id: string, serviceId: string, serviceName: string, title: string, source: 'manual' | 'automatic',
  severity: string, status: string, active: boolean, openedAt: string,
  recoveredAt: string | null, resolvedAt: string | null,
}
export type IncidentDetail = Incident & {
  serviceArchived: boolean,
  allowedStatuses: string[],
  timeline: { id: string, at: string, kind: string, text: string, actor: string, from?: string, to?: string }[],
}

export function displayHealth(service: Service) {
  if (!service.enabled) return 'paused'
  if (service.health === 'unknown') return 'unknown'
  return service.stale ? 'stale' : service.health
}

export class RequestError extends Error {
  constructor(message: string, readonly fields: Record<string, string> = {}) {
    super(message)
  }
}

export const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
export const sessionKey = ['session']

export async function request<T>(path: string, body?: object, method: 'POST' | 'PATCH' | 'DELETE' = 'POST'): Promise<T> {
  const response = await fetch('/api' + path, body ? {
    method, headers: { 'Content-Type': 'application/json', 'X-Pulse': '1' },
    body: JSON.stringify(body),
  } : {})
  if (response.status === 204) return undefined as T
  if (response.status === 401 && !path.startsWith('/auth/')) signOut()
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) {
    throw new RequestError(payload?.error?.message ?? 'Pulse is unavailable. Try again.', payload?.error?.fields)
  }
  return payload
}

export function signOut() {
  client.clear()
  client.setQueryData(sessionKey, null)
}

export async function session() {
  const response = await fetch('/api/auth/me')
  if (response.status === 401) return null
  if (!response.ok) throw new RequestError('Could not load your session.')
  return (await response.json()).data as User
}
