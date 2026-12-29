import { expect, test } from 'vitest'
import { start } from 'workflow/api'
import { refundAgent } from './agent'
import { model, questions, refunds } from './fake-services'

test('nobody answers: the question closes and the tool does not run', { timeout: 90_000 }, async () => {
  model.turns = [[{ toolName: 'issueRefund', toolCallId: 'call-1', input: { customerId: 'customer-1', amount: 480 } }]]
  const run = await start(refundAgent, [{ expiresInSeconds: 60 }])
  expect(await run.returnValue).toContain('No answer from the approver')
  expect([...questions.values()].map(({ status }) => status)).toEqual(['cancelled'])
  expect(refunds).toEqual([])
})
