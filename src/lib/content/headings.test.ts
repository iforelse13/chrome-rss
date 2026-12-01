// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { normalizeSectionHeadings } from './headings';

describe('normalizeSectionHeadings', () => {
  it('把详情这种站点栏目标题降级为段落', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2 class="title">详情</h2><p>正文</p>`;

    normalizeSectionHeadings(c);

    expect(c.querySelector('h2')).toBeNull();
    const p = c.querySelector('p.article-meta-heading');
    expect(p?.textContent).toBe('详情');
  });

  it('标签 / 下载地址 等栏目标题同样降级', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2 class="title">标签</h2><h2 class="title">下载地址</h2>`;

    normalizeSectionHeadings(c);

    expect(c.querySelectorAll('h2').length).toBe(0);
    expect(c.querySelectorAll('p.article-meta-heading').length).toBe(2);
  });

  it('长文本元信息标题也降级', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2>文件清单 文件总数：1，文件总大小：653.7MB，特征码：eaab7da417ffae3869ac7b870a9d657e13b971fe</h2>`;

    normalizeSectionHeadings(c);

    expect(c.querySelector('h2')).toBeNull();
    expect(c.querySelector('p.article-meta-heading')?.textContent).toContain('653.7MB');
  });

  it('STORY / STAFF 这类正文小标题保持为标题', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2>STORY</h2><h3>STAFF</h3>`;

    normalizeSectionHeadings(c);

    expect(c.querySelectorAll('h2').length).toBe(1);
    expect(c.querySelectorAll('h3').length).toBe(1);
  });

  it('保留内部 span 结构', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2><span class="left">文件清单</span><span>文件总数：1，文件总大小：653.7MB，特征码：eaab7da417ffae</span></h2>`;

    normalizeSectionHeadings(c);

    expect(c.querySelectorAll('p span').length).toBe(2);
  });

  it('空标题不报错', () => {
    const c = document.createElement('div');
    c.innerHTML = `<h2></h2>`;
    expect(() => normalizeSectionHeadings(c)).not.toThrow();
  });
});
