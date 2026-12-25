import { useState } from 'preact/hooks';
import { fmtNum, useT } from '../../i18n';
import { addDays } from '../../model/dates';
import { categoryStats, summarize } from '../../model/stats';
import { eventIndex, categories } from '../../app/store';
import { saveFile } from '../../platform/files';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { MOOD_COLORS } from '../../ui/tokens';
import { derived } from './data';
import { moodSwatch } from '../../ui/components';

interface Slide {
  key: string;
  title: string;
  lines: string[];
}

/** «Il tuo anno» (P3): poche pagine sfogliabili, esportabili come immagine PNG. */
export function YearReport({ year }: { year: number }) {
  const t = useT();
  const d = derived.value;
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const s = summarize(from, to, d.days, d.notesByDay, d.photosByDay, eventIndex);
  // mese più sereno
  let best = -1,
    bestAvg = 0;
  for (let m = 0; m < 12; m++) {
    let sum = 0,
      n = 0;
    for (
      let k = `${year}-${String(m + 1).padStart(2, '0')}-01`;
      k.slice(5, 7) === String(m + 1).padStart(2, '0');
      k = addDays(k, 1)
    ) {
      const v = d.days.get(k)?.mood;
      if (v) {
        sum += v;
        n++;
      }
    }
    if (n >= 3 && sum / n > bestAvg) {
      bestAvg = sum / n;
      best = m;
    }
  }
  const cats = categoryStats(eventIndex, categories.value, from, to, t.event.noCategory);
  const moodCounts = [0, 0, 0, 0, 0];
  for (const [k, day] of d.days) if (k.startsWith(String(year)) && day.mood) moodCounts[day.mood - 1]!++;
  const slides: Slide[] = [
    { key: 'cover', title: t.yearReport.title(year), lines: [t.yearReport.wroteDays(s.daysWithNotes)] },
    { key: 'words', title: fmtNum(s.words), lines: [t.stats.words, t.common.days(s.daysWithNotes)] },
    {
      key: 'mood',
      title: s.moodAvg ? t.mood.levels[Math.round(s.moodAvg) - 1]! : t.insights.noMood,
      lines: [
        best >= 0 ? t.yearReport.bestMonth(t.calendar.months[best]!) : t.insights.notEnough,
        ...moodCounts.map((n, i) => `${t.mood.levels[i]}: ${t.common.days(n)}`),
      ],
    },
    {
      key: 'categories',
      title: cats[0] ? cats[0].name : t.stats.noEvents,
      lines: cats.slice(0, 4).map((c) => `${c.name}: ${t.common.hours(c.minutes / 60)}`),
    },
    { key: 'photos', title: fmtNum(s.photos), lines: [t.stats.photos] },
  ];
  const [i, setI] = useState(0);
  const sl = slides[i]!;
  const exportPng = async () => {
    const blob = await renderSlide(sl, year, sl.key === 'mood' ? moodCounts : null);
    const buf = new Uint8Array(await blob.arrayBuffer());
    await saveFile(`diario-${year}-${sl.key}.png`, buf, 'image/png');
    toast(t.yearReport.exported, 'ok');
  };
  return (
    <div class="stack">
      <div
        class="year-slides"
        tabIndex={0}
        role="group"
        aria-roledescription="carousel"
        aria-label={t.yearReport.title(year)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setI(Math.min(slides.length - 1, i + 1));
          if (e.key === 'ArrowLeft') setI(Math.max(0, i - 1));
        }}
      >
        <article
          class="year-slide"
          aria-live="polite"
          aria-label={`${t.yearReport.slides[sl.key]} (${i + 1}/${slides.length})`}
        >
          <span class="label">{t.yearReport.slides[sl.key]}</span>
          <h3>{sl.title}</h3>
          {sl.key === 'mood' && (
            <div class="mood-strip" aria-hidden="true">
              {moodCounts.map((n, j) => (
                <i key={j} style={{ flex: Math.max(n, 0.0001), ...moodSwatch(j + 1) }} />
              ))}
            </div>
          )}
          {sl.lines.map((l, j) => (
            <p key={j}>{l}</p>
          ))}
        </article>
      </div>
      <div class="row">
        <button
          type="button"
          class="btn btn-icon"
          aria-label={t.yearReport.prev}
          disabled={i === 0}
          onClick={() => setI(i - 1)}
        >
          <Icon name="left" />
        </button>
        <span class="grow center hint">
          {i + 1} / {slides.length}
        </span>
        <button
          type="button"
          class="btn btn-icon"
          aria-label={t.yearReport.next}
          disabled={i === slides.length - 1}
          onClick={() => setI(i + 1)}
        >
          <Icon name="right" />
        </button>
      </div>
      <button type="button" class="btn btn-primary" onClick={() => void exportPng()}>
        <Icon name="download" size={18} />
        {t.yearReport.export}
      </button>
    </div>
  );
}

/** Disegna la pagina su un canvas 1080×1350 con i colori del tema attivo. */
async function renderSlide(s: Slide, year: number, moodCounts: number[] | null): Promise<Blob> {
  await document.fonts?.ready;
  const W = 1080,
    H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const css = getComputedStyle(document.documentElement);
  const v = (n: string, f: string) => css.getPropertyValue(n).trim() || f;
  g.fillStyle = v('--paper', '#F7F2E9');
  g.fillRect(0, 0, W, H);
  g.fillStyle = v('--accent', '#B04832');
  g.fillRect(0, 0, W, 18);
  g.fillStyle = v('--ink-soft', '#6E6A60');
  g.font = '500 40px "Inter Variable", Inter, sans-serif';
  g.fillText(String(year), 96, 180);
  g.fillStyle = v('--ink', '#23212B');
  g.font = '600 120px "Fraunces Variable", Fraunces, serif';
  let y = 420;
  for (const line of wrap(g, s.title, W - 192)) {
    g.fillText(line, 96, y);
    y += 132;
  }
  if (moodCounts) {
    const total = moodCounts.reduce((a, b) => a + b, 0) || 1;
    let x = 96;
    moodCounts.forEach((n, i) => {
      const w = ((W - 192) * n) / total;
      // colori del tema in uso (nel tema scuro il nero ha l'anello chiaro)
      g.fillStyle = v(`--mood-${i + 1}`, MOOD_COLORS[i]!);
      g.fillRect(x, y - 40, Math.max(0, w - 4), 40);
      g.strokeStyle = v(`--mood-${i + 1}-ring`, MOOD_COLORS[i]!);
      g.lineWidth = 2;
      if (w > 4) g.strokeRect(x + 1, y - 39, w - 6, 38);
      x += w;
    });
    y += 60;
  }
  g.fillStyle = v('--ink', '#23212B');
  g.font = '400 48px "Inter Variable", Inter, sans-serif';
  for (const l of s.lines)
    for (const line of wrap(g, l, W - 192)) {
      g.fillText(line, 96, y);
      y += 66;
    }
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (g.measureText(next).width > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}
