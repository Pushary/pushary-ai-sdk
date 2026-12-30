# Changelog

## 0.6.1

TypeScript projects that compile to CommonJS now get this package's CommonJS types. Before, `tsc` with `moduleResolution` `node16` or `nodenext` stopped with error TS1479. Use it with `@pushary/server` 2.30.2 or later, and keep `skipLibCheck` on, because the types of `ai` have the same problem. No code changes.

## 0.6.0

`pusharyWorkflowApproval` from `@pushary/ai-sdk/workflow`: gate a `WorkflowAgent` on a real person. The run sleeps until they answer, up to 24 hours, and survives restarts. Needs `@ai-sdk/workflow` 2.0.105 or later, because earlier versions ignore `toolApproval` and run the tool without asking, and `workflow` 5. Nothing changes for existing imports, and `workflow` is an optional peer dependency.

## 0.5.2

Security: an earlier yes can no longer approve a new tool call that arrives with the same id. Some models repeat tool call ids. Kimi names a call `functions.refund:0` or `refund:0`, so a second conversation can bring back the same id for the same action. Pushary then returned the stored answer: nobody was asked, and after a yes the tool ran. If your agent uses such a model, upgrade now.

- Affected: `pusharyApproval` and `pusharyToolApproval` without a `sessionId`, from 0.2.0 to 0.5.1, and the `askHuman` tool from `createPusharyTools`, from 0.1.1 to 0.5.1. The person, the tool and the input had to match. Before 0.3.0 the input did not have to. A stored answer lasts as long as the decision is kept on Partner Launch, Growth and Scale, and 24 hours on other plans.
- Also affected, with any model: `askHuman` in 0.1.0. It reused an answer when the person, the question and the number of messages were the same.
- Not affected otherwise: agents that only use OpenAI, Anthropic or Google models. Those give every call a unique id.
- Every tool call now gets its own question unless you pass a `sessionId`.
- `createPusharyTools` takes `sessionId` too.
- If your app replays a run, for example from saved messages or in a durable workflow, the person is now asked again. Pass `sessionId` to reuse the answers that run already got. Use an id that belongs to that one run, not to the chat or the customer.

## 0.5.1

README: if your customer misses the push, Pushary can call them and take a spoken yes or no, with the call minutes each Partner tier includes. The package description says so too. No code changes.

## 0.5.0

`fallback` option: also ask a backup person (one end user or a team role or member) if the end user has not answered after `afterSeconds`. Whoever answers first decides. Off unless set; a rule's fallback still applies without it. Requires @pushary/server 2.19.0.

## 0.4.0

An agent stopped in Pushary is told it was stopped. Nothing is approved. `stopped` is a new status: an exhaustive switch on it needs one more case. Needs `@pushary/server` 2.7.0.

## 0.3.2

README: what you get after you sign in, plans, and links to the integration's pages. No code changes.

## 0.3.1

The README and the package description now lead with what the package does: your agent asks, your user taps Approve or Deny on their phone. No code changes.

## 0.3.0

**Customer reviews for AI SDK tools.**

Use the ask tool for confirm, choice and text questions, and the AI SDK 7 approval gate for enforced permission. Recipient and action bindings survive exact retries; changed input requires a new review.

The saved-message recipe demonstrates delayed answers with application-owned SQLite coordination and execution receipts. The request-time helper still has a bounded wait.

Requires the shared Pushary SDK 2.1. Finish existing pending operations on their original SDK version before upgrading. The adapter is MIT-licensed; real phone delivery uses the hosted Partner service.

[Run or adapt the example](https://github.com/Pushary/pushary-ai-sdk/blob/main/examples/README.md).
