import { listOf } from '../../openapi/model.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { hasText, isSubstantive } from '../text.js'

export const serverDescribed = {
  id: 'server-described',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    const servers = listOf(ctx.document.servers)
      .map((server, index) => [server, index])
      .filter(([server]) => server && typeof server === 'object' && typeof server.url === 'string')
    if (servers.length < 2) return
    for (const [server, index] of servers) {
      const dataPath = pointer('servers', index)
      check(isSubstantive(server.description) || hasText(server.name), {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: { url: server.url },
      })
    }
  },
}
