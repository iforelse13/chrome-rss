// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { demoteMetadataHeadings } from './headings';

describe('demoteMetadataHeadings', () => {
  it('把装着元信息长文本的 h2 降级为段落', () => {
    const container = document.createElement('div');
    container.innerHTML = `<h2 class="title"><span class="left">文件清单</span><span class="right text_normal">文件总数：1，文件总大小：653.7MB，特征码：eaab7da417ffae3869ac7b870a9d657e13b971fe</span></h2>`;

    demoteMetadataHeadings(container);

    expect(container.querySelector('h2')).toBeNull();
    const p = container.querySelector('p');
    expect(p).not.toBeNull();
    expect(p?.className).toBe('article-meta-heading');
    expect(p?.textContent).toContain('文件清单');
    expect(p?.textContent).toContain('653.7MB');
  });

  it('短标题保持原样', () => {
    const container = document.createElement('div');
    container.innerHTML = `<h2>STAFF</h2><h3>剧情简介</h3>`;

    demoteMetadataHeadings(container);

    expect(container.querySelectorAll('h2').length).toBe(1);
    expect(container.querySelectorAll('h3').length).toBe(1);
  });

  it('只降级长文本，不影响同级短标题', () => {
    const container = document.createElement('div');
    container.innerHTML = `<h2>STAFF</h2><h2>文件总数：1，文件总大小：653.7MB，特征码：eaab7da417ffae3869ac7b870a9d657e13b971fe</h2>`;

    demoteMetadataHeadings(container);

    expect(container.querySelectorAll('h2').length).toBe(1);
    expect(container.querySelectorAll('p').length).toBe(1);
  });

  it('保留内部 span 与文本', () => {
    const container = document.createElement('div');
    container.innerHTML = `<h2><span>文件清单</span><span>文件总数：1，文件总大小：653.7MB，特征码：eaab7da417ffae3869ac7b870a9d657e13b971fe</span></h2>`;

    demoteMetadataHeadings(container);

    expect(container.querySelectorAll('p span').length).toBe(2);
  });

  it('空标题不报错', () => {
    const container = document.createElement('div');
    container.innerHTML = `<h2></h2>`;
    expect(() => demoteMetadataHeadings(container)).not.toThrow();
  });
});
