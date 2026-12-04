// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { normalizeAIProviderSettings, normalizeSettings } from './db';

describe('AI provider settings normalization', () => {
  it('preserves legacy primary settings without creating fallbacks', () => {
    const settings = normalizeSettings({
      aiApiEndpoint: ' https://saturday.test/v1 ',
      aiApiKey: ' secret ',
      aiModel: ' model ',
    });
    expect(settings.aiApiEndpoint).toBe('https://saturday.test/v1');
    expect(settings.aiApiKey).toBe('secret');
    expect(settings.aiModel).toBe('model');
    expect(settings.aiFallbackProviders).toEqual([]);
  });

  it('keeps valid order, removes incomplete entries, and makes ids unique', () => {
    const providers = normalizeAIProviderSettings([
      { id: 'same', name: 'One', endpoint: 'https://one.test/v1', apiKey: 'one', model: 'a', enabled: true },
      { id: 'same', name: 'Two', endpoint: 'https://two.test/v1', apiKey: 'two', model: 'b', enabled: true },
      { id: 'bad', name: '', endpoint: '', apiKey: '', model: '', enabled: true },
    ]);
    expect(providers.map(provider => provider.name)).toEqual(['One', 'Two']);
    expect(providers.map(provider => provider.id)).toEqual(['same', 'same-2']);
  });
});

describe('defaultUpdateInterval normalization', () => {
  it('keeps a positive value as is', () => {
    expect(normalizeSettings({ defaultUpdateInterval: 30 }).defaultUpdateInterval).toBe(30);
  });

  it('falls back to the default when the stored value is missing or invalid', () => {
    expect(normalizeSettings({}).defaultUpdateInterval).toBe(15);
    expect(normalizeSettings({ defaultUpdateInterval: 0 }).defaultUpdateInterval).toBe(15);
    expect(normalizeSettings({ defaultUpdateInterval: -10 }).defaultUpdateInterval).toBe(15);
    expect(normalizeSettings({ defaultUpdateInterval: Number.NaN }).defaultUpdateInterval).toBe(15);
  });
});

describe('弹窗未读模式', () => {
  it('默认是「我的未读」', () => {
    expect(normalizeSettings({}).popupUnreadMode).toBe('mine');
  });

  it('保留合法值', () => {
    expect(normalizeSettings({ popupUnreadMode: 'recent' }).popupUnreadMode).toBe('recent');
    expect(normalizeSettings({ popupUnreadMode: 'mine' }).popupUnreadMode).toBe('mine');
  });

  it('非法值回退到默认', () => {
    // 旧数据或被手改的库可能带着不认识的值
    const dirty = { popupUnreadMode: 'whatever' } as unknown as Parameters<typeof normalizeSettings>[0];
    expect(normalizeSettings(dirty).popupUnreadMode).toBe('mine');
  });
});
