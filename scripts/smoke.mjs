import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { MongoClient, ObjectId } from 'mongodb'
import { chromium } from 'playwright-core'
import { loadConfig, testUri } from '../server/src/config/env.ts'

const config = loadConfig()
const uri = testUri(config)
const client = new MongoClient(uri)
const origin = 'http://127.0.0.1:15173'
const email = randomUUID() + '@example.test'
const password = randomUUID()
let server
let browser

async function start() {
  server = fork('server/src/main.ts', ['--dev'], {
    silent: true, windowsHide: true,
    env: { ...process.env, MONGODB_URI: uri, APP_ORIGIN: origin, PORT: '14000',
      DEMO_PORT: '14010', DEMO_MODE: 'true', SESSION_SECRET: secret },
  })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Startup timeout')), 30000)
    server.once('exit', () => {
      clearTimeout(timer)
      reject(new Error('Startup failed. Check database and smoke ports.'))
    })
    server.stdout.on('data', line => {
      if (line.includes('Pulse ready at')) {
        clearTimeout(timer)
        resolve()
      }
    })
  })
  assert.equal((await fetch(origin + '/api/health')).status, 200)
}

async function stop() {
  if (!server?.connected) return
  const stopped = once(server, 'exit')
  server.send('shutdown')
  const timeout = setTimeout(() => server.kill(), 8000)
  const [code] = await stopped
  clearTimeout(timeout)
  assert.equal(code, 0)
}

const secret = randomUUID()
try {
  await client.connect()
  await start()
  browser = await chromium.launch({ channel: process.env.PULSE_BROWSER || 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  const button = name => page.getByRole('button', { name, exact: true })
  await page.goto(origin + '/login')
  await button('Sign in').waitFor()
  await page.screenshot({ path: 'test-results/login.png' })
  await page.getByRole('link', { name: 'Create account' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await button('Create account').click()
  await button('Add service').click()
  await button('Use demo').click()
  await button('Create service').click()
  await page.getByText('No checks yet.', { exact: false }).waitFor()
  const response = page.waitForResponse(r => r.url().endsWith('/checks') && r.request().method() === 'POST')
  await button('Run now').click()
  const result = await response
  assert.equal(result.status(), 201)
  const { data: { check, service } } = await result.json()
  assert.equal(service.name, 'Courses API')
  assert.equal(check.httpStatus, 200)
  assert.equal(check.passed, true)
  assert.equal(check.observedType, 'array')
  assert.equal(service.health, 'healthy')
  const history = page.getByRole('article')
  async function verify() {
    await history.getByText(check.id, { exact: true }).waitFor()
    assert.equal(await history.count(), 1)
    assert.equal(await history.locator('time').getAttribute('datetime'), check.checkedAt)
    assert.match(await history.innerText(), /HTTP 200/)
    assert.match(await history.innerText(), /courses is an array/)
    const rows = await client.db().collection('checks').find({ serviceId: new ObjectId(service.id) }).toArray()
    assert.equal(rows.length, 1)
    assert.equal(String(rows[0]._id), check.id)
    assert.equal(rows[0].checkedAt.toISOString(), check.checkedAt)
    assert.equal(rows[0].runId, check.runId)
    assert.equal(rows[0].httpStatus, 200)
  }
  await verify()
  console.log('Run now → HTTP 200, courses array, Healthy, one MongoDB check', check.id, check.checkedAt)
  await page.screenshot({ path: 'test-results/detail.png' })
  await page.reload()
  await verify()
  const url = page.url()
  await page.goto('about:blank')
  await stop()
  await start()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  await verify()
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true })
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
  console.log('Refresh and Node restart preserved the session, timestamp and single check ID.')
  const other = await browser.newPage()
  other.setDefaultTimeout(12000)
  await other.goto(origin + '/register')
  await other.getByLabel('Email').fill(randomUUID() + '@example.test')
  await other.getByLabel('Password').fill(randomUUID())
  await other.getByRole('button', { name: 'Create account' }).click()
  await other.getByText('Add your first service').waitFor()
  const path = origin + '/api/services/' + service.id
  assert.equal((await other.request.get(path)).status(), 404)
  assert.equal((await other.request.get(path + '/checks')).status(), 404)
  assert.equal((await other.request.post(path + '/checks', {
    headers: { Origin: origin, 'X-Pulse': '1' }, data: {},
  })).status(), 404)
  await other.getByRole('button', { name: 'Sign out' }).click()
  await other.getByRole('button', { name: 'Sign in' }).waitFor()
  assert.equal((await other.request.get(path)).status(), 401)
  await verify()
  console.log('Second browser context was denied detail, history and run. Logout returned it to 401.')
  await button('Sign out').click()
  await button('Sign in').waitFor()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await button('Sign in').click()
  await page.getByRole('link', { name: /Courses API/ }).click()
  await verify()
  await button('Sign out').click()
  await button('Sign in').waitFor()
  console.log('Signing in again opened the same service and observation.')
} finally {
  await browser?.close()
  await stop()
  await client.close()
}
