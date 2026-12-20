import { useQuery } from '@tanstack/react-query'
import { Activity, Radio } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { request, RequestError, type PublicRow } from '../api'
import { Badge, Retry, timestamp } from '../components/Feedback'

export function StatusRow({ row }: { row: PublicRow }) {
  return <section className="status-row">
    <div className="row">
      <h2>{row.publicLabel}</h2><Badge state={row.status} />
    </div>
    <p className="subtitle">{row.lastCheckedAt ? <>Last checked <time dateTime={row.lastCheckedAt}>
      {timestamp(row.lastCheckedAt)}</time></> : 'No checks yet'}</p>
    {!!row.updates.length && <ol className="public-updates">
      {row.updates.map((update, index) => <li key={index}>
        <time dateTime={update.at}>{timestamp(update.at)}</time>
        <p className="whitespace-pre-wrap">{update.text}</p>
      </li>)}
    </ol>}
  </section>
}

export function PublicStatus() {
  const { slug } = useParams()
  const page = useQuery({
    queryKey: ['public', slug], refetchInterval: 10000, gcTime: 0,
    queryFn: () => request<{ data: { services: PublicRow[] } }>('/public/status/' + encodeURIComponent(slug ?? '')),
  })
  return <main className="public-page">
    <div className="row"><span className="brand"><Activity aria-hidden="true" />Pulse</span>
      <span className="actions text-sm"><Radio size={16} />Read-only status</span></div>
    <h1>Service status</h1>
    {page.isPending ? <p role="status">Checking status…</p> : page.isError ?
      page.error instanceof RequestError && page.error.status === 404
        ? <p className="panel">Status page unavailable.</p> : <Retry query={page} /> :
      <div className="panel list">{page.data.data.services.map((row, index) =>
        <StatusRow key={index} row={row} />)}</div>}
  </main>
}
