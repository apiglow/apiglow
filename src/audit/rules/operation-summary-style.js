const MARKUP = /\*\*|__|`|\[[^\]\n]*\]\([^)\n]*\)|<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>|[\r\n]/

export const operationSummaryStyle = {
  id: 'operation-summary-style',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      const summary = entry.op.summary
      if (typeof summary !== 'string' || !summary.trim()) continue
      const markup = MARKUP.exec(summary.trim())
      check(!markup, {
        op: entry,
        dataPath: `${entry.pointer}/summary`,
        params: markup ? { markup: markup[0].replace(/\r?\n|\r/, '↵') } : {},
      })
    }
  },
}
