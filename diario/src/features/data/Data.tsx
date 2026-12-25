import { useEffect, useState } from 'preact/hooks';
import { fmtBytes, fmtDate, fmtNum, useT } from '../../i18n';
import { toICS, icsToEvents } from '../../model/ics';
import { toISODate } from '../../model/dates';
import { newId } from '../../model/ids';
import type { Snapshot } from '../../model/types';
import { categories, createEvent, eventIndex, saveSimple, settings, updateSettings } from '../../app/store';
import {
  applyImport,
  canPickFolder,
  chooseBackupFolder,
  deleteLocalV4,
  detectLocalV4,
  exportZip,
  migrateLocalV4,
  persistenceStatus,
  previewImport,
  requestPersistence,
  runBackup,
  wipeEverything,
} from '../../app/services';
import { isNative } from '../../platform/native';
import { pickFiles, saveFile, stamp } from '../../platform/files';
import {
  ImportError,
  parseImportFile,
  parseImportText,
  type MergePlan,
  type ParsedImport,
} from '../../storage/backup';
import type { MigrationReport } from '../../storage/migrations/v4';
import { Progress } from '../../ui/components';
import { confirmDialog, openDialog, toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { CATEGORY_COLORS } from '../../ui/tokens';
import './data.css';

type T = ReturnType<typeof useT>;

/** Chiede una frase segreta (due volte se `confirm`). */
export function askPassphrase(t: T, title: string, confirm: boolean): Promise<string | null> {
  return openDialog<string>(title, (close) => (
    <PassphraseForm t={t} title={title} confirm={confirm} close={close} />
  ));
}

function PassphraseForm({
  t,
  title,
  confirm,
  close,
}: {
  t: T;
  title: string;
  confirm: boolean;
  close: (v: string | null) => void;
}) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [err, setErr] = useState('');
  return (
    <form
      class="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (a.length < 4) return setErr(t.settings.pinTooShort);
        if (confirm && a !== b) return setErr(t.data.passphraseMismatch);
        close(a);
      }}
    >
      <h2>{title}</h2>
      <label class="field">
        <span>{t.data.passphrase}</span>
        <input
          class="input"
          type="password"
          autocomplete="new-password"
          data-autofocus
          value={a}
          onInput={(e) => setA((e.target as HTMLInputElement).value)}
        />
      </label>
      {confirm && (
        <label class="field">
          <span>{t.data.passphraseRepeat}</span>
          <input
            class="input"
            type="password"
            autocomplete="new-password"
            value={b}
            onInput={(e) => setB((e.target as HTMLInputElement).value)}
          />
        </label>
      )}
      {err && (
        <p class="error" role="alert">
          {err}
        </p>
      )}
      <div class="row">
        <button type="button" class="btn btn-ghost grow" onClick={() => close(null)}>
          {t.common.cancel}
        </button>
        <button type="submit" class="btn btn-primary grow">
          {t.common.confirm}
        </button>
      </div>
    </form>
  );
}

export function DataTool() {
  const t = useT();
  return (
    <div class="stack data-tool">
      <MigrationSection />
      <ExportSection />
      <ImportSection />
      <AutoBackupSection />
      <StorageSection />
      <section class="card stack danger-zone">
        <h3 class="section-title">{t.data.wipe}</h3>
        <p class="hint">{t.data.wipeBody}</p>
        <button
          type="button"
          class="btn btn-danger"
          onClick={async () => {
            if (
              !(await confirmDialog({
                title: t.data.wipeTitle,
                body: t.data.wipeBody,
                confirm: t.data.wipeConfirm,
                danger: true,
              }))
            )
              return;
            await wipeEverything();
            toast(t.data.wiped, 'ok');
          }}
        >
          <Icon name="trash" size={18} />
          {t.data.wipe}
        </button>
      </section>
    </div>
  );
}

/* ---------------- Migrazione v4 (B1) ---------------- */

export function MigrationSection({ onDone }: { onDone?: () => void }) {
  const t = useT();
  const [found, setFound] = useState(() => detectLocalV4());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ report: MigrationReport; missingPhotos: number } | null>(null);
  if (!found && !result) return null;
  const run = async () => {
    if (!found) return;
    setBusy(true);
    try {
      const r = await migrateLocalV4(found);
      setResult(r);
      toast(t.data.migrateDone, 'ok');
      onDone?.();
    } catch (e) {
      console.error(e);
      toast(t.data.importFailed, 'error', 6000);
    } finally {
      setBusy(false);
    }
  };
  const delOld = async () => {
    if (
      !(await confirmDialog({
        title: t.data.migrateDeleteOldTitle,
        body: t.data.migrateDeleteOldBody,
        confirm: t.common.delete,
        danger: true,
      }))
    )
      return;
    await deleteLocalV4();
    setFound(null);
    toast(t.data.migrateDeletedOld, 'ok');
  };
  return (
    <section class="card stack" aria-labelledby="mig-h" data-testid="migration">
      <h3 id="mig-h" class="section-title">
        {t.data.migrate}
      </h3>
      {found && !result && (
        <>
          <p>{t.data.migrateFound}</p>
          <p class="hint">{t.data.migrateFoundDetail(found.days, found.photos)}</p>
          <p class="hint">{t.data.migrateKeep}</p>
          <button
            type="button"
            class="btn btn-primary"
            disabled={busy}
            onClick={() => void run()}
            data-testid="migrate-run"
          >
            {t.data.migrateRun}
          </button>
        </>
      )}
      {result && (
        <>
          <CountsTable
            before={result.report.before as unknown as Record<string, number>}
            after={result.report.after as unknown as Record<string, number>}
          />
          {result.missingPhotos > 0 && (
            <p class="hint">{t.data.migrateMissingPhotos(result.missingPhotos)}</p>
          )}
          {result.report.warnings.length > 0 && (
            <details>
              <summary>
                {t.data.migrateWarnings} ({result.report.warnings.length})
              </summary>
              <ul>
                {result.report.warnings.slice(0, 50).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}
          <p class="hint">{t.data.migrateKeep}</p>
          {found && (
            <button type="button" class="btn btn-danger" onClick={() => void delOld()}>
              {t.data.migrateDeleteOld}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function CountsTable({ before, after }: { before: Record<string, number>; after: Record<string, number> }) {
  const t = useT();
  const keys = ['days', 'notes', 'events', 'recurring', 'photos', 'countdowns', 'counters', 'words'].filter(
    (k) => k in before || k in after,
  );
  return (
    <table class="compare" data-testid="counts-table">
      <thead>
        <tr>
          <th scope="col" />
          <th scope="col">{t.data.migrateBefore}</th>
          <th scope="col">{t.data.migrateAfter}</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <th scope="row">{t.data.counts[k]}</th>
            <td>{k in before ? fmtNum(before[k]!) : '—'}</td>
            <td>{k in after ? fmtNum(after[k]!) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------------- Esportazione (B2, B3, B7) ---------------- */

function ExportSection() {
  const t = useT();
  const [prog, setProg] = useState<[number, number] | null>(null);
  const run = async (encrypted: boolean) => {
    let pass: string | undefined;
    if (encrypted) {
      const p = await askPassphrase(t, t.data.exportEncrypted, true);
      if (!p) return;
      pass = p;
    }
    setProg([0, 1]);
    try {
      await exportZip((d, tot) => setProg([d, tot]), pass);
      toast(t.data.exported, 'ok');
    } catch (e) {
      console.error(e);
      toast(t.common.error, 'error');
    } finally {
      setProg(null);
    }
  };
  const ics = async () => {
    const names = new Map(categories.value.map((c) => [c.id, c.name]));
    await saveFile(`diario-impegni-${stamp()}.ics`, toICS(eventIndex.all(), names), 'text/calendar');
    toast(t.data.exported, 'ok');
  };
  return (
    <section class="card stack" aria-labelledby="exp-h">
      <h3 id="exp-h" class="section-title">
        {t.data.export}
      </h3>
      <p class="hint">{t.data.exportHint}</p>
      <button
        type="button"
        class="btn btn-primary"
        disabled={!!prog}
        onClick={() => void run(false)}
        data-testid="export-zip"
      >
        <Icon name="download" size={18} />
        {t.data.export}
      </button>
      <p class="hint">{t.data.exportEncryptedHint}</p>
      <button type="button" class="btn" disabled={!!prog} onClick={() => void run(true)}>
        <Icon name="lock" size={18} />
        {t.data.exportEncrypted}
      </button>
      <button type="button" class="btn" onClick={() => void ics()}>
        <Icon name="calendar" size={18} />
        {t.data.icsExport}
      </button>
      {prog && <Progress done={prog[0]} total={prog[1]} label={t.data.exporting(prog[0], prog[1])} />}
    </section>
  );
}

/* ---------------- Importazione con anteprima e fusione ---------------- */

function ImportSection() {
  const t = useT();
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [plan, setPlan] = useState<MergePlan | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => {
    console.warn(e);
    const code = e instanceof ImportError ? e.code : 'unknown';
    toast(
      code === 'wrongPassphrase'
        ? t.data.wrongPassphrase
        : code === 'newer'
          ? t.data.newerFile
          : code === 'unknown'
            ? t.data.unknownFile
            : t.data.importFailed,
      'error',
      6000,
    );
  };

  const prepare = async (p: ParsedImport) => {
    setParsed(p);
    setPlan(p.kind === 'ics' ? null : await previewImport(p));
  };

  const fromFile = async () => {
    const [f] = await pickFiles('.zip,.json,.diario,.ics,application/zip,application/json,text/calendar');
    if (!f) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      try {
        await prepare(await parseImportFile(bytes, f.name));
      } catch (e) {
        if (e instanceof ImportError && e.code === 'needsPassphrase') {
          const pass = await askPassphrase(t, t.data.passphrase, false);
          if (!pass) return;
          await prepare(await parseImportFile(bytes, f.name, pass));
        } else throw e;
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const fromPaste = async () => {
    try {
      await prepare(parseImportText(paste));
    } catch (e) {
      fail(e);
    }
  };

  const apply = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      if (parsed.kind === 'ics') {
        const byName = new Map(categories.value.map((c) => [c.name.toLowerCase(), c.id]));
        const pendingCats: { name: string; id: string }[] = [];
        const evs = icsToEvents(
          parsed.ics ?? [],
          (name) => {
            const k = name.toLowerCase();
            let id = byName.get(k);
            if (!id) {
              id = newId('k');
              byName.set(k, id);
              pendingCats.push({ name, id });
            }
            return id;
          },
          () => newId('e'),
        );
        const now = Date.now();
        for (const [i, c] of pendingCats.entries())
          await saveSimple('categories', {
            id: c.id,
            name: c.name,
            color: CATEGORY_COLORS[(categories.value.length + i) % CATEGORY_COLORS.length]!,
            order: categories.value.length + i,
            createdAt: now,
            updatedAt: now,
          });
        for (const e of evs) {
          const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = e;
          await createEvent(rest);
        }
      } else if (plan) {
        await applyImport(plan.merged as Snapshot, parsed.blobs, plan.newColors, plan.sections);
      }
      toast(t.data.imported, 'ok');
      setParsed(null);
      setPlan(null);
      setPaste('');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="card stack" aria-labelledby="imp-h">
      <h3 id="imp-h" class="section-title">
        {t.data.import}
      </h3>
      <p class="hint">{t.data.importHint}</p>
      <button
        type="button"
        class="btn"
        disabled={busy}
        onClick={() => void fromFile()}
        data-testid="import-file"
      >
        <Icon name="upload" size={18} />
        {t.data.import}
      </button>
      <details>
        <summary>{t.data.importPaste}</summary>
        <p class="hint">{t.data.importPasteHint}</p>
        <label class="visually-hidden" for="paste-v1">
          {t.data.importPaste}
        </label>
        <textarea
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          id="paste-v1"
          class="input mono"
          rows={5}
          value={paste}
          onInput={(e) => setPaste((e.target as HTMLTextAreaElement).value)}
          data-testid="import-paste"
        />
        <button
          type="button"
          class="btn"
          style={{ marginTop: '8px' }}
          disabled={!paste.trim()}
          onClick={() => void fromPaste()}
          data-testid="import-paste-go"
        >
          {t.data.preview}
        </button>
      </details>
      {parsed && (
        <div
          class="import-preview stack"
          role="region"
          aria-label={t.data.preview}
          data-testid="import-preview"
        >
          <h4 class="label">{t.data.preview}</h4>
          {parsed.kind === 'ics' ? (
            <p>{t.data.icsImport((parsed.ics ?? []).filter((x) => !x.recurrenceId).length)}</p>
          ) : (
            plan && (
              <>
                {parsed.v4Report && (
                  <CountsTable
                    before={parsed.v4Report.before as unknown as Record<string, number>}
                    after={parsed.v4Report.after as unknown as Record<string, number>}
                  />
                )}
                <dl class="kv">
                  <dt>{t.data.previewIncoming}</dt>
                  <dd>
                    {t.common.days(plan.incoming.days)} · {t.common.notes(plan.incoming.notes)} ·{' '}
                    {t.common.events(plan.incoming.events)} · {t.common.photos(plan.incoming.photos)}
                  </dd>
                  <dt>{t.data.previewNew}</dt>
                  <dd>
                    {t.common.notes(plan.added.notes)} · {t.common.events(plan.added.events)} ·{' '}
                    {t.common.photos(plan.added.photos)}
                  </dd>
                  <dt>{t.data.previewUpdated}</dt>
                  <dd>{fmtNum(plan.updated)}</dd>
                  <dt>{t.data.previewDuplicates}</dt>
                  <dd>{fmtNum(plan.duplicates)}</dd>
                </dl>
                {plan.missingFiles > 0 && <p class="hint">{t.data.previewMissing(plan.missingFiles)}</p>}
              </>
            )
          )}
          <div class="row">
            <button
              type="button"
              class="btn btn-ghost grow"
              onClick={() => {
                setParsed(null);
                setPlan(null);
              }}
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              class="btn btn-primary grow"
              disabled={busy}
              onClick={() => void apply()}
              data-testid="import-apply"
            >
              {t.data.importNow}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------------- Backup automatico (B6) ---------------- */

function AutoBackupSection() {
  const t = useT();
  const b = settings.value.backup;
  const native = isNative();
  const supported = native || canPickFolder();
  return (
    <section class="card stack" aria-labelledby="ab-h">
      <h3 id="ab-h" class="section-title">
        {t.data.autoBackup}
      </h3>
      <p class="hint">
        {native
          ? t.data.autoBackupHintNative
          : supported
            ? t.data.autoBackupHintWeb
            : t.data.autoBackupUnsupported}
      </p>
      {supported && (
        <>
          <label class="check">
            <input
              type="checkbox"
              checked={b.enabled}
              onChange={async (e) => {
                const on = (e.target as HTMLInputElement).checked;
                if (on && !native && !(await chooseBackupFolder())) return;
                await updateSettings({ backup: { ...b, enabled: on } });
              }}
            />
            <span>{t.data.autoBackup}</span>
          </label>
          <label class="field">
            <span>{t.data.every}</span>
            <select
              class="input"
              value={b.everyDays}
              onChange={(e) =>
                void updateSettings({
                  backup: { ...b, everyDays: Number((e.target as HTMLSelectElement).value) },
                })
              }
            >
              {[1, 3, 7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  {t.common.days(n)}
                </option>
              ))}
            </select>
          </label>
          {!native && (
            <button type="button" class="btn" onClick={() => void chooseBackupFolder()}>
              {t.data.chooseFolder}
            </button>
          )}
        </>
      )}
      <p class="hint">
        {b.lastAt
          ? t.data.lastBackup(
              fmtDate(toISODate(new Date(b.lastAt)), { day: 'numeric', month: 'long', year: 'numeric' }),
            )
          : t.data.neverBackup}
      </p>
      <button
        type="button"
        class="btn"
        onClick={async () => toast((await runBackup(true)) ? t.data.backupDone : t.data.backupFailed, 'info')}
      >
        {t.data.backupNow}
      </button>
    </section>
  );
}

/* ---------------- Archiviazione (B9) ---------------- */

function StorageSection() {
  const t = useT();
  const [status, setStatus] = useState<'on' | 'off' | 'unsupported' | null>(null);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  useEffect(() => {
    void persistenceStatus().then(setStatus);
    void navigator.storage?.estimate?.().then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, []);
  return (
    <section class="card stack" aria-labelledby="st-h">
      <h3 id="st-h" class="section-title">
        {t.data.storage}
      </h3>
      {usage && <p class="hint">{t.data.usage(fmtBytes(usage.used), fmtBytes(usage.quota))}</p>}
      {!isNative() && <p class="hint">{t.data.persistExplain}</p>}
      {status === 'on' && <p>{t.data.persistOn}</p>}
      {status === 'unsupported' && <p class="hint">{t.data.persistUnsupported}</p>}
      {status === 'off' && (
        <button
          type="button"
          class="btn"
          onClick={async () => {
            const ok = await requestPersistence();
            setStatus(ok ? 'on' : 'off');
            toast(ok ? t.data.persistOn : t.data.persistDenied, ok ? 'ok' : 'info', 5000);
          }}
        >
          {t.data.persistAsk}
        </button>
      )}
    </section>
  );
}
