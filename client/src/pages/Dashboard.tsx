import { useQuery } from '@tanstack/react-query'
import { Activity, ArrowUpRight, CircleAlert, CircleCheck, Server, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { request, type DashboardData } from '../api'
import { Badge, duration, Retry, timestamp } from '../components/Feedback'
import { EmptyServices, ServiceEditor, ServiceTable } from '../components/ServiceTable'

export function Dashboard() {
  const query = useQuery({ queryKey: ['dashboard'], queryFn: () => request<{ data: DashboardData }>('/dashboard'),
    refetchInterval: 10000 })
  if (query.isPending) return <p role="status">Loading dashboard…</p>
  if (query.isError) return <Retry query={query} />
  const { totals, metrics, services, recentIncidents, activeIncidents } = query.data.data
  const paused = services.filter(row => !row.enabled).length
  const degraded = services.filter(row => row.state === 'degraded').length
  const rate = metrics.passRate === null ? '—' : (metrics.passRate * 100).toFixed(1) + '%'
  const cards = [
    { label: 'Services', Icon: Server, value: totals.services, note: (totals.services - paused) + ' enabled · ' + paused + ' paused' },
    { label: 'Down', Icon: TriangleAlert, value: totals.down, note: degraded + ' degraded', alert: totals.down > 0 },
    { label: 'Open incidents', Icon: CircleAlert, value: totals.openIncidents,
      note: activeIncidents.filter(item => item.status === 'monitoring').length + ' in monitoring' },
    { label: 'Pass rate', Icon: Activity, value: rate, note: metrics.samples
      ? metrics.passed + '/' + metrics.samples + ' checks passed' : 'No checks yet' },
  ]
  return <>
    <div className="row page-heading"><div><h1>Dashboard</h1>
      <p className="subtitle">Updated {new Date(query.dataUpdatedAt).toLocaleTimeString()}</p></div>
      {services.length > 0 && <ServiceEditor />}</div>
    <div className="stats">
      {cards.map(({ label, Icon, value, note, alert }) => <div className="stat" key={label}>
        <div className="row"><span>{label}</span><Icon size={17} /></div>
        <strong className={alert ? 'reason' : ''}>{value}</strong><small>{note}</small>
      </div>)}
    </div>
    {!services.length ? <EmptyServices /> : <>
      <div className="row section-heading"><h2>Service health</h2>
        <Link to="/services">All services <ArrowUpRight size={15} /></Link></div>
      <ServiceTable services={services.slice(0, 8)} dashboard />
      <div className="row section-heading"><h2>Recent incidents</h2>
        <Link to="/incidents">All incidents <ArrowUpRight size={15} /></Link></div>
      <div className="panel list">
        {recentIncidents.length ? recentIncidents.map(item => <Link className="incident-row" key={item.id}
          to={'/incidents/' + item.id}>
          <div><strong>{item.title}</strong><p className="text-sm">{item.serviceName} · {item.severity} severity</p></div>
          <span>{duration(item.openedAt, item.resolvedAt)}</span>
          <Badge state={item.status} />
          <time dateTime={item.openedAt}>{timestamp(item.openedAt)}</time>
        </Link>) : <div className="actions"><CircleCheck size={17} />No incidents recorded</div>}
      </div>
    </>}
  </>
}
