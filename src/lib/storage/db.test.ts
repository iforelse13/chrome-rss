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
    expect(normalizeSettings({}).defaultUpdateInterval).toBe(5);
    expect(normalizeSettings({ defaultUpdateInterval: 0 }).defaultUpdateInterval).toBe(5);
    expect(normalizeSettings({ defaultUpdateInterval: -10 }).defaultUpdateInterval).toBe(5);
    expect(normalizeSettings({ defaultUpdateInterval: Number.NaN }).defaultUpdateInterval).toBe(5);
  });
});

describe('daily digest setting', () => {
  it('defaults to off for existing and new settings', () => {
    expect(normalizeSettings({}).enableDailyDigest).toBe(false);
  });

  it('preserves an explicit opt-in', () => {
    expect(normalizeSettings({ enableDailyDigest: true }).enableDailyDigest).toBe(true);
  });
});

describe('center unread badges setting', () => {
  it('defaults to off', () => {
    expect(normalizeSettings({}).centerUnreadBadges).toBe(false);
  });

  it('preserves an explicit opt-in', () => {
    expect(normalizeSettings({ centerUnreadBadges: true }).centerUnreadBadges).toBe(true);
  });
});

describe('弹窗未读模式', () => {
  it('默认是「全部未读」', () => {
    expect(normalizeSettings({}).popupUnreadMode).toBe('all');
  });

  it('保留三种合法值', () => {
    expect(normalizeSettings({ popupUnreadMode: 'all' }).popupUnreadMode).toBe('all');
    expect(normalizeSettings({ popupUnreadMode: 'time' }).popupUnreadMode).toBe('time');
    expect(normalizeSettings({ popupUnreadMode: 'count' }).popupUnreadMode).toBe('count');
  });

  it('非法值回退到默认', () => {
    // 旧数据（例如改版前的 'mine' / 'recent'）或被手改的库可能带着不认识的值
    const dirty = { popupUnreadMode: 'mine' } as unknown as Parameters<typeof normalizeSettings>[0];
    expect(normalizeSettings(dirty).popupUnreadMode).toBe('all');
  });
});

describe('feed update time setting', () => {
  it('默认开启', () => {
    expect(normalizeSettings({}).showFeedUpdateTime).toBe(true);
  });

  it('可以显式关闭', () => {
    expect(normalizeSettings({ showFeedUpdateTime: false }).showFeedUpdateTime).toBe(false);
  });
});
