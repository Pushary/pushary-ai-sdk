import type { ToolSet } from 'ai'
import { z } from 'zod'
import {
  type AskResult,
  type DecisionFallback,
  type DecisionType,
  type EnrollResult,
} from '@pushary/server'

import { createAdapterKernel, decisionFingerprint, describeAnswer as describeKernelAnswer } from '@pushary/server/adapters'
import { sessionOf } from './call-session'

const kernel = createAdapterKernel('createPusharyTools()')

export interface PusharyToolsConfig {
  /** Your Pushary API key (pk_xxx.xxx). */
  readonly apiKey: string
  /**
   * The enrolled end-user who should answer. Connect them once with `enroll()`.
   * Every ask from these tools is delivered to this person's phone.
   */
  readonly externalId: string
  /** Shown on the approval so the human knows which agent is asking. */
  readonly agentName?: string
  /** How long each ask blocks before returning (default 55s, serverless-safe). */
  readonly timeoutMs?: number
  /** Override the API base URL (tests / self-host). */
  readonly baseUrl?: string
  /** Also ask this backup person if the end user has not answered: one end user (`externalId`) or a `team` target, after `afterSeconds`. */
  readonly fallback?: DecisionFallback
  /** Your own id for this run, never reused for another one. A replay of the run then reuses the answers it already got. */
  readonly sessionId?: string
}

export * from './approval'

// Kept local rather than taken from `@pushary/server/adapters`: this adapter has
// shipped the capitalised verdict since 0.1.0, and the string goes to a model, so
// changing it is a behaviour change rather than a refactor.
/** Turn a decision outcome into an unambiguous instruction for the model. */
export const describeAnswer = (type: DecisionType, result: AskResult): string => {
  if (result.status === 'stopped') return describeKernelAnswer(type, result)
  if (!result.answered) {
    return `No answer yet (status: ${result.status}). Treat this as NOT approved and do not proceed.`
  }
  if (type === 'confirm') {
    return result.approved
      ? 'The human APPROVED. You may proceed.'
      : 'The human DECLINED. Do not proceed.'
  }
  return `The human answered: ${result.value ?? ''}`
}

interface AskInput {
  question: string
  type: DecisionType
  options?: string[]
}

const askInputSchema = z.object({
  question: z.string().describe('The exact question to put to the human.'),
  type: z
    .enum(['confirm', 'select', 'input'])
    .default('confirm')
    .describe('confirm = yes/no, select = pick one of options, input = free text.'),
  options: z.array(z.string()).optional().describe('The choices, for a select question.'),
})

/**
 * Vercel AI SDK tools that let your agent pause for a real human on their phone.
 * Drop the result into `generateText`/`streamText` `tools`. The one tool your
 * agent needs is `askHuman`.
 *
 * ```ts
 * const { text } = await generateText({
 *   model: openai('gpt-4o'),
 *   tools: createPusharyTools({ apiKey: process.env.PUSHARY_API_KEY!, externalId: user.id }),
 *   stopWhen: stepCountIs(10),
 *   prompt: 'Issue the refund only if a human approves it.',
 * })
 * ```
 */
export const createPusharyTools = (config: PusharyToolsConfig): ToolSet => {
  const externalId = kernel.requireExternalId(config.externalId)
  const client = kernel.client(config)

  // Built as a plain structural object, not via ai's `tool()` helper and not
  // annotated with `Tool<>`. `tool()` is a pure identity function (it returns its
  // argument), but both its overloaded generic and the `Tool` union type make the
  // dts build recurse (TS2589) on some `ai` minor versions. Explicit execute param
  // types keep type safety without naming `Tool`, and the return is cast to
  // `ToolSet` so consumers spread it into `generateText`/`streamText` `tools`.
  const askHuman = {
    description:
      'Ask a real human to approve, choose, or answer. Delivered to their native phone app. Confirmations can be answered from the notification; choices and text open the app. Blocks until they reply. Use this before any risky or irreversible action (spending money, deleting data, sending an external message) or whenever you genuinely need a human decision.',
    inputSchema: askInputSchema,
    execute: async (
      { question, type, options }: AskInput,
      call: { toolCallId: string },
    ): Promise<string> => {
      const result = await client.decisions.ask({
        question,
        type,
        options,
        externalId,
        agentName: config.agentName,
        timeoutMs: config.timeoutMs,
        ...(config.fallback ? { fallback: config.fallback } : {}),
        idempotencyKey: decisionFingerprint({
          externalId,
          sessionId: sessionOf(call, config.sessionId),
          toolCallId: call.toolCallId,
          question,
          type,
          options,
        }),
      })
      return describeAnswer(type, result)
    },
  }

  return { askHuman } satisfies ToolSet
}

/**
 * Connect an end-user's phone (keyless). Returns a single-use link to show them;
 * one tap turns on approvals. Call once per end-user and cache the enrollment
 * (not the link — it is single-use and expires).
 */
export const enroll = (
  config: { readonly apiKey: string; readonly baseUrl?: string },
  externalId: string,
): Promise<EnrollResult> =>
  kernel.connect(config, externalId)
