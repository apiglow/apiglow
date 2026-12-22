const JSON_PROBLEM = 'json'

export const documentSyntax = {
  id: 'document-syntax',
  category: 'correctness',
  severity: 'error',
  file: true,
  run(ctx, check) {
    for (const { code, line, column, detail } of ctx.problems) {
      check(false, {
        dataPath: '',
        params: { line, column, detail, format: code === JSON_PROBLEM ? 'JSON' : 'YAML' },
      })
    }
  },
}
