import { useMutation } from '@tanstack/react-query'
import { ChevronRight, Pause, Play, Plus, Server, SquareActivity } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { request, type Service } from '../api'
import { Badge, timestamp } from './Feedback'
import { ServiceForm } from './ServiceForm'
import { describe } from './Observation'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './ui/dialog'
import { Button } from './ui/button'

export function ServiceEditor({ service }: { service?: Service }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button variant={service ? 'outline' : 'default'}>{service ? 'Edit' : <><Plus size={17} />Add service</>}</Button>
    </DialogTrigger>
    <DialogContent>
      <DialogTitle>{service ? 'Edit service' : 'Add service'}</DialogTitle>
      <DialogDescription>{service ? 'A different target or check rule starts a new measurement window.' :
        'Choose a configured target and the response you expect.'}</DialogDescription>
      <ServiceForm service={service} close={() => setOpen(false)} />
    </DialogContent>
  </Dialog>
}

export function EmptyServices() {
  return <section className="panel empty">
    <SquareActivity size={38} />
    <h2>Add your first service</h2>
    <p>Monitor a configured target or try the Courses API demo.</p>
    <ServiceEditor />
  </section>
}

function RowActions({ service }: { service: Service }) {
  const path = '/services/' + service.id
  const action = useMutation({
    mutationFn: (kind: 'run' | 'toggle') => kind === 'run' ? request(path + '/checks', {}) :
      request(path, { enabled: !service.enabled }, 'PATCH'),
  })
  return <div className="row-actions">
    <Button size="sm" variant="outline" onClick={() => action.mutate('toggle')} disabled={action.isPending}>
      {service.enabled ? <Pause size={14} /> : <Play size={14} />}{service.enabled ? 'Pause' : 'Resume'}</Button>
    <Button size="sm" variant="outline" onClick={() => action.mutate('run')} disabled={!service.enabled || action.isPending}>
      <Play size={14} />{action.isPending && action.variables === 'run' ? 'Running…' : 'Run now'}</Button>
    {action.error && <p role="alert">{action.error.message}</p>}
  </div>
}

function Outcomes({ outcomes }: { outcomes: boolean[] }) {
  const recent = outcomes.slice(0, 24).reverse()
  const label = recent.filter(Boolean).length + ' passed out of the last ' + recent.length + ' checks'
  return recent.length ? <div className="outcomes" role="img" aria-label={label} title={label}>
    {recent.map((passed, index) => <i key={index} className={passed ? 'good' : 'bad'} />)}
  </div> : <span className="text-sm">No checks yet</span>
}

export function ServiceTable({ services, dashboard = false }: {
  services: (Service & { outcomes?: boolean[] })[], dashboard?: boolean,
}) {
  return <div className={'panel list service-table ' + (dashboard ? 'overview' : '')}>
    <div className="service-row table-labels" aria-hidden="true">
      <span>Service / Last result</span><span>Health</span><span>Latency</span>
      <span>Last checked</span><span>{dashboard ? 'Recent checks' : 'Actions'}</span>
    </div>
    {services.map(s => <div className="service-row" key={s.id}>
      <Link to={'/services/' + s.id} className="service-name">
        <Server size={17} />
        <span><strong>{s.name}</strong>
          {s.latest ? <small className={s.latest.passed ? '' : 'reason'}>
            {s.latest.httpStatus ? 'HTTP ' + s.latest.httpStatus : 'No response'}
            {!s.latest.passed && ' · ' + describe(s.latest, s)}</small> : <small>No checks yet</small>}</span>
      </Link>
      <Badge state={s.state} />
      <code>{s.latest?.reason === 'TIMEOUT' ? 'Timeout' : s.latest ? s.latest.latencyMs + ' ms' : '—'}</code>
      {s.lastCheckedAt ? <time dateTime={s.lastCheckedAt}>{timestamp(s.lastCheckedAt)}</time> : <span>Never</span>}
      {dashboard ? <Outcomes outcomes={s.outcomes ?? []} /> : <RowActions service={s} />}
      <Link className="arrow-link" aria-label={'Open service ' + s.name} to={'/services/' + s.id}>
        <ChevronRight size={17} /></Link>
    </div>)}
  </div>
}
