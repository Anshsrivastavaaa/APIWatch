import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, Braces, FlaskConical, Globe, Pause, Pencil, Play, Server } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { client, displayHealth, request, type Check, type History, type Incident, type Page, type Service } from '../api'
import { ServiceForm } from '../components/ServiceForm'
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
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const path = '/services/' + id
  const [page, setPage] = useState(1)
  const service = useQuery({ queryKey: ['service', id], refetchInterval: 5000, queryFn: () => request<{ data: Service }>(path) })
  const history = useQuery({ queryKey: ['checks', id, page],
    refetchInterval: 5000, queryFn: () => request<History>(path + '/checks?page=' + page) })
  const incidents = useQuery({
    queryKey: ['incidents', 'service', id], refetchInterval: 5000,
    queryFn: () => request<Page<Incident>>('/incidents?serviceId=' + id + '&limit=100'),
  })
  const change = useMutation({
    mutationFn: (action: { mode: string } | { enabled: boolean } | 'archive') =>
      action === 'archive' ? request(path, {}, 'DELETE') :
        request(path + ('mode' in action ? '/demo' : ''), action, 'PATCH'),
    onSuccess: async (_, action) => {
      void client.invalidateQueries({ queryKey: ['services'] })
      if (action === 'archive') navigate('/services', { replace: true })
      else await client.invalidateQueries({ queryKey: ['service', id] })
    },
  })
  const run = useMutation({
    mutationFn: () => request<{ data: { check: Check, service: Service } }>(path + '/checks', {}),
    onSuccess: async ({ data }) => {
      setPage(1)
      client.setQueryData(['service', id], { data: data.service })
      await Promise.all([client.invalidateQueries({ queryKey: ['checks', id] }),
        client.invalidateQueries({ queryKey: ['incidents'] }), client.invalidateQueries({ queryKey: ['services'] })])
    },
  })
  if (service.isPending) return <p role="status">Loading service…</p>
  if (service.isError) return <Retry query={service} />
  const s = service.data.data
  const busy = run.isPending || change.isPending
  const metrics = history.data?.meta.metrics
  const open = incidents.data?.data.filter(item => item.active) ?? []
  return <>
    <Link className="back" to="/services"><ArrowLeft size={16} /> Services</Link>
    <div className="row">
      <div className="flex items-center gap-3 flex-wrap"><h1>{s.name}</h1><Badge state={displayHealth(s)} /></div>
      <div className="actions">
        <button className="secondary" disabled={busy} onClick={() => setEditing(!editing)}>
          <Pencil size={15} />Edit</button>
        <button className="secondary" disabled={busy} onClick={() => change.mutate({ enabled: !s.enabled })}>
          {s.enabled ? <Pause size={15} /> : <Play size={15} />}{s.enabled ? 'Pause' : 'Resume'}</button>
        <button disabled={busy || !s.enabled} onClick={() => run.mutate()}>
        <Play size={16} fill="currentColor" />{run.isPending ? 'Running…' : 'Run now'}</button>
      </div>
    </div>
    {editing && <ServiceForm service={s} close={() => { setEditing(false); setPage(1) }} />}
    {change.error && change.variables !== 'archive' && <p role="alert">{change.error.message}</p>}
    {run.error && <p role="alert">{run.error.message}</p>}
    <section className="panel settings">
      <div><span><Server size={15} />Target</span><code>{s.targetId}</code></div>
      <div><span><Globe size={15} />Expected status</span><code>HTTP {s.expectedStatus}</code></div>
      <div><span><Braces size={15} />JSON rule</span><code>{s.rule ? s.rule.field + ' → ' + s.rule.type : 'None'}</code></div>
    </section>
    {s.demoMode && <div className="row demo">
      <label><FlaskConical size={16} />Demo response
        <select value={s.demoMode} disabled={busy} onChange={event => change.mutate({ mode: event.target.value })}>
          <option value="healthy">Healthy</option>
          <option value="wrong_type">Wrong type</option>
          <option value="unavailable">Unavailable</option>
          <option value="slow">Slow</option>
        </select>
      </label>
      <span>{s.enabled ? 'Applies to the next request' : 'Monitoring paused'}</span>
    </div>}
    <div className="row section-heading">
      <h2>Incidents</h2>
      <Link to={'/incidents?serviceId=' + s.id}>View all or report incident</Link>
    </div>
    {incidents.isError ? <Retry query={incidents} /> : incidents.isPending ? <p>Loading incidents…</p> :
      open.length ? <div className="panel list">{open.map(item =>
        <Link className="row" to={'/incidents/' + item.id} key={item.id}>
          {item.title}<Badge state={item.status} />
        </Link>)}</div> : <p className="text-sm">No open incidents</p>}
    <div className="row section-heading">
      <h2>Check history</h2>
      {metrics && metrics.passRate !== null && <span className="text-sm">Pass rate <code>
        {(100 * metrics.passRate).toFixed(1)}% ({metrics.passed}/{metrics.samples})</code></span>}
    </div>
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
    <button className="secondary archive" disabled={busy} onClick={() => {
      if (window.confirm('Archive ' + s.name + '? Monitoring will stop and saved history will be retained.')) {
        change.mutate('archive')
      }
    }}>Archive service</button>
    {change.error && change.variables === 'archive' && <p role="alert">{change.error.message}</p>}
  </>
}
