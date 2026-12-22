export class StorageLimitError extends Error {
  constructor(limit) {
    super(`storage limit reached (${limit})`)
    this.name = 'StorageLimitError'
    this.limit = limit
  }
}
