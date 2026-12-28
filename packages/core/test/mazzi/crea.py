# Crea i mazzi di prova con Anki vero: python crea.py <cartella>. Tutto inventato. Serve `pip install anki`.
import os, struct, sys, tempfile, time, zlib
from anki.collection import Collection, ExportAnkiPackageOptions, DeckIdLimit
out = sys.argv[1]
def png():
    chunk = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 8, 8, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress((b'\0' + b'\x20\x80\xc0' * 8) * 8)) + chunk(b'IEND', b'')
d = tempfile.mkdtemp(); col = Collection(os.path.join(d, 'c.anki2'))
with open(os.path.join(col.media.dir(), 'rete schema.png'), 'wb') as f: f.write(png())
with open(os.path.join(col.media.dir(), 'ciao.mp3'), 'wb') as f: f.write(b'ID3')
models = {('close' if m['type'] else ('due' if len(m['tmpls']) == 2 else 'base')): m for m in col.models.all() if len(m['flds']) == 2 and len(m['tmpls']) < 3 and '{{type' not in m['tmpls'][0]['qfmt'] and 'image' not in m['name'].lower() and 'optional' not in m['name'].lower()}
def add(model, deck, a, b=''):
    n = col.new_note(models[model]); n.fields[0] = a; n.fields[1] = b; col.add_note(n, col.decks.id(deck)); return n
first = add('base', 'Reti::Strati', 'Quanti strati ha il modello <b>OSI</b>?', 'Sette.<br><ul><li>fisico</li><li>collegamento</li></ul>')
add('base', 'Reti::Strati', 'Che cosa stampa <code>print(2 ** 3)</code>?', '<pre>8\n</pre>Perch&eacute; __due__ alla terza &lt; 9')
add('due', 'Reti::Nomi', 'DNS', 'Sistema dei nomi [sound:ciao.mp3]')
add('close', 'Reti::Nomi', 'Il {{c1::router}} instrada i {{c2::pacchetti::che cosa?}} verso {{c1::altre reti}}', 'Lavora allo strato tre')
add('base', 'Reti::Nomi', 'Che cosa si vede?<img src="rete schema.png">', 'Uno schema')
add('base', 'Reti::Nomi', '学习', 'xuéxí, studiare. ' + 'Testo lungo. ' * 900)
for i in range(300): add('base', 'Reti::Molte', f'Domanda numero {i}', f'Risposta numero {i}')
cid, now = first.card_ids()[0], int(time.time() * 1000)
for days, ease in [(40, 3), (37, 1), (36, 3), (20, 4)]:
    col.db.execute('insert into revlog values (?,?,?,?,?,?,?,?,?)', 1_760_000_000_000 - days * 86_400_000, cid, -1, ease, 1, 1, 2500, 4000, 1)
for name, legacy in [('nuovo', False), ('vecchio', True)]:
    col.export_anki_package(out_path=os.path.join(out, f'{name}.apkg'), options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=False, with_media=True, legacy=legacy), limit=None)
col.close()
