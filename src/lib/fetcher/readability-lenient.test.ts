// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { extractArticleContent } from './readability-lenient';

/** 模拟 miobt 真实结构：栏目标题与正文是兄弟关系，同在一个 box 里 */
const PAGE = `<!DOCTYPE html><html><body>
<div class="c2">
  <div class="box">
    <h2 class="title">详情</h2>
    <div class="qrcode_enlarged sf-hidden"></div>
    <div class="intro">
      <p><img src="https://cdn.test/cover.webp"></p>
      <p>恶魔纹章 / Demons' Crest</p>
      <p>字幕：Amazon Prime Video</p>
    </div>
  </div>
  <div class="box">
    <h2 class="title">文件清单 文件总数：1，文件总大小：743.7MB</h2>
    <div class="torrent_files"><ul><li>a.mkv</li></ul></div>
  </div>
</div>
</body></html>`;

describe('extractArticleContent', () => {
  it('保留正文字段（图片与文字）', () => {
    const html = extractArticleContent(PAGE);

    expect(html).toContain('cover.webp');
    expect(html).toContain('Demons');
    expect(html).toContain('Amazon Prime Video');
  });

  it('保留正文所属的栏目标题（详情）', () => {
    const html = extractArticleContent(PAGE);

    // 详情是 intro 的兄弟节点，提取时要连同一层容器一起保留
    expect(html).toContain('详情');
  });

  it('保留文件清单栏目及其列表', () => {
    const html = extractArticleContent(PAGE);

    expect(html).toContain('文件清单');
    expect(html).toContain('a.mkv');
  });

  it('不把无关栏目（如侧栏推荐）带进来', () => {
    const withSidebar = PAGE.replace(
      '<div class="c2">',
      '<div class="sidebar">随姬推荐</div><div class="c2">'
    );
    const html = extractArticleContent(withSidebar);

    expect(html).not.toContain('随姬推荐');
  });

  it('没有正文容器时回退 Readability', () => {
    const simple = `<html><body><article><p>${'正文。'.repeat(80)}</p></article></body></html>`;
    const html = extractArticleContent(simple);

    expect(html).toContain('正文');
  });

  it('空页面返回字符串而不抛错', () => {
    expect(typeof extractArticleContent('<html><body></body></html>')).toBe('string');
  });

  it('不因少量无关文字把整页导航提升进来', () => {
    const page = `<html><body>
      <header>站点导航 首页 分类 排行 登录</header>
      <div class="c2"><div class="box">
        <h2 class="title">详情</h2>
        <div class="intro"><p><img src="https://cdn.test/a.webp"></p><p>正文</p></div>
      </div></div>
    </body></html>`;
    const html = extractArticleContent(page);

    expect(html).toContain('正文');
    expect(html).not.toContain('站点导航');
  });
});
