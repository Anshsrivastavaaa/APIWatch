import { useMutation, useQuery } from '@tanstack/react-query'
import { ExternalLink, Globe, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import { client, request, sessionKey, type IncidentDetail, type PublicRow, type Service, type User } from '../api'
import { StatusRow } from '../pages/PublicStatus'
import { Retry } from './Feedback'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from './ui/dialog'

export function Sharing({ service }: { service: Service }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const path = '/services/' + service.id
  const user = client.getQueryData<User>(sessionKey)
  const preview = useQuery({
    queryKey: ['public-preview', service.id], enabled: open, gcTime: 0,
    queryFn: () => request<{ data: PublicRow }>(path + '/public-preview'),
  })
  const change = useMutation({
    mutationFn: (published: boolean) => request<{ data: Service }>(path, published ?
      { published, publicLabel: label.trim(), confirmed: true } : { published }, 'PATCH'),
    onSuccess: () => setOpen(false),
  })
  return <section className="panel sharing">
    <div className="row">
      <div>
        <h2 className="actions">{service.published ? <Globe size={17} /> : <LockKeyhole size={16} />}Status page</h2>
        <p className="subtitle">{service.published ? 'Published as ' + service.publicLabel : 'Private · Only you can see this service'}</p>
      </div>
      <div className="actions">
        {service.published && user && <>
          <a href={'/status/' + user.statusSlug} target="_blank" rel="noreferrer" className="actions text-sm">
            View status page <ExternalLink size={15} /></a>
          <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate(false)}>Unpublish</Button>
        </>}
        <Dialog open={open} onOpenChange={next => {
          if (change.isPending) return
          change.reset()
          setLabel(service.publicLabel ?? '')
          setOpen(next)
        }}>
          <DialogTrigger asChild><Button variant="outline" disabled={change.isPending}>
            {service.published ? 'Edit public label' : 'Publish service'}
          </Button></DialogTrigger>
          <DialogContent>
            <DialogTitle>Preview public status</DialogTitle>
            <DialogDescription>Anyone with the local link can read this label, status, check time and approved updates while Pulse is running.</DialogDescription>
            <label>Public label<input required maxLength={80} value={label}
              placeholder="Name visitors will see" onChange={event => setLabel(event.target.value)} /></label>
            {preview.isError ? <Retry query={preview} /> : preview.isPending ? <p>Loading preview…</p> : <>
              {!!preview.data.data.updates.length && <p className="warning">Previously public updates will appear below this service.</p>}
              <div className="preview">
                <StatusRow row={{ ...preview.data.data, publicLabel: label.trim() || 'Public label' }} />
              </div>
            </>}
            {change.error && <p role="alert">{change.error.message}</p>}
            <DialogFooter>
              <DialogClose asChild><Button variant="outline" disabled={change.isPending}>Cancel</Button></DialogClose>
              <Button disabled={!label.trim() || !preview.isSuccess || preview.isFetching || change.isPending}
                onClick={() => change.mutate(true)}>Confirm publication</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
    {!open && change.error && <p role="alert">{change.error.message}</p>}
  </section>
}

export function PublicUpdate({ item }: { item: IncidentDetail }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const send = useMutation({
    mutationFn: () => request<{ data: IncidentDetail }>('/incidents/' + item.id + '/updates',
      { text: text.trim(), visibility: 'public', confirmed: true }),
    onSuccess: () => {
      setOpen(false)
      setText('')
    },
  })
  return <div className="update-control">
    <Dialog open={open} onOpenChange={next => {
      if (!send.isPending) { send.reset(); setText(''); setOpen(next) }
    }}>
      <DialogTrigger asChild><Button variant="outline" disabled={!item.publicLabel}>
        <Globe size={15} />Public update</Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>Public update</DialogTitle>
        <DialogDescription>Anyone with the status link will see this message under {item.publicLabel}. Leave private details out.</DialogDescription>
        <label>Update text<textarea required rows={4} maxLength={1000} value={text} onChange={event => setText(event.target.value)} /></label>
        <div className="preview"><strong>{item.publicLabel}</strong><p className="whitespace-pre-wrap">{text.trim()}</p></div>
        {send.error && <p role="alert">{send.error.message}</p>}
        <DialogFooter>
          <DialogClose asChild><Button variant="outline" disabled={send.isPending}>Cancel</Button></DialogClose>
          <Button disabled={!text.trim() || !item.publicLabel || send.isPending} onClick={() => send.mutate()}>Confirm public update</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {!item.publicLabel && <p className="subtitle">Publish the service first to share updates.</p>}
  </div>
}
