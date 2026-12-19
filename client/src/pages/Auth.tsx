import { useMutation } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { client, request, sessionKey, type User } from '../api'
import { FieldError } from '../components/Feedback'

export function Auth({ register = false }: { register?: boolean }) {
  const submit = useMutation({
    mutationFn: (body: object) => request<{ data: User }>(register ? '/auth/register' : '/auth/login', body),
    onSuccess: ({ data }) => client.setQueryData(sessionKey, data),
  })
  return <section className="panel">
    <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
    <p>{register ? 'Start monitoring your services with Pulse.' : 'Sign in to monitor your services.'}</p>
    <form onSubmit={event => {
      event.preventDefault()
      submit.mutate(Object.fromEntries(new FormData(event.currentTarget)))
    }}>
      <label>Email<input type="email" name="email" placeholder="you@example.com" required autoComplete="email" />
        <FieldError field="email" error={submit.error} /></label>
      <label>Password<input type="password" name="password" required minLength={8} maxLength={128}
        placeholder={register ? 'At least 8 characters' : 'Enter your password'}
        autoComplete={register ? 'new-password' : 'current-password'} />
        <FieldError field="password" error={submit.error} /></label>
      {submit.error && <p role="alert">{submit.error.message}</p>}
      <button disabled={submit.isPending}>{submit.isPending ? 'Please wait…' : register ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></button>
    </form>
    <p className="text-center">{register ? 'Already have an account? ' : 'New to Pulse? '}
      <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create account'}</Link></p>
  </section>
}
