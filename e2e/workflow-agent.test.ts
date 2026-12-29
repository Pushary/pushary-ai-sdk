import { waitForSleep } from '@workflow/vitest'
import { beforeEach, describe, expect, test } from 'vitest'
import { getRun, resumeWebhook, start } from 'workflow/api'
import { refundAgent } from './agent'
import { answer, lookups, model, questions, refunds, reset, service, until, WORKFLOW_PATH, type PlannedCall, type Question } from './fake-services'

const PUBLIC_URL = 'https://app.example.com'
const refund = (toolCallId = 'call-1', customerId = 'customer-1', amount = 480) =>
  ({ toolName: 'issueRefund', toolCallId, input: { customerId, amount } }) as const
const lookup = { toolName: 'lookupOrder', toolCallId: 'call-0', input: { orderId: '1234' } } as const

type Turns = (readonly PlannedCall[])[]
type Options = Parameters<typeof refundAgent>[0]

const startAgent = (options: Options = { publicUrl: PUBLIC_URL }, turns: Turns = [[refund()]]) => {
  model.turns = turns
  return start(refundAgent, [options])
}
const firstQuestion = () => until(() => [...questions.values()][0])
const callBack = ({ callbackUrl }: Question) =>
  resumeWebhook(
    decodeURIComponent(new URL(callbackUrl!).pathname.split('/').pop()!),
    new Request(callbackUrl!, { method: 'POST', body: '{}' }),
  )
const skipSleep = async (runId: string) => {
  const run = getRun(runId)
  await run.wakeUp({ correlationIds: [await waitForSleep(run)] })
}

beforeEach(reset)

describe('with a public address', () => {
  test('a yes runs the tool once, with one question', async () => {
    const run = await startAgent()
    const question = await firstQuestion()
    expect(question).toMatchObject({
      externalId: 'customer-1',
      toolName: 'issueRefund',
      expiresInSeconds: 86_400,
      parameters: { customerId: 'customer-1', amount: 480 },
    })
    expect(question.callbackUrl).toMatch(new RegExp(`^${PUBLIC_URL}${WORKFLOW_PATH}`))
    answer(question, 'yes')
    await callBack(question)
    expect(await run.returnValue).toContain('refunded')
    expect(refunds).toEqual([{ customerId: 'customer-1', amount: 480 }])
    expect([questions.size, service.reads]).toEqual([1, 1])
  })

  test('a no keeps the tool from running and tells the model', async () => {
    const run = await startAgent()
    const question = await firstQuestion()
    answer(question, 'no')
    await callBack(question)
    expect(await run.returnValue).toContain('The approver denied this action.')
    expect(refunds).toEqual([])
  })

  test('a callback Pushary did not send approves nothing', async () => {
    const run = await startAgent()
    const question = await firstQuestion()
    await callBack(question)
    await until(() => service.reads === 1)
    expect(refunds).toEqual([])
    answer(question, 'no')
    await callBack(question)
    await run.returnValue
    expect(refunds).toEqual([])
  })

  test('an answer that arrives before the ask returns is kept', async () => {
    service.onAsk = async (question) => {
      answer(question, 'yes')
      await callBack(question)
    }
    expect(await (await startAgent()).returnValue).toContain('refunded')
    expect(service.reads).toBe(1)
  })

  test('a lost callback is found by the timer', async () => {
    const run = await startAgent()
    answer(await firstQuestion(), 'yes')
    await skipSleep(run.runId)
    expect(await run.returnValue).toContain('refunded')
  })

  test('a callback still wakes the run after the timer has fired', async () => {
    const run = await startAgent()
    const question = await firstQuestion()
    await skipSleep(run.runId)
    await until(() => service.reads === 1)
    answer(question, 'yes')
    await callBack(question)
    expect(await run.returnValue).toContain('refunded')
  })
})

describe('without a public address', () => {
  test('the timer finds the answer', async () => {
    const run = await startAgent({})
    const question = await firstQuestion()
    expect(question.callbackUrl).toBeUndefined()
    answer(question, 'yes')
    await skipSleep(run.runId)
    expect(await run.returnValue).toContain('refunded')
  })

  test('a failed check does not end the wait', async () => {
    service.readFaults = [404]
    const run = await startAgent({})
    const question = await firstQuestion()
    await skipSleep(run.runId)
    await until(() => service.reads === 1)
    answer(question, 'yes')
    await skipSleep(run.runId)
    expect(await run.returnValue).toContain('refunded')
  })
})

describe('several calls', () => {
  test('only the listed tool asks', async () => {
    expect(await (await startAgent({}, [[lookup]])).returnValue).toContain('found')
    expect([lookups, questions.size]).toEqual([['1234'], 0])
  })

  test('two calls at once ask two people and keep their answers apart', async () => {
    const run = await startAgent({ publicUrl: PUBLIC_URL }, [[refund('call-1', 'finance'), refund('call-2', 'legal')]])
    await until(() => questions.size === 2)
    for (const question of questions.values()) {
      answer(question, question.externalId === 'finance' ? 'yes' : 'no')
      await callBack(question)
    }
    await run.returnValue
    expect(refunds.map(({ customerId }) => customerId)).toEqual(['finance'])
  })

  test('a repeated tool call id never reuses an earlier yes', async () => {
    const run = await startAgent({ publicUrl: PUBLIC_URL }, [[refund('refund:0')], [refund('refund:0')]])
    const first = await firstQuestion()
    answer(first, 'yes')
    await callBack(first)
    const second = await until(() => [...questions.values()][1])
    answer(second, 'no')
    await callBack(second)
    await run.returnValue
    expect(refunds).toHaveLength(1)
  })
})

describe('Pushary refuses or fails', () => {
  test('a lost response does not ask twice', async () => {
    service.loseCreateResponse = true
    const run = await startAgent()
    await until(() => service.creates === 2)
    const question = await firstQuestion()
    answer(question, 'yes')
    await callBack(question)
    expect(await run.returnValue).toContain('refunded')
    expect(questions.size).toBe(1)
  })

  test('a retried ask is the same ask, even when the rules answer differently by then', async () => {
    service.policyFaults = 10
    service.loseCreateResponse = true
    const run = await startAgent()
    const question = await firstQuestion()
    service.policyFaults = 0
    service.verdict = 'allow'
    await until(() => service.creates === 2)
    expect(refunds).toEqual([])
    answer(question, 'no')
    await callBack(question)
    expect(await run.returnValue).toContain('denied this action')
    expect(refunds).toEqual([])
  })

  test('a network failure while asking is retried with growing gaps', async () => {
    service.networkFaults = 2
    const startedAt = Date.now()
    const run = await startAgent()
    const question = await firstQuestion()
    expect(Date.now() - startedAt).toBeGreaterThan(5_000)
    answer(question, 'yes')
    await callBack(question)
    expect(await run.returnValue).toContain('refunded')
  })

  test('a refused question never runs the tool and is not retried', async () => {
    service.createFaults = [402]
    const run = await startAgent()
    await run.returnValue.catch(() => undefined)
    expect([service.creates, refunds]).toEqual([1, []])
  })

  test('a stop during the wait keeps the tool from running and tells the model', async () => {
    const run = await startAgent()
    const question = await firstQuestion()
    Object.assign(question, { status: 'cancelled', handoffAction: 'stop' })
    await callBack(question)
    expect(await run.returnValue).toContain('stopped')
    expect(refunds).toEqual([])
  })

  test('an outage right after the callback delays the answer by seconds', async () => {
    service.readFaults = [404]
    const run = await startAgent()
    const question = await firstQuestion()
    answer(question, 'yes')
    await callBack(question)
    expect(await run.returnValue).toContain('refunded')
    expect(service.reads).toBe(2)
  })

  test('a stopped agent asks nobody', async () => {
    service.createdStatus = 'stopped'
    expect(await (await startAgent()).returnValue).toContain('stopped')
    expect([service.reads, refunds]).toEqual([0, []])
  })
})

describe('policy', () => {
  test('a rule that allows or denies the tool asks nobody', async () => {
    service.verdict = 'allow'
    expect(await (await startAgent()).returnValue).toContain('refunded')
    service.verdict = 'deny'
    expect(await (await startAgent()).returnValue).toContain('Denied by policy')
    expect([questions.size, refunds.length]).toEqual([0, 1])
  })

  test('policy: false always asks', async () => {
    service.verdict = 'allow'
    const run = await startAgent({ publicUrl: PUBLIC_URL, policy: false })
    const question = await firstQuestion()
    answer(question, 'no')
    await callBack(question)
    await run.returnValue
    expect(refunds).toEqual([])
  })
})

test('settings that cannot work fail before anyone is asked', async () => {
  for (const options of [{ publicUrl: 'http://app.example.com' }, { publicUrl: '/api' }, { publicUrl: 'https://example.com/shop' }, { expiresInSeconds: 5 }]) {
    await expect((await startAgent(options)).returnValue).rejects.toThrow('Pushary:')
  }
  expect(questions.size).toBe(0)
})

test.each([
  ['an id that is too long', { externalId: 'c'.repeat(300) }, /256 characters/],
  ['an amount that is not a number', { amount: Number.NaN }, /./],
])('%s fails at once, even when a rule would allow the tool', async (_name, options, message) => {
  service.verdict = 'allow'
  const startedAt = Date.now()
  const run = await startAgent({ publicUrl: PUBLIC_URL, ...options })
  await expect(run.returnValue).rejects.toThrow(message)
  expect(Date.now() - startedAt).toBeLessThan(5_000)
  expect(service.creates).toBe(0)
  expect(refunds).toEqual([])
})
