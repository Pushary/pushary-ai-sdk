# @pushary/ai-sdk

Phone approvals for Vercel AI SDK agents. Your agent asks, your user taps Approve or Deny.

Let your users approve your Vercel AI SDK agent's tool calls from their phone. They tap Approve or Deny on a push titled with your product name, and the tool runs only after a yes.

Works with the Vercel AI SDK (`ai`) on Node.js. For other frameworks, see [all Pushary integrations](https://github.com/Pushary).

<p align="center">
  <img src="https://pushary.com/press/readme/builder-approval-light.png" alt="An AI finance agent asks its user on their phone to approve sending $300 to a vendor, with Approve, Deny and Deny with note" width="720" />
</p>

[Try an approval in your browser, no account needed](https://pushary.com/try?utm_source=github&utm_medium=readme&utm_campaign=readme_aeo_dec3&utm_content=pushary-ai-sdk) · [Vercel AI SDK docs](https://pushary.com/docs/agents/build/vercel-ai-sdk?utm_source=github&utm_medium=readme&utm_campaign=readme_aeo_dec3&utm_content=pushary-ai-sdk)

## Questions this answers

- **How do I add human approval to a Vercel AI SDK tool?** Follow [Gating a tool the model cannot skip](#gating-a-tool-the-model-cannot-skip). The tool waits for your user's answer before it runs.
- **Do my users need a Pushary account?** No. They install the free Pushary app and open your connect link once. They never sign up or pay.
- **What happens if the user doesn't answer?** A decline, an expired question or no answer at all keeps the tool from running.
- **Can Pushary call my user if they miss the push?** Yes, with a full-access key, once you turn on calls and they opt in. Pushary phones them, reads the approval and records their spoken yes or no. See [What your customer gets](#what-your-customer-gets).
- **Can I try it before signing up?** Yes. The [browser demo](https://pushary.com/try?utm_source=github&utm_medium=readme&utm_campaign=readme_aeo_dec3&utm_content=pushary-ai-sdk) needs no account, and `node examples/refund.mjs` runs the real AI SDK approval callback locally with no key. Real phone delivery needs a Pushary Partner plan, from $99 a month.

[Integration guide](https://pushary.com/human-in-the-loop-vercel-ai-sdk?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=guide) · [Connect your customer’s phone](https://pushary.com/sign-up?from=agent&plan=partner&utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=partner-start) · [Report a problem](https://github.com/Pushary/pushary-ai-sdk/issues)

[![CI](https://github.com/Pushary/pushary-ai-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/Pushary/pushary-ai-sdk/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@pushary/ai-sdk)](https://www.npmjs.com/package/@pushary/ai-sdk)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## What you need

- A Pushary Partner plan, from $99 a month. [Start the trial](https://pushary.com/sign-up?from=agent&plan=partner&utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=partner-start).
- An API key from [Partner onboarding](https://pushary.com/onboarding/partner?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=partner-start), set as `PUSHARY_API_KEY`.
- Your users install the free Pushary app ([iPhone](https://apps.apple.com/us/app/pushary/id6785677563), [Android](https://play.google.com/store/apps/details?id=com.pushary.app)). They never sign up or pay.
- No phone at hand? Test with a [sandbox key](https://pushary.com/docs/agents/embed-testing?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=guide#api-sandbox) in place of the live one. Any plan or trial can make one. A simulator answers right away, with yes or the first option, and nobody gets a notification. Leave out the `enroll` call: a sandbox key can't connect a customer.

## What your customer gets

1. They open your connect link once. It shows your product's name and logo and connects their phone.
2. When your agent wants a gated tool, a push notification titled with your product name arrives, such as **Acme needs your approval**.
3. They approve, decline, pick an option or type an answer. Your code gets the answer. A decline, an expired question or no answer at all keeps the tool from running.

**Miss the push and Pushary calls them.** With a full-access key, turn on calls and confirm your brand name in your Pushary dashboard under **Calls**. A yes-or-no approval your customer leaves unanswered then rings their phone: "Hi Sam, this is Pushary calling for Acme." They answer out loud, and your code gets the answer as if they had tapped it. They opt in first: they turn calls on in the Pushary app and confirm their number on a free test call. A key bound to one customer never places a call. The call rings 2 minutes after the decision opens unless you set another delay. Outside the customer's calling hours (8 to 21 by default) it waits for the next window if the decision is still open then, and past their daily call limit it does not ring. With about 20 seconds of ringing and up to 3 minutes of talk, the decision must stay open, and your code must still take the answer, for at least 6 minutes after it opens. A request-time gate that times out first never hears the call, so use [delayed customer answers](#delayed-customer-answers) when you want calls. Partner Launch, Growth and Scale include 30, 300 and 1,000 call minutes a month, metered past that up to a monthly spend cap you set. Calls start once your Partner plan is paid. [How calls work](https://github.com/Pushary/pushary-server#ring-the-end-user-when-nobody-answers)

Pushary hosts the phone delivery, the decision record and the [audit log](https://pushary.com/docs/agents/audit-log?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme). Your app keeps its own sign-in, the AI SDK messages and the tool's execution.

## Quick start

```bash
npm i @pushary/ai-sdk ai zod
```

```ts
import { generateText, stepCountIs } from 'ai'
import { createPusharyTools, enroll } from '@pushary/ai-sdk'

const { universalLink } = await enroll({ apiKey: process.env.PUSHARY_API_KEY! }, user.id)
// Once per user: show universalLink as a button or QR code.

const { text } = await generateText({
  model: 'openai/gpt-4o',
  tools: createPusharyTools({ apiKey: process.env.PUSHARY_API_KEY!, externalId: user.id }),
  stopWhen: stepCountIs(10),
  prompt: 'Ask the customer which order they need help with.',
})
```

The agent gets an `askHuman` tool. When it calls it, the person gets a push notification and approves, declines, picks an option, or types an answer from their phone. The tool waits until they reply, then hands the model a clear result. Cache the fact that a user enrolled, not the link itself: it is single-use.

Use `createPusharyTools` when your agent should ask a question. Use `pusharyApproval` (below) when a tool must not run without a yes. On iPhone, yes or no questions can be answered from the lock screen. Choices and typed answers open the app. Legacy web links remain available.

The AI SDK's own approval docs: [Tools and tool calling](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling).

## Try it before signing up

[Open the no-signup browser demo](https://pushary.com/try?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=demo).
It demonstrates a human approval with an open phone page and temporary state;
it does **not** demonstrate push delivery or durable production storage.

For a local example using the real AI SDK approval callback:

```bash
git clone https://github.com/Pushary/pushary-ai-sdk.git
cd pushary-ai-sdk
npm install
npm run build
node examples/refund.mjs
```

Use Node.js 22 and AI SDK 7 (installed by this repo). No account, card, API key, or model provider is needed for this simulation.
It checks all three outcomes:

```text
yes: executed (simulated refund)
no: blocked (simulated refund)
unanswered: blocked (simulated refund)
```

[Read the example and try a real phone approval](examples/README.md).
The integration code is MIT-licensed; real phone delivery uses the hosted Pushary service and requires Partner access.

[Get help or contribute an example](CONTRIBUTING.md).

## Behavior that matters

- **No answer means no.** A declined, expired, or unanswered `confirm` is reported to the model as "not approved, do not proceed." Approval only happens on an explicit yes.
- **Bounded wait.** Each ask waits up to 55 seconds by default (`timeoutMs`). A later answer does not restart that completed request. For delayed answers, use the saved-message recipe below or your existing workflow runner.
- **One question per call.** Every tool call gets its own question, even when the model repeats a tool call id from an earlier conversation. To reuse the answers when you replay a run, pass `sessionId`.

## Gating a tool the model cannot skip

`createPusharyTools` gives the model a tool it chooses to call. That is right for
"go ask someone about this", and wrong for "this must not happen without a yes",
because a model that does not want to be interrupted can decline to call it.

For an enforced gate, use `pusharyApproval()` in the AI SDK's own `toolApproval`.
The SDK evaluates it before the tool executes, so there is no path around it:

```ts
import { generateText } from 'ai'
import { pusharyApproval } from '@pushary/ai-sdk'

const { text } = await generateText({
  model: 'openai/gpt-4o',
  tools: { issueRefund, lookupOrder },
  // only issueRefund asks a human; lookupOrder runs untouched
  toolApproval: pusharyApproval({ externalId: user.id, tools: ['issueRefund'] }),
  prompt: 'Refund order 1234.',
})
```

Drop `tools` to gate every call. For the per-tool form:

```ts
import { pusharyToolApproval } from '@pushary/ai-sdk'

const { text } = await generateText({
  model: 'openai/gpt-4o',
  tools: { issueRefund, lookupOrder },
  toolApproval: {
    issueRefund: pusharyToolApproval({ toolName: 'issueRefund', externalId: user.id }),
  },
  prompt: 'Refund order 1234.',
})
```

A denial, an expiry, or nobody answering all come back denied and the tool does not
run.

Every tool call gets its own question, even when the model repeats a tool call id from
an earlier conversation, as Kimi does with ids like `functions.refund:0`. If your app
replays a run, for example from saved messages after a crash, the person is asked again.
Pass `sessionId` to reuse the answers that run already got. Use an id that belongs to
that one run, not to the chat or the customer.

For a multi-tenant product, resolve the end-user per call:

```ts
toolApproval: pusharyApproval({ externalId: (call) => ownerOf(call.input) })
```

Use `ai@7` for the `toolApproval` gate examples above. This API is absent from
`ai@5.0.0` and `ai@6.0.0`; the package's `ai >= 5.0.0` peer range also serves the
basic ask tool, which works from `ai@5` on.

## Durable agents with WorkflowAgent

`WorkflowAgent` from `@ai-sdk/workflow` keeps an agent running across restarts, and on Vercel across deployments. With `pusharyWorkflowApproval`, the agent asks, sleeps until your user answers, up to 24 hours, and then continues. That leaves time for a phone call when they miss the push.

```bash
npm i @pushary/ai-sdk "@ai-sdk/workflow@^2.0.105" workflow@5 ai zod
```

It needs `@ai-sdk/workflow` 2.0.105 or later. Earlier versions ignore `toolApproval` and run the tool without asking.

```ts
import { WorkflowAgent } from '@ai-sdk/workflow'
import { pusharyWorkflowApproval } from '@pushary/ai-sdk/workflow'

export async function refundAgent(customerId: string, prompt: string) {
  'use workflow'

  const agent = new WorkflowAgent({
    model: 'anthropic/claude-sonnet-5.5',
    tools: { issueRefund, lookupOrder },
    toolApproval: pusharyWorkflowApproval({
      externalId: customerId,
      tools: ['issueRefund'],
      publicUrl: 'https://app.example.com',
    }),
  })
  const { text } = await agent.generate({ prompt })
  return text
}
```

Create the gate inside your workflow function. It reads `PUSHARY_API_KEY` from the environment, so the key never enters the run's history.

`publicUrl` is the public address of your app. With it, the agent continues as soon as your user answers. Without it, the run checks on a timer: after 5 seconds at first, then with growing gaps of up to 15 minutes. It takes no path. On Vercel, use your production domain. Deployment addresses are often protected, and then the answer waits for the timer. The callback only wakes the run, which reads the answer from Pushary itself, so a forged request approves nothing.

| Option | What it does |
|---|---|
| `externalId` | Your own id for the person who decides, or a function of the tool call. Required. |
| `tools` | Only ask about these tools. Without it, every tool call asks. |
| `question`, `subject` | Build the question and the action details from the tool call. |
| `expiresInSeconds` | How long they have, from 60 to 86400. Default 86400, one day. |
| `publicUrl` | Continue at once when they answer. |
| `policy`, `agentName`, `requireReachable`, `fallback` | The same as in `pusharyApproval`. |

- A no, silence and a stopped agent all keep the tool from running, and the model reads why.
- Every tool call gets its own question. A retried step never asks twice.
- A stop from your Pushary dashboard is seen at the next check. With `publicUrl` that can take up to an hour, and the tool does not run meanwhile.
- If the messages you pass in already contain an approved tool call, `WorkflowAgent` checks it twice, so the person is asked twice.
- Outside Vercel, let waiting runs finish before you upgrade this package.
- If Pushary refuses the question or stays unreachable for several minutes while asking, the run fails and the tool does not run.
- If you cancel the run, the question stays on the phone until it expires. Its answer then does nothing.

## Runtime and approval boundaries

Set `policy: false` when a person must always decide. A trusted `subject` resolver can provide the action target, parameters, and presentation. Recipient identity comes from your authenticated application, never from model-supplied arguments. With a `sessionId`, a replayed call keeps its review only while the recipient and complete proposed action remain identical.

Run `npm run build` then `node examples/refund.mjs` for a real AI SDK 7 execution with simulated approval responses; `--live` enrolls your test phone while the refund remains simulated. This request-time gate is bounded by its timeout. For answers arriving later, persist the AI SDK's pending approval and messages in your application and resume them only after verifying the matching decision. For a durable runner, use [WorkflowAgent](#durable-agents-with-workflowagent).

Version `0.3.0` requires server SDK 2.1. The basic ask tool retains `ai >=5` and Node.js 18 as its minimum metadata; follow the runtime requirements of your installed AI SDK version. The enforced `toolApproval` API requires AI SDK 7 and Node.js 22 or later. The delayed SQLite recipe needs Node.js 22.13 or later (tested on 24.3 with `ai@7.0.66`); the broader peer range is not a claim that every version was tested. Do not assume nested subagent tools support the same approval API. Upgrade alongside server SDK 2.1 and finish old pending operations on their original version, because approval keys now bind the full action.

## Delayed customer answers

The [SQLite reference recipe](examples/DELAYED-REVIEWS.md) saves AI SDK's native approval messages before asking the customer, reads the authoritative answer later, and resumes only the saved call. It includes atomic worker claims, exact customer/action binding, durable outputs and uncertain-execution recovery. No hosted scheduler is required.

Run `npm run test:restart` with Node.js 22.13 or later (tested on 24.3) to check fresh-process recovery, duplicate workers and crash handling using a simulated API. Examples are included in the npm package. The delayed recipe requires AI SDK 7; confirm/select/input in the existing ask tool remain request-time interactions.

## API

### `createPusharyTools(config)`

`config`: `{ apiKey, externalId, agentName?, timeoutMs?, baseUrl?, fallback?, sessionId? }`. `fallback` also asks a backup person if the end user has not answered, for example `{ team: { targetKind: 'role', targetRole: 'admin' }, afterSeconds: 300 }`. `sessionId` is your own id for one run: pass it to reuse the answers that run already got when you replay it. Returns `{ askHuman }`, a tool you pass to `generateText` / `streamText`. Merge it with your own tools:

```ts
tools: { ...createPusharyTools({ apiKey, externalId }), ...myOtherTools }
```

### `enroll(config, externalId)`

`config`: `{ apiKey, baseUrl? }`. Returns `{ token, deepLink, universalLink, expiresInSeconds }`.

## Under the hood

This package is a thin binding over the shared adapter kernel in [`@pushary/server`](https://www.npmjs.com/package/@pushary/server) (`@pushary/server/adapters`), which every Pushary framework adapter is built on. Use `@pushary/server` directly for any framework, `@pushary/server/adapters` to write your own adapter, or the Pushary MCP server to wire agents up with no code at all. See the [adapters guide](https://pushary.com/docs/agents/adapters?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme).

MIT

## Example

A runnable example is in [`examples/`](examples).

## Links

- [Human in the loop for the Vercel AI SDK](https://pushary.com/human-in-the-loop-vercel-ai-sdk?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme): what your customer sees, with the full example.
- [Vercel AI SDK guide](https://pushary.com/docs/agents/build/vercel-ai-sdk?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme) in the Pushary docs.
- [Partner plan](https://pushary.com/partners?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme), from $99 a month. All plans are on the [pricing page](https://pushary.com/pricing?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme).
- [Browser demo](https://pushary.com/try?utm_source=github&utm_medium=oss-adapter&utm_campaign=pushary-ai-sdk&utm_content=readme) of one approval.
- Other adapters: [Mastra](https://github.com/Pushary/pushary-mastra), [LangGraph](https://github.com/Pushary/pushary-langgraph), [OpenAI Agents SDK](https://github.com/Pushary/pushary-openai-agents).
