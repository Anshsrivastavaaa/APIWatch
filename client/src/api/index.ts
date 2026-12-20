import { QueryClient } from '@tanstack/react-query'

export type User = { id: string, email: string, statusSlug: string }
export type Target = { id: string, label: string }
export type Service = {
  id: string, name: string, targetId: string, expectedStatus: number,
  rule: { field: string, type: string } | null, health: string,
  failureStreak: number, lastCheckedAt: string | null, lastLatencyMs: number | null,
}
export type Check = {
  id: string, checkedAt: string, httpStatus: number | null, latencyMs: number,
  passed: boolean, reason: string | null, observedType: string | null, trigger: string,
}
export type Page<T> = { data: T[], meta: { page: number, limit: number, total: number } }

export class RequestError extends Error {
  constructor(message: string, readonly fields: Record<string, string> = {}) {
    super(message)
  }
}

export const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
export const sessionKey = ['session']

export async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pulse': '1' },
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
