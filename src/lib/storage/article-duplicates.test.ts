// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addArticles,
  addFeed,
  bulkUpdateArticlesReadStatus,
  db,
  getUniqueUnreadCount,
  markArticleAsRead,
} from './db';

const makeFeed = (url: string) =>
  addFeed({
    url,
    title: url,
    updateInterval: 0,
    lastFetchTime: 0,
    lastFetchStatus: 'success',
    unreadCount: 0,
  });

const makeArticle = (feedId: string, guid: string, overrides: Record<string, unknown> = {}) => ({
  feedId,
  title: '完全相同的一篇文章',
  link: `https://example.test/${guid}`,
  pubDate: 1_700_000_000_000,
  guid,
  content: '<p>正文内容 <strong>加粗</strong></p>',
  isRead: false,
  isStarred: false,
  ...overrides,
});

describe('跨订阅源的完全重复文章', () => {
  beforeEach(async () => {
    await db.articles.clear();
    await db.feeds.clear();
  });

  it('从任意一个订阅源标记已读，其他相同文章也变成已读', async () => {
    const feedA = await makeFeed('https://a.test/rss');
    const feedB = await makeFeed('https://b.test/rss');

    const [articleA] = await addArticles([makeArticle(feedA, 'a-1')]);
    await addArticles([makeArticle(feedB, 'b-1')]);

    const result = await markArticleAsRead(articleA.id);
    expect(result?.feedCounts.has(feedB)).toBe(true);

    const rows = await db.articles.toArray();
    expect(rows).toHaveLength(2);
    expect(rows.every(article => article.isRead)).toBe(true);
  });

  it('已读文章的新副本以已读状态入库', async () => {
    const feedA = await makeFeed('https://a.test/rss');
    const feedC = await makeFeed('https://c.test/rss');

    const [articleA] = await addArticles([makeArticle(feedA, 'a-1')]);
    await markArticleAsRead(articleA.id);

    const [articleC] = await addArticles([makeArticle(feedC, 'c-1')]);
    expect(articleC.isRead).toBe(true);
    expect((await db.articles.get(articleC.id))?.isRead).toBe(true);
    expect(await getUniqueUnreadCount()).toBe(0);
  });

  it('只有标题、时间、正文完全相同的文章才会一起更新', async () => {
    const feedA = await makeFeed('https://a.test/rss');
    const feedB = await makeFeed('https://b.test/rss');
    const feedC = await makeFeed('https://c.test/rss');

    const [articleA] = await addArticles([makeArticle(feedA, 'a-1')]);
    await addArticles([makeArticle(feedB, 'b-1')]);
    await addArticles([
      makeArticle(feedC, 'c-1', {
        title: '同一个标题但正文不同',
        content: '<p>另一段正文</p>',
      }),
    ]);

    await markArticleAsRead(articleA.id);

    const articleC = await db.articles.where('feedId').equals(feedC).first();
    expect(articleC?.isRead).toBe(false);
    expect(await getUniqueUnreadCount()).toBe(1);
  });

  it('批量标记已读时同样按完全相同文章展开', async () => {
    const feedA = await makeFeed('https://a.test/rss');
    const feedB = await makeFeed('https://b.test/rss');

    const [articleA] = await addArticles([makeArticle(feedA, 'a-1')]);
    await addArticles([makeArticle(feedB, 'b-1')]);

    const counts = await bulkUpdateArticlesReadStatus([articleA], true);
    expect(counts.get(feedA)).toBe(0);
    expect(counts.get(feedB)).toBe(0);
    expect((await db.articles.toArray()).every(article => article.isRead)).toBe(true);
  });
});
