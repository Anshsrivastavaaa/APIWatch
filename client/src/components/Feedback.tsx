import { CheckCircle2, CircleDashed, CircleAlert } from 'lucide-react'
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
  const Icon = ['unknown', 'paused'].includes(state) ? CircleDashed
    : ['passed', 'healthy', 'resolved'].includes(state) ? CheckCircle2 : CircleAlert
  return <span className={'badge ' + state}><Icon size={15} />{state}</span>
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
