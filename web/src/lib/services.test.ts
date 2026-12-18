import { describe, expect, it } from 'vitest';
import { addProvider, autoReply, getChat, loadProviders, sendMessage, suggestForCategory } from './services';

describe('nearby services', () => {
  it('adds a provider and lists it', () => {
    const p = addProvider({
      name: 'Test General Store', category: 'grocery', area: 'Near you',
      lat: 17.385, lon: 78.486, note: 'Rice, dal, milk', rating: 5,
    });
    expect(loadProviders().some((x) => x.id === p.id)).toBe(true);
  });

  it('suggests indicators per category', () => {
    expect(suggestForCategory('pharmacy').indicators).toContain('24×7');
    expect(suggestForCategory('meat').indicators).toContain('Halal');
    expect(suggestForCategory('maid').note).toMatch(/cleaning/i);
  });

  it('auto-replies by intent', () => {
    expect(autoReply('what is the price of milk')).toMatch(/price/i);
    expect(autoReply('are you open now?')).toMatch(/available/i);
    expect(autoReply('can you deliver home?')).toMatch(/come to you/i);
    expect(autoReply('hello')).toMatch(/thanks for messaging/i);
  });

  it('stores a chat thread with a reply', () => {
    const p = addProvider({
      name: 'Chat Test Shop', category: 'meat', area: 'Near you',
      lat: 17.384, lon: 78.487, note: 'Chicken', rating: 4,
    });
    const msgs = sendMessage(p.id, 'Do you have 1 kg chicken?', p);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]?.from).toBe('me');
    expect(msgs[1]?.from).toBe('provider');
    expect(getChat(p.id)).toHaveLength(2);
  });
});
