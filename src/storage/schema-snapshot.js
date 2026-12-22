import { openDatabase, runTransaction } from './idb.js'

const DB_NAME = 'apidoc-schema'
// Never lower it: browsers holding a v2 database would raise VersionError.
const DB_VERSION = 2
const STORE = 'snapshots'
const MAX_RECORDS = 20
const MAX_RECORD_BYTES = 1024 * 1024

function openDb() {
  return openDatabase(DB_NAME, DB_VERSION, (db) => {
    const store = db.createObjectStore(STORE, { keyPath: 'url' })
    store.createIndex('savedAt', 'savedAt')
  })
}

function tx(mode, fn) {
  return runTransaction(openDb(), STORE, mode, fn)
}

export async function readSchemaSnapshot(url) {
  try {
    let out = null
    await tx('readonly', (store) => {
      const request = store.get(url)
      request.onsuccess = () => {
        out = request.result ?? null
      }
    })
    return out
  } catch (err) {
    console.error('[api-doc] schema snapshot read failed:', err)
    return null
  }
}

export async function countSchemaSnapshots() {
  try {
    let total = 0
    await tx('readonly', (store) => {
      const request = store.count()
      request.onsuccess = () => {
        total = request.result
      }
    })
    return total
  } catch (err) {
    console.error('[api-doc] schema snapshot count failed:', err)
    return 0
  }
}

export function clearSchemaSnapshots() {
  return tx('readwrite', (store) => store.clear())
}

export async function writeSchemaSnapshot(record) {
  try {
    if (JSON.stringify(record).length > MAX_RECORD_BYTES) {
      console.warn(
        '[api-doc] schema snapshot too large to store, changelog disabled for',
        record.url,
      )
      return
    }
    await tx('readwrite', (store) => {
      store.put(record)
      // Requests of a transaction run in order: the count includes the put above.
      const index = store.index('savedAt')
      const countReq = index.count()
      countReq.onsuccess = () => {
        let excess = countReq.result - MAX_RECORDS
        if (excess <= 0) return
        index.openCursor().onsuccess = (e) => {
          const cursor = e.target.result
          if (cursor && excess > 0) {
            cursor.delete()
            excess--
            cursor.continue()
          }
        }
      }
    })
  } catch (err) {
    console.error('[api-doc] schema snapshot write failed:', err)
  }
}
