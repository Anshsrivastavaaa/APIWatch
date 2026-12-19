import { z } from 'zod'
import type { Config } from './env.js'

export const rule = z.strictObject({
  field: z.string().trim().max(80).regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Use a top-level field name.'),
  type: z.enum(['array', 'object', 'string', 'number', 'boolean']),
})
export type Rule = z.infer<typeof rule>

export function targets(config: Config) {
  const choices = config.DEMO_MODE ? [{
    id: 'demo-courses',
    label: 'Courses API (demo)',
    url: 'http://127.0.0.1:' + config.DEMO_PORT + '/courses',
  }] : []
  if (config.TRUSTED_TARGET_URL) choices.push({
    id: 'trusted', label: 'Configured HTTPS endpoint', url: config.TRUSTED_TARGET_URL,
  })
  return choices
}
