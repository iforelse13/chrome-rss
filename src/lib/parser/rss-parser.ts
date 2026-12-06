import type { FeedEnclosure, RSSFeed, RSSItem } from '@/types';

interface XmlNode {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  parent?: XmlNode;
  innerXML: string;
  startInner: number;
}

const TOKEN_REGEX = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[^>]+>|[^<]+/g;

export class RSSParser {
  async parse(xmlString: string): Promise<RSSFeed> {
    const doc = parseXmlDocument(xmlString);

    const rssNode = findChild(doc, 'rss');
    if (rssNode) {
      return this.parseRSS(rssNode);
    }

    const atomNode = findChild(doc, 'feed');
    if (atomNode) {
      return this.parseAtom(atomNode);
    }

    throw new Error('Unknown feed format');
  }

  private parseRSS(rssNode: XmlNode): RSSFeed {
    const channel = findChild(rssNode, 'channel');
    if (!channel) {
      throw new Error('Invalid RSS feed: No channel element');
    }

    const title = getTextContent(findChild(channel, 'title')) || '未命名订阅源';
    const description = getInnerHTML(findChild(channel, 'description'));
    const link = getTextContent(findChild(channel, 'link'));

    const items = findChildren(channel, 'item').map(item => this.parseRSSItem(item));

    return {
      title,
      description: description || undefined,
      link,
      items,
    };
  }

  private parseRSSItem(item: XmlNode): RSSItem {
    const title = getTextContent(findChild(item, 'title')) || 'Untitled';
    const link = getTextContent(findChild(item, 'link')) || '';

    const descriptionNode = findChild(item, 'description');
    const contentEncoded = getInnerHTML(findChild(item, 'content:encoded'));
    const contentNode = findChild(item, 'content');

    const description = contentEncoded || getInnerHTML(descriptionNode);
    const content = contentEncoded || getInnerHTML(contentNode);

    const author =
      getTextContent(findChild(item, 'author')) ||
      getTextContent(findChild(item, 'dc:creator'));

    const pubDate = getTextContent(findChild(item, 'pubDate'));
    const guid = getTextContent(findChild(item, 'guid')) || link;

    return {
      title,
      link,
      description: description || undefined,
      content: content || undefined,
      author: author || undefined,
      pubDate,
      guid,
      ...extractAttachments(item, { link, description, content }),
    };
  }

  private parseAtom(feed: XmlNode): RSSFeed {
    const title = getTextContent(findChild(feed, 'title')) || '未命名订阅源';
    const description = getInnerHTML(findChild(feed, 'subtitle'));

    const linkNode =
      findChildren(feed, 'link').find(node => (node.attributes.rel || 'alternate') === 'alternate') ||
      findChild(feed, 'link');
    const link = linkNode?.attributes.href;

    const items = findChildren(feed, 'entry').map(entry => this.parseAtomEntry(entry));

    return {
      title,
      description: description || undefined,
      link,
      items,
    };
  }

  private parseAtomEntry(entry: XmlNode): RSSItem {
    const title = getTextContent(findChild(entry, 'title')) || 'Untitled';

    const linkNode =
      findChildren(entry, 'link').find(node => (node.attributes.rel || 'alternate') === 'alternate') ||
      findChild(entry, 'link');
    const link = linkNode?.attributes.href || '';

    const summary = getInnerHTML(findChild(entry, 'summary'));
    const content = getInnerHTML(findChild(entry, 'content')) || summary;
    const description = content || summary;

    const authorNode = findChild(entry, 'author');
    const author =
      getTextContent(findChild(authorNode, 'name')) ||
      getTextContent(authorNode);

    const published = getTextContent(findChild(entry, 'published'));
    const updated = getTextContent(findChild(entry, 'updated'));
    const pubDate = published || updated;

    const id = getTextContent(findChild(entry, 'id'));
    const guid = id || link;

    return {
      title,
      link,
      description: description || undefined,
      content: content || undefined,
      author: author || undefined,
      pubDate,
      guid,
      ...extractAttachments(entry, { link, description, content }),
    };
  }
}

const TORRENT_MIME = 'application/x-bittorrent';
const MAGNET_PATTERN = /magnet:\?xt=urn:btih:[a-zA-Z0-9]+[^"'\s<>]*/gi;
const TORRENT_URL_PATTERN = /\.torrent(?:[?#].*)?$/i;

/**
 * 从 <enclosure> / Atom <link rel="enclosure"> / 正文 magnet / .torrent 链接
 * 汇总出一条条目携带的下载附件。
 */
function extractAttachments(
  node: XmlNode,
  source: { link?: string; description?: string; content?: string }
): Partial<RSSItem> {
  const rawEnclosures = collectEnclosures(node);
  const enclosureMagnets = rawEnclosures.filter(enclosure =>
    enclosure.url.toLowerCase().startsWith('magnet:')
  );
  const enclosures = rawEnclosures.filter(
    enclosure => !enclosure.url.toLowerCase().startsWith('magnet:')
  );
  const infoHash = getTextContent(findChild(node, 'nyaa:infohash'))?.toLowerCase();

  // 有些站把 .torrent 直接放在 <link> 里（nyaa.si），没有 enclosure
  if (enclosures.length === 0 && source.link && TORRENT_URL_PATTERN.test(source.link)) {
    enclosures.push({ url: source.link, type: TORRENT_MIME });
  }

  // 少数站把 .torrent 链接写在 description/content 的 HTML 里
  for (const htmlEnclosure of collectHtmlTorrentLinks(
    [source.description, source.content],
    source.link
  )) {
    if (!enclosures.some(enclosure => enclosure.url === htmlEnclosure.url)) {
      enclosures.push(htmlEnclosure);
    }
  }

  const magnets = collectMagnets(
    [source.description, source.content, ...enclosureMagnets.map(enclosure => enclosure.url)],
    enclosures.some(enclosure => enclosure.type === TORRENT_MIME) ? infoHash : undefined
  );

  const seeders = toFiniteNumber(getTextContent(findChild(node, 'nyaa:seeders')));
  const leechers = toFiniteNumber(getTextContent(findChild(node, 'nyaa:leechers')));
  const category =
    getTextContent(findChild(node, 'nyaa:category')) ||
    getTextContent(findChild(node, 'category'));
  const size = getTextContent(findChild(node, 'nyaa:size'));

  return {
    // 无附件时不写入字段，避免给普通 feed 的条目加无意义的空数组
    enclosures: enclosures.length > 0 ? enclosures : undefined,
    magnets,
    seeders,
    leechers,
    infoHash,
    category,
    size,
  };
}

function collectEnclosures(node: XmlNode): FeedEnclosure[] {
  const enclosures: FeedEnclosure[] = [];

  for (const child of findChildren(node, 'enclosure')) {
    const url = child.attributes.url?.trim();
    if (!url) continue;
    const enclosure: FeedEnclosure = { url };
    const type = child.attributes.type?.trim();
    if (type) enclosure.type = type;
    const length = toFiniteNumber(child.attributes.length);
    if (length !== undefined) enclosure.length = length;
    const title = child.attributes.title?.trim();
    if (title) enclosure.title = title;
    enclosures.push(enclosure);
  }

  // Atom: <link rel="enclosure" href="..." type="..." length="..."/>
  for (const linkNode of findChildren(node, 'link')) {
    if (linkNode.attributes.rel !== 'enclosure') continue;
    const url = linkNode.attributes.href?.trim();
    if (!url) continue;
    const enclosure: FeedEnclosure = { url };
    const type = linkNode.attributes.type?.trim();
    if (type) enclosure.type = type;
    const length = toFiniteNumber(linkNode.attributes.length);
    if (length !== undefined) enclosure.length = length;
    const title = linkNode.attributes.title?.trim();
    if (title) enclosure.title = title;
    enclosures.push(enclosure);
  }

  return enclosures;
}

/** 从 description/content 的 HTML 里找出 .torrent 链接 */
function collectHtmlTorrentLinks(
  htmlParts: (string | undefined)[],
  baseUrl?: string
): FeedEnclosure[] {
  const links: FeedEnclosure[] = [];
  const seen = new Set<string>();
  const hrefPattern = /href\s*=\s*["']([^"']+\.torrent(?:[^"']*)?)["']/gi;

  for (const html of htmlParts) {
    if (!html) continue;
    for (const match of html.matchAll(hrefPattern)) {
      const value = match[1].trim();
      let url = value;
      try {
        url = new URL(value, baseUrl).toString();
      } catch {
        // 非绝对/相对 URL 就按原样保留
      }
      if (!/^https?:\/\/|^\/\//i.test(url)) continue;
      if (url.startsWith('//')) url = `https:${url}`;
      if (seen.has(url)) continue;
      seen.add(url);
      links.push({ url, type: TORRENT_MIME });
    }
  }

  return links;
}

function collectMagnets(htmlParts: (string | undefined)[], infoHash?: string): string[] {
  const seen = new Set<string>();
  const magnets: string[] = [];

  const add = (value: string) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    magnets.push(value);
  };

  for (const html of htmlParts) {
    if (!html) continue;
    for (const match of html.matchAll(MAGNET_PATTERN)) {
      add(match[0]);
    }
  }

  // nyaa.si 只给 infoHash，不给 magnet，这里补一条
  if (infoHash) {
    add(`magnet:?xt=urn:btih:${infoHash}`);
  }

  return magnets;
}

function toFiniteNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseXmlDocument(xml: string): XmlNode {
  TOKEN_REGEX.lastIndex = 0;
  const root: XmlNode = {
    name: '#document',
    attributes: {},
    children: [],
    innerXML: '',
    startInner: 0,
  };

  const stack: XmlNode[] = [root];
  let match: RegExpExecArray | null;

  while ((match = TOKEN_REGEX.exec(xml))) {
    const token = match[0];

    if (token.startsWith('<!--') || token.startsWith('<?')) {
      continue;
    }

    if (token.startsWith('</')) {
      const node = stack.pop();
      if (!node || stack.length === 0) {
        continue;
      }
      node.innerXML = xml.slice(node.startInner, match.index);
      continue;
    }

    if (!token.startsWith('<') || token.startsWith('<![CDATA[')) {
      continue;
    }

    const selfClosing = token.endsWith('/>');
    const content = token.slice(1, token.length - (selfClosing ? 2 : 1)).trim();

    if (!content || content.startsWith('!')) {
      continue;
    }

    const spaceIndex = content.search(/\s/);
    const tagName = (spaceIndex === -1 ? content : content.slice(0, spaceIndex)).trim().toLowerCase();
    const attrString = spaceIndex === -1 ? '' : content.slice(spaceIndex + 1).trim();

    const parent = stack[stack.length - 1];
    const node: XmlNode = {
      name: tagName,
      attributes: parseAttributes(attrString),
      children: [],
      parent,
      innerXML: '',
      startInner: TOKEN_REGEX.lastIndex,
    };

    parent.children.push(node);

    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root;
}

function parseAttributes(attrString: string): Record<string, string> {
  if (!attrString) {
    return {};
  }

  const attributes: Record<string, string> = {};
  const attrRegex = /([^\s=]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(attrString))) {
    const name = match[1].toLowerCase();
    const value = match[3] ?? match[4] ?? match[5] ?? '';
    attributes[name] = decodeEntities(value);
  }

  return attributes;
}

function findChild(node: XmlNode | undefined, name: string): XmlNode | undefined {
  const target = name.toLowerCase();
  return node?.children.find(child => child.name === target);
}

function findChildren(node: XmlNode | undefined, name: string): XmlNode[] {
  if (!node) return [];
  const target = name.toLowerCase();
  return node.children.filter(child => child.name === target);
}

function normalizeCData(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, data) => data);
}

function getInnerHTML(node: XmlNode | undefined): string | undefined {
  if (!node) {
    return undefined;
  }

  const normalized = normalizeCData(node.innerXML);
  const decoded = decodeEntities(normalized);
  const trimmed = decoded.trim();
  return trimmed || undefined;
}

function getTextContent(node: XmlNode | undefined): string | undefined {
  const html = getInnerHTML(node);
  if (!html) {
    return undefined;
  }

  const withoutTags = html.replace(/<[^>]*>/g, ' ');
  const text = withoutTags.replace(/\s+/g, ' ').trim();
  return text || undefined;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return _;
      }
    })
    .replace(/&#(\d+);/g, (_, num) => {
      try {
        return String.fromCodePoint(parseInt(num, 10));
      } catch {
        return _;
      }
    });
}

export const rssParser = new RSSParser();
