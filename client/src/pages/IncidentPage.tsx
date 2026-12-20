import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, LockKeyhole } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { request, type IncidentDetail, type Service, type History } from '../api'
import { Badge, duration, Retry, timestamp } from '../components/Feedback'

import { Observation } from '../components/Observation'
import { PublicUpdate } from '../components/Sharing'

type Action = { severity: string } | { status: string, reason: string } | { text: string, visibility: 'private' }

function MeasuredState({ serviceId }: { serviceId: string }) {
  const path = '/services/' + serviceId
  const service = useQuery({ queryKey: ['service', serviceId], refetchInterval: 10000,
    queryFn: () => request<{ data: Service }>(path) })
  const checks = useQuery({ queryKey: ['checks', serviceId, 'window'], refetchInterval: 10000,
    queryFn: () => request<History>(path + '/checks?limit=100') })
  if (service.isError) return <Retry query={service} />
  if (checks.isError) return <Retry query={checks} />
  if (service.isPending || checks.isPending) return <p role="status">Loading service…</p>
  const latest = checks.data.data[0]
  return <section className="panel measured">
    <div className="actions">Service health <Badge state={service.data.data.state} /></div>
    {latest ? <Observation service={service.data.data} check={latest} /> : <span>No checks yet</span>}
  </section>
}

function Actions({ item }: { item: IncidentDetail }) {
  const path = '/incidents/' + item.id
  const save = useMutation({
    mutationFn: (body: Action) => 'text' in body
      ? request<{ data: IncidentDetail }>(path + '/updates', body)
      : request<{ data: IncidentDetail }>(path, body, 'PATCH'),
  })
  return <aside className="panel incident-actions">
    <h2>Manage incident</h2>
    {save.error && <p role="alert">{save.error.message}</p>}
    {item.allowedStatuses.length ? <form key={item.status} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      save.mutate({ status: String(data.get('status')), reason: String(data.get('reason')) })
    }}>
      <label>Move to<select name="status">
        {item.allowedStatuses.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Reason<textarea name="reason" rows={2} maxLength={1000} required /></label>
      <button disabled={save.isPending}>
        {item.allowedStatuses.length === 1 && item.allowedStatuses[0] === 'resolved' ? 'Confirm resolution' : 'Update status'}
      </button>
    </form> : <p className="mt-4 text-sm">Resolution requires a fresh, passing check while monitoring is enabled.</p>}
    <form key={item.severity} onSubmit={event => {
      event.preventDefault()
      save.mutate({ severity: String(new FormData(event.currentTarget).get('severity')) })
    }}>
      <label>Severity<select name="severity" defaultValue={item.severity}>
        {['low', 'medium', 'high', 'critical'].map(level => <option key={level}>{level}</option>)}
      </select></label>
      <button className="secondary" disabled={save.isPending}>Change severity</button>
    </form>
    <form onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      save.mutate({ text: String(new FormData(form).get('text')), visibility: 'private' }, { onSuccess: () => form.reset() })
    }}>
      <label>Private note<textarea rows={3} name="text" maxLength={1000} required /></label>
      <button className="secondary" disabled={save.isPending}><LockKeyhole size={15} />Add note</button>
    </form>
    <PublicUpdate item={item} />
  </aside>
}

export function IncidentPage() {
  const { id } = useParams()
  const query = useQuery({ queryKey: ['incident', id], refetchInterval: 5000,
    queryFn: () => request<{ data: IncidentDetail }>('/incidents/' + id) })
  if (query.isPending) return <p role="status">Loading incident…</p>
  if (query.isError) return <Retry query={query} />
  const item = query.data.data
  return <>
    <Link className="back" to="/incidents"><ArrowLeft size={16} />Incidents</Link>
    <div className="row">
      <h1>{item.title}</h1><Badge state={item.status} />
    </div>
    <p className="mt-2">{item.serviceArchived ? item.serviceName + ' (archived)' :
      <Link to={'/services/' + item.serviceId}>{item.serviceName}</Link>}
      <span className="capitalize"> · {item.source} · {item.severity} severity</span> · {duration(item.openedAt, item.resolvedAt)} since detection{item.resolvedAt && ' until resolution'}</p>
    {!item.serviceArchived && <MeasuredState serviceId={item.serviceId} />}
    {item.source === 'automatic' && item.active && <p className="mt-3 text-sm">
      {item.recoveredAt ? 'Recovery detected. Confirm resolution after checking the service.' :
        'A passing check will move this incident to Monitoring.'}</p>}
    <div className={item.active ? 'incident-detail' : ''}>
      <section className="panel">
        <h2>Incident timeline</h2>
        <ol className="timeline">{item.timeline.map(entry =>
          <li key={entry.id}>
            <div className="row">
              <strong className="capitalize">{entry.kind} · {entry.actor} · {entry.visibility}</strong>
              <time dateTime={entry.at}>{timestamp(entry.at)}</time>
            </div>
            {entry.to && <p className="text-sm capitalize">{entry.from && entry.from + ' → '}{entry.to}</p>}
            <p className="mt-2 whitespace-pre-wrap text-slate-200">{entry.text}</p>
          </li>)}</ol>
      </section>
      {item.active && <Actions item={item} />}
    </div>
  </>
}
