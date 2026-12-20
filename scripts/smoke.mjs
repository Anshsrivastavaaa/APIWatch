import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { MongoClient, ObjectId } from 'mongodb'
import { chromium } from 'playwright-core'
import { setTimeout as sleep } from 'node:timers/promises'
import { checkIncidentScreens } from './monitor-smoke.mjs'
import { dashboardSmoke } from './dashboard-smoke.mjs'
import { loadConfig, testUri } from '../server/src/config/env.ts'

const config = loadConfig()
const uri = testUri(config, 'browser')
const client = new MongoClient(uri)
const origin = 'http://127.0.0.1:15173'
const email = randomUUID() + '@example.test'
const password = randomUUID()
let server
let browser

async function start(scheduled = false) {
  server = fork('server/src/main.ts', scheduled ? ['--dev'] : ['--dev', '--manual-only'], {
    silent: true, windowsHide: true,
    env: { ...process.env, MONGODB_URI: uri, APP_ORIGIN: origin, PORT: '14000',
      NODE_ENV: 'test', CHECK_INTERVAL_MS: '10000', DEMO_PORT: '14010', DEMO_MODE: 'true', SESSION_SECRET: secret },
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
  if (process.argv.includes('--dashboard')) {
    for (const width of [1440, 390]) await dashboardSmoke(browser, origin, width)
  } else await monitoringSmoke()
} finally {
  await browser?.close()
  await stop()
  await client.close()
}

async function monitoringSmoke() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  const button = name => page.getByRole('button', { name, exact: true })
  await page.goto(origin + '/login')
  await button('Sign in').waitFor()
  await page.screenshot({ path: 'test-results/login.png' })
  await page.getByRole('link', { name: 'Create account' }).click()
  await button('Create account').waitFor()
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
  await page.locator('.chart svg').first().waitFor()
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
  await page.getByRole('link', { name: /^Courses API/ }).click()
  await verify()
  console.log('Signing in again opened the same service and observation.')
  try {
    const observed = await checkIncidentScreens(page, url)
    const rows = await client.db().collection('checks')
      .find({ serviceId: new ObjectId(service.id) }).sort({ checkedAt: 1, _id: 1 }).toArray()
    const expected = [check, ...observed]
    assert.equal(rows.length, expected.length)
    for (const [i, row] of rows.entries()) {
      const result = expected[i]
      assert.equal(String(row._id), result.id)
      assert.equal(row.checkedAt.toISOString(), result.checkedAt)
      for (const field of ['runId', 'trigger', 'passed', 'httpStatus', 'reason', 'observedType']) {
        assert.equal(row[field], result[field], field)
      }
    }
    console.log('Browser and MongoDB agree on all', rows.length, 'checks:', rows.map(row => row.reason ?? 'PASS').join(', '))
  } catch (error) {
    await page.screenshot({ path: 'test-results/smoke-error.png', fullPage: true })
    throw error
  }
  const storageState = await page.context().storageState()
  await browser.close()
  await stop()
  const checks = client.db().collection('checks')
  const serviceId = new ObjectId(service.id)
  const filter = { serviceId, trigger: 'scheduled' }
  assert.equal(await checks.countDocuments(filter), 0)
  await start(true)
  async function scheduled(count) {
    const timeout = Date.now() + 16000
    while (await checks.countDocuments(filter) < count && Date.now() < timeout) await sleep(200)
    const rows = await checks.find(filter).sort({ checkedAt: 1 }).toArray()
    assert.equal(rows.length, count)
    assert.ok(rows.every(row => row.passed))
    return rows.at(-1)
  }
  const initial = await scheduled(1)
  const latest = await scheduled(2)
  assert.ok(latest.checkedAt.getTime() - initial.checkedAt.getTime() >= 10000)
  browser = await chromium.launch({ channel: process.env.PULSE_BROWSER || 'chrome', headless: true })
  const reopened = await browser.newPage({ storageState })
  reopened.setDefaultTimeout(12000)
  await reopened.goto(url)
  const newest = reopened.getByRole('article').first()
  await newest.getByText(String(latest._id)).waitFor()
  assert.equal(await newest.locator('time').getAttribute('datetime'), latest.checkedAt.toISOString())
  assert.equal(await reopened.getByLabel('Demo response').inputValue(), 'healthy')
  const stored = await client.db().collection('services').findOne({ _id: serviceId })
  assert.equal(stored.lastCheckedAt.toISOString(), latest.checkedAt.toISOString())
  console.log('A15 Chrome closed. Scheduled checks at', initial.checkedAt.toISOString(), latest.checkedAt.toISOString(),
    'Reopened browser matched MongoDB ID', String(latest._id))
  reopened.once('dialog', dialog => dialog.accept())
  await reopened.getByRole('button', { name: 'Archive service' }).click()
  await reopened.getByText('Add your first service').waitFor()
  await reopened.getByRole('button', { name: 'Sign out' }).click()
  await reopened.getByRole('button', { name: 'Sign in' }).waitFor()
  console.log('Archive removed the service from the active list.')
}
