import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { z } from 'zod'

const port = z.coerce.number().int().min(1).max(65535)
const mongoUri = z.string().regex(/^mongodb(?:\+srv)?:\/\/[^/]+\/[\w-]+(?:\?.*)?$/)

const schema = z.object({
  PORT: port.default(4000),
  APP_ORIGIN: z.string().refine(value => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return url.origin === value && ['http:', 'https:'].includes(url.protocol)
  }),
  MONGODB_URI: mongoUri,
  MONGODB_TEST_URI: mongoUri,
  SESSION_SECRET: z.string().trim().min(32),
  DEMO_MODE: z.enum(['true', 'false']).transform(value => value === 'true'),
  DEMO_PORT: port.default(4010),
  CHECK_INTERVAL_MS: z.coerce.number().int().min(10000).max(2147483647).default(60000),
  CHECK_TIMEOUT_MS: z.coerce.number().int().positive().max(3000).default(3000),
}).superRefine((value, ctx) => {
  if (!URL.canParse(value.APP_ORIGIN)) return
  const origin = new URL(value.APP_ORIGIN)
  const ports = [value.PORT, Number(origin.port || (origin.protocol === 'https:' ? 443 : 80))]
  if (value.DEMO_MODE) ports.push(value.DEMO_PORT)
  if (new Set(ports).size !== ports.length) {
    ctx.addIssue({ code: 'custom', path: ['PORT'], message: 'Each listener needs its own port.' })
  }
  if (value.CHECK_INTERVAL_MS < 60000 && !(value.DEMO_MODE && value.CHECK_INTERVAL_MS === 10000)) {
    ctx.addIssue({ code: 'custom', path: ['CHECK_INTERVAL_MS'], message: 'Invalid check interval.' })
  }
})

export type Config = z.infer<typeof schema>

export function loadConfig(): Config {
  if (existsSync('.env')) loadEnvFile('.env')
  return parseConfig(process.env)
}

export function parseConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env)
  if (!result.success) {
    const fields = result.error.issues.map(issue => issue.path.join('.'))
    throw new Error('Invalid Pulse configuration for ' + fields.join(', '))
  }
  return result.data
}

export function testUri(config: Config): string {
  const database = (uri: string) => uri.split('?')[0]!.split('/').pop()!.toLowerCase()
  const name = database(config.MONGODB_TEST_URI)
  if (!name.endsWith('_test') || name === database(config.MONGODB_URI)) {
    throw new Error('Use a separate MongoDB database ending in _test.')
  }
  return config.MONGODB_TEST_URI
}
