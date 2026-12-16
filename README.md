# @tactveil/sdk

Browser SDK for Tactveil: passkey sign-up and sign-in, per-action approvals, private (zero-knowledge) authorization and consent-gated device risk.

[![CI](https://github.com/tactveil/tactveil-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/tactveil/tactveil-sdk/actions/workflows/ci.yml) [![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-a7b2ff)](LICENSE)

Part of [Tactveil](https://tactveil.com). Developed in the [tactveil/tactveil](https://github.com/tactveil/tactveil) monorepo (`packages/sdk`); this repository carries that folder's history.

## Install

Not on npm yet. Install from GitHub:

```bash
npm install github:tactveil/tactveil-sdk
```

The package ships TypeScript source; Node.js 24.7+ runs it directly, and bundlers compile it.

## Usage

```ts
import { Tactveil } from "@tactveil/sdk";

const tactveil = new Tactveil("pk_live_…", { apiUrl: "https://tactveil.com" });
const { code } = await tactveil.signIn();                       // passkey prompt
const { authorization } = await tactveil.authorize({ action: "withdraw", payload });
```

React: `import { TactveilButton } from "@tactveil/sdk/react"`. The core bundle is about 4.5 KB gzipped; Semaphore and FingerprintJS load lazily, only when used.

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
