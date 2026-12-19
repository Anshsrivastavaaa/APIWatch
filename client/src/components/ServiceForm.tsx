import { useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { client, request, type Service, type Target } from '../api'
import { FieldError, Retry } from './Feedback'

export function ServiceForm({ close, service }: { close: () => void, service?: Service }) {
  const navigate = useNavigate()
  const [name, setName] = useState(service?.name ?? '')
  const [validate, setValidate] = useState(service ? !!service.rule : true)
  const [preset, setPreset] = useState(0)
  const targets = useQuery({ queryKey: ['targets'], queryFn: () => request<{ data: Target[] }>('/targets') })
  const create = useMutation({
    mutationFn: (data: FormData) => request<{ data: Service }>(service ? '/services/' + service.id : '/services', {
      name, targetId: data.get('targetId'), expectedStatus: Number(data.get('status')),
      rule: validate ? { field: data.get('field'), type: data.get('type') } : null,
    }, service ? 'PATCH' : 'POST'),
    onSuccess: ({ data }) => {
      void client.invalidateQueries({ queryKey: ['services'] })
      if (service) {
        client.setQueryData(['service', data.id], { data })
        void client.invalidateQueries({ queryKey: ['checks', data.id] })
        close()
      } else navigate('/services/' + data.id)
    },
  })
  if (targets.isPending) return <p role="status">Loading targets…</p>
  if (targets.isError) return <Retry query={targets} />
  if (!targets.data.data.length) return <div className="panel row">
    <p>No targets are configured. Enable demo mode to use Courses API.</p>
    <button className="secondary" onClick={close}>Cancel</button>
  </div>
  return <section className="panel form-panel">
    <div className="row">
      <h2>{service ? 'Edit service' : 'Add service'}</h2>
      {!service && targets.data.data.some(t => t.id === 'demo-courses') &&
      <button type="button" className="secondary" disabled={create.isPending} onClick={() => {
        setName('Courses API')
        setValidate(true)
        setPreset(value => value + 1)
        create.reset()
      }}><FlaskConical size={16} />Use demo</button>}
    </div>
    <form key={preset} onSubmit={event => {
      event.preventDefault()
      create.mutate(new FormData(event.currentTarget))
    }}>
      <label>Service name<input required maxLength={80} placeholder="Courses API" value={name}
        onChange={event => setName(event.target.value)} />
        <FieldError field="name" error={create.error} /></label>
      <div className="pair">
        <label>Target<select name="targetId" defaultValue={service?.targetId}>
          {targets.data.data.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select><FieldError field="targetId" error={create.error} /></label>
        <label>Expected HTTP status<input type="number" name="status" required min={200} max={299} defaultValue={service?.expectedStatus ?? 200} />
          <FieldError field="expectedStatus" error={create.error} /></label>
      </div>
      <label className="toggle"><input type="checkbox" checked={validate}
        onChange={event => setValidate(event.target.checked)} />Check a JSON field</label>
      {validate && <div className="pair">
        <label>Field name<input name="field" required maxLength={80} defaultValue={service?.rule?.field ?? 'courses'} />
          <FieldError field="rule.field" error={create.error} /></label>
        <label>Expected type<select name="type" defaultValue={service?.rule?.type}>
          {['array','object','string','number','boolean'].map(type => <option key={type}>{type}</option>)}
        </select><FieldError field="rule.type" error={create.error} /></label>
      </div>}
      {create.error && <p role="alert">{create.error.message}</p>}
      <div className="flex gap-3 justify-end">
        <button type="button" disabled={create.isPending} className="secondary" onClick={close}>Cancel</button>
        <button disabled={create.isPending}>{create.isPending ? 'Saving…' : service ? 'Save changes' : 'Create service'}</button>
      </div>
    </form>
  </section>
}
