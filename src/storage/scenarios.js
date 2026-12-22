import { duplicateScenario, normalizeScenario } from '../scenarios/model.js'
import { StorageLimitError } from './errors.js'
import { openDatabase, runTransaction } from './idb.js'

const DB_NAME = 'apidoc-scenarios'
const DB_VERSION = 1
const STORE = 'scenarios'
export const MAX_SCENARIOS_PER_SPEC = 200

function openDb() {
  return openDatabase(DB_NAME, DB_VERSION, (db) => {
    if (db.objectStoreNames.contains(STORE)) return
    const store = db.createObjectStore(STORE, { keyPath: 'id' })
    store.createIndex('specId', 'specId')
    store.createIndex('createdAt', 'createdAt')
  })
}

export class ScenarioStore extends EventTarget {
  #dbPromise = null
  #specId
  #scoped

  constructor({ specId = 'default', scoped = false } = {}) {
    super()
    this.#specId = specId
    this.#scoped = scoped
  }

  get specId() {
    return this.#specId
  }

  #db() {
    this.#dbPromise ??= openDb()
    return this.#dbPromise
  }

  async list() {
    const out = []
    await this.#tx('readonly', (store) => {
      const cursorReq = store.index('createdAt').openCursor()
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result
        if (!cursor) return
        if (!this.#scoped || cursor.value.specId === this.#specId) out.push(cursor.value)
        cursor.continue()
      }
    })
    return out.map((record) => this.#fromRecord(record)).filter(Boolean)
  }

  async get(id) {
    let record = null
    await this.#tx('readonly', (store) => {
      const req = store.get(id)
      req.onsuccess = () => {
        record = req.result ?? null
      }
    })
    return record ? this.#fromRecord(record) : null
  }

  async add(scenario) {
    const now = Date.now()
    // Count and write share one transaction: a count read outside could be stale (two tabs, an
    // import loop).
    let refused = false
    await this.#tx('readwrite', (store) => {
      const countReq = store.index('specId').count(this.#specId)
      countReq.onsuccess = () => {
        if (countReq.result >= MAX_SCENARIOS_PER_SPEC) {
          refused = true
          return
        }
        store.add({
          ...scenario,
          source: 'local',
          specId: this.#specId,
          createdAt: now,
          updatedAt: now,
        })
      }
    })
    if (refused) throw new StorageLimitError(MAX_SCENARIOS_PER_SPEC)
    this.#emit()
    return scenario.id
  }

  async update(scenario) {
    await this.#tx('readwrite', (store) => {
      const read = store.get(scenario.id)
      read.onsuccess = () => {
        const existing = read.result
        store.put({
          ...scenario,
          source: 'local',
          specId: existing?.specId ?? this.#specId,
          createdAt: existing?.createdAt ?? Date.now(),
          updatedAt: Date.now(),
        })
      }
    })
    this.#emit()
  }

  async remove(id) {
    await this.#tx('readwrite', (store) => store.delete(id))
    this.#emit()
  }

  async count() {
    let total = 0
    await this.#tx('readonly', (store) => {
      const request = store.count()
      request.onsuccess = () => {
        total = request.result
      }
    })
    return total
  }

  async clear() {
    await this.#tx('readwrite', (store) => store.clear())
    this.#emit()
  }

  async duplicate(scenario, { name } = {}) {
    const copy = duplicateScenario(scenario, { name })
    await this.add(copy)
    return copy
  }

  #fromRecord(record) {
    const { scenario } = normalizeScenario(record, { source: 'local', id: record.id })
    if (!scenario) return null
    return { ...scenario, createdAt: record.createdAt ?? 0, updatedAt: record.updatedAt ?? 0 }
  }

  #emit() {
    this.dispatchEvent(new Event('change'))
  }

  #tx(mode, fn) {
    return runTransaction(this.#db(), STORE, mode, fn)
  }
}
