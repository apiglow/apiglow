import { isSubstantive } from '../text.js'

export const infoDescribed = {
  id: 'info-described',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    const info = ctx.document.info ?? {}
    const name = info.title
    check(isSubstantive(info.description, { name }) || isSubstantive(info.summary, { name }), {
      location: 'info',
      dataPath: '/info/description',
    })
  },
}
