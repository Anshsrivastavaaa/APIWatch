import type { RequestHandler, ErrorRequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { ZodError } from 'zod'

declare module 'express-session' {
  interface SessionData { userId: string }
}

export class Problem extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

export function sameOrigin(origin: string): RequestHandler {
  return (req, _res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) &&
        (req.get('origin') !== origin || !req.is('application/json') || req.get('X-Pulse') !== '1')) {
      throw new Problem(403, 'ORIGIN', 'Use the Pulse application.')
    }
    next()
  }
}

export const authenticated: RequestHandler = (req, res, next) => {
  if (!req.session.userId) throw new Problem(401, 'AUTH', 'Sign in to continue.')
  res.locals.owner = req.session.userId
  next()
}

export const limit = (count: number) => rateLimit({
  windowMs: 60000, limit: count,
  message: { error: { code: 'LIMIT', message: 'Try again in a minute.', fields: {} } },
})

export const errors: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err)
  let problem = new Problem(503, 'UNAVAILABLE', 'Storage unavailable. Try again.')
  const fields: Record<string, string> = {}
  if (err instanceof Problem) problem = err
  else if (err instanceof ZodError) {
    problem = new Problem(400, 'INVALID', 'Check the submitted fields.')
    for (const issue of err.issues) fields[issue.path.join('.')] = issue.message
  } else if (err.code === 11000 && err.keyPattern?.email) {
    problem = new Problem(409, 'CONFLICT', 'An account already exists for this email.')
    fields.email = 'Use a different email or sign in.'
  } else if (err.status >= 400 && err.status < 500) problem = new Problem(400, 'INVALID', 'Invalid request.')
  res.status(problem.status).json({ error: { code: problem.code, message: problem.message, fields } })
}
