import { randomUUID } from 'node:crypto'

const sessionByCall = new WeakMap<object, string>()

export const sessionOf = (call: object, sessionId: string | undefined): string => {
  if (sessionId && String(sessionId).trim()) return sessionId
  const session = sessionByCall.get(call) ?? randomUUID()
  sessionByCall.set(call, session)
  return session
}
