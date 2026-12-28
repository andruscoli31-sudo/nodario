import { plain, type Asked } from '@nodario/core';
import { useState } from 'react';
import { app, close, open, say, useLive } from '../app';
import { t } from '../i18n';
import { spot } from '../study';
import { Button, Empty, Top } from '../ui';
import { QuestionSheet } from './StudySheets';

/** Domande nate da un passaggio che nel frattempo è cambiato: si decide una volta, con le due versioni davanti. */
export function Check() {
  const list = useLive(async () => Promise.all((await app.a.study.toCheck()).map(async (q) => ({ q, now: q.passage && q.passage.state !== 'lost' ? (await app.a.note(q.note_id))!.body.slice(...spot(q)!) : null }))), []);
  const [edit, setEdit] = useState<Asked | null>(null);
  return (
    <main className="screen over"><Top title={t('check')} onBack={close} /><div className="scroll">
      {list?.length === 0 && <Empty title={t('check.empty')} text={t('check.emptyText')} />}
      {!!list?.length && <p className="p">{t('check.text')}</p>}
      {list?.map(({ q, now }) => <article key={q.id} className="card">
        <small>{q.course}, {q.topic}</small><h2>{plain(q.prompt)}</h2><p>{plain(q.answer)}</p>
        <dl><dt>{t('check.before')}</dt><dd>{plain(q.passage?.quote ?? '').slice(0, 300)}</dd><dt>{t('check.now')}</dt><dd>{now ? plain(now).slice(0, 300) : t('check.lost')}</dd></dl>
        <div className="btns"><Button kind="primary" onClick={() => void app.a.study.confirm(q.id)}>{t('check.ok')}</Button><Button onClick={() => setEdit(q)}>{t('edit')}</Button><Button kind="ghost" onClick={() => open({ name: 'note', id: q.note_id, at: spot(q) })}>{t('q.toNote')}</Button><Button kind="ghost" className="danger" onClick={() => { void app.a.study.removeQuestion(q.id); say(t('q.removed'), t('undo'), () => { void app.a.study.restoreQuestion(q.id); }); }}>{t('q.remove')}</Button></div>
      </article>)}
    </div>{edit && <QuestionSheet q={edit} onClose={() => setEdit(null)} />}</main>
  );
}
