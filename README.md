# @tactveil/sdk

Browser SDK for Tactveil: passkey sign-up and sign-in, per-action approvals, private (zero-knowledge) authorization and consent-gated device risk.

[Documentation](https://tactveil.com/docs) · [Source](https://github.com/tactveil/tactveil-sdk) · [CI](https://github.com/tactveil/tactveil-sdk/actions/workflows/ci.yml) · [npm publisher](https://www.npmjs.com/~tactveil)

## Install

```bash
npm install @tactveil/sdk
```

## Usage

Create a [project](https://tactveil.com/signup), allow your application origin and use its publishable key. Call `signUp()` for a new account. For a returning user, call `signIn()` from a user action and send the code to [your backend](https://github.com/tactveil/tactveil-server).

```ts
import { Tactveil } from "@tactveil/sdk";

const tactveil = new Tactveil(publishableKey);
const { code } = await tactveil.signIn();
// Exchange code on your backend. For a separate approval, supply the intended payload.
const { authorization } = await tactveil.authorize({ action: "withdraw", payload });
```

React: `import { TactveilButton } from "@tactveil/sdk/react"`. Semaphore and FingerprintJS load lazily. Passkey sign-in can use an in-memory credential hint when browser storage is blocked. Private enrollment requires persistent storage.

[Try the playground](https://tactveil.com/playground) · [Verify signing keys](https://tactveil.com/verify) · [API reference](https://tactveil.com/api/openapi)

## Request failures

A timeout can occur after the service accepted a request. The SDK sends each request once. Check the outcome before repeating a one-time operation. Inspect `code` for `timeout`, `network_error` or `invalid_response`. Use `requestId` to correlate logs. If a response body is interrupted after the headers arrive, the SDK keeps the ID from `X-Request-ID` when available. Browser access to response headers depends on CORS.

## Development

From a checkout of this package, use Node.js 26 and run the following commands.

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Security

Use the [private reporting instructions](https://github.com/tactveil/tactveil/blob/main/SECURITY.md).

## License

[Apache-2.0](https://github.com/tactveil/tactveil-sdk/blob/main/LICENSE)
