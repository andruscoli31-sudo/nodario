/** Dati inventati per le schermate e le prove: un marzo qualsiasi, oggi è giovedì 11 marzo 2027. */
export const TODAY = '2027-03-11';
export const NOW = '2027-03-11T09:20:00+01:00';
const at = Date.parse('2027-03-01T08:00:00Z');
const stamp = { createdAt: at, updatedAt: at };
const cat = (id, name, color, order) => ({ id, name, color, order, ...stamp });
const ev = (id, title, start, end, categoryId, more = {}) => ({ id, title, note: '', start, end, categoryId, reminders: [30], ...stamp, ...more });
const day = (n) => new Date(Date.UTC(2027, 2, 11 + n)).toISOString().slice(0, 10);
const moods = [4, 5, 3, 4, 2, 4, 5, 4, 3, 5, 4, 1, 3, 4, 4, 5, 3, 4, 5, 2, 4];
const past = [
  'Colazione lenta al bar del ponte. #marzo',
  'Finito il romanzo: il finale mi è piaciuto più di quanto volessi ammettere. #libri',
  'Camminata lungo il fiume con Marta, due ore senza guardare l’orologio. #natura',
  'Giornata storta, ma la zuppa era buona.',
  'Prima lezione di ceramica: la tazza pende a sinistra. #ceramica',
];
export const demo = {
  format: 'diario-snapshot',
  schema: 5,
  exportedAt: at,
  app: '5.1.0',
  days: moods.map((mood, i) => ({
    date: day(-i),
    mood,
    weather: { code: i % 3 ? 'sun' : 'cloud', temperatureC: 9 + (i % 7) },
    counters: { caffe: 1 + (i % 3), km: 2 + ((i * 7) % 5) },
    ...(i === 0 ? { placeIds: ['casa'] } : {}),
    schema: 5,
    ...stamp,
  })),
  notes: [
    { id: 'n0', date: TODAY, kind: 'free', text: 'Le magnolie davanti alla biblioteca sono già aperte. Ho comprato i semi di basilico e un quaderno a righe larghe. #marzo #orto', ...stamp },
    { id: 'n0d', date: TODAY, kind: 'dream', text: 'Una stazione con i binari pieni d’acqua, e nessuno che avesse fretta.', ...stamp },
    ...past.map((text, i) => ({ id: 'p' + i, date: day(-i - 1), kind: 'free', text, ...stamp })),
    { id: 'anno', date: '2026-03-11', kind: 'free', text: 'Un anno fa: primo giorno di sole vero, pranzo sul balcone.', ...stamp },
  ],
  events: [
    ev('e1', 'Dentista: controllo e pulizia', '2027-03-11T10:30', '2027-03-11T11:15', 'salute', { place: 'Studio Bianchi, via dei Tigli 4', reminders: [60] }),
    ev('e2', 'Riunione con il gruppo di lettura', '2027-03-11T18:00', '2027-03-11T19:30', 'amici', { place: 'Biblioteca comunale' }),
    ev('e3', 'Ceramica', '2027-03-01T19:00', '2027-03-01T21:00', 'corsi', { rule: { freq: 'weekly', interval: 1 } }),
    ev('e4', 'Piscina', '2027-03-03T07:30', '2027-03-03T08:30', 'salute', { rule: { freq: 'weekly', interval: 1 } }),
    ev('e5', 'Pranzo con Marta e Giulio', '2027-03-12T13:00', '2027-03-12T14:30', 'amici'),
    ev('e6', 'Weekend a Trieste', '2027-03-13T00:00', '2027-03-15T00:00', 'viaggi', { allDay: true, reminders: [], place: 'Trieste' }),
    ev('e7', 'Consegna della relazione trimestrale', '2027-03-12T09:00', '2027-03-12T12:00', 'lavoro'),
    ev('e8', 'Telefonata con l’idraulico', '2027-03-11T15:00', '2027-03-11T15:20', 'casa'),
    ev('e9', 'Compleanno di Sara', '2027-03-18T00:00', '2027-03-19T00:00', 'amici', { allDay: true, reminders: [] }),
    ev('e10', 'Revisione auto', '2027-03-16T08:30', '2027-03-16T09:30', 'casa'),
    ev('e11', 'Cinema all’aperto', '2027-03-20T21:00', '2027-03-20T23:15', 'amici'),
  ],
  photos: [],
  categories: [
    cat('lavoro', 'Lavoro', '#3C5A8C', 0),
    cat('salute', 'Salute', '#5E8C4A', 1),
    cat('amici', 'Amici', '#D98A2B', 2),
    cat('corsi', 'Corsi', '#6C5FB5', 3),
    cat('viaggi', 'Viaggi', '#2E8B84', 4),
    cat('casa', 'Casa', '#7A6B5D', 5),
  ],
  places: [{ id: 'casa', name: 'Giardino botanico', lat: 45.0, lng: 9.0, note: 'La serra grande', ...stamp }],
  countdowns: [
    { id: 'c1', name: 'Partenza per Lisbona', date: '2027-04-02', pinned: true, ...stamp },
    { id: 'c2', name: 'Esame di ceramica', date: '2027-05-20', pinned: false, ...stamp },
  ],
  counters: [
    { id: 'caffe', name: 'Caffè', icon: 'coffee', color: 'ambra-2', step: 1, unit: '', active: true, order: 0, ...stamp },
    { id: 'km', name: 'Cammino', icon: 'footprints', color: 'verde-2', step: 0.5, unit: 'km', active: true, order: 1, ...stamp },
  ],
  calendars: [],
  settings: null,
};
/** Risposta di un'AI a cui è stata data la richiesta dell'app: impegni inventati. */
export const answer = [
  { title: 'Visita oculistica', start: '2027-03-17T15:30', end: '2027-03-17T16:00', place: 'Ambulatorio Santa Lucia', source: 'Email dell’ambulatorio, 9 marzo', reason: 'Conferma di prenotazione', category: 'Salute', certainty: 'alta', ref: 'mail-1' },
  { title: 'Cena da Teresa', start: '2027-03-12', source: 'Email di Teresa, 10 marzo', reason: 'Scrive «venerdì a cena da me»', uncertain: ['ora'], certainty: 'media', ref: 'mail-2' },
  { title: 'Controllo della caldaia', start: '2027-03-11T10:45', end: '2027-03-11T11:45', source: 'Email dell’assistenza, 8 marzo', reason: 'Appuntamento per il controllo annuale', category: 'Casa', certainty: 'alta', ref: 'mail-3' },
  { title: 'Scadenza iscrizione al corso di vela', start: '2027-03-25', all_day: true, source: 'Email del circolo, 7 marzo', certainty: 'alta', ref: 'mail-4' },
];
