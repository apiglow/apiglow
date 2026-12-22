import {
  createStep,
  normalizeExpect,
  normalizeRequest,
  normalizeScenario,
} from '../../src/scenarios/model.js'

export function scenarioModelKinds(scenarios) {
  const steps = scenarios.flatMap((scenario) => scenario.steps)
  const requests = steps.map((step) => step.request)
  return {
    scenario: { instances: scenarios, empty: normalizeScenario({ name: 'x' }).scenario },
    step: { instances: steps, empty: createStep({ opId: 'x' }) },
    request: { instances: requests, empty: normalizeRequest({}) },
    'request.headers': {
      instances: requests.flatMap((request) => request.headers),
      empty: normalizeRequest({ headers: [{ name: 'x' }] }).headers[0],
    },
    'request.formFields': {
      instances: requests.flatMap((request) => request.formFields ?? []),
      empty: normalizeRequest({ formFields: [{ name: 'x' }] }).formFields[0],
    },
    expect: {
      instances: steps.map((step) => step.expect).filter(Boolean),
      empty: normalizeExpect({ status: 200 }),
    },
    'expect.assertions': {
      instances: steps.flatMap((step) => step.expect?.assertions ?? []),
      empty: normalizeExpect({ assertions: [{ op: 'exists' }] }).assertions[0],
    },
    extract: {
      instances: steps.flatMap((step) => step.extract),
      empty: normalizeScenario({ name: 'x', steps: [{ opId: 'x', extract: [{ name: 'x' }] }] })
        .scenario.steps[0].extract[0],
    },
  }
}

export function recordKeys({ instances, empty }) {
  return [
    ...new Set([...Object.keys(empty), ...instances.flatMap((instance) => Object.keys(instance))]),
  ]
}
