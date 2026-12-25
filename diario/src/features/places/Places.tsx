import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtLong, useT } from '../../i18n';
import { newId } from '../../model/ids';
import type { Place } from '../../model/types';
import { openLayer } from '../../app/nav';
import { deleteSimple, places, saveSimple } from '../../app/store';
import { Segmented } from '../../ui/components';
import { toast, undoable } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { derived } from '../tools/data';
import './places.css';
import { PROSE } from '../../ui/textinput';

/**
 * Luoghi (P2). La mappa (Leaflet) si carica solo aprendo la vista Mappa: è l'unico punto
 * dell'app che usa la rete, per le tile di OpenStreetMap. La posizione si legge solo
 * quando l'utente tocca «Usa posizione attuale».
 */
export function PlacesTool() {
  const t = useT();
  const [view, setView] = useState<'list' | 'map'>('list');
  const [form, setForm] = useState<{
    id?: string;
    name: string;
    lat: string;
    lng: string;
    note: string;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const list = places.value;

  const save = async (e: Event) => {
    e.preventDefault();
    if (!form) return;
    const lat = Number(form.lat.replace(',', '.'));
    const lng = Number(form.lng.replace(',', '.'));
    if (
      !form.name.trim() ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    )
      return toast(t.places.invalid, 'error');
    const now = Date.now();
    const prev = form.id ? list.find((p) => p.id === form.id) : undefined;
    await saveSimple('places', {
      id: form.id ?? newId('l'),
      name: form.name.trim(),
      lat,
      lng,
      note: form.note,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    });
    setForm(null);
  };

  const locate = () => {
    if (!('geolocation' in navigator)) return toast(t.places.locationDenied, 'error');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setForm(
          (f) =>
            ({
              ...(f ?? { name: '', note: '' }),
              lat: pos.coords.latitude.toFixed(5),
              lng: pos.coords.longitude.toFixed(5),
            }) as NonNullable<typeof f>,
        );
      },
      () => {
        setLocating(false);
        toast(t.places.locationDenied, 'error');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  return (
    <div class="stack">
      <Segmented
        label={t.places.title}
        value={view}
        onChange={setView}
        options={[
          { value: 'list', label: t.places.list },
          { value: 'map', label: t.places.map },
        ]}
      />
      {view === 'map' && (
        <PlacesMap
          onPick={(lat, lng) =>
            setForm((f) => ({ ...(f ?? { name: '', note: '' }), lat: lat.toFixed(5), lng: lng.toFixed(5) }))
          }
        />
      )}
      {form ? (
        <form class="card stack" onSubmit={(e) => void save(e)}>
          <label class="field">
            <span>{t.places.name}</span>
            <input
              {...PROSE}
              class="input"
              data-autofocus
              value={form.name}
              onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })}
            />
          </label>
          <div class="row">
            <label class="field grow">
              <span>{t.places.lat}</span>
              <input
                class="input"
                inputMode="decimal"
                value={form.lat}
                onInput={(e) => setForm({ ...form, lat: (e.target as HTMLInputElement).value })}
              />
            </label>
            <label class="field grow">
              <span>{t.places.lng}</span>
              <input
                class="input"
                inputMode="decimal"
                value={form.lng}
                onInput={(e) => setForm({ ...form, lng: (e.target as HTMLInputElement).value })}
              />
            </label>
          </div>
          <button type="button" class="btn" onClick={locate} disabled={locating}>
            <Icon name="locate" size={18} />
            {locating ? t.places.locating : t.places.useLocation}
          </button>
          {view === 'map' && <p class="hint">{t.places.tapMap}</p>}
          <label class="field">
            <span>{t.places.note}</span>
            <input
              {...PROSE}
              class="input"
              value={form.note}
              onInput={(e) => setForm({ ...form, note: (e.target as HTMLInputElement).value })}
            />
          </label>
          <div class="row">
            <button type="button" class="btn btn-ghost grow" onClick={() => setForm(null)}>
              {t.common.cancel}
            </button>
            <button type="submit" class="btn btn-primary grow">
              {t.common.save}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          class="btn btn-primary"
          onClick={() => setForm({ name: '', lat: '', lng: '', note: '' })}
        >
          <Icon name="plus" size={18} />
          {t.places.add}
        </button>
      )}
      {list.length ? (
        <ul class="list">
          {list.map((p) => (
            <PlaceRow
              key={p.id}
              p={p}
              onEdit={() =>
                setForm({ id: p.id, name: p.name, lat: String(p.lat), lng: String(p.lng), note: p.note })
              }
            />
          ))}
        </ul>
      ) : (
        <p class="empty">{t.places.empty}</p>
      )}
    </div>
  );
}

function PlaceRow({ p, onEdit }: { p: Place; onEdit: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const days = open
    ? [...derived.value.days.values()]
        .filter((d) => d.placeIds?.includes(p.id))
        .map((d) => d.date)
        .sort()
        .reverse()
    : [];
  return (
    <li class="place-row">
      <div class="row">
        <Icon name="pin" size={20} />
        <button type="button" class="list-btn grow" aria-expanded={open} onClick={() => setOpen(!open)}>
          <b>{p.name}</b>
          <span class="hint">
            {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
            {p.note ? ` · ${p.note}` : ''}
          </span>
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={`${t.common.edit} ${p.name}`}
          onClick={onEdit}
        >
          <Icon name="pen" />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={`${t.common.delete} ${p.name}`}
          onClick={async () => {
            const undo = await deleteSimple('places', p.id);
            undoable(t.places.deleted, undo);
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      {open && (
        <div class="place-days">
          <span class="label">{t.places.days}</span>
          {days.length ? (
            <div class="row wrap">
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  class="chip"
                  onClick={() => openLayer({ type: 'editor', date: d })}
                >
                  {fmtLong(d)}
                </button>
              ))}
            </div>
          ) : (
            <p class="hint">{t.places.noDays}</p>
          )}
        </div>
      )}
    </li>
  );
}

function PlacesMap({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(!navigator.onLine);
  const list = places.value;
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  useEffect(() => {
    let map: import('leaflet').Map | null = null;
    let alive = true;
    void (async () => {
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');
      if (!alive || !ref.current) return;
      map = L.map(ref.current, { attributionControl: true }).setView(
        list[0] ? [list[0].lat, list[0].lng] : [41.9, 12.5],
        list[0] ? 12 : 5,
      );
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap',
      });
      tiles.on('tileerror', () => setFailed(true));
      tiles.addTo(map);
      const pts: [number, number][] = [];
      for (const p of list) {
        L.circleMarker([p.lat, p.lng], {
          radius: 9,
          color: '#fff',
          weight: 2,
          fillColor: '#B04832',
          fillOpacity: 1,
        })
          .addTo(map)
          .bindTooltip(p.name);
        pts.push([p.lat, p.lng]);
      }
      if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30] });
      map.on('click', (e: import('leaflet').LeafletMouseEvent) =>
        pickRef.current(e.latlng.lat, e.latlng.lng),
      );
    })().catch(() => setFailed(true));
    return () => {
      alive = false;
      map?.remove();
    };
  }, [list.map((p) => p.id + p.lat + p.lng).join()]);
  return (
    <div class="stack">
      <p class="hint">{t.places.mapNotice}</p>
      {failed && <p class="hint">{t.places.mapOffline}</p>}
      <div ref={ref} class="places-map" role="application" aria-label={t.places.map} />
    </div>
  );
}
