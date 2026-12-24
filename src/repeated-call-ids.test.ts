import { generateText, isStepCount, tool } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  createPusharyTools,
  pusharyApproval,
  pusharyToolApproval,
  type PusharyApprovalPolicy,
  type PusharySingleToolApproval,
} from './index'

type Answer = 'yes' | 'no'

interface Phone {
  answer: Answer
  asked: number
}

interface RefundInput {
  readonly orderId: string
}

type RefundApproval = PusharyApprovalPolicy | { readonly refund: PusharySingleToolApproval<RefundInput> }

const CONFIG = { apiKey: 'pk_x.sk_y', externalId: 'user_1', timeoutMs: 0 }

const REQUIRES_HUMAN = {
  verdict: 'requires_human',
  policy: null,
  reason: 'No policy rule names this action, so a person decides.',
  authorizationId: null,
}

const connectPhone = (): Phone => {
  const phone: Phone = { answer: 'yes', asked: 0 }
  const storedAnswers = new Map<string, Answer>()
  const answerFor = (idempotencyKey: string): Answer => {
    const stored = storedAnswers.get(idempotencyKey)
    if (stored) return stored
    phone.asked += 1
    storedAnswers.set(idempotencyKey, phone.answer)
    return phone.answer
  }
  vi.stubGlobal('fetch', async (url: unknown, init: { readonly body: string }) =>
    Response.json(
      String(url).endsWith('/authorize')
        ? REQUIRES_HUMAN
        : {
            decisionId: 'd1',
            status: 'answered',
            answered: true,
            type: 'confirm',
            value: answerFor(JSON.parse(init.body).idempotencyKey),
          },
    ),
  )
  return phone
}

const modelNumberingCallsPerConversation = (toolName: string, input: unknown): MockLanguageModelV4 => {
  const usage = {
    inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0, reasoning: 0 },
  }
  return new MockLanguageModelV4({
    doGenerate: [
      {
        content: [
          { type: 'tool-call', toolCallId: `functions.${toolName}:0`, toolName, input: JSON.stringify(input) },
        ],
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage,
        warnings: [],
      },
      {
        content: [{ type: 'text', text: 'Done.' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage,
        warnings: [],
      },
    ],
  })
}

const refundConversation = async (toolApproval: RefundApproval): Promise<readonly string[]> => {
  const refunded: string[] = []
  const refund = tool({
    inputSchema: z.object({ orderId: z.string() }),
    execute: async ({ orderId }) => {
      refunded.push(orderId)
      return 'refunded'
    },
  })
  await generateText({
    model: modelNumberingCallsPerConversation('refund', { orderId: 'order_1' }),
    tools: { refund },
    toolApproval,
    stopWhen: isStepCount(2),
    prompt: 'Refund order_1.',
  })
  return refunded
}

const askHumanConversation = async (sessionId?: string): Promise<string> => {
  const { steps } = await generateText({
    model: modelNumberingCallsPerConversation('askHuman', { question: 'Refund order_1?', type: 'confirm' }),
    tools: createPusharyTools({ ...CONFIG, ...(sessionId ? { sessionId } : {}) }),
    stopWhen: isStepCount(2),
    prompt: 'Refund order_1 if a human agrees.',
  })
  return String(steps[0].toolResults[0].output)
}

const runWideGate = (sessionId?: string): RefundApproval => pusharyApproval({ ...CONFIG, sessionId })

const refundOnlyGate = (sessionId?: string): RefundApproval => ({
  refund: pusharyToolApproval<RefundInput>({ ...CONFIG, sessionId, toolName: 'refund' }),
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe.each([
  ['pusharyApproval', runWideGate],
  ['pusharyToolApproval', refundOnlyGate],
])('%s when a model repeats its tool call ids', (_name, gateFor) => {
  it('does not run the tool in a second conversation where the person says no', async () => {
    const phone = connectPhone()
    const gate = gateFor()
    expect(await refundConversation(gate)).toEqual(['order_1'])
    phone.answer = 'no'
    expect(await refundConversation(gate)).toEqual([])
    expect(phone.asked).toBe(2)
  })

  it('reuses the answer when the same session is run again', async () => {
    const phone = connectPhone()
    await refundConversation(gateFor('run_1'))
    phone.answer = 'no'
    expect(await refundConversation(gateFor('run_1'))).toEqual(['order_1'])
    expect(phone.asked).toBe(1)
  })

  it('accepts a session id that is a number', async () => {
    const phone = connectPhone()
    const sessionId = JSON.parse('42')
    await refundConversation(gateFor(sessionId))
    phone.answer = 'no'
    expect(await refundConversation(gateFor(sessionId))).toEqual(['order_1'])
    expect(phone.asked).toBe(1)
  })

  it('tells two sessions apart whose ids are objects', async () => {
    const phone = connectPhone()
    await refundConversation(gateFor(JSON.parse('{"chat":1}')))
    phone.answer = 'no'
    expect(await refundConversation(gateFor(JSON.parse('{"chat":2}')))).toEqual([])
    expect(phone.asked).toBe(2)
  })

  it('treats a blank session id as no session id', async () => {
    const phone = connectPhone()
    await refundConversation(gateFor(' '))
    phone.answer = 'no'
    expect(await refundConversation(gateFor(' '))).toEqual([])
    expect(phone.asked).toBe(2)
  })

  it('asks again in another session', async () => {
    const phone = connectPhone()
    await refundConversation(gateFor('run_1'))
    phone.answer = 'no'
    expect(await refundConversation(gateFor('run_2'))).toEqual([])
    expect(phone.asked).toBe(2)
  })
})

describe('askHuman when a model repeats its tool call ids', () => {
  it('tells the model no in a second conversation where the person says no', async () => {
    const phone = connectPhone()
    expect(await askHumanConversation()).toContain('APPROVED')
    phone.answer = 'no'
    expect(await askHumanConversation()).toContain('DECLINED')
    expect(phone.asked).toBe(2)
  })

  it('reuses the answer when the same session is run again', async () => {
    const phone = connectPhone()
    await askHumanConversation('run_1')
    phone.answer = 'no'
    expect(await askHumanConversation('run_1')).toContain('APPROVED')
    expect(phone.asked).toBe(1)
  })

  it('asks again in another session', async () => {
    const phone = connectPhone()
    await askHumanConversation('run_1')
    phone.answer = 'no'
    expect(await askHumanConversation('run_2')).toContain('DECLINED')
    expect(phone.asked).toBe(2)
  })
})

describe('two calls that share one input object', () => {
  it('asks about each of them', async () => {
    const phone = connectPhone()
    const presetInput = { orderId: 'order_1' }
    const gate = pusharyToolApproval({ ...CONFIG, toolName: 'refund' })
    await gate(presetInput, { toolCallId: 'functions.refund:0' })
    phone.answer = 'no'
    expect(await gate(presetInput, { toolCallId: 'functions.refund:0' })).toMatchObject({ type: 'denied' })
    expect(phone.asked).toBe(2)
  })
})

describe('a call evaluated twice inside one conversation', () => {
  const refundInput = { orderId: 'order_1' }
  const toolCall = { toolCallId: 'functions.refund:0', toolName: 'refund', input: refundInput }
  const callOptions = { toolCallId: 'functions.refund:0' }

  it('asks once through pusharyApproval', async () => {
    const phone = connectPhone()
    const gate = pusharyApproval(CONFIG)
    await gate({ toolCall })
    await gate({ toolCall })
    expect(phone.asked).toBe(1)
  })

  it('asks once through pusharyToolApproval', async () => {
    const phone = connectPhone()
    const gate = pusharyToolApproval({ ...CONFIG, toolName: 'refund' })
    await gate(refundInput, callOptions)
    await gate(refundInput, callOptions)
    expect(phone.asked).toBe(1)
  })

  it('asks once through askHuman', async () => {
    const phone = connectPhone()
    const execute = createPusharyTools(CONFIG).askHuman.execute
    const question = { question: 'Refund order_1?', type: 'confirm' }
    const options = { ...callOptions, messages: [], context: undefined }
    await execute?.(question, options)
    await execute?.(question, options)
    expect(phone.asked).toBe(1)
  })
})
