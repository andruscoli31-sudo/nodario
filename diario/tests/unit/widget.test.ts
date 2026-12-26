import { describe, expect, it } from 'vitest';
import { widgetPayload } from '../../src/app/services';
import { counters, daySignal, eventIndex, eventsRev } from '../../src/app/store';
import type { Counter } from '../../src/model/types';

/** Contratto dei widget v2 (docs/diario/WIDGET.md). */
describe('widget: contenuto inviato al lato nativo (punto 10)', () => {
  const c = (id: string, active = true, order = 0): Counter => ({
    id,
    name: 'C' + id,
    icon: 'coffee',
    color: 'blu-4',
    step: 0.5,
    unit: 'l',
    active,
    order,
    createdAt: 0,
    updatedAt: 0,
  });

  it('agenda di 14 giorni, contatori attivi con valori di oggi e di ieri, testi tradotti', () => {
    eventIndex.add({
      id: 'e1',
      title: 'Yoga',
      note: '',
      start: '2026-12-10T18:00',
      end: '2026-12-10T19:00',
      categoryId: null,
      reminders: [],
      rule: { freq: 'weekly', interval: 1 },
      createdAt: 0,
      updatedAt: 0,
    });
    eventsRev.value++;
    counters.value = [c('a'), c('b', false, 1)];
    daySignal('2026-12-09').value = {
      date: '2026-12-09',
      day: { date: '2026-12-09', schema: 5, createdAt: 0, updatedAt: 0, counters: { a: 1.5, b: 3 } },
      notes: [],
    };
    const p = widgetPayload('2026-12-09', false);
    expect(Object.keys(p.agenda)).toEqual(['2026-12-10', '2026-12-17']);
    expect(p.agenda['2026-12-10']).toEqual([{ time: '18:00', title: 'Yoga', color: expect.stringMatching(/^#[0-9A-F]{6}$/i) }]);
    expect(p.counters).toEqual([{ id: 'a', name: 'Ca', unit: 'l', step: 0.5 }]);
    expect(p.counterValues).toEqual({ '2026-12-08': {}, '2026-12-09': { a: 1.5 } });
    expect(p.texts.locale).toBe('it');
    expect(p.texts.minus).toContain('%s');
    expect(p.locked).toBe(false);
  });

  it('con il blocco attivo non esce alcun contenuto', () => {
    const p = widgetPayload('2026-12-09', true);
    expect(p.locked).toBe(true);
    expect(p.agenda).toEqual({});
    expect(p.counters).toEqual([]);
    expect(p.proposals.next).toEqual([]);
    expect(JSON.stringify(p)).not.toContain('Yoga');
  });
});
