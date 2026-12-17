import { describe, expect, it } from 'vitest';
import { placeTe, t } from './i18n';

describe('i18n', () => {
  it('translates labels', () => {
    expect(t('planTrip', 'en')).toBe('Plan trip');
    expect(t('planTrip', 'te')).toBe('ప్రయాణం ప్లాన్ చేయండి');
    expect(t('missing.key', 'te')).toBe('missing.key');
  });

  it('knows Telugu place names', () => {
    expect(placeTe('Charminar')).toBe('చార్మినార్');
    expect(placeTe('Charminar Twd Falaknuma')).toBe('చార్మినార్');
    expect(placeTe('Nowhere Unknown')).toBe('');
  });
});
