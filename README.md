# @tactveil/sdk

Browser SDK for Tactveil: passkey sign-up and sign-in, per-action approvals, private (zero-knowledge) authorization and consent-gated device risk.

[![CI](https://github.com/tactveil/tactveil-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/tactveil/tactveil-sdk/actions/workflows/ci.yml) [![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-a7b2ff)](LICENSE)

Part of [Tactveil](https://tactveil.com). Developed in the [tactveil/tactveil](https://github.com/tactveil/tactveil) monorepo (`packages/sdk`); this repository carries that folder's history.

## Install

Until the npm release, use Node.js 26 and pnpm 11 to build a JavaScript package with declarations from the monorepo.

```bash
git clone https://github.com/tactveil/tactveil.git
cd tactveil
pnpm install --frozen-lockfile
cd packages/sdk
pnpm pack
```

In your application, run `npm install /path/to/tactveil-sdk-0.2.0.tgz`. Packing rebuilds the generated `dist` directory from source. The tarball exports JavaScript and TypeScript declarations.

## Usage

```ts
import { Tactveil } from "@tactveil/sdk";

const tactveil = new Tactveil("pk_live_…", { apiUrl: "https://tactveil.com" });
const { code } = await tactveil.signIn();                       // passkey prompt
const { authorization } = await tactveil.authorize({ action: "withdraw", payload });
```

React: `import { TactveilButton } from "@tactveil/sdk/react"`. Semaphore and FingerprintJS load lazily. Passkey sign-in can use an in-memory credential hint when browser storage is blocked. Private enrollment requires persistent storage.

Docs: [tactveil.com/docs](https://tactveil.com/docs). Verify our live signing keys: [tactveil.com/verify](https://tactveil.com/verify).

## Request failures

A timeout can occur after the service accepted a request. The SDK sends each request once. Check the outcome before repeating a one-time operation. Inspect `code` for `timeout`, `network_error` or `invalid_response`. Use `requestId` to correlate logs. If a response body is interrupted after the headers arrive, the SDK keeps the ID from `X-Request-ID` when available. Browser access to response headers depends on CORS.

## Development

```bash
npm install
npm run typecheck
npm test
```

## Security

Report vulnerabilities privately: [Security → Report a vulnerability](https://github.com/tactveil/tactveil/security/advisories/new).

## License

[Apache-2.0](LICENSE)
