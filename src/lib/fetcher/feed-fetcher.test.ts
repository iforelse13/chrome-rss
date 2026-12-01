// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import nyaaXml from '@/lib/parser/__fixtures__/nyaa.xml?raw';
import mikanXml from '@/lib/parser/__fixtures__/mikan.xml?raw';
import magnetXml from '@/lib/parser/__fixtures__/magnet.xml?raw';
import { rssParser } from '@/lib/parser/rss-parser';
import { rssItemToArticle } from './feed-fetcher';

const FEED_ID = 'feed-1';

describe('rssItemToArticle 附件透传', () => {
  it('nyaa：种子链接与做种数带到 Article', async () => {
    const feed = await rssParser.parse(nyaaXml);
    const article = rssItemToArticle(feed.items[0], FEED_ID);

    expect(article.enclosures).toHaveLength(1);
    expect(article.enclosures?.[0].url).toBe('https://nyaa.si/download/2192336.torrent');
    expect(article.seeders).toBe(13);
    expect(article.leechers).toBe(14);
    expect(article.size).toBe('1.8 GiB');
    expect(article.category).toBe('Anime - English-translated');
    expect(article.infoHash).toBe('f026a082f2a126a874e99f9aa24adae03f89cc09');
    expect(article.magnets).toEqual(['magnet:?xt=urn:btih:f026a082f2a126a874e99f9aa24adae03f89cc09']);
  });

  it('mikan：enclosure 的 length 带到 Article', async () => {
    const feed = await rssParser.parse(mikanXml);
    const article = rssItemToArticle(feed.items[0], FEED_ID);

    expect(article.enclosures?.[0].length).toBe(61761128);
    expect(article.enclosures?.[0].type).toBe('application/x-bittorrent');
  });

  it('普通条目：不带附件字段，不制造空数组', async () => {
    const feed = await rssParser.parse(magnetXml);
    const article = rssItemToArticle(feed.items[1], FEED_ID);

    expect(article.enclosures).toBeUndefined();
    expect(article.magnets).toEqual([]);
    expect(article.seeders).toBeUndefined();
  });

  it('原有字段不受影响', async () => {
    const feed = await rssParser.parse(nyaaXml);
    const article = rssItemToArticle(feed.items[0], FEED_ID);

    expect(article.feedId).toBe(FEED_ID);
    expect(article.guid).toBe('https://nyaa.si/view/2192336');
    expect(article.isRead).toBe(false);
    expect(article.isStarred).toBe(false);
    expect(article.title).toContain('Futsutsuka');
    expect(Number.isNaN(article.pubDate)).toBe(false);
  });

  it('guid 覆盖参数仍然生效', async () => {
    const feed = await rssParser.parse(nyaaXml);
    const article = rssItemToArticle(feed.items[0], FEED_ID, 'custom-guid');

    expect(article.guid).toBe('custom-guid');
  });
});
