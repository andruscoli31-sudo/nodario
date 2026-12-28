import { ArchiveIcon, GearIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { seedDemo, type Card } from '@nodario/core';
import { useEffect, useState } from 'react';
import { app, cats } from '../app';
import { COLOR_NAMES, ICON_NAMES } from '../palette';
import { theme, type Theme } from '../theme';
import { Bullet, Button, CatChip, Empty, IconButton, Marked, NoteRow, Segmented, Sheet, Switch, Top } from '../ui';
import { Bar } from '../screens/Backup';
import { Markdown } from '../Markdown';
import { Stop } from '../study';

/** Tutti i componenti in una pagina, per guardarli insieme nei due temi. Esiste solo nella versione di prova: #componenti */
export function Kit() {
  const [on, setOn] = useState(true), [seg, setSeg] = useState('a'), [sheet, setSheet] = useState(false), [cards, setCards] = useState<Card[]>([]);
  const mode = theme.use(), list = cats.use();
  useEffect(() => { void (async () => { if (!(await app.a.counts()).notes) await seedDemo(app.a, 20); setCards(await app.a.list({}, 4)); })(); }, []);
  return <main className="screen"><Top title="Componenti" onBack={() => { location.hash = ''; location.reload(); }} /><div className="scroll">
    <Segmented<Theme> label="Tema" value={mode} onChange={(v) => theme.choose(v)} options={[['auto', 'Automatico'], ['light', 'Chiaro'], ['dark', 'Scuro']]} />
    <h2 className="sec-h">Pulsanti</h2>
    <div className="btns"><Button kind="primary" icon={PlusIcon}>Principale</Button><Button icon={ArchiveIcon}>Normale</Button><Button kind="ghost">Leggero</Button><Button kind="danger" icon={TrashIcon}>Elimina</Button><Button kind="primary" disabled>Spento</Button><IconButton icon={GearIcon} label="Icona" /><IconButton icon={GearIcon} label="Icona attiva" on /></div>
    <h2 className="sec-h">Linee e simboli</h2>
    <div className="chips wrap">{COLOR_NAMES.map((color, i) => <Bullet key={color} cat={{ color, icon: ICON_NAMES[i % ICON_NAMES.length]! }} size={40} />)}</div>
    <div className="chips wrap">{ICON_NAMES.map((icon) => <Bullet key={icon} cat={{ color: 'blue', icon }} size={32} />)}</div>
    <div className="chips wrap"><CatChip />{list.map((c, i) => <CatChip key={c.id} cat={c} on={i === 0} count />)}</div>
    <h2 className="sec-h">Fermate</h2>
    <div className="btns" style={{ color: 'var(--ink)' }}>{(['none', 'learning', 'solid', 'slipping'] as const).map((s) => <Stop key={s} state={s} />)}</div>
    <h2 className="sec-h">Testo formattato</h2>
    <div className="body md"><Markdown src={'Un **esempio** con `codice` e [[Un’altra nota]].\n\n- [x] fatto\n- [ ] da fare\n\n```sql\nSELECT nome FROM corsi; -- tutti\n```\n\n| Uno | Due |\n| --- | --- |\n| a | b |'} /></div>
    <h2 className="sec-h">Note</h2>
    {cards.map((c, i) => <NoteRow key={c.id} card={c} selected={i === 1} onOpen={() => undefined} />)}
    <h2 className="sec-h">Testo</h2>
    <p className="p"><Marked text="Il tè pu’er 普洱茶 invecchia per anni" ranges={[[3, 5], [12, 15]]} /></p><p className="p bad">Messaggio di errore</p>
    <h2 className="sec-h">Campi</h2>
    <label className="field"><span>Etichetta</span><input className="input" placeholder="Suggerimento" /><small>Spiegazione breve</small></label>
    <Switch label="Interruttore" hint="Con una spiegazione" on={on} onChange={setOn} /><Switch label="Non disponibile" on={false} disabled onChange={() => undefined} />
    <Segmented label="Scelta" value={seg} onChange={setSeg} options={[['a', 'Uno'], ['b', 'Due'], ['c', 'Tre']]} />
    <h2 className="sec-h">Avanzamento e avvisi</h2>
    <Bar value={0.6} label="A metà" /><Bar value={null} label="In attesa" />
    <div className="notice"><span>Un avviso con azione</span><button type="button">Fai</button></div><div className="notice bad"><span>Qualcosa non va</span></div>
    <Button onClick={() => setSheet(true)}>Apri un foglio</Button>
    <Empty title="Schermata vuota" text="Spiega che cosa apparirà qui e che cosa fare." />
    {sheet && <Sheet title="Foglio" onClose={() => setSheet(false)}><p className="p">Si chiude trascinando, con la X o col gesto indietro.</p></Sheet>}
  </div></main>;
}
