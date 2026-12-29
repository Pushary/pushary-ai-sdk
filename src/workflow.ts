import { FatalError, RetryableError, createWebhook, getStepMetadata, getWorkflowMetadata, sleep } from 'workflow'
import { PusharyApiError, type AuthorizationEvaluation, type DecisionSubject, type PusharyServer } from '@pushary/server'
import {
  DENIED_REFUSED,
  DENIED_STOPPED,
  DENIED_UNANSWERED,
  createAdapterKernel,
  decisionFingerprint,
  deniedByPolicy,
  deriveParameters,
  isApproved,
  renderApprovalQuestion,
  type PusharyGateConfig,
} from '@pushary/server/adapters'
import type { GatedToolCall, PusharyApprovalPolicy, PusharyApprovalStatus, ToolCallResolver } from './approval'

const MINUTE_MS = 60_000
const SHORTEST_EXPIRY_SECONDS = 60
const LONGEST_EXPIRY_SECONDS = 24 * 60 * 60
const RECHECK_AFTER_FAILURE_MS = 5_000
const WRITE_RETRIES = 8
const LONGEST_RETRY_MS = 60_000
const RETRYABLE_CLIENT_ERRORS: ReadonlySet<number> = new Set([408, 425, 429])
const CHECKS_WITH_CALLBACK = { first: 5 * MINUTE_MS, longest: 60 * MINUTE_MS } as const
const CHECKS_WITHOUT_CALLBACK = { first: 5_000, longest: 15 * MINUTE_MS } as const

export interface PusharyWorkflowApprovalConfig
  extends Pick<PusharyGateConfig, 'agentName' | 'requireReachable' | 'policy' | 'fallback'> {
  /** Your own id for the customer who decides. Take it from your data, never from model output. */
  readonly externalId: string | ToolCallResolver<string | undefined>
  /** Only ask about these tools. Without it, every tool call asks. */
  readonly tools?: readonly string[]
  /** The question the person sees. Defaults to the tool name plus its input. */
  readonly question?: ToolCallResolver<string>
  readonly subject?: ToolCallResolver<Omit<DecisionSubject, 'toolName' | 'approvalUrl'>>
  /** How long the person has to answer, from 60 to 86400. Defaults to 24 hours. */
  readonly expiresInSeconds?: number
  /**
   * The public https:// address of your app, such as `https://app.example.com`. With it, the
   * agent continues as soon as the person answers. Without it, the run checks on a timer.
   */
  readonly publicUrl?: string
}

interface ApprovalRequest
  extends Pick<PusharyWorkflowApprovalConfig, 'agentName' | 'requireReachable' | 'fallback'> {
  readonly toolCall: GatedToolCall
  readonly externalId: string | undefined
  readonly question?: string
  readonly subject?: Omit<DecisionSubject, 'toolName' | 'approvalUrl'>
  readonly expiresInSeconds: number
  readonly callbackUrl?: string
}

type OpenedApproval =
  | { readonly settled: PusharyApprovalStatus }
  | { readonly settled?: undefined; readonly decisionId: string }

const kernel = createAdapterKernel('pusharyWorkflowApproval()')

const denied = (reason: string): PusharyApprovalStatus => ({ type: 'denied', reason })

const deniedByRule = (evaluation: AuthorizationEvaluation): PusharyApprovalStatus =>
  denied(deniedByPolicy(evaluation))

const isPermanent = ({ status }: PusharyApiError): boolean =>
  status >= 400 && status < 500 && !RETRYABLE_CLIENT_ERRORS.has(status)

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const toStepFailure = (error: unknown): Error => {
  if (FatalError.is(error)) return error
  const message = messageOf(error)
  if (error instanceof PusharyApiError && isPermanent(error)) return new FatalError(message)
  const retryAfterMs = error instanceof PusharyApiError ? (error.retryAfterMs ?? 0) : 0
  const backoffMs = Math.min(1_000 * 2 ** getStepMetadata().attempt, LONGEST_RETRY_MS)
  return new RetryableError(message, { retryAfter: Math.max(retryAfterMs, backoffMs) })
}

const orSetupFailure = <T>(prepare: () => T): T => {
  try {
    return prepare()
  } catch (error) {
    throw new FatalError(messageOf(error))
  }
}

const pusharyClient = (): PusharyServer => {
  if (process.env.PUSHARY_API_KEY) return orSetupFailure(() => kernel.client({}))
  throw new FatalError('Pushary: set PUSHARY_API_KEY in the environment.')
}

const describeAction = ({ toolCall, externalId, question, subject }: ApprovalRequest) =>
  orSetupFailure(() => {
    const { presentation, ...action } = subject ?? {}
    const facts = { ...action, parameters: action.parameters ?? deriveParameters(toolCall.input) }
    const ask = {
      toolName: toolCall.toolName,
      externalId: kernel.requireExternalId(externalId),
      question: question ?? renderApprovalQuestion(toolCall.toolName, toolCall.input),
    }
    const idempotencyKey = decisionFingerprint({
      ...facts,
      ...ask,
      presentation,
      sessionId: getWorkflowMetadata().workflowRunId,
      callId: getStepMetadata().stepId,
    })
    return { presentation, facts, ask, idempotencyKey }
  })

async function evaluatePolicy(request: ApprovalRequest): Promise<AuthorizationEvaluation | null> {
  'use step'
  const client = pusharyClient()
  const { facts, ask } = describeAction(request)
  try {
    return await client.evaluateAuthorization({ ...facts, ...ask, agentName: request.agentName })
  } catch {
    return null
  }
}

async function openApproval(request: ApprovalRequest, showsAction: boolean): Promise<OpenedApproval> {
  'use step'
  const client = pusharyClient()
  const { presentation, facts, ask, idempotencyKey } = describeAction(request)
  try {
    const { decisionId, status } = await client.decisions.create({
      ...(showsAction ? { ...facts, presentation } : {}),
      ...ask,
      type: 'confirm',
      agentName: request.agentName,
      fallback: request.fallback,
      requireReachable: request.requireReachable,
      expiresInSeconds: request.expiresInSeconds,
      callbackUrl: request.callbackUrl,
      idempotencyKey,
      wait: false,
    })
    return status === 'stopped' ? { settled: denied(DENIED_STOPPED) } : { decisionId }
  } catch (error) {
    throw toStepFailure(error)
  }
}
openApproval.maxRetries = WRITE_RETRIES

const readApproval = async (decisionId: string): Promise<PusharyApprovalStatus | null> => {
  const decision = await pusharyClient().decisions.get(decisionId)
  if (decision.status === 'pending') return null
  if (decision.handoffAction === 'stop') return denied(DENIED_STOPPED)
  if (decision.status !== 'answered') return denied(DENIED_UNANSWERED)
  return isApproved(decision) ? { type: 'approved' } : denied(DENIED_REFUSED)
}

async function checkApproval(decisionId: string): Promise<PusharyApprovalStatus | null> {
  'use step'
  try {
    return await readApproval(decisionId)
  } catch (error) {
    throw toStepFailure(error)
  }
}

async function closeApproval(decisionId: string): Promise<PusharyApprovalStatus> {
  'use step'
  try {
    await pusharyClient().decisions.cancel(decisionId)
    return (await readApproval(decisionId)) ?? denied(DENIED_UNANSWERED)
  } catch (error) {
    throw toStepFailure(error)
  }
}
closeApproval.maxRetries = WRITE_RETRIES

const checkUnlessUnavailable = async (
  decisionId: string,
): Promise<PusharyApprovalStatus | null | 'unavailable'> => {
  try {
    return await checkApproval(decisionId)
  } catch {
    return 'unavailable'
  }
}

const requirePublicUrl = (publicUrl: string): string => {
  const url = URL.canParse(publicUrl) ? new URL(publicUrl) : undefined
  if (url?.protocol === 'https:' && url.pathname === '/') return url.origin
  throw new Error('Pushary: publicUrl must be an https:// address without a path, such as https://app.example.com.')
}

const requireValidExpiry = (seconds: number): number => {
  if (seconds >= SHORTEST_EXPIRY_SECONDS && seconds <= LONGEST_EXPIRY_SECONDS) return seconds
  throw new Error(
    `Pushary: expiresInSeconds must be from ${SHORTEST_EXPIRY_SECONDS} to ${LONGEST_EXPIRY_SECONDS}.`,
  )
}

/**
 * Gate a `WorkflowAgent` from `@ai-sdk/workflow` on a real person. The run sleeps until they
 * answer, up to 24 hours, and survives restarts. No answer means no.
 *
 * ```ts
 * const agent = new WorkflowAgent({
 *   model: 'anthropic/claude-sonnet-5.5',
 *   tools: { issueRefund, lookupOrder },
 *   toolApproval: pusharyWorkflowApproval({ externalId: customerId, tools: ['issueRefund'] }),
 * })
 * ```
 *
 * Needs `@ai-sdk/workflow` 2.0.105 or later. Earlier versions ignore `toolApproval` and run the
 * tool without asking.
 *
 * Create it inside your workflow function. It reads `PUSHARY_API_KEY` from the environment.
 */
export const pusharyWorkflowApproval = (config: PusharyWorkflowApprovalConfig): PusharyApprovalPolicy => {
  const gated = config.tools && new Set(config.tools)
  const publicUrl = config.publicUrl === undefined ? undefined : requirePublicUrl(config.publicUrl)
  const expiresInSeconds = requireValidExpiry(config.expiresInSeconds ?? LONGEST_EXPIRY_SECONDS)
  const checks = publicUrl ? CHECKS_WITH_CALLBACK : CHECKS_WITHOUT_CALLBACK

  return async ({ toolCall: { toolCallId, toolName, input } }) => {
    if (gated && !gated.has(toolName)) return { type: 'not-applicable' }

    const toolCall: GatedToolCall = { toolCallId, toolName, input }
    const webhook = createWebhook()
    const nextCallback = (): Promise<true> => webhook.then(() => true as const)
    let callback = nextCallback()

    try {
      const request: ApprovalRequest = {
        toolCall,
        externalId: typeof config.externalId === 'function' ? config.externalId(toolCall) : config.externalId,
        question: config.question?.(toolCall),
        subject: config.subject?.(toolCall),
        agentName: config.agentName,
        fallback: config.fallback,
        requireReachable: config.requireReachable,
        expiresInSeconds,
        callbackUrl: publicUrl && new URL(new URL(webhook.url).pathname, publicUrl).toString(),
      }
      const asksPolicy = config.policy ?? true
      const evaluation = asksPolicy ? await evaluatePolicy(request) : null
      if (evaluation?.verdict === 'allow') return { type: 'approved' }
      if (evaluation?.verdict === 'deny') return deniedByRule(evaluation)

      const opened = await openApproval(request, evaluation !== null || !asksPolicy)
      if (opened.settled) return opened.settled

      const deadline = Date.now() + expiresInSeconds * 1_000
      let pause: number = checks.first
      let wasUnavailable = false
      while (Date.now() < deadline) {
        const timer = sleep(Math.min(pause, deadline - Date.now())).then(() => false as const)
        if (await Promise.race([callback, timer])) callback = nextCallback()
        const answer = await checkUnlessUnavailable(opened.decisionId)
        const isUnavailable = answer === 'unavailable'
        if (answer && !isUnavailable) return answer
        pause = isUnavailable && !wasUnavailable ? RECHECK_AFTER_FAILURE_MS : Math.min(pause * 2, checks.longest)
        wasUnavailable = isUnavailable
      }
      return await closeApproval(opened.decisionId)
    } finally {
      webhook.dispose()
    }
  }
}
