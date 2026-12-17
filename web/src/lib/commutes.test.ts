import { describe, expect, it } from 'vitest';
import { loadCommutes, removeCommute, saveCommute } from './commutes';

describe('commutes', () => {
  it('saves, loads and removes', () => {
    const c = saveCommute({ from: 'Charminar', to: 'Uppal', vias: ['Secunderabad'] });
    expect(loadCommutes()[0]).toMatchObject({ id: c.id, from: 'Charminar', to: 'Uppal', vias: ['Secunderabad'] });
    removeCommute(c.id);
    expect(loadCommutes().find((x) => x.id === c.id)).toBeUndefined();
  });
});
