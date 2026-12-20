import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: true })
  const db = mongoose.connection.db!
  const hello = await db.admin().command({ hello: 1 })
  if (!hello.setName || !hello.isWritablePrimary) {
    throw new Error('Pulse needs a writable MongoDB replica set.')
  }

  // Exercise a real transaction, leaving no probe document after commit.
  const probes = db.collection<{ _id: string }>('readiness')
  const _id = randomUUID()
  await mongoose.connection.transaction(async session => {
    await probes.insertOne({ _id }, { session })
    if (!await probes.findOne({ _id }, { session })) {
      throw new Error('Could not read the transaction write.')
    }
    await probes.deleteOne({ _id }, { session })
  })
  await Promise.all(mongoose.modelNames().map(name => mongoose.model(name).init()))
}

export async function databaseReady(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) return false
  try {
    const hello = await mongoose.connection.db!.admin().command({ hello: 1 })
    return Boolean(hello.setName && hello.isWritablePrimary)
  } catch {
    return false
  }
}
