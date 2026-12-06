# Safety API docs server (hosted only)

The Safety API's developer documentation for coding assistants, served by the hosted docs endpoint at `https://developers.foreverlearning.ai/mcp/safety`. It is part of the hosted-docs artifact (`scripts/prepare-hosted.mjs`) and is not published as an npm package.

- **Tools:** `safety_guide`, `safety_contract`, `safety_kit`, `safety_starter_file`, `safety_search`. Docs only: no key, and no request to the API.
- **Resources:** `safety://guide`, `safety://guide/{topic}`, `safety://page/{page}`, `safety://contract/{file}`, `safety://snapshot`.
- **Snapshot:** `snapshot/safety-docs.json`, built by `npm run snapshot -- --docs <developer site>`. A dry snapshot read from a local build of the site carries `"dry": true`, and the hosted artifact refuses it unless it is built as a dry artifact on purpose.
- **Kits:** only kits whose pages the developer site publishes. An unpublished kit is never named.
- **Drift:** `npm run drift` compares the bundled snapshot with the developer site.

Every file in `src/` except `product.ts` is the same as in `packages/memory-mcp` (`test/shared.test.ts` checks it).
