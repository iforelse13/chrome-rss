import type { Article } from '@/types';

type ArticleIdentityFields = Pick<Article, 'title' | 'pubDate' | 'content' | 'description'>;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  hellip: '…',
  ldquo: '“',
  lsquo: '‘',
  lt: '<',
  mdash: '—',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  rdquo: '”',
  rsquo: '’',
};

/** 解码常见的 HTML 实体，避免同一段文字在 CDATA / 转义写法下被当成不同内容 */
function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const hex = entity[1]?.toLowerCase() === 'x';
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** 标题归一化：去标签、解码实体、压缩空白，但不改变大小写和标点 */
export function normalizeArticleTitle(title: string): string {
  return decodeHtmlEntities(title)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 正文归一化：只比较可见文字，忽略 HTML 标签和空白差异 */
export function normalizeArticleBody(html: string | undefined): string {
  return decodeHtmlEntities(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getArticleBody(article: ArticleIdentityFields): string {
  const content = article.content?.trim();
  return content ? article.content! : article.description || '';
}

/** 轻量的稳定哈希，只用来做 Map 的 key，不参与安全用途 */
function hashString(value: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

/**
 * 完全相同的判断：发布时间、标题、正文（可见文字）都一致。
 * 返回的 key 用于列表分组和数据库批量状态同步。
 */
export function getArticleExactKey(article: ArticleIdentityFields): string {
  const title = normalizeArticleTitle(article.title);
  const body = normalizeArticleBody(getArticleBody(article));
  return `${article.pubDate}:${title.length}:${body.length}:${hashString(`${title}\u0000${body}`)}`;
}

export function isExactDuplicate(a: ArticleIdentityFields, b: ArticleIdentityFields): boolean {
  return (
    a.pubDate === b.pubDate &&
    normalizeArticleTitle(a.title) === normalizeArticleTitle(b.title) &&
    normalizeArticleBody(getArticleBody(a)) === normalizeArticleBody(getArticleBody(b))
  );
}

export interface ArticleGroupItem extends Article {
  /** 组内所有文章 id；单条文章没有此字段 */
  duplicateArticleIds?: string[];
  /** 组内所有订阅源 id；单条文章没有此字段 */
  duplicateFeedIds?: string[];
}

/**
 * 列表层的精确重复合并：保留原顺序，以组内第一条为代表。
 * 代表文章的 isRead 取组内全部已读，isStarred 取组内任意已读/收藏，
 * 这样任一副本未读时列表仍显示未读。
 */
export function groupExactDuplicateArticles(articles: Article[]): ArticleGroupItem[] {
  const groups = new Map<string, Article[]>();
  for (const article of articles) {
    const key = getArticleExactKey(article);
    const group = groups.get(key);
    if (group) {
      group.push(article);
    } else {
      groups.set(key, [article]);
    }
  }

  const result: ArticleGroupItem[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      result.push(group[0]);
      continue;
    }

    const representative = group[0];
    result.push({
      ...representative,
      isRead: group.every(article => article.isRead),
      isStarred: group.some(article => article.isStarred),
      duplicateArticleIds: group.map(article => article.id),
      duplicateFeedIds: Array.from(new Set(group.map(article => article.feedId))),
    });
  }
  return result;
}
