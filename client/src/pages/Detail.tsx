import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, Braces, FlaskConical, Globe, Pause, Play, Server } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { request, type Check, type History, type Incident, type Page, type Service } from '../api'
import { ServiceEditor } from '../components/ServiceTable'
import { Sharing } from '../components/Sharing'
import { describe, Observation } from '../components/Observation'
import { Badge, Pager, Retry, timestamp } from '../components/Feedback'

const LatencyChart = lazy(() => import('../components/LatencyChart'))

export function Detail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const path = '/services/' + id
  const [page, setPage] = useState(1)
  const service = useQuery({ queryKey: ['service', id], refetchInterval: 5000, queryFn: () => request<{ data: Service }>(path) })
  const history = useQuery({ queryKey: ['checks', id, 'window'],
    refetchInterval: 5000, queryFn: () => request<History>(path + '/checks?limit=100') })
  const incidents = useQuery({
    queryKey: ['incidents', 'service', id], refetchInterval: 5000,
    queryFn: () => request<Page<Incident>>('/incidents?serviceId=' + id + '&limit=100'),
  })
  const change = useMutation({
    mutationFn: (action: { mode: string } | { enabled: boolean } | 'archive') =>
      action === 'archive' ? request(path, {}, 'DELETE') :
        request(path + ('mode' in action ? '/demo' : ''), action, 'PATCH'),
    onSuccess: (_, action) => {
      if (action === 'archive') navigate('/services', { replace: true })
    },
  })
  const run = useMutation({
    mutationFn: () => request<{ data: { check: Check, service: Service } }>(path + '/checks', {}),
    onSuccess: () => setPage(1),
  })
  if (service.isPending) return <p role="status">Loading service…</p>
  if (service.isError) return <Retry query={service} />
  const s = service.data.data
  const samples = history.data?.data ?? []
  const latest = samples[0]
  const current = Math.min(page, Math.max(1, Math.ceil(samples.length / 10)))
  const busy = run.isPending || change.isPending
  const metrics = history.data?.meta.metrics
  const open = incidents.data?.data.filter(item => item.active) ?? []
  return <>
    <Link className="back" to="/services"><ArrowLeft size={16} /> Services</Link>
    <div className="row">
      <div className="flex items-center gap-3 flex-wrap"><h1>{s.name}</h1><Badge state={s.state} /></div>
      <div className="actions">
        <ServiceEditor service={s} />
        <button className="secondary" disabled={busy} onClick={() => change.mutate({ enabled: !s.enabled })}>
          {s.enabled ? <Pause size={15} /> : <Play size={15} />}{s.enabled ? 'Pause' : 'Resume'}</button>
        <button disabled={busy || !s.enabled} onClick={() => run.mutate()}>
          <Play size={16} fill="currentColor" />{run.isPending ? 'Running…' : 'Run now'}</button>
      </div>
    </div>
    {change.error && change.variables !== 'archive' && <p role="alert">{change.error.message}</p>}
    {run.error && <p role="alert">{run.error.message}</p>}
    <div className="latest-grid">
      <section className="panel latest">
        <div className="row"><h2>Latest check</h2>{latest && <span className="capitalize text-sm">{latest.trigger}</span>}</div>
        {history.isPending ? <span>Loading checks…</span> : latest ? <>
          <Observation service={s} check={latest} />
          <div className="actions"><code>{latest.latencyMs} ms</code>
            <time dateTime={latest.checkedAt}>{timestamp(latest.checkedAt)}</time></div>
        </> : <span>{history.isError ? 'History unavailable' : 'No checks yet'}</span>}
      </section>
      <Suspense fallback={<div className="panel">Loading chart…</div>}>
        <LatencyChart checks={samples} />
      </Suspense>
    </div>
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
    <Sharing service={s} />
    <div className="row section-heading">
      <h2>Check history</h2>
      {metrics && metrics.passRate !== null && <span className="text-sm">Pass rate <code>
        {(100 * metrics.passRate).toFixed(1)}% ({metrics.passed}/{metrics.samples})</code></span>}
    </div>
    <section className="panel list" aria-live="polite">
      {history.isPending ? <p role="status">Loading checks…</p> : history.isError ? <Retry query={history} /> :
        !history.data.data.length ? <p>No checks yet. Select Run now to make the first request.</p> :
          samples.slice((current - 1) * 10, current * 10).map(check => <article key={check.id}>
            <div className="row">
              <Badge state={check.passed ? 'passed' : 'failed'} />
              <code>{check.httpStatus ? 'HTTP ' + check.httpStatus : 'No response'}</code>
              <code>{check.latencyMs} ms</code>
              <span className="text-sm text-slate-400 capitalize">{check.trigger}</span>
              <time dateTime={check.checkedAt}>{timestamp(check.checkedAt)}</time>
            </div>
            <p className="mt-2 text-sm" role={check.passed ? undefined : 'alert'}>{check.reason === 'TIMEOUT' ? 'Timeout · ' : ''}{describe(check, s)}</p>
            <div className="check-id">Check ID <code>{check.id}</code></div>
          </article>)}
    </section>
    {history.data && <Pager meta={{ ...history.data.meta, page: current, limit: 10 }} onPage={setPage} />}
    <button className="secondary archive" disabled={busy} onClick={() => {
      if (window.confirm('Archive ' + s.name + '? Monitoring will stop and saved history will be retained.')) {
        change.mutate('archive')
      }
    }}>Archive service</button>
    {change.error && change.variables === 'archive' && <p role="alert">{change.error.message}</p>}
  </>
}
