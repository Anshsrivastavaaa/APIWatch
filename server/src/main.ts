import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import mongoose from 'mongoose'
import type { ViteDevServer } from 'vite'
import { createApp } from './app.js'
import { connectDatabase } from './config/database.js'
import { loadConfig } from './config/env.js'
import { fixture } from './demo/fixture.js'
import { createControl } from './monitoring/control.js'
import { createScheduler } from './monitoring/scheduler.js'

const listeners: Server[] = []
let vite: ViteDevServer | undefined
let scheduler: ReturnType<typeof createScheduler> | undefined
async function listen(server: Server, port: number) {
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  listeners.push(server)
}

async function shutdown() {
  await scheduler?.stop()
  await vite?.close()
  await Promise.all(listeners.map(server => new Promise<void>(resolve => server.close(() => resolve()))))
  await mongoose.disconnect()
}

let stage = 'configuration (.env)'
try {
  const dev = process.argv.includes('--dev')
  const config = loadConfig({ dev })
  stage = 'MongoDB replica set and indexes (run npm run db:check)'
  await connectDatabase(config.MONGODB_URI)
  const control = createControl(config)
  const app = await createApp(config, control)
  if (config.DEMO_MODE) {
    stage = 'demo fixture on port ' + config.DEMO_PORT
    await listen(fixture(control.modes, config.CHECK_TIMEOUT_MS), config.DEMO_PORT)
  }
  stage = 'API on port ' + config.PORT
  await listen(createServer(app), config.PORT)
  if (!(process.env.NODE_ENV === 'test' && process.argv.includes('--manual-only'))) {
    scheduler = createScheduler(control)
    scheduler.start()
  }
  if (dev) {
    const origin = new URL(config.APP_ORIGIN)
    stage = 'Vite on ' + origin.origin
    const { createServer } = await import('vite')
    vite = await createServer({
      root: 'client',
      server: {
        host: '127.0.0.1', port: Number(origin.port || 80), strictPort: true, cors: false,
        proxy: { '/api': 'http://127.0.0.1:' + config.PORT },
      },
    })
    await vite.listen()
    console.log('Pulse ready at ' + origin.origin)
  } else {
    console.log('Pulse API ready on port ' + config.PORT)
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  process.once('message', message => { if (message === 'shutdown') void shutdown() })
} catch (error) {
  const hint = error instanceof Error && error.message.startsWith('Invalid Pulse configuration for ')
    ? error.message : 'Check ' + stage + '.'
  console.error('Pulse failed to start. ' + hint)
  process.exitCode = 1
  await shutdown()
}
