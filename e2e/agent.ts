import { WorkflowAgent } from '@ai-sdk/workflow'
import { pusharyWorkflowApproval, type PusharyWorkflowApprovalConfig } from '@pushary/ai-sdk/workflow'
import { tool } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { z } from 'zod'

type Options = Pick<PusharyWorkflowApprovalConfig, 'publicUrl' | 'expiresInSeconds' | 'policy' | 'agentName'> & {
  readonly externalId?: string
  readonly amount?: number
}

const post = async (path: string, body: unknown) =>
  (await fetch(`https://shop.example.com/${path}`, { method: 'POST', body: JSON.stringify(body) })).json()

async function issueRefund(input: { customerId: string; amount: number }) {
  'use step'
  return post('refunds', input)
}

async function lookupOrder(input: { orderId: string }) {
  'use step'
  return post('orders', input)
}

async function createModel() {
  'use step'
  return new MockLanguageModelV4({ doGenerate: ({ prompt }) => post('model', prompt) })
}

export async function refundAgent(options: Options) {
  'use workflow'

  const { amount, externalId, ...config } = options
  const agent = new WorkflowAgent({
    model: createModel,
    tools: {
      issueRefund: tool({
        description: 'Refund a customer',
        inputSchema: z.object({ customerId: z.string(), amount: z.number() }),
        execute: issueRefund,
      }),
      lookupOrder: tool({
        description: 'Find an order',
        inputSchema: z.object({ orderId: z.string() }),
        execute: lookupOrder,
      }),
    },
    toolApproval: pusharyWorkflowApproval({
      externalId: ({ input }) => externalId ?? (input as { customerId: string }).customerId,
      ...(amount !== undefined && { subject: () => ({ parameters: { amount } }) }),
      tools: ['issueRefund'],
      ...config,
    }),
  })
  const { text } = await agent.generate({ prompt: 'Refund order 1234.' })
  return text
}
