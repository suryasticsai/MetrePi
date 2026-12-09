import { describe, expect, it } from 'vitest';
import { appendMessage, formatTime, initials, makeMessage } from './chat';

describe('chat helpers', () => {
  it('creates a message with a fallback name and trims text', () => {
    const m = makeMessage('driver', '  ', '  hello  ', 1000);
    expect(m.name).toBe('Driver');
    expect(m.text).toBe('  hello  '.slice(0, 500));
    expect(m.id).toBeTruthy();
    expect(m.ts).toBe(1000);
  });

  it('ignores empty messages', () => {
    const list = [makeMessage('passenger', 'A', 'hi', 1)];
    expect(appendMessage(list, makeMessage('driver', 'B', '   ', 2))).toHaveLength(1);
  });

  it('caps the thread length', () => {
    let list: ReturnType<typeof makeMessage>[] = [];
    for (let i = 0; i < 10; i++) list = appendMessage(list, makeMessage('passenger', 'A', 'm' + i, i), 5);
    expect(list).toHaveLength(5);
    expect(list[list.length - 1]?.text).toBe('m9');
  });

  it('builds initials and a time label', () => {
    expect(initials('sai kumar varakala')).toBe('SK');
    expect(initials('')).toBe('MP');
    expect(formatTime(new Date(2026, 0, 1, 9, 5).getTime())).toMatch(/09:05|9:05/);
  });
});
