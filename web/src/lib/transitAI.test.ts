import { describe, expect, it } from 'vitest';
import { looksTransit, parseBudget, parsePlaces } from './transitAI';

describe('transitAI parsing', () => {
  it('reads from/to places', () => {
    expect(parsePlaces('from Falaknuma to Secunderabad')).toEqual({ from: 'Falaknuma', to: 'Secunderabad' });
  });

  it('reads a bare "X to Y"', () => {
    expect(parsePlaces('Falaknuma to Secunderabad bus location')).toEqual({ from: 'Falaknuma', to: 'Secunderabad' });
  });

  it('understands "go to"', () => {
    expect(parsePlaces('i need to go to ecil')).toEqual({ to: 'ecil' });
  });

  it('reads a budget in rupees', () => {
    expect(parseBudget('I have ₹50')).toBe(50);
    expect(parseBudget('i have 50 rs')).toBe(50);
    expect(parseBudget('50/- only')).toBe(50);
    expect(parseBudget('who drove the most trips')).toBeNull();
  });

  it('detects transit and budget questions', () => {
    expect(looksTransit('Falaknuma to Secunderabad bus location')).toBe(true);
    expect(looksTransit('i have 50rs i need to go to ecil')).toBe(true);
    expect(looksTransit('who drove the most trips')).toBe(false);
  });
});
