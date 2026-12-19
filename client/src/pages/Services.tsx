import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronRight, Plus, Search, Server } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { displayHealth, request, type Page, type Service } from '../api'
import { Badge, Pager, Retry, timestamp } from '../components/Feedback'
import { ServiceForm } from '../components/ServiceForm'

export function Services() {
  const [adding, setAdding] = useState(false)
  const [q, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const services = useQuery({
    queryKey: ['services', q, page],
    refetchInterval: 10000,
    placeholderData: keepPreviousData,
    queryFn: () => request<Page<Service>>('/services?page=' + page + '&q=' + encodeURIComponent(q)),
  })
  const rows = services.data?.data ?? []
  const showList = !!q || !!rows.length
  return <>
    <div className="row">
      <h1>Services</h1>
      {showList && !adding && <button onClick={() => setAdding(true)}><Plus size={17} />Add service</button>}
    </div>
    {adding && <ServiceForm close={() => setAdding(false)} />}
    {showList && <label className="search">
      <Search size={16} />
      <input type="search" maxLength={80} aria-label="Search services" placeholder="Search services" value={q}
        onChange={event => { setPage(1); setQuery(event.target.value) }} />
    </label>}
    {services.isPending ? <p role="status">Loading services…</p> : services.isError ? <Retry query={services} /> :
      !rows.length && q ? <p className="panel">No matching services.</p> :
      !rows.length && !adding && <section className="panel empty">
      <Server size={34} />
      <h2>Add your first service</h2>
      <p>Check the HTTP status and JSON response of a configured target.</p>
      <button onClick={() => setAdding(true)}><Plus size={17} />Add service</button>
    </section>}
    {!!rows.length && <div className="panel list">
      {rows.map(service => <Link className="service" key={service.id} to={'/services/' + service.id}>
        <strong>{service.name}</strong>
        <Badge state={displayHealth(service)} />
        <code>{service.lastLatencyMs === null ? '—' : service.lastLatencyMs + ' ms'}</code>
        <code>{service.lastCheckedAt ? timestamp(service.lastCheckedAt) : 'Never checked'}</code>
        <ChevronRight size={18} />
      </Link>)}
    </div>}
    {services.data && <Pager meta={services.data.meta} onPage={setPage} />}
  </>
}
