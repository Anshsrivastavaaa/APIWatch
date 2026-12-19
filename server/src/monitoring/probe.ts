import type { Rule } from '../config/targets.js'

const bodyLimit = 64 * 1024

export function validateResponse(body: string, rule: Rule) {
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    return { reason: 'INVALID_JSON', observedType: null }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) ||
      !Object.hasOwn(value, rule.field)) {
    return { reason: 'MISSING_FIELD', observedType: null }
  }
  const field = (value as Record<string, unknown>)[rule.field]
  const observedType = field === null ? 'null' : Array.isArray(field) ? 'array' : typeof field
  return { reason: observedType === rule.type ? null : 'WRONG_TYPE', observedType }
}

export async function probe(url: string, expectedStatus: number, rule: Rule | null, timeoutMs: number) {
  const start = performance.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let httpStatus: number | null = null
  function result(reason: string | null, observedType: string | null = null) {
    return { httpStatus, passed: reason === null, reason, observedType,
      latencyMs: Math.round(performance.now() - start) }
  }
  try {
    const response = await fetch(url, {
      method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal,
    })
    httpStatus = response.status
    if (httpStatus >= 300 && httpStatus < 400) return result('REDIRECT')
    if (httpStatus !== expectedStatus) return result('HTTP_STATUS')
    const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? ''
    if (rule && !/^application\/(?:[\w.+-]+\+)?json$/i.test(mediaType)) return result('CONTENT_TYPE')

    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    while (reader) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > bodyLimit) return result('BODY_LIMIT')
      if (rule) chunks.push(value)
    }
    if (!rule) return result(null)
    const { reason, observedType } = validateResponse(Buffer.concat(chunks).toString('utf8'), rule)
    return result(reason, observedType)
  } catch {
    return result(controller.signal.aborted ? 'TIMEOUT' : 'NETWORK')
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
