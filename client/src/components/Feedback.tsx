import { CheckCircle2, CircleDashed, CircleAlert, CirclePause, Clock, Activity } from 'lucide-react'
import { RequestError } from '../api'

export function FieldError({ error, field }: { error: Error | null, field: string }) {
  const text = error instanceof RequestError && error.fields[field]
  return text ? <span role="alert">{text}</span> : null
}

export function Retry({ query }: { query: { error: Error | null, refetch: () => void } }) {
  return <div role="alert" className="flex gap-4 items-center">
    {query.error?.message}<button className="secondary" onClick={() => query.refetch()}>Retry</button>
  </div>
}

export function Badge({ state }: { state: string }) {
  const Icon = state === 'unknown' ? CircleDashed : state === 'paused' ? CirclePause : state === 'stale' ? Clock :
    state === 'monitoring' ? Activity : ['passed', 'healthy', 'resolved', 'operational'].includes(state) ? CheckCircle2 : CircleAlert
  return <span className={'badge ' + state}><Icon size={15} />{state}</span>
}

export function duration(openedAt: string, resolvedAt: string | null) {
  const seconds = Math.max(0, Math.floor(((resolvedAt ? Date.parse(resolvedAt) : Date.now()) - Date.parse(openedAt)) / 1000))
  if (seconds < 60) return seconds + 's'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return minutes + 'm'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
  return Math.floor(minutes / 1440) + 'd ' + Math.floor(minutes % 1440 / 60) + 'h'
}

export function timestamp(date: string) {
  return new Date(date).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

type PagerProps = { meta: { page: number, total: number, limit: number }, onPage: (page: number) => void }

export function Pager({ meta: { page, total, limit }, onPage }: PagerProps) {
  if (total <= limit) return null
  return <div className="row mt-5 text-sm">
    <button className="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
    <span>Page {page} of {Math.ceil(total / limit)}</span>
    <button className="secondary" disabled={page * limit >= total} onClick={() => onPage(page + 1)}>Next</button>
  </div>
}
