import { effectiveVariables } from './host-credentials.js'

export class VariableSource extends EventTarget {
  #envStore
  #host

  constructor({ envStore, host }) {
    super()
    this.#envStore = envStore
    this.#host = host
    const relay = (origin) => () =>
      this.dispatchEvent(new CustomEvent('change', { detail: { origin } }))
    envStore.addEventListener('change', relay('env'))
    host.addEventListener('change', relay('host'))
  }

  get host() {
    return this.#host
  }

  for(env = this.#envStore.selected(), runValues = null) {
    return effectiveVariables(this.#host.values(), this.#envStore.variablesOf(env), runValues)
  }

  sourceOf(name, env = this.#envStore.selected()) {
    const own = this.#envStore.variablesOf(env)[name]
    if (own && own.value !== '') return 'env'
    return this.#host.covers(name) ? 'host' : null
  }
}
