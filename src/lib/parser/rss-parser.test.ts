// @vitest-environment node
import { describe, expect, it } from 'vitest';
import nyaaXml from './__fixtures__/nyaa.xml?raw';
import mikanXml from './__fixtures__/mikan.xml?raw';
import miobtXml from './__fixtures__/miobt.xml?raw';
import magnetXml from './__fixtures__/magnet.xml?raw';
import { rssParser } from './rss-parser';

const FIXTURES: Record<string, string> = {
  'nyaa.xml': nyaaXml,
  'mikan.xml': mikanXml,
  'miobt.xml': miobtXml,
  'magnet.xml': magnetXml,
};

function fixture(name: string): string {
  const xml = FIXTURES[name];
  if (!xml) throw new Error(`未找到 fixture: ${name}`);
  return xml;
}

const MAGNET_A = 'magnet:?xt=urn:btih:ABCDEF1234567890ABCDEF1234567890ABCDEF12';
const MAGNET_B = 'magnet:?xt=urn:btih:1111111111111111111111111111111111111111';

describe('RSSParser 种子附件解析', () => {
  describe('磁力与 HTML 内的种子链接', () => {
    it('只有 magnet enclosure 时归入 magnets，不产生假的 torrent 附件', async () => {
      const feed = await rssParser.parse(`<?xml version="1.0"?>
        <rss version="2.0"><channel><title>magnet-only</title>
          <item>
            <title>dmhy test</title>
            <link>https://share.dmhy.org/topics/view/1.html</link>
            <enclosure url="${MAGNET_A}" type="application/x-bittorrent" />
          </item>
        </channel></rss>`);
      const item = feed.items[0];

      expect(item.enclosures).toBeUndefined();
      expect(item.magnets).toEqual([MAGNET_A]);
    });

    it('description 里的 .torrent href 会被识别为附件', async () => {
      const feed = await rssParser.parse(`<?xml version="1.0"?>
        <rss version="2.0"><channel><title>html-link</title>
          <item>
            <title>dmhy test</title>
            <link>https://share.dmhy.org/topics/view/1.html</link>
            <description><![CDATA[<a href="//dl.dmhy.org/2026/12/06/abc.torrent">下载</a>]]></description>
          </item>
        </channel></rss>`);
      const item = feed.items[0];

      expect(item.enclosures?.[0]).toMatchObject({
        url: 'https://dl.dmhy.org/2026/12/06/abc.torrent',
        type: 'application/x-bittorrent',
      });
    });
  });

  describe('nyaa.si：种子地址在 <link>，无 enclosure', () => {
    it('把 .torrent 的 link 识别为种子附件', async () => {
      const feed = await rssParser.parse(fixture('nyaa.xml'));
      const item = feed.items[0];

      expect(item.enclosures).toHaveLength(1);
      expect(item.enclosures?.[0].url).toBe('https://nyaa.si/download/2192336.torrent');
      expect(item.enclosures?.[0].type).toBe('application/x-bittorrent');
    });

    it('解析 nyaa 扩展字段（标签名已被转成小写）', async () => {
      const feed = await rssParser.parse(fixture('nyaa.xml'));
      const item = feed.items[0];

      expect(item.seeders).toBe(13);
      expect(item.leechers).toBe(14);
      expect(item.infoHash).toBe('f026a082f2a126a874e99f9aa24adae03f89cc09');
      expect(item.category).toBe('Anime - English-translated');
      expect(item.size).toBe('1.8 GiB');
    });

    it('有 infoHash 时拼出 magnet 链接', async () => {
      const feed = await rssParser.parse(fixture('nyaa.xml'));
      const item = feed.items[0];

      expect(item.magnets).toEqual([
        'magnet:?xt=urn:btih:f026a082f2a126a874e99f9aa24adae03f89cc09',
      ]);
    });
  });

  describe('mikanani.me：标准 enclosure', () => {
    it('解析 enclosure 的 url / type / length', async () => {
      const feed = await rssParser.parse(fixture('mikan.xml'));
      const item = feed.items[0];

      expect(item.enclosures).toHaveLength(1);
      expect(item.enclosures?.[0]).toEqual({
        url: 'https://mikanani.me/Download/20210331/7b5cbcdecf55cf0ccf6a111d3a665c3fcbabf11d.torrent',
        type: 'application/x-bittorrent',
        length: 61761128,
      });
    });

    it('详情页 link 不被误判成种子', async () => {
      const feed = await rssParser.parse(fixture('mikan.xml'));
      const item = feed.items[0];

      expect(item.link).toBe('https://mikanani.me/Home/Episode/7b5cbcdecf55cf0ccf6a111d3a665c3fcbabf11d');
      expect(item.enclosures?.some(e => e.url === item.link)).toBe(false);
    });

    it('没有 seeder 字段时不制造假数据', async () => {
      const feed = await rssParser.parse(fixture('mikan.xml'));

      expect(feed.items[0].seeders).toBeUndefined();
    });
  });

  describe('miobt.com：URL 不以 .torrent 结尾，靠 type 判定', () => {
    it('解析跳转式 enclosure 并解码 &amp;', async () => {
      const feed = await rssParser.parse(fixture('miobt.xml'));
      const item = feed.items[0];

      expect(item.enclosures).toHaveLength(1);
      expect(item.enclosures?.[0].url).toBe(
        'http://v2.uploadbt.com/?r=down&hash=c8dc249a55346bc30725674d9e15b36d91a49731'
      );
      expect(item.enclosures?.[0].type).toBe('application/x-bittorrent');
    });

    it('HTML 详情页 link 不被误判成种子', async () => {
      const feed = await rssParser.parse(fixture('miobt.xml'));
      const item = feed.items[0];

      expect(item.link).toBe('http://www.miobt.com/show-c8dc249a55346bc30725674d9e15b36d91a49731.html');
      expect(item.enclosures?.some(e => e.url === item.link)).toBe(false);
    });

    it('解析普通 <category> 文本', async () => {
      const feed = await rssParser.parse(fixture('miobt.xml'));

      expect(feed.items[0].category).toBe('动画');
    });
  });

  describe('正文中的 magnet 链接', () => {
    it('从 description HTML 里提取全部 magnet，去重保序', async () => {
      const feed = await rssParser.parse(fixture('magnet.xml'));

      expect(feed.items[0].magnets).toEqual([MAGNET_A, MAGNET_B]);
    });

    it('没有磁力的条目返回空数组而不是 undefined', async () => {
      const feed = await rssParser.parse(fixture('magnet.xml'));

      expect(feed.items[1].magnets).toEqual([]);
    });
  });

  describe('向后兼容', () => {
    it('没有附件的普通 feed 不产生 enclosures 字段', async () => {
      const feed = await rssParser.parse(fixture('magnet.xml'));

      expect(feed.items[1].enclosures).toBeUndefined();
    });

    it('原有字段解析不受影响', async () => {
      const feed = await rssParser.parse(fixture('nyaa.xml'));

      expect(feed.title).toBe('Nyaa - Home - Torrent File RSS');
      expect(feed.items[0].guid).toBe('https://nyaa.si/view/2192336');
      expect(feed.items[0].pubDate).toBe('Tue, 01 Dec 2026 09:02:40 -0000');
    });
  });

  describe('Atom 格式', () => {
    it('解析 Atom link rel=enclosure', async () => {
      const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom 种子源</title>
  <link rel="alternate" href="https://example.test/"/>
  <entry>
    <title>某番 - 01</title>
    <link rel="alternate" href="https://example.test/view/1"/>
    <link rel="enclosure" href="https://example.test/1.torrent" type="application/x-bittorrent" length="12345"/>
    <id>urn:uuid:1</id>
    <updated>2026-12-01T10:00:00Z</updated>
  </entry>
</feed>`;
      const feed = await rssParser.parse(xml);
      const item = feed.items[0];

      expect(item.enclosures).toHaveLength(1);
      expect(item.enclosures?.[0]).toEqual({
        url: 'https://example.test/1.torrent',
        type: 'application/x-bittorrent',
        length: 12345,
      });
    });
  });
});
