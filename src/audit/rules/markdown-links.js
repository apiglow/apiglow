import { placeOf } from '../locate.js'
import {
  isRelativeTarget,
  markdownFields,
  markdownLinks as linksIn,
  openTags,
} from '../markdown-text.js'

export const markdownLinks = {
  id: 'markdown-links',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    for (const { dataPath, renders } of markdownFields(ctx)) {
      const targets = renders.flatMap(({ inline, code }) =>
        [
          ...linksIn(code, inline),
          ...openTags(code).flatMap((tag) => {
            const attribute = LINK_ATTRIBUTES[tag.name.toLowerCase()]
            return tag.attributes
              .filter(({ name, value }) => value !== null && name.toLowerCase() === attribute)
              .map(({ value }) => ({ target: value, index: tag.index }))
          }),
        ].sort((a, b) => a.index - b.index),
      )
      if (!targets.length) continue
      const relative = targets.find(({ target }) => isRelativeTarget(target))
      check(!relative, {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: relative ? { target: relative.target } : {},
      })
    }
  },
}

const LINK_ATTRIBUTES = {
  a: 'href',
  area: 'href',
  img: 'src',
  audio: 'src',
  video: 'src',
  source: 'src',
  track: 'src',
}
