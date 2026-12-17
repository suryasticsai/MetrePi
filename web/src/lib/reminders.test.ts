import { describe, expect, it } from 'vitest';
import { dueReminders } from './reminders';
import type { BusReminder } from './reminders';

const me = { lat: 17.385, lon: 78.4867 };
const base: Omit<BusReminder, 'id' | 'note' | 'createdAt'> = { ...me, radiusM: 1000 };

const busNear = { reg: 'TS01A1', lat: 17.3902, lon: 78.4867, route: '8A' }; // ~580 m
const busFar = { reg: 'TS02B2', lat: 17.47, lon: 78.4867, route: '216' }; // ~9.4 km

describe('bus reminders', () => {
  it('fires when the watched bus is inside the radius', () => {
    const reminders: BusReminder[] = [
      { ...base, id: 'r1', reg: 'TS01A1', note: 'near', createdAt: 1 },
      { ...base, id: 'r2', reg: 'TS02B2', note: 'far', createdAt: 2 },
    ];
    const hits = dueReminders(reminders, [busNear, busFar]);
    expect(hits.map((h) => h.reminder.id)).toEqual(['r1']);
    expect(hits[0]!.distance).toBeLessThan(1000);
  });

  it('matches a route when no registration is set', () => {
    const reminders: BusReminder[] = [{ ...base, radiusM: 20000, id: 'r3', route: '216', note: 'route', createdAt: 3 }];
    expect(dueReminders(reminders, [busNear])).toHaveLength(0);
    expect(dueReminders(reminders, [busFar])).toHaveLength(1);
  });

  it('ignores completed reminders', () => {
    const reminders: BusReminder[] = [{ ...base, id: 'r4', reg: 'TS01A1', note: 'done', createdAt: 4, done: true }];
    expect(dueReminders(reminders, [busNear])).toHaveLength(0);
  });

  it('respects the radius', () => {
    const reminders: BusReminder[] = [{ ...base, id: 'r5', reg: 'TS01A1', radiusM: 300, note: 'tight', createdAt: 5 }];
    expect(dueReminders(reminders, [busNear])).toHaveLength(0);
  });
});
