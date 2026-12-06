// Reading this API's pages from the developer site: the guide, the contract, the other pages and the
// kit pages. The HTML-to-Markdown rules are the Conversations package's own (its siteReader), so every
// docs server turns the same page into the same Markdown. Shared by scripts/snapshot.mjs and
// scripts/drift-check.mjs.
import { siteReader as baseReader, pagePrompts, sha } from '../../conversations-mcp/scripts/site.mjs';
import { PRODUCT } from './product.mjs';

export { pagePrompts, sha };
export const STARTER_PUBLIC = PRODUCT.starterPublic;
export const KITS_INDEX = PRODUCT.kitsIndex;
export const KIT_LINK = PRODUCT.kitLink;

// The address of a kit page's Markdown copy: /build/safety/1/ -> /build/safety/1.md
export const markdownCopy = (page) => page.replace(/\/$/, '') + '.md';

// A kit's parts as its page's Markdown copy publishes them: the prompt (the fenced text block), where to
// run it, and its check ("How to check it", up to the next heading or rule).
export function kitFromMarkdown(md) {
  const text = md.replace(/\r\n/g, '\n');
  const prompt = /```text\n([\s\S]*?)```/.exec(text)?.[1];
  if (prompt === undefined) return null;
  const where = (/\*\*Where to run it\.\*\*\s*([^\n]+)/.exec(text)?.[1] ?? '').trim();
  const at = text.indexOf('**How to check it.**');
  let check = '';
  if (at >= 0) {
    const rest = text.slice(at);
    const end = rest.search(/\n(?:#{1,6} |---\n)/);
    check = (end < 0 ? rest : rest.slice(0, end)).trim() + '\n';
  }
  return { prompt, where, check };
}
export function checkFromMarkdown(md) {
  const kit = kitFromMarkdown(md);
  return kit && kit.check ? kit.check : null;
}
export function startFrom(where) {
  const m = /^Open (.+?)(?: in your coding assistant|,)/.exec(where);
  return m ? m[1] : where;
}

export function productSite({ docs, pub, ua }) {
  const base = baseReader({ docs, pub, guideUrl: PRODUCT.guideUrl, ua });
  const { DOCS, PUBLIC, get, publicise } = base;
  // A page the site does not serve answers 404; anything else that fails is an error.
  async function tryGet(path) {
    try { return await get(path); } catch (error) { if (/ answered 404$/.test(error.message)) return null; throw error; }
  }

  // The contract files the site serves. Until the site publishes them (at release preparation), a file
  // that answers 404 is left out and named in the warnings.
  async function readContract(warnings = []) {
    const contract = [];
    for (const c of PRODUCT.contract) {
      const raw = await tryGet(c.path);
      if (raw === null) { warnings.push('contract: ' + c.path + ' is not served yet; the contract tool points to ' + PUBLIC + PRODUCT.contractHome); continue; }
      const text = raw.replace(/\r\n/g, '\n');
      JSON.parse(text);
      const served = publicise(text);
      contract.push({ ...c, url: PUBLIC + c.path, sha256: sha(served), text: served });
    }
    // The product's own OpenAPI is the contract; shared files alone are no contract.
    return contract.some((c) => c.name.endsWith('.openapi.json') && c.path.includes('/' + PRODUCT.id + '.')) ? contract : [];
  }

  async function readExamples() {
    const examples = [];
    for (const name of PRODUCT.examples) {
      const text = (await get(PRODUCT.examplesPath + name)).replace(/\r\n/g, '\n');
      examples.push({ name, url: PUBLIC + PRODUCT.examplesPath + name, text: publicise(text) });
    }
    return examples;
  }

  // The other pages, each read one section per <h2>. A page with an index (the service description)
  // is read at the revision its index marks current.
  function pageReaders() {
    return PRODUCT.pages.map((p) => ({
      id: p.id,
      read: async () => {
        let path = p.path;
        if (p.index) {
          const index = await get(p.index);
          path = p.current.exec(index)?.[1];
          if (!path) throw new Error('The page ' + p.index + ' names no current revision');
        }
        const reader = baseReader({ docs: DOCS, pub: PUBLIC, guideUrl: path, ua });
        return { id: p.id, ...(await reader.readPage()) };
      },
    }));
  }

  // The kits the site publishes. A kit's page exists only once the kit is verified; until then the
  // kit is kept as unpublished, for the drift check, and never named by the server.
  async function readKits(manifest, warnings = []) {
    const kits = [];
    for (const k of manifest) {
      const page = await tryGet(k.page);
      const md = page === null ? null : await tryGet(markdownCopy(k.page));
      const parts = md === null ? null : kitFromMarkdown(md);
      if (page !== null && !parts) warnings.push(k.id + ': its page ' + k.page + ' is published, but its Markdown copy carries no prompt; left unpublished');
      const published = Boolean(parts) && pagePrompts(page ?? '').some((block) => block.trim() === parts.prompt.trim());
      if (parts && !published) warnings.push(k.id + ': the page and its Markdown copy carry different prompts; left unpublished');
      kits.push({
        id: k.id,
        step: k.step,
        title: k.title,
        page: PUBLIC + k.page,
        state: published ? 'verified' : 'unpublished',
        mcp_prompt: published ? (k.prompt ?? null) : null,
        where_to_run: published ? parts.where : '',
        start_from: published ? startFrom(parts.where) : '',
        prompt: published ? parts.prompt : '',
        check: published ? parts.check : '',
        starter_folder: k.id,
        starter_url: STARTER_PUBLIC + '/tree/main/' + k.id,
      });
    }
    return kits;
  }

  return { ...base, readContract, readExamples, pageReaders, readKits };
}
