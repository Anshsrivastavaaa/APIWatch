import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import mongoose from 'mongoose'
import { MongoClient } from 'mongodb'
import { connectDatabase } from '../server/src/config/database.ts'
import { loadConfig, testUri } from '../server/src/config/env.ts'

const host = '127.0.0.1:27018'
const data = resolve('.pulse', 'mongodb')
const setName = 'rs0'
const local = new MongoClient('mongodb://' + host, {
  directConnection: true,
  serverSelectionTimeoutMS: 800,
})
const admin = local.db('admin')

function createLocalEnv() {
  if (existsSync('.env')) return
  const sample = readFileSync('.env.example', 'utf8')
  const key = randomBytes(48).toString('base64url')
  writeFileSync('.env', sample.replace(/^SESSION_SECRET=$/m, 'SESSION_SECRET=' + key),
    { flag: 'wx', mode: 0o600 })
}

async function ping() {
  try {
    // A failed implicit connection leaves a closed topology on the first cold start.
    await local.connect()
    await admin.command({ ping: 1 })
    return true
  } catch {
    return false
  }
}

async function verifyInstance() {
  const { parsed } = await admin.command({ getCmdLineOpts: 1 })
  if (!parsed.storage?.dbPath || resolve(parsed.storage.dbPath) !== data ||
      (parsed.replication?.replSetName ?? parsed.replication?.replSet) !== setName ||
      String(parsed.net?.bindIp) !== '127.0.0.1') {
    throw new Error('Port 27018 belongs to another instance.')
  }
}

async function up() {
  if (!await ping()) {
    mkdirSync(data, { recursive: true })
    const installed = 'C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe'
    const binary = process.env.MONGOD_BIN || (existsSync(installed) ? installed : 'mongod')
    const child = spawn(binary, [
      '--bind_ip', '127.0.0.1', '--port', '27018', '--replSet', setName,
      '--dbpath', data, '--logpath', join(data, 'mongod.log'), '--logappend',
    ], { stdio: 'ignore', detached: true, windowsHide: true })
    let failed = false
    child.once('error', () => { failed = true })
    child.unref()
    const deadline = Date.now() + 30000
    while (!await ping()) {
      if (failed || child.exitCode !== null || Date.now() > deadline) {
        throw new Error('MongoDB could not start.')
      }
      await sleep(300)
    }
  }
  await verifyInstance()
  try {
    await admin.command({ replSetGetStatus: 1 })
  } catch (error) {
    if (error.code !== 94) throw error
    await admin.command({ replSetInitiate: { _id: setName, members: [{ _id: 0, host }] } })
  }
  const deadline = Date.now() + 30000
  while (!(await admin.command({ hello: 1 })).isWritablePrimary) {
    if (Date.now() > deadline) throw new Error('MongoDB primary election timed out.')
    await sleep(300)
  }
  createLocalEnv()
  console.log('Pulse MongoDB primary ready on ' + host)
}

async function down() {
  if (!await ping()) return
  await verifyInstance()
  try {
    await admin.command({ shutdown: 1, force: true, timeoutSecs: 2 })
  } catch (error) {
    // mongod closes the socket as part of shutdown.
    if (error.name !== 'MongoNetworkError') throw error
  }
  if (await ping()) throw new Error('Local MongoDB is still running.')
  console.log('Pulse MongoDB stopped.')
}

async function check() {
  const config = loadConfig()
  const test = testUri(config)
  for (const [label, uri] of [['application', config.MONGODB_URI], ['test', test]]) {
    await connectDatabase(uri)
    await mongoose.disconnect()
    console.log('MongoDB ' + label + ' database verified: primary and transaction commit.')
  }
}

const action = process.argv[2]
try {
  if (action === 'up') await up()
  else if (action === 'check') await check()
  else if (action === 'down') await down()
  else throw new Error('Unknown command.')
} catch (error) {
  console.error('MongoDB ' + action + ' failed (' + (error.codeName ?? error.name) +
    '). Check MongoDB 8, MONGOD_BIN, port 27018, .pulse/mongodb/mongod.log and .env.')
  process.exitCode = 1
} finally {
  await local.close()
  await mongoose.disconnect()
}
