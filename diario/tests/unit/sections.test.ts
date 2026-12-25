import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORDER,
  hiddenPatch,
  isHidden,
  moveSection,
  normalizePrefs,
  sectionHasData,
  visibleSections,
} from '../../src/model/sections';
import { defaultSettings, withDefaults } from '../../src/model/settings';
import type { Settings } from '../../src/model/types';

describe('ordine delle sezioni (punto 8)', () => {
  it('le impostazioni della prima mandata ricevono l’ordine predefinito, uguale all’editor di prima', () => {
    const old = { ...defaultSettings() } as Partial<Settings>;
    delete old.sections;
    const s = withDefaults(old);
    expect(s.sections.order).toEqual(DEFAULT_ORDER);
    expect(s.sections.order.slice(0, 3)).toEqual(['mood', 'note', 'weather']);
  });

  it('un ordine sporco (backup modificato a mano) viene ripulito', () => {
    const p = normalizePrefs({ order: ['photos', 'xx', 'photos', 'note'], hidden: ['song', 'boh', 'dream'] });
    expect(p.order.slice(0, 2)).toEqual(['photos', 'note']);
    expect(p.order).toHaveLength(DEFAULT_ORDER.length);
    expect(new Set(p.order).size).toBe(p.order.length);
    // le sezioni delle domande guida usano il loro flag, non l'elenco
    expect(p.hidden).toEqual(['song']);
  });

  it('spostare e nascondere', () => {
    expect(moveSection(['mood', 'note', 'weather'], 2, 0)).toEqual(['weather', 'mood', 'note']);
    expect(moveSection(['mood', 'note'], 0, 5)).toEqual(['mood', 'note']);
    const s = defaultSettings();
    const s2 = { ...s, ...hiddenPatch(s, 'photos', true) };
    expect(isHidden(s2, 'photos')).toBe(true);
    expect(visibleSections(s2)).not.toContain('photos');
    // Sogni: la visibilità è il flag della domanda guida
    const s3 = { ...s, ...hiddenPatch(s, 'dream', true) };
    expect(s3.prompts.find((p) => p.builtin === 'dream')!.enabled).toBe(false);
    expect(isHidden(s3, 'dream')).toBe(true);
    expect(s3.sections.hidden).not.toContain('dream');
  });

  it('riconosce le sezioni nascoste che hanno dati, per non farli sparire', () => {
    const b = {
      day: {
        date: '2026-12-09',
        schema: 5,
        createdAt: 1,
        updatedAt: 1,
        mood: 2 as const,
        counters: { a: 1 },
      },
      notes: [
        { id: 'n', date: '2026-12-09', kind: 'dream' as const, text: 'volavo', createdAt: 1, updatedAt: 1 },
      ],
    };
    expect(sectionHasData('dream', b, [])).toBe(true);
    expect(sectionHasData('reflection', b, [])).toBe(false);
    expect(sectionHasData('mood', b, [])).toBe(true);
    expect(sectionHasData('counters', b, [])).toBe(true);
    expect(sectionHasData('photos', b, [{}])).toBe(true);
    expect(sectionHasData('weather', b, [])).toBe(false);
  });
});
