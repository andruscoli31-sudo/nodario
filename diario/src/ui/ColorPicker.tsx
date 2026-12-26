import { useState } from 'preact/hooks';
import { useT } from '../i18n';
import {
  FAMILIES,
  PALETTE,
  PATTERNS,
  parseHex,
  patternSVG,
  resolveColor,
  resolveStyle,
  styleCSS,
  type EventStyle,
  type PatternId,
} from '../model/colors';
import { settings, updateSettings } from '../app/store';
import { Icon } from './icons';

interface Props {
  value: EventStyle | null;
  onChange: (s: EventStyle | null) => void;
  /** Colore della categoria, mostrato quando non c'è uno stile proprio. */
  categoryColor?: string;
  previewTitle: string;
}

/**
 * Scelta di colore e motivo per un impegno (punto 3 della seconda mandata).
 * 48 tinte per famiglia, colori personalizzati in esadecimale, sei motivi e un secondo colore.
 */
export function StylePicker(p: Props) {
  const t = useT();
  const [hex, setHex] = useState('');
  const [hexError, setHexError] = useState(false);
  const style = p.value;
  const custom = settings.value.customColors ?? [];

  const pick = (color: string) => p.onChange({ ...style, color } as EventStyle);
  const setPattern = (pat: PatternId | null) => {
    if (!style) return;
    const next: EventStyle = { color: style.color };
    if (pat) {
      next.pattern = pat;
      if (style.color2) next.color2 = style.color2;
    }
    p.onChange(next);
  };
  const setSecond = (c: string | null) => {
    if (!style?.pattern) return;
    const next: EventStyle = { color: style.color, pattern: style.pattern };
    if (c) next.color2 = c;
    p.onChange(next);
  };

  const addCustom = (raw: string) => {
    const h = parseHex(raw);
    if (!h) return setHexError(true);
    setHexError(false);
    setHex('');
    if (!custom.includes(h)) void updateSettings({ customColors: [...custom, h].slice(-24) });
    pick(h);
  };
  const dropCustom = (h: string) => {
    void updateSettings({ customColors: custom.filter((c) => c !== h) });
    if (style?.color === h) p.onChange(null);
  };

  const label = (token: string) => {
    const s = PALETTE.find((x) => x.token === token);
    return s ? `${t.colors.families[s.family]} ${t.colors.step[s.step - 1]}` : token;
  };

  const resolved = style ? resolveStyle(style) : null;
  const preview = style
    ? styleCSS(style)
    : p.categoryColor
      ? styleCSS({ color: p.categoryColor })
      : { background: 'var(--surface)', color: 'var(--ink)' };

  return (
    <fieldset class="plain style-picker">
      <legend class="label">{t.colors.title}</legend>
      <div class="sp-preview" style={preview} data-testid="style-preview" aria-label={t.colors.preview}>
        <span class="sp-preview-text" style={resolved?.backing ? { background: resolved.bg } : {}}>
          {p.previewTitle}
        </span>
      </div>
      <div class="row wrap">
        <button type="button" class="chip" aria-pressed={!style} onClick={() => p.onChange(null)}>
          <span class="dot" style={{ background: p.categoryColor ?? 'var(--line)' }} />
          {t.colors.fromCategory}
        </button>
      </div>
      <div class="sp-grid" role="radiogroup" aria-label={t.colors.title}>
        {FAMILIES.map((f) =>
          PALETTE.filter((s) => s.family === f.id).map((s) => (
            <button
              key={s.token}
              type="button"
              role="radio"
              class="sp-swatch"
              aria-checked={style?.color === s.token}
              aria-label={label(s.token)}
              title={label(s.token)}
              data-token={s.token}
              style={{ background: s.hex }}
              onClick={() => pick(s.token)}
            />
          )),
        )}
      </div>
      <div class="sp-custom">
        <span class="label">{t.colors.custom}</span>
        <div class="row wrap">
          {custom.map((h) => (
            <span class="sp-custom-item" key={h}>
              <button
                type="button"
                role="radio"
                class="sp-swatch"
                aria-checked={style?.color === h}
                aria-label={h}
                title={h}
                style={{ background: h }}
                onClick={() => pick(h)}
              />
              <button
                type="button"
                class="btn-icon sm"
                aria-label={t.colors.removeCustom(h)}
                onClick={() => dropCustom(h)}
              >
                <Icon name="x" />
              </button>
            </span>
          ))}
        </div>
        <div class="row">
          <input
            type="color"
            aria-label={t.colors.custom}
            value={style && style.color.startsWith('#') ? style.color : '#3a7bd5'}
            onChange={(e) => addCustom((e.target as HTMLInputElement).value)}
          />
          <label class="field" style={{ flex: 1 }}>
            <span class="visually-hidden">{t.colors.hexLabel}</span>
            <input
              type="text"
              class="input"
              placeholder="#3A7BD5"
              value={hex}
              maxLength={7}
              autocorrect="off"
              autocapitalize="none"
              spellcheck={false}
              aria-label={t.colors.hexLabel}
              aria-invalid={hexError}
              onInput={(e) => setHex((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustom(hex);
                }
              }}
            />
          </label>
          <button type="button" class="btn" onClick={() => addCustom(hex)}>
            {t.colors.addCustom}
          </button>
        </div>
        {hexError && (
          <p class="error" role="alert">
            {t.colors.hexInvalid}
          </p>
        )}
      </div>
      {style && (
        <>
          <span class="label">{t.colors.pattern}</span>
          <div class="row wrap" role="radiogroup" aria-label={t.colors.pattern}>
            {[null, ...PATTERNS].map((pat) => (
              <button
                key={pat ?? 'none'}
                type="button"
                role="radio"
                class="chip"
                aria-checked={(style.pattern ?? null) === pat}
                data-pattern={pat ?? 'none'}
                onClick={() => setPattern(pat)}
              >
                <span
                  class="sp-pat"
                  style={{
                    background: pat
                      ? `url("data:image/svg+xml,${encodeURIComponent(patternSVG(pat, '#000000', 0.6))}") repeat, ${resolveColor(style.color)}`
                      : resolveColor(style.color),
                  }}
                />
                {t.colors.patterns[pat ?? 'none']}
              </button>
            ))}
          </div>
          {style.pattern && (
            <>
              <span class="label">{t.colors.second}</span>
              <div class="sp-grid small" role="radiogroup" aria-label={t.colors.second}>
                <button
                  type="button"
                  role="radio"
                  class="chip"
                  aria-checked={!style.color2}
                  onClick={() => setSecond(null)}
                >
                  {t.colors.secondAuto}
                </button>
                {[...PALETTE.filter((s) => s.step === 2 || s.step === 4).map((s) => s.token), ...custom].map(
                  (tok) => (
                    <button
                      key={tok}
                      type="button"
                      role="radio"
                      class="sp-swatch"
                      aria-checked={style.color2 === tok}
                      aria-label={tok.startsWith('#') ? tok : label(tok)}
                      style={{ background: resolveColor(tok) }}
                      onClick={() => setSecond(tok)}
                    />
                  ),
                )}
              </div>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
