// A replay rebuilds the recorded page inside a Lens page, and a rebuilt <img>, stylesheet, font or
// frame loads from the recorded site again. That tells the site that someone opens the replay, and
// what it serves then (not what the person saw) is what the reviewer sees. So, unless the person
// asks for the site's images, every address the replay would fetch is taken out of the events.

/**
 * Whether an address fetches nothing: data:, blob:, about: or a fragment. The URL parser drops
 * tabs and line breaks and reads a backslash as a slash, so the test does too; anything else, a
 * relative path included, counts as remote. A content security policy backs this up (below).
 */
function harmless(value: string): boolean {
  const url = value.replace(/[\t\n\r]/g, '').replace(/\\/g, '/').trim();
  return url === '' || url.startsWith('#') || /^(?:data|blob|about):/i.test(url);
}
const REMOTE = { test: (value: string) => !harmless(value) };
/** A transparent pixel: an image keeps its box, so the layout does not move. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
/** Elements whose src or href only shows a picture: they get the blank one. */
const PICTURES = new Set(['img', 'input', 'image']);
/** Links are not fetched (and the replay takes no clicks); everything else with an href is. */
const LINKS = new Set(['a', 'area']);
const FETCHED = new Set(['src', 'href', 'xlink:href', 'poster', 'data', 'background', 'rr_src']);

/**
 * A copy of something remote that the replay can show without the site. For a picture or a font:
 * its data: or blob: address. With `sheet`, for a style sheet: its CSS text. Nothing when there is
 * no copy. A share link carries such copies.
 */
export type LocalAsset = (url: string, sheet?: boolean) => string | undefined;

const CSS_URL = /url\(\s*(['"]?)((?:\\[\s\S]|(?!\1\s*\))[^\\])*?)\1\s*\)/gi;

/** A style sheet's text with each url(...) as a full address: its own addresses count from where the sheet was. */
export function absoluteCss(text: string, base: string): string {
  return text.replace(CSS_URL, (whole, _q, inner: string) => {
    if (harmless(inner)) return whole;
    const full = URL.parse(inner.trim(), base)?.href;
    return full ? `url("${full}")` : whole;
  });
}

/**
 * The picture of a srcset that a replay shows: the smallest one that is 800 pixels wide or more,
 * else the last (by convention the largest or the densest).
 * ponytail: the browser's own choice, by layout width and screen density, is not recorded.
 */
function pickSrcset(value: string): string {
  const candidates = value.split(/,\s+/).map((part) => part.trim().split(/\s+/));
  const width = (candidate: string[]) => (/^\d+w$/.test(candidate[1] ?? '') ? parseInt(candidate[1]!, 10) : 0);
  const wide = candidates.filter((candidate) => width(candidate) >= 800).sort((a, b) => width(a) - width(b))[0];
  return (wide ?? candidates[candidates.length - 1])?.[0] ?? '';
}

/**
 * CSS without the addresses it would fetch: url(...) becomes none, every @import goes, and every
 * quoted address (image-set() takes plain strings, and its name can be escaped) becomes empty. A
 * regular expression cannot read every CSS escape: the policy the replay's page gets
 * (offlineEvents) is what makes this safe. Each pattern has one way to match (a backslash is only
 * ever an escape), so recorded text cannot make it run for long.
 */
export function offlineCss(text: string, local?: LocalAsset): string {
  if (!/url\(|@import|['"]/i.test(text)) return text;
  return text
    .replace(/@import[^;]*;?/gi, '')
    .replace(CSS_URL, (whole, _q, inner: string) => {
      if (harmless(inner)) return whole;
      const kept = local?.(inner.trim());
      return kept ? `url("${kept}")` : 'none';
    })
    .replace(/(['"])((?:\\[\s\S]|(?!\1)[^\\\n])*)\1/g, (quoted, _q, inner: string) =>
      /^\s*(?:[a-z][\w+.-]*:|\/\/|\\\\)/i.test(inner) && !harmless(inner) ? '""' : quoted,
    );
}

type Attributes = Record<string, unknown>;

/**
 * One element's attributes; `snapshot` is true for a node of a snapshot (an attribute is left
 * out), false for an attribute change (it is removed with null, as rrweb does).
 */
function offlineAttributes(tag: string | undefined, attributes: Attributes, snapshot: boolean, local?: LocalAsset): Attributes {
  const out: Attributes = {};
  const drop = (name: string) => {
    if (!snapshot) out[name] = null;
  };
  // The picture of an <img> with a srcset: the browser showed one of those, and the src only without them.
  let fromSrcset: string | undefined;
  for (const [key, value] of Object.entries(attributes)) {
    const name = key.toLowerCase();
    if (typeof value !== 'string') {
      // A style change can be a map of properties: its values are CSS.
      out[key] = value && typeof value === 'object' ? walkStrings(value, (text) => offlineCss(text, local)) : value;
    } else if (name === 'style' || name === '_csstext') {
      out[key] = offlineCss(value, local);
    } else if (name === 'srcset' || name === 'imagesrcset') {
      if (/(?:^|,)\s*(?:https?:)?\/\//i.test(value)) {
        drop(key);
        if (tag === 'img') fromSrcset = local?.(pickSrcset(value));
      } else out[key] = value;
    } else if (FETCHED.has(name) && REMOTE.test(value) && !(name === 'href' && tag && LINKS.has(tag))) {
      if (tag && PICTURES.has(tag)) out[key] = local?.(value) ?? BLANK;
      else if (tag === 'iframe' || tag === 'frame') out[key] = 'about:blank';
      else if ((name === 'poster' || name === 'background') && local?.(value)) out[key] = local(value);
      else {
        drop(key);
        // A style sheet of another site: the recording could not read it and kept its address
        // only. With a copy, it is here as text, the way rrweb keeps a sheet that it could read.
        const rel = typeof attributes.rel === 'string' ? attributes.rel.toLowerCase() : '';
        if (snapshot && tag === 'link' && name === 'href' && /\bstylesheet\b/.test(rel) && !rel.includes('alternate') && !('_cssText' in attributes)) {
          const css = local?.(value, true);
          if (css !== undefined) out._cssText = offlineCss(css, local);
        }
      }
    } else if (name === 'srcdoc') {
      // A frame's own page as text: whatever it holds would load unchecked.
      drop(key);
    } else if (tag === 'meta' && name === 'content' && /url\s*=/i.test(value)) {
      // <meta http-equiv=refresh content="0;url=...">: the replay frame would go to the site.
      drop(key);
    } else {
      out[key] = value;
    }
  }
  if (fromSrcset) out.src = fromSrcset;
  return out;
}

function walkStrings(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return value.map((v) => walkStrings(v, change));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walkStrings(v, change)]));
}

/**
 * The events with nothing left to fetch from the web: snapshot nodes, added nodes, attribute
 * changes, style text, style rules and declarations, adopted style sheets and fonts. With `local`,
 * a picture or font that has a local copy shows that copy.
 */
export function offlineEvents<T>(events: T[], local?: LocalAsset): T[] {
  // Attribute changes name their element by id only: the tag comes from where it was added.
  const tags = new Map<number, string>();
  // Text nodes seen outside <style>: the page's words, which fetch nothing and stay exactly as
  // recorded. Any other text (in a style, or of a node not seen) is read as CSS.
  const words = new Set<number>();
  const walk = (value: unknown, parent?: string): unknown => {
    if (typeof value === 'string') return offlineCss(value, local);
    if (Array.isArray(value)) return value.map((v) => walk(v, parent));
    if (!value || typeof value !== 'object') return value;
    const node = value as Record<string, unknown>;
    const snapshot = typeof node.tagName === 'string';
    if (snapshot && typeof node.id === 'number') tags.set(node.id, (node.tagName as string).toLowerCase());
    const tag = snapshot ? (node.tagName as string).toLowerCase() : typeof node.id === 'number' ? tags.get(node.id) : undefined;
    const text = node.type === 3 && typeof node.textContent === 'string';
    // Words only under a known parent that is not a style; a move into a style, or under a parent
    // not seen, makes the text CSS again (fail closed).
    const plain = node.isStyle !== true && parent !== undefined && parent !== 'style';
    if (text && typeof node.id === 'number') {
      if (plain) words.add(node.id);
      else words.delete(node.id);
    }
    if (Array.isArray(node.removes)) for (const gone of node.removes as { id?: unknown }[]) if (typeof gone?.id === 'number') words.delete(gone.id);
    // An added node names its parent by id; a text change names only its own node.
    const inside = typeof node.parentId === 'number' ? tags.get(node.parentId) : snapshot ? tag : parent;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(node)) {
      if (key === 'attributes' && inner && typeof inner === 'object' && !Array.isArray(inner)) {
        out[key] = offlineAttributes(tag, inner as Attributes, snapshot, local);
      } else if (key === 'fontSource' && typeof inner === 'string' && REMOTE.test(inner)) {
        out[key] = 'local("none")';
      } else if (key === 'textContent' && text && plain) {
        out[key] = inner;
      } else if (key === 'value' && typeof inner === 'string' && typeof node.id === 'number' && !snapshot && words.has(node.id) && !('index' in node)) {
        out[key] = inner;
      } else {
        out[key] = walk(inner, inside);
      }
    }
    return out;
  };
  return events.map((event) => withPolicy(walk(event)) as T);
}

/**
 * What a replay would fetch to look as the page did, each address once, in the order the replay
 * meets them: the pictures and fonts, and the style sheets that the recording has no text of. A
 * share link carries copies of these.
 */
export function replayAssets(events: unknown[]): { files: string[]; sheets: string[] } {
  const files = new Set<string>();
  const sheets = new Set<string>();
  offlineEvents(events, (url, sheet) => {
    if (/^https?:\/\//i.test(url)) (sheet ? sheets : files).add(url);
    return undefined;
  });
  return { files: [...files], sheets: [...sheets] };
}

/** The pictures and fonts that a style sheet's text names (full addresses: see absoluteCss). */
export function cssAssets(text: string): string[] {
  const files = new Set<string>();
  offlineCss(text, (url) => {
    if (/^https?:\/\//i.test(url)) files.add(url);
    return undefined;
  });
  return [...files];
}

/**
 * What the replayed page may load: nothing from the web. A policy in its head holds for whatever
 * the rewrite above misses, as the page's own policy would. Pictures and fonts in data: and blob:
 * addresses stay; style attributes and style elements work (the replay frame runs no scripts).
 */
export const OFFLINE_POLICY =
  "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data: blob:; style-src 'unsafe-inline' data: blob:; frame-src about: data:";
let policyId = 2 ** 30;

/**
 * A full snapshot (rrweb type 2) with the policy as the first element of the first child of its
 * root <html>, the head (made when there is none). A snapshot without a root <html> is not replayed:
 * the policy would have no place, and its page would load freely.
 */
function withPolicy(event: unknown): unknown {
  const record = event as { type?: number; data?: { node?: unknown } };
  if (record?.type !== 2 || !record.data?.node) return event;
  type Node = { type?: number; tagName?: string; childNodes?: Node[]; attributes?: Record<string, unknown>; id?: number };
  const root = record.data.node as Node;
  const html = (root.childNodes ?? []).find((n) => n.tagName?.toLowerCase() === 'html');
  const meta: Node = { type: 2, tagName: 'meta', attributes: { 'http-equiv': 'Content-Security-Policy', content: OFFLINE_POLICY }, childNodes: [], id: policyId++ };
  if (!html) {
    root.childNodes = [{ type: 2, tagName: 'html', attributes: {}, id: policyId++, childNodes: [{ type: 2, tagName: 'head', attributes: {}, id: policyId++, childNodes: [meta] }] }];
    return event;
  }
  // The head goes first in <html>, and the policy first in the head: nothing in the page comes
  // before it, so nothing loads before it holds.
  const children = html.childNodes ?? [];
  const head = children.find((n) => n.tagName?.toLowerCase() === 'head') ?? { type: 2, tagName: 'head', attributes: {}, childNodes: [], id: policyId++ };
  html.childNodes = [head, ...children.filter((n) => n !== head)];
  head.childNodes = [meta, ...(head.childNodes ?? [])];
  return event;
}
