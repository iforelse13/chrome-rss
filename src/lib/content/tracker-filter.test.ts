// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { stripTrackerNoise } from './tracker-filter';

/** 截图里那段的典型结构：标题 + Announce 标签 + 标签 + 一堆 tracker URL */
const TRACKER_BLOCK_HTML = `
<h2>Tracker + 超展开 一超还原</h2>
<p>Announce:</p>
<p>http://open.acgtracker.com:1096/announce</p>
<p>Announce list:</p>
<p>udp://tracker4.itzmx.com:2710/announce<br>
udp://tracker3.itzmx.com:6961/announce<br>
http://open.acgtracker.com:1096/announce<br>
http://tr.bangumi.moe:6969/announce</p>
<p>正片开始</p>
`;

describe('stripTrackerNoise', () => {
  it('移除 Announce 标签和 tracker 地址列表', () => {
    const result = stripTrackerNoise(TRACKER_BLOCK_HTML);

    expect(result).not.toContain('open.acgtracker.com');
    expect(result).not.toContain('itzmx.com');
    expect(result).not.toContain('Announce');
    expect(result).not.toContain('超展开');
  });

  it('保留 tracker 段之后的正常正文', () => {
    const result = stripTrackerNoise(TRACKER_BLOCK_HTML);

    expect(result).toContain('正片开始');
  });

  it('纯文本的 announce 列表也移除', () => {
    const html = `<div>Announce list:<br>udp://tracker.a.com:1337/announce<br>http://tracker.b.net/announce</div><div>正文</div>`;
    const result = stripTrackerNoise(html);

    expect(result).not.toContain('tracker.a.com');
    expect(result).toContain('正文');
  });

  it('单行 tracker 链接（夹在正文中间）也移除', () => {
    const html = `<p>剧情简介。</p><p>http://tracker.example.com:8080/announce</p><p>STAFF 信息。</p>`;
    const result = stripTrackerNoise(html);

    expect(result).not.toContain('tracker.example.com');
    expect(result).toContain('剧情简介');
    expect(result).toContain('STAFF');
  });

  it('不误删普通外链', () => {
    const html = `<p>资源站点：<a href="https://nyaa.si/view/123">nyaa.si</a></p>`;
    const result = stripTrackerNoise(html);

    expect(result).toContain('nyaa.si');
  });

  it('不误删含 announce 一词的正常句子', () => {
    const html = `<p>点击查看五周年纪念公告（Announcement）</p>`;
    const result = stripTrackerNoise(html);

    expect(result).toContain('五周年纪念公告');
  });

  it('没有 tracker 内容的 HTML 原样返回', () => {
    const html = `<p>普通文章正文。</p><p>第二段。</p>`;
    expect(stripTrackerNoise(html)).toBe(html);
  });

  it('空字符串不报错', () => {
    expect(stripTrackerNoise('')).toBe('');
  });
});

describe('stripTrackerNoise 站内实际样本', () => {
  it('announce 拼错成 annonuce 也要识别', () => {
    const html = `<p>http://share.dmhy.org/annonuce</p><p>正文</p>`;
    const result = stripTrackerNoise(html);

    expect(result).not.toContain('annonuce');
    expect(result).toContain('正文');
  });

  it('紧邻 tracker 行的裸链接一起移除（同一段落内）', () => {
    const html = `<p>http://share.dmhy.org/annonuce<br>
http://dmhy.org/annonuce<br>
https://t-115.rhcloud.com/only_for_ylbud</p>
<h2>详情</h2><p>正文内容</p>`;
    const result = stripTrackerNoise(html);

    expect(result).not.toContain('annonuce');
    expect(result).not.toContain('rhcloud');
    expect(result).toContain('详情');
    expect(result).toContain('正文内容');
  });

  it('多个独立段落组成的裸链接块整体移除', () => {
    const html = `<div>http://share.dmhy.org/annonuce</div>
<div>http://dmhy.org/annonuce</div>
<div>https://t-115.rhcloud.com/only_for_ylbud</div>
<h2>详情</h2><p>正文内容</p>`;
    const result = stripTrackerNoise(html);

    expect(result).not.toContain('annonuce');
    expect(result).not.toContain('rhcloud');
    expect(result).toContain('详情');
  });

  it('正文中间单独的普通裸链接不误删', () => {
    const html = `<p>前文。</p><p>https://example.com/normal-page</p><p>后文。</p>`;
    const result = stripTrackerNoise(html);

    expect(result).toContain('example.com/normal-page');
    expect(result).toContain('前文');
  });

  it('正文中的云盘分享裸链接保留', () => {
    const html = `<p>供源。<br>https://pan.quark.cn/s/9968b8dbe5a0</p><p>说明文字</p>`;
    const result = stripTrackerNoise(html);

    expect(result).toContain('pan.quark.cn');
  });
});
