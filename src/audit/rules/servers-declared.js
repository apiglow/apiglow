export const serversDeclared = {
  id: 'servers-declared',
  category: 'readiness',
  severity: 'warning',
  run(ctx, check) {
    const servers = Array.isArray(ctx.document.servers) ? ctx.document.servers : []
    const usable = servers.filter(
      (server) => typeof server?.url === 'string' && server.url.trim(),
    ).length
    check(usable > 0, { location: 'servers', dataPath: '/servers' })
  },
}
