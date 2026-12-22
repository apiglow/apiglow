// Mirrors openapi-generator's `sanitizeName` and `camelize`: other letters keep their case, so
// `userId` and `userid` stay distinct.
const DROPPED = /[\])]/g
const SEPARATED = /[_.\-:| /\\[(]+(.?)/g

export function identifierKey(name) {
  if (typeof name !== 'string') return ''
  const camel = name.replace(DROPPED, '').replace(SEPARATED, (_, next) => next.toUpperCase())
  return camel.charAt(0).toLowerCase() + camel.slice(1)
}

export function fileNameKey(name) {
  return identifierKey(name).toLowerCase()
}
