import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { client, request, type Incident, type Page, type Service } from '../api'
import { Badge, FieldError, Pager, Retry, timestamp } from '../components/Feedback'

const severities = ['low', 'medium', 'high', 'critical']
const statuses = ['investigating', 'identified', 'monitoring', 'resolved']

function Report({ serviceId, close }: { serviceId: string, close: () => void }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const services = useQuery({
    queryKey: ['services', 'report', q],
    queryFn: () => request<Page<Service>>('/services?limit=100&q=' + encodeURIComponent(q)),
  })
  const create = useMutation({
    mutationFn: (body: object) => request<{ data: Incident }>('/incidents', body),
    onSuccess: ({ data }) => {
      void client.invalidateQueries({ queryKey: ['incidents'] })
      navigate('/incidents/' + data.id)
    },
  })
  return <section className="panel form-panel">
    <h2>Report incident</h2>
    <form onSubmit={event => {
      event.preventDefault()
      create.mutate(Object.fromEntries(new FormData(event.currentTarget)))
    }}>
      {(!!q || (services.data?.meta.total ?? 0) > 100) && <label>Find service
        <input type="search" value={q} onChange={e => setQ(e.target.value)} maxLength={80} /></label>}
      {services.isError ? <Retry query={services} /> : services.isPending ? <p>Loading services…</p> :
        <label>Service<select name="serviceId" required defaultValue={serviceId}>
          <option value="">Choose a service</option>
          {services.data.data.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>}
      <label>Title<input name="title" required maxLength={120} placeholder="What happened?" />
        <FieldError error={create.error} field="title" /></label>
      <label>Severity<select name="severity" defaultValue="medium">
        {severities.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Private description<textarea name="description" rows={3} required maxLength={1000} />
        <FieldError error={create.error} field="description" /></label>
      {create.error && <p role="alert">{create.error.message}</p>}
      <div className="actions justify-end">
        <button className="secondary" type="button" disabled={create.isPending} onClick={close}>Cancel</button>
        <button disabled={create.isPending || !services.data?.data.length}>Create incident</button>
      </div>
    </form>
  </section>
}

export function Incidents() {
  const [params] = useSearchParams()
  const serviceId = params.get('serviceId') ?? ''
  const [adding, setAdding] = useState(false)
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState({ status: '', severity: '', q: '' })
  const query = new URLSearchParams({ page: String(page) })
  for (const [key, value] of Object.entries({ ...filters, serviceId })) if (value) query.set(key, value)
  const list = useQuery({
    queryKey: ['incidents', query.toString()], refetchInterval: 10000, placeholderData: keepPreviousData,
    queryFn: () => request<Page<Incident>>('/incidents?' + query),
  })
  function filter(key: keyof typeof filters, value: string) {
    setPage(1)
    setFilters({ ...filters, [key]: value })
  }
  return <>
    <div className="row">
      <h1>Incidents</h1>
      {!adding && <button onClick={() => setAdding(true)}><Plus size={16} />Report incident</button>}
    </div>
    {serviceId && <p className="mt-2 text-sm">Filtered to one service · <Link to="/incidents">Show all services</Link></p>}
    {adding && <Report serviceId={serviceId} close={() => setAdding(false)} />}
    <div className="filters">
      <input type="search" placeholder="Search titles" aria-label="Search titles" maxLength={120}
        value={filters.q} onChange={event => filter('q', event.target.value)} />
      <select aria-label="Filter status" value={filters.status} onChange={event => filter('status', event.target.value)}>
        <option value="">All statuses</option>
        {statuses.map(value => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Filter severity" value={filters.severity} onChange={event => filter('severity', event.target.value)}>
        <option value="">All severities</option>
        {severities.map(value => <option key={value}>{value}</option>)}
      </select>
    </div>
    {list.isPending ? <p role="status">Loading incidents…</p> : list.isError ? <Retry query={list} /> :
      !list.data.data.length ? <p className="panel">No incidents match this view.</p> : <>
        <div className="panel list">
          {list.data.data.map(item => <Link className="incident-row" key={item.id} to={'/incidents/' + item.id}>
            <div><strong>{item.title}</strong><p className="text-sm">{item.serviceName} · {item.source}</p></div>
            <span className="capitalize">{item.severity}</span>
            <Badge state={item.status} />
            <time dateTime={item.openedAt}>{timestamp(item.openedAt)}</time>
          </Link>)}
        </div>
        <Pager meta={list.data.meta} onPage={setPage} />
      </>}
  </>
}
