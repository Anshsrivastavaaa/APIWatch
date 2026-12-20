import express from 'express'
import session from 'express-session'
import MongoStore from 'connect-mongo'
import mongoose from 'mongoose'
import { databaseReady } from './config/database.js'
import type { Config } from './config/env.js'
import { authenticated, errors, Problem, sameOrigin } from './middleware/access.js'
import { authRoutes } from './routes/auth.js'
import { serviceRoutes } from './routes/services.js'
import { createControl } from './monitoring/control.js'
import { verifyIncidentIndex } from './models/incident.js'
import { incidentRoutes } from './routes/incidents.js'
import { publicRoutes } from './public/status.js'

export async function createApp(config: Config, control = createControl(config)) {
  await verifyIncidentIndex()
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.get('/api/health', async (_req, res) => {
    if (!await databaseReady()) throw new Problem(503, 'UNAVAILABLE', 'Database unavailable.')
    res.json({ data: { ready: true } })
  })

  app.use('/api/public', publicRoutes(control))
  const store = MongoStore.create({ client: mongoose.connection.getClient(), dbName: mongoose.connection.name })
  await store.collectionP
  app.use('/api', sameOrigin(config.APP_ORIGIN), express.json({ limit: '8kb' }), session({
    name: 'pulse.sid', secret: config.SESSION_SECRET, store,
    resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: config.APP_ORIGIN.startsWith('https:'),
      maxAge: 24 * 60 * 60 * 1000 },
  }))
  app.use('/api/auth', authRoutes())
  app.use('/api', authenticated, serviceRoutes(control))
  app.use('/api/incidents', incidentRoutes(control))
  app.use(() => { throw new Problem(404, 'NOT_FOUND', 'Route not found.') })
  app.use(errors)
  return app
}
