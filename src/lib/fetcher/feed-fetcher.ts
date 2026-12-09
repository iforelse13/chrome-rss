import type { Feed, RSSFeed, RSSItem, Article } from '@/types';
import { rssParser } from '../parser/rss-parser';
import { db, addArticles, addFeed, updateFeed, getEnabledFiltersByFeedId } from '../storage/db';
import { applyFilters } from '../filter/engine';

export interface FetchResult {
  success: boolean;
  feed?: RSSFeed | null;
  newArticlesCount?: number;
  /** 服务端返回 304，内容与上次一致，本次没有解析也没有下载正文 */
  notModified?: boolean;
  /** 本次响应带回来的验证字段，调用方可直接写回 Feed */
  etag?: string;
  lastModified?: string;
  error?: string;
}

/** 条件请求参数：两个字段都是上次响应头里原样存下来的值 */
export interface ConditionalFetchOptions {
  etag?: string;
  lastModified?: string;
}

/**
 * fetchFeed 的返回结果。
 *
 * 不能只返回 RSSFeed：304 时根本没有正文可解析，而且 200 时调用方需要 response.headers
 * 里的 etag / last-modified 才能在下一次请求里发条件头。用 notModified 区分两者，
 * 让调用方不必再靠 catch 或 undefined 猜测。
 */
export type FeedFetchResult =
  | { notModified: true; feed: null; etag?: string; lastModified?: string }
  | { notModified: false; feed: RSSFeed; etag?: string; lastModified?: string };

/** 响应头里可能返回空串，统一收敛成 undefined，避免把 '' 写成「有 etag」 */
function headerValue(headers: Headers, name: string): string | undefined {
  const value = headers.get(name);
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

export function getArticleGuidFromItem(item: RSSItem): string {
  const guid = item.guid?.trim();
  if (guid) return guid;

  const link = item.link?.trim();
  if (link) return link;

  if (item.title && item.pubDate) {
    return `${item.title.trim()}::${item.pubDate}`;
  }

  if (item.title) {
    return `${item.title.trim()}::${item.description?.slice(0, 50) || ''}`;
  }

  return crypto.randomUUID();
}

export function rssItemToArticle(
  item: RSSItem,
  feedId: string,
  guidOverride?: string
): Omit<Article, 'id' | 'createdAt'> {  const pubDate = item.pubDate ? new Date(item.pubDate).getTime() : Date.now();

  return {
    feedId,
    title: item.title,
    link: item.link,
    description: item.description,
    content: item.content,
    author: item.author,
    pubDate: isNaN(pubDate) ? Date.now() : pubDate,
    guid: guidOverride || getArticleGuidFromItem(item),
    isRead: false,
    isStarred: false,
    enclosures: item.enclosures,
    magnets: item.magnets,
    seeders: item.seeders,
    leechers: item.leechers,
    infoHash: item.infoHash,
    category: item.category,
    size: item.size,
  };
}

/** 把 RSS 条目转成待入库文章，按 guid 去重（seen 由调用方维护） */
function collectNewArticles(
  items: RSSItem[],
  feedId: string,
  seen = new Set<string>()
): Omit<Article, 'id' | 'createdAt'>[] {
  const articles: Omit<Article, 'id' | 'createdAt'>[] = [];
  for (const item of items) {
    const guid = getArticleGuidFromItem(item);
    if (seen.has(guid)) continue;
    seen.add(guid);
    articles.push(rssItemToArticle(item, feedId, guid));
  }
  return articles;
}

/**
 * 判断一条已存在的文章需要补哪些附件字段。
 *
 * 背景：附件解析是在后续版本加的，库里早于该版本入库的文章没有 enclosures，
 * 而更新流程只插入新文章、从不回写老文章，导致老文章永远看不到下载按钮。
 * 这里只补空缺，不覆盖已有值，返回 null 表示无需写入。
 */
export function getAttachmentBackfill(
  existing: Pick<Article, 'enclosures' | 'magnets' | 'seeders' | 'leechers' | 'infoHash' | 'category' | 'size'>,
  item: RSSItem
): Partial<Article> | null {
  const updates: Partial<Article> = {};

  const needsEnclosures = !existing.enclosures?.length && !!item.enclosures?.length;
  if (needsEnclosures) {
    updates.enclosures = item.enclosures;
  }

  const needsMagnets = !existing.magnets?.length && !!item.magnets?.length;
  if (needsMagnets) {
    updates.magnets = item.magnets;
  }

  if (existing.seeders === undefined && item.seeders !== undefined) {
    updates.seeders = item.seeders;
  }
  if (existing.leechers === undefined && item.leechers !== undefined) {
    updates.leechers = item.leechers;
  }
  if (existing.infoHash === undefined && item.infoHash !== undefined) {
    updates.infoHash = item.infoHash;
  }
  if (existing.category === undefined && item.category !== undefined) {
    updates.category = item.category;
  }
  if (existing.size === undefined && item.size !== undefined) {
    updates.size = item.size;
  }

  return Object.keys(updates).length > 0 ? updates : null;
}

export class FeedFetcher {
  async fetchFeed(
    feedUrl: string,
    options: ConditionalFetchOptions = {}
  ): Promise<FeedFetchResult> {
    try {
      const headers: Record<string, string> = {
        'Accept': 'application/rss+xml, application/xml, text/xml, application/atom+xml',
      };

      // 有缓存标识才发条件头：服务端据此可能直接回 304，省掉整个正文
      if (options.etag) {
        headers['If-None-Match'] = options.etag;
      }
      if (options.lastModified) {
        headers['If-Modified-Since'] = options.lastModified;
      }

      const response = await fetch(feedUrl, { headers });

      // 304 是条件请求命中缓存，属于「成功但没变化」，不能当成错误抛出去
      if (response.status === 304) {
        return {
          notModified: true,
          feed: null,
          etag: headerValue(response.headers, 'etag') ?? options.etag,
          lastModified: headerValue(response.headers, 'last-modified') ?? options.lastModified,
        };
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const buffer = await response.arrayBuffer();
      const encoding =
        getCharsetFromContentType(response.headers.get('content-type')) ||
        detectXmlEncoding(buffer) ||
        'utf-8';

      let xmlText: string;
      try {
        xmlText = new TextDecoder(encoding).decode(buffer);
      } catch (err) {
        console.warn(`Decode with ${encoding} failed, fallback to utf-8`, err);
        xmlText = new TextDecoder('utf-8').decode(buffer);
      }

      return {
        notModified: false,
        feed: await rssParser.parse(xmlText),
        etag: headerValue(response.headers, 'etag'),
        lastModified: headerValue(response.headers, 'last-modified'),
      };
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(`Failed to fetch feed: ${error.message}`);
      }
      throw new Error('Failed to fetch feed: Unknown error');
    }
  }

  async subscribe(
    url: string,
    folderId?: string,
    fallback?: {
      title?: string;
      htmlUrl?: string;
      fullContentFetch?: boolean;
      updateInterval?: number;
    }
  ) {
    const fetched = await this.fetchFeed(url);
    // 新增订阅时没人带条件头，理论上不会有 304；真遇到就当失败，
    // 否则会静默加一个空 feed 进去
    if (fetched.notModified || !fetched.feed) {
      throw new Error('Failed to fetch feed: server returned 304 Not Modified');
    }
    const rss = fetched.feed;
    const favicon = await this.getFeedFavicon(url);

    return db.transaction('rw', db.feeds, db.articles, async () => {
      const feedId = await addFeed({
        url,
        folderId,
        favicon,
        // 用户显式命名的优先级高于 RSS 自带标题；OPML 导入也靠这个保留自定义名称
        title: fallback?.title?.trim() || rss.title || url,
        description: rss.description,
        link: rss.link || fallback?.htmlUrl,
        fullContentFetch: fallback?.fullContentFetch ?? false,
        // 0 = 跟随全局默认间隔，之后改设置里的默认值时新订阅会自动跟着变
        updateInterval: fallback?.updateInterval ?? 0,
        lastFetchTime: Date.now(),
        lastFetchStatus: 'success',
        unreadCount: 0,
        // 首次抓取的验证字段直接留存，下一轮即可发条件请求
        ...(fetched.etag ? { etag: fetched.etag } : {}),
        ...(fetched.lastModified ? { lastModified: fetched.lastModified } : {}),
      });

      const articles = collectNewArticles(rss.items, feedId);
      if (articles.length) {
        const inserted = (await addArticles(articles)) ?? articles;
        await updateFeed(feedId, {
          unreadCount: inserted.filter(article => !article.isRead).length,
        });
      }
      return feedId;
    });
  }

  async updateFeedArticles(feed: Feed): Promise<FetchResult> {
    try {
      const { notModified, feed: rssFeed, etag, lastModified } = await this.fetchFeed(feed.url, {
        etag: feed.etag,
        lastModified: feed.lastModified,
      });

      // 响应可能不带验证字段（部分源不给），此时保留旧值，不要写 undefined 抹掉
      const validators = {
        etag: etag ?? feed.etag,
        lastModified: lastModified ?? feed.lastModified,
      };

      // 304：内容没变化，只刷新抓取状态，不新增文章也不清空已有验证字段
      if (notModified || !rssFeed) {
        await updateFeed(feed.id, {
          lastFetchTime: Date.now(),
          lastFetchStatus: 'success',
          lastFetchError: undefined,
          ...validators,
        });
        return {
          success: true,
          notModified: true,
          newArticlesCount: 0,
          etag: validators.etag,
          lastModified: validators.lastModified,
        };
      }

      // 事务内完成：读旧文章 → 补附件字段 → 插入新文章 → 回写 feed，
      // 避免中途失败留下「文章已入库但未读数没加」这类不一致
      const newArticlesCount = await db.transaction(
        'rw',
        db.feeds,
        db.articles,
        db.filters,
        async () => {
          const current = await db.feeds.get(feed.id);
          if (!current || current.url !== feed.url) return 0;

          const existing = await db.articles.where('feedId').equals(feed.id).toArray();
          const seen = new Set<string>();
          let unreadCount = 0;

          for (const article of existing) {
            let guid = article.guid?.trim() || article.link?.trim();
            if (!guid) {
              guid = crypto.randomUUID();
              await db.articles.update(article.id, { guid });
            }
            seen.add(guid);
            if (!article.isRead) unreadCount++;
          }

          // 早于附件解析功能的文章没有 enclosures，按 guid 补齐，只补空缺不覆盖
          const itemsByGuid = new Map(
            rssFeed.items.map(item => [getArticleGuidFromItem(item), item])
          );
          for (const article of existing) {
            const guid = article.guid?.trim() || article.link?.trim();
            if (!guid) continue;
            const item = itemsByGuid.get(guid);
            if (!item) continue;
            const updates = getAttachmentBackfill(article, item);
            if (updates) {
              await db.articles.update(article.id, updates);
            }
          }

          const fresh = collectNewArticles(rssFeed.items, feed.id, seen);
          const stored = fresh.length
            ? applyFilters(fresh, await getEnabledFiltersByFeedId(feed.id))
            : [];
          // addArticles 可能把与已读文章完全相同的副本以已读状态入库，
          // 所以未读数必须用实际写入后的文章计算，不能用入参。
          const inserted = stored.length ? (await addArticles(stored)) ?? stored : [];

          await updateFeed(feed.id, {
            ...(fresh.length
              ? {
                  title: rssFeed.title || current.title,
                  description: rssFeed.description || current.description,
                  link: rssFeed.link || current.link,
                }
              : {}),
            unreadCount: unreadCount + inserted.filter(article => !article.isRead).length,
            lastFetchTime: Date.now(),
            lastFetchStatus: 'success',
            lastFetchError: undefined,
            // 首次抓取往往没有新文章，这条路径也必须写回验证字段，
            // 否则永远拿不到下一次的 304
            ...validators,
          });

          return stored.length;
        }
      );

      return {
        success: true,
        notModified: false,
        feed: rssFeed,
        newArticlesCount,
        etag: validators.etag,
        lastModified: validators.lastModified,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      await db.transaction('rw', db.feeds, async () => {
        if ((await db.feeds.get(feed.id))?.url === feed.url) {
          await updateFeed(feed.id, {
            lastFetchTime: Date.now(), lastFetchStatus: 'error', lastFetchError: errorMessage,
          });
        }
      });

      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  async getFeedFavicon(feedUrl: string): Promise<string | undefined> {
    try {
      const url = new URL(feedUrl);
      const faviconUrl = `${url.protocol}//${url.host}/favicon.ico`;

      // Check if favicon exists
      const response = await fetch(faviconUrl, { method: 'HEAD' });
      if (response.ok) {
        return faviconUrl;
      }
    } catch (error) {
      console.error('Failed to fetch favicon:', error);
    }
    return undefined;
  }
}

function getCharsetFromContentType(contentType: string | null): string | undefined {
  if (!contentType) return undefined;
  const match = /charset=([^;]+)/i.exec(contentType);
  if (!match) return undefined;
  return normalizeEncoding(match[1]);
}

function detectXmlEncoding(buffer: ArrayBuffer): string | undefined {
  // Decode a small slice as utf-8 to read the prolog; ascii survives even if actual charset differs.
  const sniffLength = Math.min(buffer.byteLength, 1024);
  const slice = buffer.slice(0, sniffLength);
  const text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
  const match = /encoding=["']([^"']+)["']/i.exec(text);
  if (!match) return undefined;
  return normalizeEncoding(match[1]);
}

function normalizeEncoding(enc: string): string {
  const lower = enc.trim().toLowerCase();
  if (lower === 'gbk' || lower === 'gb2312') return 'gb18030';
  return lower || 'utf-8';
}

export const feedFetcher = new FeedFetcher();
