# Changelog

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
