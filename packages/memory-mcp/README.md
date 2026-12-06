# Memory API docs server (hosted only)

The Memory API's developer documentation for coding assistants, served by the hosted docs endpoint at `https://developers.foreverlearning.ai/mcp/memory`. It is part of the hosted-docs artifact (`scripts/prepare-hosted.mjs`) and is not published as an npm package.

- **Tools:** `memory_guide`, `memory_contract`, `memory_kit`, `memory_starter_file`, `memory_search`. Docs only: no key, and no request to the API.
- **Resources:** `memory://guide`, `memory://guide/{topic}`, `memory://page/{page}`, `memory://contract/{file}`, `memory://snapshot`.
- **Snapshot:** `snapshot/memory-docs.json`, built by `npm run snapshot -- --docs <developer site>`. A dry snapshot read from a local build of the site carries `"dry": true`, and the hosted artifact refuses it unless it is built as a dry artifact on purpose.
- **Kits:** only kits whose pages the developer site publishes. An unpublished kit is never named.
- **Drift:** `npm run drift` compares the bundled snapshot with the developer site.

Every file in `src/` except `product.ts` is the same as in `packages/safety-mcp` (`test/shared.test.ts` checks it).
