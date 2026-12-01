// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { normalizeSectionHeadings, relocateMetaSections } from './headings';

describe('normalizeSectionHeadings', () => {
  it('把详情这类站点栏目标题降级为段落', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2 class="title">详情</h2><p>正文</p>`;
    normalizeSectionHeadings(c);
    expect(c.querySelector('h2')).toBeNull();
    expect(c.querySelector('p.article-meta-heading')?.textContent).toBe('详情');
  });

  it('STORY / STAFF 这类正文小标题保持为标题', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2>STORY</h2><h3>STAFF</h3>`;
    normalizeSectionHeadings(c);
    expect(c.querySelectorAll('h2').length).toBe(1);
    expect(c.querySelectorAll('h3').length).toBe(1);
  });
});

describe('relocateMetaSections', () => {
  it('把文件清单移到详情之后', () => {
    const c = document.createElement('div');
    c.innerHTML = `
      <p class="article-meta-heading">文件清单</p>
      <div><ul><li>file.mkv</li></ul></div>
      <p class="article-meta-heading">详情</p>
      <p>正文内容</p>`;

    relocateMetaSections(c);

    const html = c.innerHTML;
    // 目标顺序：详情 → 正文 → 文件清单（附属信息收在正文之后）
    expect(html.indexOf('详情')).toBeLessThan(html.indexOf('正文内容'));
    expect(html.indexOf('正文内容')).toBeLessThan(html.indexOf('文件清单'));
  });

  it('没有文件清单时不做改动', () => {
    const c = document.createElement('div');
    c.innerHTML = `<p class="article-meta-heading">详情</p><p>正文</p>`;
    const before = c.innerHTML;
    relocateMetaSections(c);
    expect(c.innerHTML).toBe(before);
  });

  it('文件清单与它的列表一起移动，不拆散', () => {
    const c = document.createElement('div');
    c.innerHTML = `
      <p class="article-meta-heading">文件清单</p>
      <div class="files"><ul><li>a.mkv</li></ul></div>
      <p class="article-meta-heading">详情</p>`;

    relocateMetaSections(c);

    const html = c.innerHTML;
    const filesPos = html.indexOf('a.mkv');
    const listPos = html.indexOf('文件清单');
    expect(filesPos).toBeGreaterThan(listPos);
    expect(html.indexOf('详情')).toBeLessThan(listPos);
  });

  it('没有「详情」标题时也要把文件清单移走', () => {
    const c = document.createElement('div');
    c.innerHTML = `
      <p class="article-meta-heading">文件清单</p>
      <div><ul><li>a.mkv</li></ul></div>
      <p>正文内容</p>`;

    relocateMetaSections(c);

    const html = c.innerHTML;
    expect(html.indexOf('正文内容')).toBeLessThan(html.indexOf('文件清单'));
  });

  it('文件清单若已经在末尾则保持不动', () => {
    const c = document.createElement('div');
    c.innerHTML = `
      <p>正文内容</p>
      <p class="article-meta-heading">文件清单 文件总数：1</p>
      <div><ul><li>a.mkv</li></ul></div>`;

    const before = c.innerHTML;
    relocateMetaSections(c);
    expect(c.innerHTML).toBe(before);
  });
});
