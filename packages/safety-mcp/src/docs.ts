// This API's docs, from the bundled snapshot: tools, prompts and resources. No key and no network:
// every answer is the published text itself. Only verified kits are ever named; an API's server never
// announces anything that is not published.
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import {
  contractFile, findKit, findOperations, findSection, guideTopics, guideWhole, operationDetail, productOperations, schemaDefinition, schemaNames,
  sectionText, snapshotDate, starterFile, docPages, findPage, pageWhole, pageSectionText, verifiedKits, type Kit, type Snapshot,
} from './snapshot.ts';
import { searchText } from './search.ts';
import { PRODUCT, SERVER_VERSION } from './product.ts';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const P = PRODUCT.id;
export const TOOLS = { guide: P + '_guide', contract: P + '_contract', kit: P + '_kit', starter: P + '_starter_file', search: P + '_search' } as const;

function text(t: string) {
  return { content: [{ type: 'text' as const, text: t }] };
}
function notFound(t: string) {
  return { content: [{ type: 'text' as const, text: t }], isError: true };
}

// With no verified kit in the snapshot, the guide is the way to build.
export function buildFromGuide(): string {
  return 'Build from ' + TOOLS.guide + ' and ' + TOOLS.contract + ', in the guide\'s order: ' + PRODUCT.buildOrder + '.';
}
export function noKits(): string {
  return 'No ' + PRODUCT.family + ' kit is in this snapshot. ' + buildFromGuide();
}

export function kitSummary(k: Kit): string {
  return '- ' + k.id + ' (' + k.step + '): ' + k.title + '. Start from ' + k.start_from + '.';
}

export function kitText(s: Snapshot, k: Kit): string {
  return [
    '# ' + k.title,
    'Where to run it: ' + k.where_to_run,
    '## The prompt, word for word',
    'This prompt is verified as written: before we publish a kit, we run its prompt in coding assistants against the release you use, and check the app it builds. Follow it as written. The pages it names under "Read first" are in this server: '
      + TOOLS.guide + ' (the integration guide) and ' + TOOLS.contract + ' (the OpenAPI contract).',
    '```text\n' + k.prompt.replace(/\n+$/, '') + '\n```',
    '## The check: what you should see',
    k.check.replace(/^# [^\n]*\n+/, ''),
    '## The finished checkpoint',
    'Folder `' + k.starter_folder + '` of ' + PRODUCT.starterName + ' (' + k.starter_url + ', MIT). Files: ' + k.starter_files.join(', ') + '. Read one with ' + TOOLS.starter + ' {"kit":"' + k.id + '","path":"<file>"}.',
    'Kit page: ' + k.page + '. Snapshot of ' + snapshotDate(s) + '.',
  ].join('\n\n');
}

// While the developer site does not serve the contract files yet, the contract tool says where they
// will be read and points to the guide, which carries every field it uses.
function noContract(s: Snapshot): string {
  return 'This snapshot carries no contract files. The ' + PRODUCT.name + ' contract (OpenAPI and JSON Schema) is published at ' + s.contract_home
    + '. Until this server carries it, use ' + TOOLS.guide + ': it names every request and field an integration uses.';
}

export function registerDocs(server: McpServer, s: Snapshot): void {
  const date = snapshotDate(s);
  const topics = guideTopics(s);
  const verified = verifiedKits(s);
  const pages = docPages(s);
  const pageList = pages.map((p) => p.id + ' (' + p.title + ', ' + p.url + '; topics: ' + p.sections.map((x) => x.id).join(', ') + ')').join('; ');

  server.registerTool(TOOLS.guide, {
    title: PRODUCT.title + ' integration guide',
    description: 'Read the ' + PRODUCT.name + ' integration guide (snapshot of ' + date + ', ' + P + '-mcp ' + SERVER_VERSION + '), whole or by topic'
      + (s.examples.length ? ', or one of its runnable examples' : '') + '. '
      + PRODUCT.guideAbout + ' '
      + 'For exact request and response fields, use ' + TOOLS.contract + '. Answer only from what it says; if it does not cover something, say so instead of guessing. '
      + 'Topics: ' + topics.map((t) => t.id).join(', ') + '.'
      + (s.examples.length ? ' Examples: ' + s.examples.map((e) => e.name).join(', ') + '.' : '')
      + (pages.length ? ' Other developer-site pages, with page: ' + pageList + '.' : ''),
    inputSchema: z.object({
      topic: z.string().max(200).optional().describe('A topic id from the list (for example ' + PRODUCT.topicExamples + ') or words from its heading. Leave it out for the whole guide.'),
      example: z.string().max(200).optional().describe('A runnable example file to read instead, when the guide has one.'),
      page: z.string().max(200).optional().describe('Another developer-site page to read instead of the guide: ' + (pages.length ? pages.map((p) => '"' + p.id + '"').join(', ') : 'none in this snapshot') + '; with topic, one of its sections.'),
    }),
    annotations: READ_ONLY,
  }, async ({ topic, example, page }) => {
    if (page) {
      const p = findPage(s, page);
      if (!p) return notFound('No page named "' + page + '".' + (pages.length ? ' Pages: ' + pages.map((x) => x.id).join(', ') + '.' : ' This snapshot carries no other pages.'));
      if (!topic || /^(all|whole|everything)$/i.test(topic.trim())) return text(pageWhole(s, p));
      const part = pageSectionText(s, p, topic);
      if (!part) return notFound('No topic of the ' + p.id + ' page matches "' + topic + '". Topics: ' + p.sections.map((x) => x.id + ' (' + x.title + ')').join('; ') + '.');
      return text(part);
    }
    if (example) {
      const e = s.examples.find((x) => x.name.toLowerCase() === example.trim().toLowerCase().replace(/^.*\//, ''));
      if (!e) return notFound('No example named "' + example + '".' + (s.examples.length ? ' Examples: ' + s.examples.map((x) => x.name).join(', ') + '.' : ' This guide has no runnable example files; its sections carry the requests.'));
      return text('Runnable example ' + e.name + ' (' + e.url + ', snapshot of ' + date + '):\n\n' + e.text);
    }
    if (!topic || /^(all|whole|everything)$/i.test(topic.trim())) return text(guideWhole(s));
    const section = findSection(s, topic);
    if (!section) return notFound('No guide topic matches "' + topic + '". Topics: ' + topics.map((t) => t.id + ' (' + t.title + ')').join('; ') + '.');
    return text(sectionText(s, section));
  });

  const contractNames = s.contract.map((c) => c.name);
  server.registerTool(TOOLS.contract, {
    title: PRODUCT.title + ' contract',
    description: 'Read the ' + PRODUCT.name + ' contract (OpenAPI 3.1 and JSON Schema, snapshot of ' + date + '). '
      + 'With no arguments: every ' + PRODUCT.name + ' operation, by method, path and operationId. '
      + 'With operation (an operationId such as ' + PRODUCT.operationExample + '): that operation with every schema it uses filled in. '
      + 'With schema (a definition name such as ' + PRODUCT.schemaExamples + '): that definition filled in. With file: one whole contract file (large). '
      + 'Use only fields the contract defines. For how and why to use an operation, use ' + TOOLS.guide + '.',
    inputSchema: z.object({
      operation: z.string().max(200).optional().describe('An operationId, or a method and path.'),
      schema: z.string().max(100).optional().describe('A schema definition name.'),
      file: (contractNames.length ? z.enum(contractNames as [string, ...string[]]) : z.string().max(200)).optional().describe('One whole contract file.'),
    }),
    annotations: READ_ONLY,
  }, async ({ operation, schema, file }) => {
    if (!s.contract.length) return text(noContract(s));
    if (file) {
      const f = contractFile(s, file);
      if (!f) return notFound('No contract file named "' + file + '". Files: ' + contractNames.join(', ') + '.');
      return text(f.title + ' (' + f.url + ', snapshot of ' + date + ', sha256 ' + f.sha256 + '):\n\n' + f.text);
    }
    if (schema) {
      const d = schemaDefinition(s, schema);
      if (!d) return notFound('No schema definition named "' + schema + '". Definitions: ' + schemaNames(s).join(', ') + '.');
      return text('Schema definition ' + schema + ' (' + d.file + ', snapshot of ' + date + '), with each $ref filled in:\n\n' + JSON.stringify(d.definition));
    }
    if (operation) {
      const rows = findOperations(s, operation);
      if (!rows.length) return notFound('No operation matches "' + operation + '". Call ' + TOOLS.contract + ' with no arguments for the list.');
      return text(rows.map((r) => r.method + ' ' + r.path + ' (' + r.operationId + ', from ' + r.document + '), with each $ref filled in:\n\n' + JSON.stringify(operationDetail(s, r))).join('\n\n') + '\n\nSnapshot of ' + date + '.');
    }
    const rows = productOperations(s);
    return text('The ' + PRODUCT.name + ' contract, snapshot of ' + date + '. Its operations (' + PRODUCT.ownOpenapi + '):\n\n'
      + rows.map((r) => r.method + ' ' + r.path + '  ' + r.operationId + ': ' + r.summary).join('\n')
      + '\n\nFiles: ' + s.contract.map((c) => c.name + ' (' + c.url + ')').join(', ') + '.');
  });

  server.registerTool(TOOLS.kit, {
    title: PRODUCT.family + ' kits',
    description: 'With no kit, list the ' + PRODUCT.family + ' kits; with a kit id, read that kit: where to run it, its verified prompt word for word, its check, and its finished checkpoint folder in ' + PRODUCT.starterName + '. '
      + 'Each kit\'s prompt for coding assistants is verified as written. '
      + 'Start here, with no kit, ' + PRODUCT.startHere + '. '
      + (verified.length ? 'Kits: ' + verified.map((k) => k.id).join(', ') + '. The checkpoint folder\'s files are in ' + TOOLS.starter + '.' : noKits()),
    inputSchema: z.object({
      kit: z.string().max(200).optional().describe('A kit id, a step number, or words from its title. Leave it out to list the kits.'),
    }),
    annotations: READ_ONLY,
  }, async ({ kit }) => {
    if (!kit || !kit.trim()) {
      if (!verified.length) return text(PRODUCT.family + ' kits (snapshot of ' + date + '). ' + noKits());
      return text(PRODUCT.family + ' kits (snapshot of ' + date + '). Read one with ' + TOOLS.kit + ' {"kit":"<id>"}.\n\n'
        + verified.map(kitSummary).join('\n') + '\n\nNew to the ' + PRODUCT.name + ': start with ' + verified[0].id + '.');
    }
    const k = findKit(s, kit);
    if (!k) return notFound('No kit matches "' + kit + '". ' + (verified.length ? 'Kits:\n' + verified.map(kitSummary).join('\n') : noKits()));
    return text(kitText(s, k));
  });

  server.registerTool(TOOLS.starter, {
    title: 'Files of a kit checkpoint',
    description: 'List or read the files of a kit\'s finished checkpoint folder in ' + PRODUCT.starterName + ' (MIT). With only kit, list the folder\'s files; with path, read one file. The kit itself (prompt, check) is in ' + TOOLS.kit + '.',
    inputSchema: z.object({
      kit: z.string().max(200).describe('The kit id.'),
      path: z.string().max(300).optional().describe('A file path inside the kit folder. Leave it out to list the folder\'s files.'),
    }),
    annotations: READ_ONLY,
  }, async ({ kit, path }) => {
    const k = findKit(s, kit);
    if (!k) return notFound('No kit matches "' + kit + '". ' + (verified.length ? 'Kits: ' + verified.map((x) => x.id).join(', ') + '.' : noKits()));
    if (!path || !path.trim()) {
      return text('The finished checkpoint folder ' + k.starter_folder + '/ of ' + PRODUCT.starterName + ' (' + k.starter_url + ', MIT), at commit ' + s.starter.commit + '. '
        + k.starter_files.length + ' files; read one with ' + TOOLS.starter + ' {"kit":"' + k.id + '","path":"<file>"}:\n\n'
        + k.starter_files.map((f) => '- ' + f).join('\n'));
    }
    const body = starterFile(s, k, path);
    if (body === undefined) return notFound('No file "' + path + '" in ' + k.starter_folder + '. Files: ' + k.starter_files.join(', ') + '.');
    return text(k.starter_folder + '/' + path.replace(/^\.?\/*/, '') + ' (' + PRODUCT.starterName + ' at ' + s.starter.commit.slice(0, 7) + ', MIT):\n\n' + body);
  });

  server.registerTool(TOOLS.search, {
    title: 'Search the ' + PRODUCT.title + ' docs',
    description: 'Search the ' + PRODUCT.name + ' docs by plain words. Returns matching guide sections, pages, contract operations and kits, each with the call that reads it. Use it when you don\'t know where something lives; when you do, call the specific tool directly.',
    inputSchema: z.object({
      query: z.string().min(1).max(200).describe('Plain words, for example ' + PRODUCT.searchExamples + '.'),
    }),
    annotations: READ_ONLY,
  }, async ({ query }) => text(searchText(s, query, date)));

  // ---------- Prompts: the verified entry points, word for word ----------
  for (const k of verified.filter((x) => x.mcp_prompt)) {
    server.registerPrompt(k.mcp_prompt as string, {
      title: k.title,
      description: 'The verified ' + PRODUCT.family + ' prompt for "' + k.title + '", word for word. Where to run it: ' + k.where_to_run,
    }, () => ({
      description: k.title + ' (' + PRODUCT.family + ', ' + k.step.toLowerCase() + ')',
      messages: [{ role: 'user' as const, content: { type: 'text' as const, text: k.prompt } }],
    }));
  }

  // ---------- Resources ----------
  server.registerResource(P + '-guide', P + '://guide', {
    title: PRODUCT.title + ' integration guide',
    description: 'The whole ' + PRODUCT.name + ' integration guide, snapshot of ' + date + '.',
    mimeType: 'text/markdown',
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: guideWhole(s) }] }));

  server.registerResource(P + '-guide-topic', new ResourceTemplate(P + '://guide/{topic}', {
    list: async () => ({ resources: topics.map((t) => ({ uri: P + '://guide/' + t.id, name: 'guide-' + t.id, title: t.title, mimeType: 'text/markdown' })) }),
  }), {
    title: PRODUCT.title + ' integration guide, one topic',
    mimeType: 'text/markdown',
  }, async (uri, variables) => {
    const section = findSection(s, String(variables.topic));
    if (!section) throw new Error('No guide topic ' + String(variables.topic));
    return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: sectionText(s, section) }] };
  });

  if (pages.length) {
    server.registerResource(P + '-page', new ResourceTemplate(P + '://page/{page}', {
      list: async () => ({ resources: pages.map((p) => ({ uri: P + '://page/' + p.id, name: 'page-' + p.id, title: p.title, mimeType: 'text/markdown' })) }),
    }), {
      title: 'Another developer-site page',
      description: 'A developer-site page beside the integration guide: ' + pages.map((p) => p.title).join(', ') + '. Snapshot of ' + date + '.',
      mimeType: 'text/markdown',
    }, async (uri, variables) => {
      const p = findPage(s, String(variables.page));
      if (!p) throw new Error('No page ' + String(variables.page));
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: pageWhole(s, p) }] };
    });
  }

  if (s.contract.length) {
    server.registerResource(P + '-contract', new ResourceTemplate(P + '://contract/{file}', {
      list: async () => ({ resources: s.contract.map((c) => ({ uri: P + '://contract/' + c.name, name: c.name, title: c.title, mimeType: 'application/json' })) }),
    }), {
      title: PRODUCT.title + ' contract file',
      mimeType: 'application/json',
    }, async (uri, variables) => {
      const f = contractFile(s, String(variables.file));
      if (!f) throw new Error('No contract file ' + String(variables.file));
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: f.text }] };
    });
  }

  if (s.examples.length) {
    server.registerResource(P + '-example', new ResourceTemplate(P + '://examples/{file}', {
      list: async () => ({ resources: s.examples.map((e) => ({ uri: P + '://examples/' + e.name, name: 'example-' + e.name, title: 'Runnable example ' + e.name, mimeType: 'text/plain' })) }),
    }), {
      title: PRODUCT.title + ' runnable example',
      mimeType: 'text/plain',
    }, async (uri, variables) => {
      const e = s.examples.find((x) => x.name === String(variables.file));
      if (!e) throw new Error('No example ' + String(variables.file));
      return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: e.text }] };
    });
  }

  if (verified.length) {
    server.registerResource(P + '-kit-prompt', new ResourceTemplate(P + '://kits/{kit}/prompt', {
      list: async () => ({ resources: verified.map((k) => ({ uri: P + '://kits/' + k.id + '/prompt', name: k.id + '-prompt', title: k.title + ': the verified prompt', mimeType: 'text/plain' })) }),
    }), {
      title: PRODUCT.family + ' kit prompt',
      mimeType: 'text/plain',
    }, async (uri, variables) => {
      const k = verified.find((x) => x.id === String(variables.kit));
      if (!k) throw new Error('No verified kit ' + String(variables.kit));
      return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: k.prompt }] };
    });
  }

  server.registerResource(P + '-snapshot', P + '://snapshot', {
    title: 'About this docs snapshot',
    description: 'When the bundled docs were taken, from where, and which kits they include.',
    mimeType: 'application/json',
  }, async (uri) => ({
    contents: [{
      uri: uri.href,
      mimeType: 'application/json',
      text: JSON.stringify({
        taken_at: s.taken_at,
        guide: s.guide.url,
        pages: pages.map((p) => p.url),
        contract: s.contract.map((c) => ({ file: c.name, url: c.url, sha256: c.sha256 })),
        kits: verified.map((k) => ({ id: k.id, page: k.page })),
        starter: verified.length ? { repository: s.starter.repository, commit: s.starter.commit } : null,
      }, null, 2),
    }],
  }));
}
