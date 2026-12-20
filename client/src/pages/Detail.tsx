import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, Braces, Globe, Play, Server } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { client, request, type Check, type Page, type Service } from '../api'
import { Badge, Pager, Retry, timestamp } from '../components/Feedback'

function describe(check: Check, service: Service) {
  const rule = service.rule
  const type = rule && (['array', 'object'].includes(rule.type) ? 'an ' : 'a ') + rule.type
  if (check.passed) return rule ? rule.field + ' is ' + type : 'HTTP status matched'
  switch (check.reason) {
    case 'WRONG_TYPE': return 'Expected ' + rule?.field + ' to be ' + type + ', received ' + check.observedType
    case 'MISSING_FIELD': return 'Missing field “' + rule?.field + '”'
    case 'HTTP_STATUS': return 'Expected HTTP ' + service.expectedStatus
    case 'BODY_LIMIT': return 'Response exceeded 64 KiB'
    case 'TIMEOUT': return 'Target exceeded the response deadline'
    case 'REDIRECT': return 'Target returned a redirect'
    case 'INVALID_JSON': return 'Response contained invalid JSON'
    case 'CONTENT_TYPE': return 'Expected a JSON content type'
    default: return 'Could not reach the target'
  }
}

export function Detail() {
  const { id } = useParams()
  const path = '/services/' + id
  const [page, setPage] = useState(1)
  const service = useQuery({ queryKey: ['service', id], queryFn: () => request<{ data: Service }>(path) })
  const history = useQuery({ queryKey: ['checks', id, page],
    queryFn: () => request<Page<Check>>(path + '/checks?page=' + page) })
  const run = useMutation({
    mutationFn: () => request<{ data: { check: Check, service: Service } }>(path + '/checks', {}),
    onSuccess: async ({ data }) => {
      setPage(1)
      client.setQueryData(['service', id], { data: data.service })
      await Promise.all([client.invalidateQueries({ queryKey: ['checks', id] }),
        client.invalidateQueries({ queryKey: ['services'] })])
    },
  })
  if (service.isPending) return <p role="status">Loading service…</p>
  if (service.isError) return <Retry query={service} />
  const s = service.data.data
  return <>
    <Link className="back" to="/services"><ArrowLeft size={16} /> Services</Link>
    <div className="row">
      <div className="flex items-center gap-3 flex-wrap"><h1>{s.name}</h1><Badge state={s.health} /></div>
      <button disabled={run.isPending} onClick={() => run.mutate()}>
        <Play size={16} fill="currentColor" />{run.isPending ? 'Running…' : 'Run now'}</button>
    </div>
    {run.error && <p role="alert">{run.error.message}</p>}
    <section className="panel settings">
      <div><span><Server size={15} />Target</span><code>{s.targetId}</code></div>
      <div><span><Globe size={15} />Expected status</span><code>HTTP {s.expectedStatus}</code></div>
      <div><span><Braces size={15} />JSON rule</span><code>{s.rule ? s.rule.field + ' → ' + s.rule.type : 'None'}</code></div>
    </section>
    <h2>Check history</h2>
    <section className="panel list" aria-live="polite">
      {history.isPending ? <p role="status">Loading checks…</p> : history.isError ? <Retry query={history} /> :
        !history.data.data.length ? <p>No checks yet. Select Run now to make the first request.</p> :
          history.data.data.map(check => <article key={check.id}>
            <div className="row">
              <Badge state={check.passed ? 'passed' : 'failed'} />
              <code>{check.httpStatus ? 'HTTP ' + check.httpStatus : 'No response'}</code>
              <code>{check.latencyMs} ms</code>
              <span className="text-sm text-slate-400 capitalize">{check.trigger}</span>
              <time dateTime={check.checkedAt}>{timestamp(check.checkedAt)}</time>
            </div>
            <p className="mt-2 text-sm" role={check.passed ? undefined : 'alert'}>{describe(check, s)}</p>
            <div className="check-id">Check ID <code>{check.id}</code></div>
          </article>)}
    </section>
    {history.data && <Pager meta={history.data.meta} onPage={setPage} />}
  </>
}
