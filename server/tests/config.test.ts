import { expect, it } from 'vitest'
import { parseConfig, testUri } from '../src/config/env.js'

const env = {
  APP_ORIGIN: 'http://127.0.0.1:5173', DEMO_MODE: 'true', SESSION_SECRET: 'x'.repeat(48),
  MONGODB_URI: 'mongodb://localhost/pulse', MONGODB_TEST_URI: 'mongodb://localhost/pulse_test',
}

it('refuses an application database even if it has a test suffix or different connection options', () => {
  const config = parseConfig(env)
  expect(testUri(config)).toBe(env.MONGODB_TEST_URI)
  expect(testUri(config, 'monitoring')).toBe('mongodb://localhost/pulse_monitoring_test')
  expect(() => testUri({ ...config, MONGODB_URI: 'mongodb://localhost/pulse_browser_test' }, 'browser'))
    .toThrow(/separate/)
  expect(() => testUri({ ...config, MONGODB_TEST_URI: config.MONGODB_URI })).toThrow(/separate/)
  expect(() => testUri({ ...config, MONGODB_URI: 'mongodb://localhost/Pulse_test?replicaSet=rs0' })).toThrow(/separate/)
  expect(() => testUri({ ...config, MONGODB_TEST_URI: 'mongodb://localhost/other' })).toThrow(/_test/)
})

it('validates origins, ports, timeouts, secrets and demo-only intervals without printing values', () => {
  for (const invalid of [
    { APP_ORIGIN: 'not-an-origin' }, { APP_ORIGIN: 'https://localhost/login' },
    { SESSION_SECRET: 'short-secret' }, { PORT: '4010' }, { DEMO_PORT: '5173' },
    { PORT: '5173' }, { CHECK_TIMEOUT_MS: '3001' }, { CHECK_TIMEOUT_MS: '0' },
    { DEMO_MODE: 'false', CHECK_INTERVAL_MS: '10000' }, { DEMO_MODE: 'yes' },
    { CHECK_INTERVAL_MS: '70000' }, { TRUSTED_TARGET_URL: 'http://localhost:8080' },
    { TRUSTED_TARGET_URL: 'https://name:private@example.test' },
  ]) {
    expect(() => parseConfig({ ...env, ...invalid })).toThrow(/^Invalid Pulse configuration for [A-Z_, ]+$/)
  }
  expect(parseConfig({ ...env, CHECK_INTERVAL_MS: '10000' }).CHECK_INTERVAL_MS).toBe(10000)
})
