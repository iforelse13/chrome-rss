// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Article, Feed } from '@/types';

// 条件请求的测试只关心「发了什么头、收到状态码怎么处理、写了什么库」。
// 真 IndexedDB 在这里没有价值，而且 jsdom 下不可靠，所以把存储层整体替换成可观测的假实现。
const storage = vi.hoisted(() => ({
  existingArticles: [] as Article[],
  feedsById: {} as Record<string, unknown>,
  addArticles: vi.fn(async () => undefined),
  updateFeed: vi.fn(async () => undefined),
}));

vi.mock('@/lib/storage/db', () => ({
  db: {
    articles: {
      where: () => ({
        equals: () => ({ toArray: async () => storage.existingArticles }),
      }),
    },
    feeds: {
      // 合并上游后 updateFeedArticles 走事务，内层会检查 feed 是否仍存在且 URL 未变
      get: async (id: string) => storage.feedsById[id] ?? { id, url: FEED_URL },
    },
    // 事务直接执行回调即可：测试断言的是「写了什么」，不关心真实事务语义
    transaction: async (_mode: string, ...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    },
    filters: {},
  },
  addArticles: storage.addArticles,
  updateFeed: storage.updateFeed,
  getEnabledFiltersByFeedId: vi.fn(async () => []),
}));

const { FeedFetcher } = await import('./feed-fetcher');
const { rssParser } = await import('@/lib/parser/rss-parser');

const FEED_XML = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
  <channel>
    <title>测试源</title>
    <link>https://example.test/</link>
    <description>用于条件请求测试</description>
    <item>
      <title>第一篇</title>
      <link>https://example.test/1</link>
      <guid>https://example.test/1</guid>
    </item>
    <item>
      <title>第二篇</title>
      <link>https://example.test/2</link>
      <guid>https://example.test/2</guid>
    </item>
  </channel>
</rss>`;

const FEED_URL = 'https://example.test/feed.xml';

function makeFeed(overrides: Partial<Feed> = {}): Feed {
  return {
    id: 'feed-1',
    url: FEED_URL,
    title: '测试源',
    updateInterval: 15,
    lastFetchTime: 0,
    lastFetchStatus: 'success',
    unreadCount: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function xmlResponse(
  status = 200,
  headers: Record<string, string> = {},
  body: string | null = FEED_XML
): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      ...headers,
    },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

function requestHeadersOfCall(index = 0): Record<string, string> {
  const init = fetchMock.mock.calls[index][1] as RequestInit | undefined;
  return (init?.headers ?? {}) as Record<string, string>;
}

function sentHeaders(): Record<string, string> {
  return requestHeadersOfCall();
}

function lastFeedUpdate(): Partial<Feed> {
  const calls = storage.updateFeed.mock.calls as unknown as [string, Partial<Feed>][];
  return calls[calls.length - 1][1];
}

beforeEach(() => {
  storage.existingArticles = [];
  storage.feedsById = {};
  storage.addArticles.mockClear();
  storage.updateFeed.mockClear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('fetchFeed 条件请求头', () => {
  it('传入 etag 与 lastModified 时带上 If-None-Match / If-Modified-Since', async () => {
    fetchMock.mockResolvedValue(xmlResponse());

    const fetcher = new FeedFetcher();
    await fetcher.fetchFeed(FEED_URL, {
      etag: 'W/"abc123"',
      lastModified: 'Tue, 01 Jul 2025 00:00:00 GMT',
    });

    expect(sentHeaders()['If-None-Match']).toBe('W/"abc123"');
    expect(sentHeaders()['If-Modified-Since']).toBe('Tue, 01 Jul 2025 00:00:00 GMT');
  });

  it('没有任何缓存标识时不带条件请求头，正常全量请求', async () => {
    fetchMock.mockResolvedValue(xmlResponse());

    const fetcher = new FeedFetcher();
    const result = await fetcher.fetchFeed(FEED_URL);

    expect(sentHeaders()['If-None-Match']).toBeUndefined();
    expect(sentHeaders()['If-Modified-Since']).toBeUndefined();
    expect(result.notModified).toBe(false);
    expect(result.feed?.items).toHaveLength(2);
  });

  it('只传 etag 时只带 If-None-Match', async () => {
    fetchMock.mockResolvedValue(xmlResponse());

    const fetcher = new FeedFetcher();
    await fetcher.fetchFeed(FEED_URL, { etag: 'W/"only-etag"' });

    expect(sentHeaders()['If-None-Match']).toBe('W/"only-etag"');
    expect(sentHeaders()['If-Modified-Since']).toBeUndefined();
  });
});

describe('fetchFeed 响应处理', () => {
  it('304 时不解析、不抛错，明确返回未修改', async () => {
    const parseSpy = vi.spyOn(rssParser, 'parse');
    fetchMock.mockResolvedValue(xmlResponse(304, {}, null));

    const fetcher = new FeedFetcher();
    const result = await fetcher.fetchFeed(FEED_URL, { etag: 'W/"abc123"' });

    expect(result.notModified).toBe(true);
    expect(result.feed).toBeNull();
    expect(parseSpy).not.toHaveBeenCalled();
    expect(sentHeaders()['If-None-Match']).toBe('W/"abc123"');
  });

  it('200 时把响应头的 etag / last-modified 一并返回', async () => {
    const parseSpy = vi.spyOn(rssParser, 'parse');
    fetchMock.mockResolvedValue(
      xmlResponse(200, {
        etag: 'W/"v2"',
        'last-modified': 'Wed, 02 Jul 2025 12:00:00 GMT',
      })
    );

    const fetcher = new FeedFetcher();
    const result = await fetcher.fetchFeed(FEED_URL);

    expect(result.notModified).toBe(false);
    expect(result.etag).toBe('W/"v2"');
    expect(result.lastModified).toBe('Wed, 02 Jul 2025 12:00:00 GMT');
    expect(result.feed?.title).toBe('测试源');
    // 这条断言同时证明上面的 parseSpy 打在了同一个模块实例上，
    // 「304 不解析」那条用例才是有效的
    expect(parseSpy).toHaveBeenCalledTimes(1);
  });

  it('200 但响应头没有验证字段时，返回 undefined 而不是空串', async () => {
    fetchMock.mockResolvedValue(xmlResponse());

    const fetcher = new FeedFetcher();
    const result = await fetcher.fetchFeed(FEED_URL);

    expect(result.etag).toBeUndefined();
    expect(result.lastModified).toBeUndefined();
  });

  it('其它错误状态码仍然抛错', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 500, statusText: 'Server Error' }));

    const fetcher = new FeedFetcher();
    await expect(fetcher.fetchFeed(FEED_URL)).rejects.toThrow('Failed to fetch feed');
  });
});

describe('updateFeedArticles 使用条件请求', () => {
  it('把 feed 上保存的 etag / lastModified 带到请求里', async () => {
    fetchMock.mockResolvedValue(xmlResponse(304, {}, null));

    const fetcher = new FeedFetcher();
    await fetcher.updateFeedArticles(
      makeFeed({ etag: 'W/"stored"', lastModified: 'Tue, 01 Jul 2025 00:00:00 GMT' })
    );

    expect(sentHeaders()['If-None-Match']).toBe('W/"stored"');
    expect(sentHeaders()['If-Modified-Since']).toBe('Tue, 01 Jul 2025 00:00:00 GMT');
  });

  it('304 时只刷新抓取状态，不新增文章、不覆盖已有 etag', async () => {
    fetchMock.mockResolvedValue(xmlResponse(304, {}, null));

    const fetcher = new FeedFetcher();
    const result = await fetcher.updateFeedArticles(makeFeed({ etag: 'W/"stored"' }));

    expect(result.success).toBe(true);
    expect(result.notModified).toBe(true);
    expect(result.newArticlesCount).toBe(0);
    expect(storage.addArticles).not.toHaveBeenCalled();

    expect(storage.updateFeed).toHaveBeenCalledTimes(1);
    const updates = lastFeedUpdate();
    expect(updates.lastFetchStatus).toBe('success');
    expect(updates.lastFetchError).toBeUndefined();
    expect(typeof updates.lastFetchTime).toBe('number');
    // 304 没有新的验证字段，必须原样保留已有的 etag / lastModified。
    // 注意是「保留」而不是「不写」：显式写回旧值可以避免后续任何路径误清空。
    expect(updates.etag).toBe('W/"stored"');
  });

  it('200 时把新的 etag / lastModified 写回 feed', async () => {
    fetchMock.mockResolvedValue(
      xmlResponse(200, {
        etag: 'W/"fresh"',
        'last-modified': 'Thu, 03 Jul 2025 08:00:00 GMT',
      })
    );

    const fetcher = new FeedFetcher();
    const result = await fetcher.updateFeedArticles(makeFeed({ etag: 'W/"stale"' }));

    expect(result.success).toBe(true);
    expect(result.notModified).toBe(false);
    expect(result.newArticlesCount).toBe(2);
    expect(storage.addArticles).toHaveBeenCalledTimes(1);

    const updates = lastFeedUpdate();
    expect(updates.etag).toBe('W/"fresh"');
    expect(updates.lastModified).toBe('Thu, 03 Jul 2025 08:00:00 GMT');
    expect(updates.lastFetchStatus).toBe('success');
  });

  it('200 但没有新文章时也要把 etag 写回，否则永远命中不了 304', async () => {
    fetchMock.mockResolvedValue(xmlResponse(200, { etag: 'W/"first-time"' }));
    storage.existingArticles = [
      {
        id: 'a1',
        feedId: 'feed-1',
        title: '第一篇',
        link: 'https://example.test/1',
        guid: 'https://example.test/1',
        pubDate: 0,
        isRead: false,
        isStarred: false,
        createdAt: 0,
      },
      {
        id: 'a2',
        feedId: 'feed-1',
        title: '第二篇',
        link: 'https://example.test/2',
        guid: 'https://example.test/2',
        pubDate: 0,
        isRead: false,
        isStarred: false,
        createdAt: 0,
      },
    ];

    const fetcher = new FeedFetcher();
    const result = await fetcher.updateFeedArticles(makeFeed());

    expect(result.newArticlesCount).toBe(0);
    expect(storage.addArticles).not.toHaveBeenCalled();
    expect(lastFeedUpdate().etag).toBe('W/"first-time"');
  });

  it('请求失败时仍然记录错误状态，且不写 etag', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    const fetcher = new FeedFetcher();
    const result = await fetcher.updateFeedArticles(makeFeed({ etag: 'W/"stored"' }));

    expect(result.success).toBe(false);
    expect(result.error).toContain('network down');

    const updates = lastFeedUpdate();
    expect(updates.lastFetchStatus).toBe('error');
    expect(updates.etag).toBeUndefined();
  });
});
