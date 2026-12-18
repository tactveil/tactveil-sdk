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
pnpm --filter @tactveil/sdk build
cd packages/sdk
pnpm pack
```

In your application, run `npm install /path/to/tactveil-sdk-0.1.0.tgz`. The workspace uses TypeScript source directly. The tarball uses compiled JavaScript.

## Usage

```ts
import { Tactveil } from "@tactveil/sdk";

const tactveil = new Tactveil("pk_live_…", { apiUrl: "https://tactveil.com" });
const { code } = await tactveil.signIn();                       // passkey prompt
const { authorization } = await tactveil.authorize({ action: "withdraw", payload });
```

React: `import { TactveilButton } from "@tactveil/sdk/react"`. Semaphore and FingerprintJS load lazily. Passkey sign-in can use an in-memory credential hint when browser storage is blocked. Private enrollment requires persistent storage.

Docs: [tactveil.com/docs](https://tactveil.com/docs). Verify our live signing keys: [tactveil.com/verify](https://tactveil.com/verify).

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
