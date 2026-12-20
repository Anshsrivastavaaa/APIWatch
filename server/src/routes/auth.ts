import { Router, type Request } from 'express'
import argon2 from 'argon2'
import { z } from 'zod'
import { authenticated, limit, Problem } from '../middleware/access.js'
import { User } from '../models/index.js'

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(8).max(128),
})

function profile(user: InstanceType<typeof User>) {
  return { id: String(user._id), email: user.email, statusSlug: user.statusSlug }
}

async function startSession(req: Request, userId: string) {
  await new Promise<void>((resolve, reject) =>
    req.session.regenerate(error => error ? reject(error) : resolve()))
  req.session.userId = userId
  await new Promise<void>((resolve, reject) =>
    req.session.save(error => error ? reject(error) : resolve()))
}

export function authRoutes() {
  const router = Router()
  const throttle = limit(15)
  router.post('/register', throttle, async (req, res) => {
    const { email, password } = credentials.parse(req.body)
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id })
    const user = await User.create({ email, passwordHash })
    await startSession(req, String(user._id))
    res.status(201).json({ data: profile(user) })
  })
  router.post('/login', throttle, async (req, res) => {
    const { email, password } = credentials.parse(req.body)
    const user = await User.findOne({ email }).select('+passwordHash')
    if (!user || !await argon2.verify(user.passwordHash, password)) {
      throw new Problem(401, 'AUTH', 'Invalid email or password.')
    }
    await startSession(req, String(user._id))
    res.json({ data: profile(user) })
  })
  router.get('/me', authenticated, async (_req, res) => {
    const user = await User.findById(res.locals.owner)
    if (!user) throw new Problem(401, 'AUTH', 'Sign in again.')
    res.json({ data: profile(user) })
  })
  router.post('/logout', authenticated, async (req, res) => {
    z.strictObject({}).parse(req.body)
    await new Promise<void>((resolve, reject) =>
      req.session.destroy(error => error ? reject(error) : resolve()))
    res.clearCookie('pulse.sid').sendStatus(204)
  })
  return router
}
