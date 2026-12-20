import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { request, type Page, type Service } from '../api'
import { Pager, Retry } from '../components/Feedback'
import { EmptyServices, ServiceEditor, ServiceTable } from '../components/ServiceTable'

export function Services() {
  const [q, setQuery] = useState('')
  const [health, setHealth] = useState('')
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ page: String(page), q })
  if (health) params.set('health', health)
  const services = useQuery({
    queryKey: ['services', q, health, page], refetchInterval: 10000, placeholderData: keepPreviousData,
    queryFn: () => request<Page<Service>>('/services?' + params),
  })
  const rows = services.data?.data ?? []
  const showList = !!q || !!health || !!rows.length
  return <>
    <div className="row page-heading"><h1>Services</h1>{showList && <ServiceEditor />}</div>
    {showList && <div className="filters service-filters">
      <input type="search" maxLength={80} aria-label="Search services" placeholder="Search services" value={q}
        onChange={event => { setPage(1); setQuery(event.target.value) }} />
      <select value={health} aria-label="Filter health" onChange={event => { setPage(1); setHealth(event.target.value) }}>
        <option value="">All health states</option>
        {['healthy', 'degraded', 'down', 'unknown', 'paused', 'stale'].map(state =>
          <option key={state} value={state}>{state[0]!.toUpperCase() + state.slice(1)}</option>)}
      </select>
    </div>}
    {services.isPending ? <p role="status">Loading services…</p> : services.isError ? <Retry query={services} /> :
      !showList ? <EmptyServices /> : !rows.length ? <p className="panel">No matching services.</p> :
        <ServiceTable services={rows} />}
    {services.data && <Pager meta={services.data.meta} onPage={setPage} />}
  </>
}
