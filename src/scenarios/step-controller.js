import { judgeStepResponse, runScenario, stepOutcome } from './runner.js'

class StepAbort extends Error {
  constructor(decision, index) {
    super('step-aborted')
    this.decision = decision
    this.index = index
  }
}

const NEXT_INDEX = { retry: 0, next: 1, skip: 1, continue: 1, prev: -1 }

export function createStepController({
  context,
  panel,
  stepper,
  report,
  onFinish,
  onError = () => {},
}) {
  let run = null

  const opsById = () => new Map(context().ops.map((op) => [op.id, op]))

  const start = (scenario, { runId = crypto.randomUUID() } = {}) => {
    const previous = run
    if (previous) finish(previous, { wrapUp: false })
    run = {
      scenario,
      runId,
      scope: {},
      draft: previous?.draft ?? panel.snapshot(),
      awaiting: null,
      current: null,
      decide: null,
    }
    loop(run, 0)
  }

  const finish = (target, { wrapUp = true } = {}) => {
    if (run !== target) return
    run = null
    stepper.show(null)
    panel.setVariables({})
    if (wrapUp) report.end()
    onFinish({ scenario: target.scenario, draft: target.draft, wrapUp })
  }

  const decide = (kind, payload = null) => {
    if (!run) return
    if (kind === 'resume') {
      if (run.awaiting) present(run, run.awaiting.index, { awaiting: true })
      return
    }
    if (kind === 'provide') {
      Object.assign(run.scope, payload?.variables ?? {})
      kind = 'retry'
    }
    if (run.awaiting) {
      const { index, reject } = run.awaiting
      run.awaiting = null
      reject(new StepAbort(kind, index))
      return
    }
    const pending = run.decide
    run.decide = null
    pending?.(kind)
  }

  const applyDecision = (target, decision, index) => {
    const offset = NEXT_INDEX[decision]
    const next = offset === undefined ? -1 : index + offset
    if (next < 0 || next >= target.scenario.steps.length) {
      finish(target)
      return
    }
    loop(target, next)
  }

  const loop = async (target, fromIndex) => {
    let result = null
    try {
      const { ops, baseUrl, variables, authInjectionFor } = context()
      for await (const yielded of runScenario(target.scenario, {
        ops,
        baseUrl,
        variables,
        runVariables: target.scope,
        authInjectionFor,
        interactive: true,
        fromIndex,
        sender: (_built, step) => sender(target, step),
      })) {
        result = yielded
        break
      }
    } catch (err) {
      if (err instanceof StepAbort) {
        applyDecision(target, err.decision, err.index)
        return
      }
      onError(err)
      finish(target)
      return
    }
    if (run !== target) return
    if (!result) {
      finish(target)
      return
    }
    target.scope = result.variables
    target.current = { index: result.index, opId: result.opId }
    report.push(result)
    present(target, result.index, { result })
    const decision = await new Promise((resolve) => {
      target.decide = resolve
    })
    if (run !== target) return
    applyDecision(target, decision, result.index)
  }

  const sender = (target, { step, index }) =>
    new Promise((resolve, reject) => {
      target.awaiting = { index, opId: step.opId, resolve, reject }
      present(target, index, { awaiting: true })
    })

  const present = (target, index, { result = null, awaiting = false } = {}) => {
    const step = target.scenario.steps[index]
    const op = opsById().get(step?.opId) ?? null
    if (awaiting) panel.load({ op, step, variables: target.scope })
    stepper.show({
      scenarioName: target.scenario.name,
      index,
      total: target.scenario.steps.length,
      step,
      op,
      result,
      awaiting,
      variables: target.scope,
    })
  }

  return {
    start,
    decide,
    get active() {
      return run !== null
    },

    onResponse(opId, result) {
      const awaiting = run?.awaiting
      if (awaiting) {
        if (opId !== awaiting.opId) return false
        run.awaiting = null
        awaiting.resolve(result)
        return true
      }
      // Judged in place: restarting the generator would load the stored request over the one
      // corrected in the panel.
      const current = run?.current
      if (!current || opId !== current.opId) return false
      const step = run.scenario.steps[current.index]
      const judged = judgeStepResponse(step, result, run.scope)
      const outcome = stepOutcome(step, current.index, run.scope, { ...judged, result })
      report.push(outcome)
      present(run, current.index, { result: outcome })
      return true
    },

    decorateEntry(opId) {
      const pending = run?.awaiting ?? run?.current
      if (!pending || opId !== pending.opId) return null
      const step = run.scenario.steps[pending.index]
      return {
        scenario: {
          id: run.scenario.id,
          runId: run.runId,
          stepId: step.id,
          stepIndex: pending.index,
        },
      }
    },
  }
}
