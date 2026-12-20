import { MutationCache, QueryClient } from '@tanstack/react-query'

export type User = { id: string, email: string, statusSlug: string }
export type Target = { id: string, label: string }
export type Service = {
  id: string, name: string, targetId: string, expectedStatus: number,
  rule: { field: string, type: string } | null, health: string,
  failureStreak: number, lastCheckedAt: string | null, lastLatencyMs: number | null,
  enabled: boolean, stale: boolean, demoMode: string | null, nextCheckAt: string, configSince: string,
  state: string, published: boolean, publicLabel: string | null, latest?: Check | null,
}
export type Check = {
  id: string, checkedAt: string, httpStatus: number | null, latencyMs: number,
  passed: boolean, reason: string | null, observedType: string | null, trigger: string,
}
export type Page<T> = { data: T[], meta: { page: number, limit: number, total: number } }
export type Metrics = { passed: number, samples: number, passRate: number | null }
export type History = Page<Check> & { meta: { metrics: Metrics } }
export type DashboardData = {
  totals: { services: number, down: number, openIncidents: number },
  metrics: Metrics, services: (Service & { outcomes: boolean[], metrics: Metrics })[],
  activeIncidents: Incident[], recentIncidents: Incident[],
}
export type Incident = {
  id: string, serviceId: string, serviceName: string, title: string, source: 'manual' | 'automatic',
  severity: string, status: string, active: boolean, openedAt: string,
  recoveredAt: string | null, resolvedAt: string | null,
}
export type IncidentDetail = Incident & {
  publicLabel: string | null,
  serviceArchived: boolean,
  allowedStatuses: string[],
  timeline: { id: string, at: string, kind: string, text: string, actor: string, from?: string, to?: string, visibility: string }[],
}
export type PublicRow = {
  publicLabel: string | null, status: string, lastCheckedAt: string | null, updates: { at: string, text: string }[],
}

export function displayHealth(service: Service) {
  if (!service.enabled) return 'paused'
  if (service.health === 'unknown') return 'unknown'
  return service.stale ? 'stale' : service.health
}

export class RequestError extends Error {
  constructor(message: string, readonly fields: Record<string, string> = {}, readonly status = 0) {
    super(message)
  }
}

export const client: QueryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
  mutationCache: new MutationCache({
    onSettled: (_data, error) => {
      if (!error || (error instanceof RequestError && error.status === 409)) {
        // Refetch mounted views once, and mark inactive pages stale for the next navigation.
        return client.invalidateQueries({ predicate: query =>
          !['session', 'targets', 'public'].includes(String(query.queryKey[0])) })
      }
    },
  }),
})
export const sessionKey = ['session']

export async function request<T>(path: string, body?: object, method: 'POST' | 'PATCH' | 'DELETE' = 'POST'): Promise<T> {
  const response = await fetch('/api' + path, body ? {
    method, headers: { 'Content-Type': 'application/json', 'X-Pulse': '1' },
    body: JSON.stringify(body),
  } : path.startsWith('/public/') ? { credentials: 'omit', cache: 'no-store' } : {})
  if (response.status === 204) return undefined as T
  if (response.status === 401 && path !== '/auth/login') signOut()
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) {
    throw new RequestError(payload?.error?.message ?? 'Pulse is unavailable. Try again.', payload?.error?.fields, response.status)
  }
  return payload
}

export function replaceSession(user: User | null) {
  // Keep the session observer mounted while removing the previous account's private data.
  client.removeQueries({ predicate: query => query.queryKey[0] !== 'session' })
  client.getMutationCache().clear()
  client.setQueryData(sessionKey, user)
}

export function signOut() {
  replaceSession(null)
}

export async function session() {
  const response = await fetch('/api/auth/me')
  if (response.status === 401) return null
  if (!response.ok) throw new RequestError('Could not load your session.')
  return (await response.json()).data as User
}
