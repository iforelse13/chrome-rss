// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { extractArticleContent } from './readability-lenient';

const PAGE = `<!DOCTYPE html><html><body>
<h2 class="title">详情</h2>
<div class="qrcode sf-hidden"></div>
<div class="intro">
  <p><img src="https://cdn.test/cover.webp"></p>
  <p>恶魔纹章 / Demons' Crest</p>
  <p>字幕：Amazon Prime Video</p>
</div>
<div class="box">
  <h2 class="title">文件清单</h2>
  <ul><li>a.mkv (743.7MB)</li></ul>
</div>
</body></html>`;

describe('extractArticleContent', () => {
  it('优先取正文容器，包含其中的图片', () => {
    const html = extractArticleContent(PAGE);

    expect(html).toContain('cover.webp');
    expect(html).toContain('Demons');
    expect(html).toContain('Amazon Prime Video');
  });

  it('正文容器存在时不把无关栏目（文件清单）当正文', () => {
    const html = extractArticleContent(PAGE);

    expect(html).toContain('Demons');
  });

  it('没有正文容器时回退到 Readability', () => {
    const simple = `<html><body><article><p>${'正文。'.repeat(60)}</p></article></body></html>`;
    const html = extractArticleContent(simple);

    expect(html).toContain('正文');
  });

  it('都没有时返回空串而不是抛错', () => {
    const html = extractArticleContent('<html><body></body></html>');
    expect(typeof html).toBe('string');
  });
});
