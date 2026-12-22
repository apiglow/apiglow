const KNOWN_DIALECTS = new Set([
  'https://json-schema.org/draft/2020-12/schema',
  'https://spec.openapis.org/oas/3.1/dialect/base',
  'https://spec.openapis.org/oas/3.2/dialect/base',
])

export const schemaDialect = {
  id: 'schema-dialect',
  category: 'correctness',
  severity: 'info',
  run(ctx, check) {
    const dialect = ctx.document.jsonSchemaDialect
    if (typeof dialect !== 'string' || !dialect) return
    check(KNOWN_DIALECTS.has(dialect.replace(/#$/, '')), {
      location: 'jsonSchemaDialect',
      dataPath: '/jsonSchemaDialect',
      params: { dialect },
    })
  },
}
