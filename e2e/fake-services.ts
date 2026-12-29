export const WORKFLOW_PATH = '/.well-known/workflow/'
process.env.PUSHARY_API_KEY = 'pk_test.sk_test'

export interface Question {
  readonly decisionId: string
  readonly question: string
  readonly externalId: string
  readonly toolName: string
  readonly callbackUrl?: string
  readonly idempotencyKey: string
  readonly expiresInSeconds: number
  readonly parameters?: Record<string, unknown>
  status: string
  value: string | null
  handoffAction?: 'stop'
}

const payloads = new Map<string, string>()
export const questions = new Map<string, Question>()
export const refunds: { customerId: string; amount: number }[] = []
export const lookups: string[] = []

export interface PlannedCall {
  readonly toolName: 'issueRefund' | 'lookupOrder'
  readonly toolCallId: string
  readonly input: Record<string, unknown>
}
export const model = { turns: [] as (readonly PlannedCall[])[] }

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

const generate = (prompt: readonly { role: string }[]) => {
  const turn = model.turns[prompt.filter(({ role }) => role === 'assistant').length]
  return {
    content: turn
      ? turn.map((call) => ({ type: 'tool-call', ...call, input: JSON.stringify(call.input) }))
      : [{ type: 'text', text: JSON.stringify(prompt.filter(({ role }) => role === 'tool')) }],
    finishReason: { unified: turn ? 'tool-calls' : 'stop' },
    usage,
    warnings: [],
  }
}

const shop: Record<string, (body: any) => unknown> = {
  '/model': generate,
  '/refunds': (refund) => (refunds.push(refund), 'refunded'),
  '/orders': ({ orderId }) => (lookups.push(orderId), 'found'),
}
export const service = {
  verdict: 'escalate',
  policyFaults: 0,
  networkFaults: 0,
  createFaults: [] as number[],
  readFaults: [] as number[],
  loseCreateResponse: false,
  createdStatus: 'pending',
  creates: 0,
  reads: 0,
  onAsk: undefined as ((question: Question) => Promise<void>) | undefined,
}

export const reset = (): void => {
  questions.clear()
  payloads.clear()
  refunds.length = 0
  lookups.length = 0
  Object.assign(service, {
    verdict: 'escalate',
    policyFaults: 0,
    networkFaults: 0,
    createFaults: [],
    readFaults: [],
    loseCreateResponse: false,
    createdStatus: 'pending',
    creates: 0,
    reads: 0,
    onAsk: undefined,
  })
}

export const answer = (question: Question, value: 'yes' | 'no'): void => {
  Object.assign(question, { status: 'answered', value })
}

export const until = async <T>(read: () => T | undefined | false): Promise<T> => {
  for (let attempt = 0; attempt < 200; attempt++) {
    const value = read()
    if (value) return value
    await new Promise((wake) => setTimeout(wake, 50))
  }
  throw new Error('Condition was not met in time')
}

const refused = (status: number) => Response.json({ error: 'refused' }, { status })

const create = async (body: Omit<Question, 'decisionId' | 'status' | 'value'>): Promise<Response> => {
  service.creates++
  if (service.networkFaults-- > 0) throw new TypeError('fetch failed')
  const fault = service.createFaults.shift()
  if (fault) return refused(fault)
  const decisionId = `decision-${body.idempotencyKey}`
  const payload = JSON.stringify(body)
  if ((payloads.get(decisionId) ?? payload) !== payload) return refused(409)
  payloads.set(decisionId, payload)
  const question = questions.get(decisionId) ?? { ...body, decisionId, status: service.createdStatus, value: null }
  questions.set(decisionId, question)
  if (service.loseCreateResponse) {
    service.loseCreateResponse = false
    return refused(503)
  }
  const response = Response.json({ decisionId, status: question.status, answered: false })
  await service.onAsk?.(question)
  return response
}

const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const { hostname, pathname } = new URL(request.url)
  if (hostname === 'shop.example.com') return Response.json(shop[pathname]!(await request.json()))
  if (hostname !== 'pushary.com') return realFetch(request)
  if (pathname.endsWith('/authorize')) {
    if (service.policyFaults-- > 0) return refused(503)
    return Response.json({ verdict: service.verdict, reason: null, rule: null, authorizationId: 'authorization-1' })
  }
  if (request.method === 'POST') return create(await request.json())

  const question = questions.get(decodeURIComponent(pathname.split('/').pop()!))
  if (request.method === 'DELETE') {
    if (question?.status === 'pending') question.status = 'cancelled'
    return Response.json({ decisionId: question?.decisionId, cancelled: true, status: question?.status })
  }
  service.reads++
  const fault = service.readFaults.shift()
  if (fault || !question) return refused(fault ?? 404)
  return Response.json({ ...question, type: 'confirm', answered: question.status === 'answered' })
}
