import { useEffect, useState } from 'preact/hooks';
import { fmtMedium, useT } from '../../i18n';
import { closeLayer, replaceTopLayer } from '../../app/nav';
import { hidePhoto, photosSignal, updatePhoto } from '../../app/store';
import { BlobImage, Layer } from '../../ui/components';
import { confirmDialog, undoable } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { PROSE } from '../../ui/textinput';

export function PhotoViewer({ date, index }: { date: string; index: number }) {
  const t = useT();
  const photos = photosSignal(date).value;
  const i = Math.min(index, photos.length - 1);
  const p = photos[i];
  const [caption, setCaption] = useState(p?.caption ?? '');
  useEffect(() => setCaption(p?.caption ?? ''), [p?.id]);
  if (!p) {
    queueMicrotask(() => closeLayer());
    return null;
  }
  const go = (d: number) => {
    const n = (i + d + photos.length) % photos.length;
    replaceTopLayer({ type: 'photo', date, index: n });
  };
  const saveCaption = () => {
    if (caption !== p.caption) void updatePhoto({ ...p, caption });
  };
  const del = async () => {
    const ok = await confirmDialog({
      title: t.photos.deleteTitle,
      body: t.photos.deleteBody,
      confirm: t.common.delete,
      danger: true,
    });
    if (!ok) return;
    const h = hidePhoto(p);
    undoable(t.photos.deleted, h.undo, h.commit);
    if (photos.length <= 1) closeLayer();
  };
  return (
    <Layer
      title={`${fmtMedium(date)} · ${t.photos.of(i + 1, photos.length)}`}
      onClose={saveCaption}
      actions={
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.common.delete}
          onClick={() => void del()}
        >
          <Icon name="trash" />
        </button>
      }
    >
      <div
        class="viewer"
        tabIndex={0}
        aria-label={t.photos.viewer}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(1);
          if (e.key === 'ArrowLeft') go(-1);
        }}
      >
        <BlobImage
          key={p.blobKey}
          blobKey={p.blobKey}
          alt={p.caption || t.photos.viewer}
          class="viewer-img"
          eager
        />
      </div>
      {photos.length > 1 && (
        <div class="row" style={{ justifyContent: 'space-between', marginTop: '8px' }}>
          <button
            type="button"
            class="btn"
            onClick={() => (saveCaption(), go(-1))}
            aria-label={t.photos.prev}
          >
            <Icon name="left" />
          </button>
          <span class="hint">{t.photos.of(i + 1, photos.length)}</span>
          <button type="button" class="btn" onClick={() => (saveCaption(), go(1))} aria-label={t.photos.next}>
            <Icon name="right" />
          </button>
        </div>
      )}
      <label class="field" style={{ marginTop: '16px' }}>
        <span>{t.photos.caption}</span>
        <input
          {...PROSE}
          class="input"
          value={caption}
          placeholder={t.photos.captionPlaceholder}
          onInput={(e) => setCaption((e.target as HTMLInputElement).value)}
          onBlur={saveCaption}
        />
      </label>
    </Layer>
  );
}
