import { mediaEssence } from '../../openapi/body-kind.js'
import { listOf } from '../../openapi/model.js'
import { valueTypes } from '../input-shape.js'
import { responsesWhere } from '../response-sites.js'
import { isObject } from '../value-check.js'

export const errorMachineReadable = {
  id: 'error-machine-readable',
  category: 'agent',
  severity: 'info',
  run(ctx, check) {
    for (const { response, status, site } of responsesWhere(ctx, isErrorStatus)) {
      if (!isObject(response.content)) continue
      const contents = Object.entries(response.content)
      if (!contents.length) continue
      check(
        contents.some(([mediaType, media]) => structured(mediaType, media)),
        { ...site, dataPath: `${site.dataPath}/content`, params: { status } },
      )
    }
  },
}

function isErrorStatus(status) {
  return status === 'default' || /^[45](\d\d|XX)$/i.test(status)
}

function structured(mediaType, media) {
  const essence = mediaEssence(mediaType)
  if (essence.startsWith('text/') && !/xml/.test(essence)) return false
  if (essence.includes('html')) return false
  return isObject(media) && hasShape(media.schema)
}

function hasShape(schema, seen = new Set()) {
  if (!isObject(schema) || seen.has(schema)) return false
  seen.add(schema)
  if (valueTypes(schema).some((type) => type === 'object' || type === 'array')) return true
  return ['allOf', 'oneOf', 'anyOf'].some((keyword) =>
    listOf(schema[keyword]).some((member) => hasShape(member, seen)),
  )
}
