import { openDatabase, runTransaction } from './idb.js'

const DB_NAME = 'apidoc-history'
// Never lower it: browsers holding a v2 database would raise VersionError.
const DB_VERSION = 2
const STORE = 'entries'
const MAX_BODY_BYTES = 256 * 1024

function openDb() {
  return openDatabase(DB_NAME, DB_VERSION, (db) => {
    const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true })
    store.createIndex('timestamp', 'timestamp')
    store.createIndex('specId', 'specId')
  })
}

function truncateBody(body) {
  if (typeof body !== 'string') return { body, truncated: false }
  if (body.length <= MAX_BODY_BYTES) return { body, truncated: false }
  return { body: body.slice(0, MAX_BODY_BYTES), truncated: true }
}

export class HistoryStore extends EventTarget {
  #dbPromise = null
  #retention
  #specId
  #scoped

  constructor(
    { maxEntries = 500, maxAgeDays = 30 } = {},
    { specId = 'default', scoped = false } = {},
  ) {
    super()
    this.#retention = { maxEntries, maxAgeDays }
    this.#specId = specId
    this.#scoped = scoped
  }

  get specId() {
    return this.#specId
  }

  get retention() {
    return { ...this.#retention }
  }

  #db() {
    this.#dbPromise ??= openDb()
    return this.#dbPromise
  }

  async add(entry) {
    const db = await this.#db()
    const request = truncateBody(entry.request?.body)
    const response = truncateBody(entry.response?.body)
    const record = {
      ...entry,
      specId: this.#specId,
      request: { ...entry.request, body: request.body },
      response: entry.response ? { ...entry.response, body: response.body } : null,
      truncatedRequest: request.truncated,
      truncatedResponse: response.truncated,
    }
    await this.#tx('readwrite', (store) => store.add(record))
    await this.#purge(db)
    this.dispatchEvent(new Event('change'))
  }

  async list() {
    const out = []
    await this.#tx('readonly', (store) => {
      // Filtered while walking: the `specId` index would lose the chronological order.
      const cursorReq = store.index('timestamp').openCursor(null, 'prev')
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result
        if (cursor) {
          if (!this.#scoped || cursor.value.specId === this.#specId) out.push(cursor.value)
          cursor.continue()
        }
      }
    })
    return out
  }

  async stats() {
    let count = 0
    let oldest = null
    await this.#tx('readonly', (store) => {
      const countReq = store.count()
      countReq.onsuccess = () => {
        count = countReq.result
      }
      const cursorReq = store.index('timestamp').openCursor()
      cursorReq.onsuccess = () => {
        oldest = cursorReq.result?.value.timestamp ?? null
      }
    })
    return { count, oldest }
  }

  async count() {
    return (await this.stats()).count
  }

  async remove(id) {
    await this.#tx('readwrite', (store) => store.delete(id))
    this.dispatchEvent(new Event('change'))
  }

  async clear() {
    await this.#tx('readwrite', (store) => store.clear())
    this.dispatchEvent(new Event('change'))
  }

  async #purge() {
    const cutoff = Date.now() - this.#retention.maxAgeDays * 24 * 3600 * 1000
    await this.#tx('readwrite', (store) => {
      const index = store.index('timestamp')
      index.openCursor(IDBKeyRange.upperBound(cutoff)).onsuccess = (e) => {
        const cursor = e.target.result
        if (cursor) {
          cursor.delete()
          cursor.continue()
        }
      }
      const countReq = store.count()
      countReq.onsuccess = () => {
        let excess = countReq.result - this.#retention.maxEntries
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
  }

  #tx(mode, fn) {
    return runTransaction(this.#db(), STORE, mode, fn)
  }
}
