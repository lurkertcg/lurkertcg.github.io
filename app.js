'use strict';
// Daten: sets.json (Kartenlisten, aendert sich selten) und daten/stand.json (Sammlungen, vom PC alle paar Minuten hochgeladen).
// Namen kommen von YouTube, also von Fremden: immer als Text einsetzen, nie als HTML.

const STUFEN = ['D1', 'D2', 'D3', 'D4', 'S1', 'S2', 'S3', 'SH1', 'SH2', 'K'];
const STUFENNAME = { D1: '1 diamond', D2: '2 diamonds', D3: '3 diamonds', D4: '4 diamonds', S1: '1 star', S2: '2 stars', S3: '3 stars', SH1: '1 shiny', SH2: '2 shiny', K: 'crown' };
const WERT = { K: 9, S3: 8, SH2: 7, S2: 6, SH1: 5, S1: 4, D4: 3, D3: 2, D2: 1, D1: 0 };
const $ = id => document.getElementById(id);

let sets = [], mitBildern = true, trainer = [], standZeit = null, set = null, filter = 'all', ersteAnzeige = true;
let vorrat = new Map(), nurBereit = false;                     // Karten zum Tauschen mit dem Streamer: Nummer -> [Anzahl, davon sofort]
let ruhm = [], laufend = '';                                  // Ruhmeshalle; Set, das gerade im Stream laeuft (nur darin wird getauscht)
const tausch = { ich: '', will: 0, von: '', gibt: 0, alle: false };   // Auswahl auf der Tauschseite
try { tausch.ich = localStorage.getItem('name') || ''; } catch (e) { /* ohne Speicher geht es auch */ }

// Kleiner Helfer: el('p', {class: 'x'}, 'Text', kind)
function el(art, eigenschaften, ...kinder) {
  const e = document.createElement(art);
  for (const [k, v] of Object.entries(eigenschaften || {})) if (v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  for (const k of kinder) if (k !== null && k !== undefined) e.append(k);
  return e;
}
const zahl = n => n.toLocaleString('en-US');
const link = t => '#/' + encodeURIComponent(t.name);

// Bestand eines Trainers in einem Set: Nummer -> Anzahl. "105/114" = Version noch offen, zaehlt bei der ersten Nummer.
function bestand(t, code) {
  const b = new Map();
  for (const [nr, n] of Object.entries((t.karten || {})[code] || {})) {
    const erste = parseInt(nr, 10);
    b.set(erste, (b.get(erste) || 0) + n);
  }
  return b;
}

// Nur was mindestens doppelt da ist, darf getauscht werden (gleiche Regel wie im Bot)
function doppelte(t) {
  const b = new Map();
  for (const [nr, n] of Object.entries((t.karten || {})[laufend] || {})) if (n > 1 && /^\d+$/.test(nr)) b.set(+nr, n);
  return b;
}
const wuensche = t => ((t.will || {})[laufend] || []).map(Number);
const mitDoppelter = (nr, ausser) => trainer.filter(t => t !== ausser && doppelte(t).has(nr));

function rangliste(code) {
  const l = trainer.filter(t => !t.immer).map(t => {      // der Streamer hat jede Karte und steht ausser Konkurrenz
    const b = bestand(t, code);
    return { t, verschieden: b.size, gesamt: [...b.values()].reduce((a, x) => a + x, 0) };
  }).filter(x => x.verschieden > 0);
  l.sort((a, b) => b.verschieden - a.verschieden || b.gesamt - a.gesamt || a.t.name.localeCompare(b.t.name));
  l.forEach((x, i) => { x.platz = i && l[i - 1].verschieden === x.verschieden ? l[i - 1].platz : i + 1; });
  return l;
}

// Die Sammlung des Streamers: alles, was im Stream gezogen wurde
function komplett() {
  const t = trainer.find(x => x.immer && bestand(x, set.code).size);
  if (!t) return null;
  return el('div', { class: 'reihe komplett' }, el('a', { href: link(t) },
    el('span', { class: 'mini', 'aria-hidden': 'true' }, ...beste(t, 3).map(k => kartenbild(k))),
    el('span', { class: 'text' }, el('b', null, 'Every card we opened')),
    el('span', { class: 'menge' }, el('b', null, String(bestand(t, set.code).size)), ' / ' + set.karten.length)));
}

// Hinweis auf die echten Karten, die der Streamer im Spiel tauschen kann
function tauschbar() {
  if (!vorrat.size || set.code !== laufend) return null;
  const sofort = [...vorrat.values()].filter(v => v[1] > 0).length;
  return el('div', { class: 'reihe komplett' }, el('a', { href: '#trade' },
    el('span', { class: 'mini', 'aria-hidden': 'true' }, ...nachWert(set.karten.filter(k => vorrat.has(k.nr))).slice(0, 3).map(k => kartenbild(k))),
    el('span', { class: 'text' }, el('b', null, 'Trade with Lurker'), sofort ? el('span', { class: 'sofort' }, el('i', { class: 'bereit', 'aria-hidden': 'true' }), sofort + ' ready now') : null),
    el('span', { class: 'menge' }, el('b', null, String(vorrat.size)), vorrat.size === 1 ? ' card' : ' cards')));
}

function finde(name) {
  const s = name.trim().replace(/^@/, '').toLowerCase();
  const treffer = trainer.filter(t => t.name.toLowerCase() === s);
  return treffer.sort((a, b) => bestand(b, set.code).size - bestand(a, set.code).size)[0] || null;
}

// Umschalter aus Knoepfen; liste = [[wert, beschriftung], ...]
function wahl(beschriftung, liste, aktuell, beiWahl) {
  const w = el('div', { class: 'wahl', role: 'group', 'aria-label': beschriftung });
  for (const [wert, text] of liste) {
    const b = el('button', { type: 'button', 'aria-pressed': String(wert === aktuell) }, text);
    b.addEventListener('click', () => beiWahl(wert));
    w.append(b);
  }
  return w;
}
function setWahl() {
  return sets.length < 2 ? null : wahl('Set', sets.map(s => [s.code, s.name]), set.code, c => { set = sets.find(s => s.code === c); zeige(); });
}

// ---------- Karten als Bild ----------
// Kachel mit Symbol und Name, darueber das Kartenbild. Ohne Bild bleibt die Kachel sichtbar.
function kartenbild(k, sofort) {
  const bild = el('div', { class: 'bild' }, el('img', { class: 'sym', src: 'symbole/' + k.code + '.png', alt: '' }), el('span', { class: 'ersatz' }, k.name));
  if (mitBildern) {
    const f = el('img', { class: 'foto', src: 'karten/' + set.code + '/' + k.nr + '.webp', alt: '', loading: sofort ? 'eager' : 'lazy', decoding: 'async' });
    f.addEventListener('error', () => f.remove());
    bild.append(f);
  }
  return bild;
}

// Seltenste zuerst; bei gleicher Seltenheit die hoehere Nummer (das sind die besonderen Versionen)
const nachWert = l => [...l].sort((a, b) => WERT[b.code] - WERT[a.code] || b.nr - a.nr);
function beste(t, n) {
  const b = bestand(t, set.code);
  return nachWert(set.karten.filter(k => b.has(k.nr))).slice(0, n);
}

// Karten fuer die Startseite: 3 Sterne in die Mitte, danach nach aussen; gibt es in jedem Set
function schaukarten() {
  const von = c => nachWert(set.karten.filter(k => k.code === c));
  return [...von('S3'), ...von('S2').slice(0, 3), ...von('K'), ...von('SH2'), ...von('S1'), ...von('D4')].slice(0, 7);
}

// Faecher: erste Karte in die Mitte, die naechsten abwechselnd rechts und links
function faecher(karten, lebendig) {
  const reihe = [];
  karten.forEach((k, i) => { if (i % 2) reihe.push(k); else reihe.unshift(k); });
  const f = el('div', { class: 'faecher' + (lebendig && ersteAnzeige ? ' auftauchen' : ''), 'aria-hidden': 'true' });
  reihe.forEach((k, i) => {
    const glanz = el('div', { class: glanzArt(k, 1) }, kartenbild(k, true));
    const p = el('div', { class: 'platz' }, lebendig ? el('div', { class: 'schwebe' }, glanz) : glanz);
    p.style.setProperty('--i', i - (reihe.length - 1) / 2);
    if (lebendig) neigen(glanz);
    f.append(p);
  });
  return f;
}

// Karten ab 4 Rauten glitzern beim Bewegen in Regenbogenfarben, wie die Folienkarten im Spiel
const glanzArt = (k, n) => 'glanz' + (n && WERT[k.code] >= 3 ? ' folie' : '');

// Karte kommt nach vorne, neigt sich zur Maus und spiegelt das Licht, wie eine Karte in der Hand
function neigen(g, groesse = 1.07) {
  const setze = w => { for (const [k, v] of Object.entries(w)) g.style.setProperty(k, v); };
  g.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' && g.tagName === 'BUTTON') return;      // beim Scrollen mit dem Finger nicht wackeln
    const r = g.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    setze({ '--x': x * 100 + '%', '--y': y * 100 + '%', '--ry': (x - 0.5) * 26 + 'deg', '--rx': (0.5 - y) * 20 + 'deg', '--gr': groesse, '--an': 1 });
  });
  g.addEventListener('pointerleave', () => setze({ '--ry': '0deg', '--rx': '0deg', '--gr': 1, '--an': 0 }));
}

// Himmel, Sonne und vier Wellen; der Inhalt steckt zwischen den hinteren und den vorderen Wellen
const meer = (...inhalt) => [el('div', { class: 'sonne' }), el('div', { class: 'welle w1' }), el('div', { class: 'welle w2' }), ...inhalt, el('div', { class: 'welle w3' }), el('div', { class: 'welle w4' })];

// Befehl zum Kopieren; ohne Zwischenablage wird der Text markiert
function kopierbar(befehl) {
  const text = el('code', null, befehl), knopf = el('button', { type: 'button' }, 'Copy');
  knopf.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(befehl); knopf.textContent = 'Copied!'; setTimeout(() => { knopf.textContent = 'Copy'; }, 1800); }
    catch (e) { getSelection().selectAllChildren(text); }
  });
  return el('div', { class: 'kopier' }, text, knopf);
}

// ---------- Startseite ----------
// Wer zuerst alle Karten hat, bleibt fuer immer stehen
function setRennen(l) {
  const fertig = ruhm.filter(x => x.set === set.code), von = set.karten.length;
  const halle = el('ol', { class: 'halle' });
  fertig.forEach((x, i) => halle.append(el('li', null, el('a', { href: link(x) }, el('b', null, String(i + 1)), el('span', { class: 'wer' }, x.name),
    el('time', { datetime: x.zeit }, new Date(x.zeit).toLocaleDateString('en-GB', { dateStyle: 'medium' }))))));
  return el('section', { class: 'rennen' }, el('h2', null, 'Set Race'),
    el('p', null, 'Collect all ' + von + ' cards of ' + set.name + ' and your name stays here forever.'),
    fertig.length ? halle : el('p', { class: 'offen' }, el('b', null, 'First place is still open.'), l.length ? ' Closest so far: ' + l[0].t.name + ' with ' + l[0].verschieden + ' / ' + von + '.' : ' It could be you.'));
}

function startseite() {
  const l = rangliste(set.code), oben = l.slice(0, 100), von = set.karten.length;
  const podest = el('ol', { class: 'podest' }), reihe = el('ol', { class: 'reihe', start: '4' });
  for (const x of oben.slice(0, 3)) {
    podest.append(el('li', null, el('a', { href: link(x.t) },
      faecher(beste(x.t, 3), false),
      el('span', { class: 'wer' }, x.t.name),
      el('span', { class: 'stein' }, el('b', null, String(x.platz)), el('span', null, x.verschieden + ' / ' + von)))));
  }
  for (let p = oben.length + 1; p <= 3; p++) {                // freie Plaetze, damit das Treppchen auch am Anfang steht
    podest.append(el('li', null, el('div', { class: 'frei' }, el('span', { class: 'wer' }, 'Still free'), el('span', { class: 'stein' }, el('b', null, String(p))))));
  }
  for (const x of oben.slice(3)) {
    const fuellung = el('span', { class: 'fuellung', 'aria-hidden': 'true' });
    fuellung.style.width = 100 * x.verschieden / von + '%';
    reihe.append(el('li', null, el('a', { href: link(x.t) }, fuellung,
      el('span', { class: 'nr' }, String(x.platz)),
      el('span', { class: 'mini', 'aria-hidden': 'true' }, ...beste(x.t, 3).map(k => kartenbild(k))),
      el('span', { class: 'wer' }, x.t.name),
      el('span', { class: 'menge' }, el('b', null, String(x.verschieden)), ' / ' + von))));
  }
  const gesamt = l.reduce((a, x) => a + x.gesamt, 0);
  const chat = (wir, name, text) => el('li', { class: wir ? 'wir' : null }, el('i', { 'aria-hidden': 'true' }), el('span', null, el('b', null, name), text));

  return [
    el('section', { class: 'szene titelbild' }, ...meer(
      el('h1', null, el('img', { src: 'logo.svg', alt: 'Lurker TCG', width: '600', height: '139' })),
      el('p', { class: 'satz' }, 'Type ', el('code', { class: 'befehl' }, '!join'), ' in the YouTube live chat and every card we open lands in your Pokédex.'),
      el('div', { id: 'suchplatzGross' }),
      faecher(schaukarten(), true))),
    el('div', { class: 'unterwasser' }, el('div', { class: 'breite' },
      el('div', { class: 'kopfzeile' }, el('h2', null, 'Top Collectors'),
        el('p', null, set.name + (l.length ? ' · ' + zahl(gesamt) + (gesamt === 1 ? ' card' : ' cards') + ' collected so far' : ''))),
      setWahl(),
      podest,
      komplett(),
      tauschbar(),
      l.length > 3 ? reihe : null,
      l.length > oben.length ? el('p', { class: 'hinweis' }, 'and ' + zahl(l.length - oben.length) + ' more. Use the search to find yourself.') : null,
      el('section', { class: 'zwei' }, setRennen(l),
        el('section', { class: 'rennen' }, el('h2', null, 'Swap duplicates'),
          el('p', null, 'Got a card twice? Trade it for one you are missing. Pick your swap here, send it in the live chat, done.'),
          el('a', { class: 'knopf', href: '#swap' }, 'Find a swap'))),
      el('section', { class: 'mitmachen' },
        el('div', null, el('h2', null, 'How to join'),
          el('p', null, 'No sign-up needed. Your collection belongs to your YouTube name and stays after the stream. New cards show up here after about 5 minutes.')),
        el('ul', { class: 'chat' },
          chat(false, 'you', '!join'),
          chat(true, 'Lurker', 'Welcome @you! You collect every card we open for the next 30 min. Any chat message restarts the timer.'),
          chat(false, 'you', '!dex'),
          chat(true, 'Lurker', '@you: 12 / ' + von + ' cards (12 new this stream)')))))
  ];
}

// ---------- Sammlung ----------
function kartenfeld(k, n, i, beiKlick) {
  const knopf = el('button', { type: 'button', class: glanzArt(k, n), 'aria-label': 'Show ' + k.name + ' large' }, kartenbild(k),
    n > 1 ? el('span', { class: 'mal', 'aria-hidden': 'true' }, '×' + zahl(n)) : null);
  if (n) neigen(knopf, 1.18);
  knopf.addEventListener('click', beiKlick || (() => lupe(k, n)));
  const feld = el('li', { class: 'karte' + (n ? '' : ' fehlt') }, knopf,
    el('p', { class: 'titel' }, el('span', null, k.nr + ' '), k.name,
      el('span', { class: 'nurVorlesen' }, ', ' + STUFENNAME[k.code] + ', ' + (n ? 'collected ' + (n > 1 ? n + ' times' : 'once') : 'missing'))));
  feld.style.setProperty('--n', Math.min(i, 24));
  return feld;
}

// Karte gross zeigen (Klick oder Antippen; auf dem Handy gibt es kein Darueberfahren)
function lupe(k, n) {
  const glanz = el('div', { class: glanzArt(k, n) }, kartenbild(k, true));
  neigen(glanz, 1.04);
  const d = el('dialog', { class: 'lupe' + (n ? '' : ' fehlt'), 'aria-label': k.name },
    el('div', { class: 'szene' }, el('div', { class: 'sonne' }), el('div', { class: 'welle w2' }), el('div', { class: 'schwebe' }, glanz), el('div', { class: 'welle w3' }), el('div', { class: 'welle w4' })),
    el('div', { class: 'text' }, el('h2', null, k.name),
      el('p', null, el('img', { src: 'symbole/' + k.code + '.png', alt: STUFENNAME[k.code] }), 'No. ' + k.nr + ' · ' + (n ? 'collected ' + (n > 1 ? zahl(n) + ' times' : 'once') : 'still missing')),
      el('button', { type: 'button' }, 'Close')));
  if (set.code === laufend && vorrat.has(k.nr)) {
    d.querySelector('.text > button').before(el('p', { class: 'klein' }, vorrat.get(k.nr)[1] ? el('i', { class: 'bereit', 'aria-hidden': 'true' }) : null,
      vorrat.get(k.nr)[1] ? 'Lurker can trade this card right now. Type !trade in the live chat.' : 'Lurker has this card to trade. Type !trade in the live chat.'));
  }
  if (set.code === laufend) {
    const leute = mitDoppelter(k.nr, null).length, zu = d.querySelector('.text > button');
    if (leute) zu.before(el('a', { class: 'knopf', href: '#swap/' + k.nr }, 'Swap for this card'), el('p', { class: 'klein' }, leute + (leute === 1 ? ' collector has' : ' collectors have') + ' a spare one.'));
    if (!n) zu.before(el('p', { class: 'klein' }, 'Want this card? Put it on your wish list in the live chat:'), kopierbar('!want ' + k.nr));
  }
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('.text > button')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

// Filter und Kartenraster. Beim Umschalten wird nur dieser Teil neu gezeichnet, das Meer darueber laeuft weiter.
function kartenbereich(b) {
  const von = set.karten.length, bereich = el('div');
  const male = () => {
    const sichtbar = set.karten.filter(k => filter === 'all' || (filter === 'have') === b.has(k.nr));
    const karten = el('ul', { class: 'karten' });
    sichtbar.forEach((k, i) => karten.append(kartenfeld(k, b.get(k.nr) || 0, i)));
    bereich.replaceChildren(
      wahl('Show', [['all', 'All ' + von], ['have', 'Collected ' + b.size], ['missing', 'Missing ' + (von - b.size)]], filter, f => {
        filter = f; male();
        bereich.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      }),
      sichtbar.length ? karten : el('p', { class: 'hinweis' }, filter === 'have' ? 'No cards from this set yet.' : 'Nothing missing. The set is complete!'));
  };
  male();
  return bereich;
}

function wunschliste(t) {
  const l = set.code === laufend ? wuensche(t).map(nr => set.karten.find(k => k.nr === nr)).filter(Boolean) : [];
  if (!l.length) return null;
  const karten = el('ul', { class: 'karten klein' });
  nachWert(l).forEach((k, i) => karten.append(kartenfeld(k, 0, i)));
  return el('section', { class: 'wunsch' }, el('h2', null, 'Wish list'), karten);
}

// ---------- Karten des Streamers zum Tauschen im Spiel ----------
// Orangener Punkt = liegt auf dem Account, der gerade eingeloggt ist. Auf welchem Account eine Karte liegt, steht bewusst nirgends.
function vorratSeite() {
  set = sets.find(s => s.code === laufend) || set;
  const alle = nachWert(set.karten.filter(k => vorrat.has(k.nr))), bereit = alle.filter(k => vorrat.get(k.nr)[1] > 0), ort = el('div');
  const male = () => {
    const karten = el('ul', { class: 'karten' });
    (nurBereit ? bereit : alle).forEach((k, i) => {
      const [n, jetzt] = vorrat.get(k.nr), feld = kartenfeld(k, n, i);
      if (jetzt) feld.append(el('i', { class: 'bereit', role: 'img', 'aria-label': 'Ready now' }));
      karten.append(feld);
    });
    ort.replaceChildren(
      wahl('Show', [[false, 'All ' + alle.length], [true, 'Ready now ' + bereit.length]], nurBereit, b => { nurBereit = b; male(); ort.querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); }),
      karten.children.length ? karten : el('p', { class: 'hinweis' }, 'No card is ready right now. The other cards take a little longer.'));
  };
  male();
  return [
    el('section', { class: 'szene profil' }, ...meer(el('div', { class: 'innen breite' },
      el('div', null, zurueck(), el('h1', null, 'Trade with Lurker'), el('p', { class: 'rangtext' }, 'Real cards for your own Pokémon TCG Pocket account.')), faecher(alle.slice(0, 5), true)))),
    unterwasser(...(alle.length ? [
      el('p', { class: 'erklaer' }, 'Pick a card, then type ', el('code', { class: 'befehl' }, '!trade'), ' in the live chat. You need a card of the same rarity to give back.'),
      el('p', { class: 'erklaer' }, el('i', { class: 'bereit', 'aria-hidden': 'true' }), 'can be traded right away. All other cards take a little longer.'),
      ort] : [el('p', { class: 'hinweis' }, 'No cards to trade yet. Check back after the next packs.')]))
  ];
}

// ---------- Tauschen ----------
// Schritt 1: Name. Schritt 2: Karte aussuchen, die jemand doppelt hat. Schritt 3: von wem und wogegen -> fertiger Befehl fuer den Chat.
function tauschseite() {
  set = sets.find(s => s.code === laufend) || set;
  const ort = el('div', { class: 'tausch' });
  const male = () => ort.replaceChildren(...tauschInhalt(male));
  male();
  return [
    el('section', { class: 'szene profil' }, ...meer(el('div', { class: 'innen breite' },
      el('div', null, zurueck(), el('h1', null, 'Swap duplicates'), el('p', { class: 'rangtext' }, 'Same rarity, and you both keep your last copy.')), faecher([], false)))),
    unterwasser(ort)
  ];
}

function tauschName(male, falsch) {
  const eingabe = el('input', { type: 'text', 'aria-label': 'Your YouTube name', placeholder: 'Your YouTube name', value: tausch.ich, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: '40', list: 'tauschnamen' });
  const form = el('form', { class: 'suche' }, eingabe, el('datalist', { id: 'tauschnamen' }, ...trainer.slice(0, 300).map(t => el('option', { value: t.name }))), el('button', { type: 'submit' }, 'Continue'));
  form.addEventListener('submit', e => {
    e.preventDefault();
    tausch.ich = eingabe.value.trim().replace(/^@/, '');
    try { localStorage.setItem('name', tausch.ich); } catch (f) { /* egal */ }
    male();
  });
  return [el('h2', null, 'Who are you?'), form, falsch ? el('p', { class: 'hinweis' }, 'No cards found for this name. Use the name shown in the live chat. Just joined? New cards show up here after about 5 minutes.') : null].filter(Boolean);
}

function tauschInhalt(male) {
  const ich = tausch.ich ? finde(tausch.ich) : null;
  if (!ich) return tauschName(male, !!tausch.ich);
  const meine = doppelte(ich), habe = bestand(ich, laufend), karte = nr => set.karten.find(k => k.nr === nr), will = wuensche(ich);
  const gegen = k => set.karten.filter(x => x.code === k.code && x.nr !== k.nr && meine.has(x.nr));      // was ich dafuer geben koennte
  const kopf = el('p', { class: 'ich' }, 'Swapping as ', el('b', null, ich.name), ' ', el('button', { type: 'button' }, 'Change'));
  kopf.querySelector('button').addEventListener('click', () => { tausch.ich = ''; tausch.will = 0; male(); });

  const ziel = tausch.will ? karte(tausch.will) : null;
  if (ziel) {
    const zurListe = el('button', { type: 'button', class: 'zurueck' }, 'Pick another card');
    zurListe.addEventListener('click', () => { tausch.will = 0; if (location.hash !== '#swap') history.replaceState(null, '', '#swap'); male(); });
    const leute = mitDoppelter(ziel.nr, ich), geben = gegen(ziel);
    if (!leute.length) return [kopf, zurListe, el('p', { class: 'hinweis' }, 'Nobody has a spare ' + ziel.name + ' right now. Put it on your wish list in the live chat:'), kopierbar('!want ' + ziel.nr)];
    if (!geben.length) return [kopf, zurListe, el('p', { class: 'hinweis' }, 'You need a spare card with ' + STUFENNAME[ziel.code] + ' to swap for ' + ziel.name + '. Keep collecting!')];
    // Zuerst Leute, denen eine meiner Doppelten fehlt
    const fehltIhm = (t, k) => !bestand(t, laufend).has(k.nr), nutzen = t => geben.filter(k => wuensche(t).includes(k.nr)).length * 100 + geben.filter(k => fehltIhm(t, k)).length;
    leute.sort((a, b) => nutzen(b) - nutzen(a) || a.name.localeCompare(b.name));
    const von = leute.find(t => t.name === tausch.von) || leute[0];
    const rang = k => (wuensche(von).includes(k.nr) ? 2 : fehltIhm(von, k) ? 1 : 0);
    geben.sort((a, b) => rang(b) - rang(a) || meine.get(b.nr) - meine.get(a.nr));
    const gibt = geben.find(k => k.nr === tausch.gibt) || geben[0];
    const seite = (titel, k) => el('div', { class: 'seite' }, el('p', null, titel), el('div', { class: glanzArt(k, 1) }, kartenbild(k, true)), el('b', null, k.name));
    const auswahl = el('ul', { class: 'karten klein' });
    geben.forEach((k, i) => {
      const feld = kartenfeld(k, meine.get(k.nr), i, () => { tausch.gibt = k.nr; male(); });
      feld.firstChild.setAttribute('aria-pressed', String(k === gibt));
      feld.firstChild.setAttribute('aria-label', 'Give ' + k.name);
      if (rang(k)) feld.append(el('p', { class: 'marke' }, rang(k) > 1 ? 'On the wish list' : 'Missing there'));
      auswahl.append(feld);
    });
    return [kopf, zurListe,
      el('div', { class: 'handel' }, seite('You give', gibt), el('span', { class: 'pfeil', 'aria-hidden': 'true' }), seite('You get', ziel)),
      el('h2', null, 'Send this in the live chat'),
      kopierbar('!swap ' + gibt.nr + ' for ' + ziel.nr + ' with ' + von.name),
      el('p', { class: 'erklaer' }, von.name + ' then has 15 minutes to type ', el('code', { class: 'befehl' }, '!accept'), '. Swaps only work while we are live.'),
      leute.length > 1 ? el('h2', null, 'Swap with') : null,
      leute.length > 1 ? wahl('Swap with', leute.slice(0, 12).map(t => [t.name, t.name]), von.name, n => { tausch.von = n; tausch.gibt = 0; male(); }) : null,
      geben.length > 1 ? el('h2', null, 'Your spare cards') : null,
      geben.length > 1 ? auswahl : null].filter(Boolean);
  }

  if (!meine.size) return [kopf, el('p', { class: 'hinweis' }, 'You have no duplicates yet. Once you own a card twice, you can swap it here.')];
  const moeglich = nachWert(set.karten.filter(k => mitDoppelter(k.nr, ich).length && gegen(k).length));
  const neu = moeglich.filter(k => !habe.has(k.nr)), zeigen = tausch.alle ? moeglich : neu;
  zeigen.sort((a, b) => will.includes(b.nr) - will.includes(a.nr));
  const liste = el('ul', { class: 'karten' });
  zeigen.forEach((k, i) => {
    const feld = kartenfeld(k, 1, i, () => { tausch.will = k.nr; tausch.von = ''; tausch.gibt = 0; male(); document.querySelector('.tausch').scrollIntoView(); });
    feld.firstChild.setAttribute('aria-label', 'Swap for ' + k.name);
    if (will.includes(k.nr)) feld.append(el('p', { class: 'marke' }, 'On your wish list'));
    liste.append(feld);
  });
  return [kopf, el('h2', null, 'Which card do you want?'),
    wahl('Show', [[false, 'Missing ' + neu.length], [true, 'All ' + moeglich.length]], tausch.alle, a => { tausch.alle = a; male(); }),
    zeigen.length ? liste : el('p', { class: 'hinweis' }, moeglich.length ? 'Nobody has a spare of the cards you are missing. Look at all cards instead.' : 'No swap possible right now. Check back after a few more packs.')];
}

const zurueck = () => el('a', { class: 'zurueck', href: '#/' }, 'All collectors');
const unterwasser = (...inhalt) => el('div', { class: 'unterwasser tief' }, el('div', { class: 'breite' }, ...inhalt));

function sammlung(t) {
  const b = bestand(t, set.code), von = set.karten.length, alle = rangliste(set.code);
  const gesamt = [...b.values()].reduce((a, x) => a + x, 0);
  const platz = (alle.find(x => x.t === t) || {}).platz;

  const stufen = el('ul', { class: 'stufen', 'aria-label': 'Progress by rarity' });
  for (const c of STUFEN) {
    const karten = set.karten.filter(k => k.code === c);
    if (!karten.length) continue;
    const da = karten.filter(k => b.has(k.nr)).length;
    stufen.append(el('li', { class: da === karten.length ? 'fertig' : null }, el('img', { src: 'symbole/' + c + '.png', alt: STUFENNAME[c] }), da + ' / ' + karten.length));
  }
  const pegel = el('i');
  pegel.style.width = 100 * b.size / von + '%';

  return [
    el('section', { class: 'szene profil' }, ...meer(
      el('div', { class: 'innen breite' },
        el('div', null, zurueck(), el('h1', null, t.name),
          el('p', { class: 'rangtext' }, t.immer ? 'Every card we opened on stream' : platz ? 'Number ' + platz + ' of ' + zahl(alle.length) + (alle.length === 1 ? ' collector' : ' collectors') : 'No cards from this set yet')),
        faecher(beste(t, 5), true)))),
    unterwasser(
      el('div', { class: 'sammlung' },
        el('p', { class: 'stand' },
          el('span', { class: 'gross' }, String(b.size), el('span', null, ' / ' + von)),
          el('span', { class: 'klein' }, set.name + ' · ' + zahl(gesamt) + (gesamt === 1 ? ' card' : ' cards') + ' in total')),
        el('div', { class: 'becken' + (b.size >= von ? ' voll' : ''), 'aria-hidden': 'true' }, pegel), stufen),
      wunschliste(t),
      setWahl(), kartenbereich(b))
  ];
}

function nichtGefunden(name) {
  return [
    el('section', { class: 'szene profil' }, ...meer(
      el('div', { class: 'innen breite' },
        el('div', null, zurueck(), el('h1', null, 'No cards found for “' + name + '”'), el('p', { class: 'rangtext' }, 'Check the spelling, or give it a few minutes.')),
        faecher([], false)))),
    unterwasser(el('p', { class: 'hinweis' }, 'Use the name shown next to your messages in the YouTube live chat, without the @. Just joined? New cards show up here after about 5 minutes.'))
  ];
}

// ---------- Anzeige ----------
function nameAusAdresse() {
  const m = location.hash.match(/^#\/(.+)$/);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
}
function zeige() {
  const name = nameAusAdresse(), t = name ? finde(name) : null, suche = $('suche'), swap = location.hash.match(/^#swap(?:\/(\d+))?$/), lager = location.hash === '#trade';
  if (swap && swap[1]) tausch.will = +swap[1];
  document.title = (swap ? 'Swap duplicates – ' : lager ? 'Trade with Lurker – ' : t ? t.name + ' – ' : '') + 'Lurker TCG Pokédex';
  $('suchplatz').append(suche);
  $('inhalt').replaceChildren(...(swap ? tauschseite() : lager ? vorratSeite() : t ? sammlung(t) : name ? nichtGefunden(name) : startseite()));
  $('leiste').hidden = !name && !swap && !lager;
  if (!name && !swap && !lager) $('suchplatzGross').append(suche);        // auf der Startseite steht die Suche mitten im Titelbild
  ersteAnzeige = false;
}
function zeigeAlter() {
  if (!standZeit) return;
  const min = Math.max(0, Math.round((Date.now() - standZeit) / 60000));
  $('stand').textContent = 'Collections updated ' + (min < 1 ? 'just now' : min < 60 ? min + ' min ago' : 'on ' + standZeit.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })) + '.';
}

async function holeStand() {
  const r = await fetch('daten/stand.json?t=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' });
  if (!r.ok) throw new Error('stand.json ' + r.status);
  const d = await r.json();
  trainer = d.trainer || []; ruhm = d.ruhm || []; laufend = d.set || ''; vorrat = new Map(Object.entries(d.vorrat || {}).map(([nr, v]) => [+nr, v]));
  standZeit = d.zeit ? new Date(d.zeit) : null;
  return d;
}

async function start() {
  try {
    const [s, d] = await Promise.all([fetch('sets.json', { cache: 'no-cache' }).then(r => r.json()), holeStand()]);
    sets = s.sets; mitBildern = s.bilder !== false;
    set = sets.find(x => x.code === d.set) || sets[0];
    zeige(); zeigeAlter();
  } catch (e) {
    $('inhalt').replaceChildren(el('p', { class: 'hinweis breite' }, 'The collections could not be loaded. Please reload the page in a minute.'));
  }
}

$('suche').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('feld').value.trim().replace(/^@/, '');
  if (!name) return;
  $('feld').blur();
  $('feld').value = '';
  location.hash = '#/' + encodeURIComponent(name);
});
$('feld').addEventListener('input', () => {
  const s = $('feld').value.trim().replace(/^@/, '').toLowerCase();
  const passend = s.length < 2 ? [] : trainer.filter(t => t.name.toLowerCase().includes(s)).slice(0, 8);
  $('vorschlaege').replaceChildren(...passend.map(t => el('option', { value: t.name })));
});
window.addEventListener('hashchange', () => {
  if (!set) return;
  filter = 'all'; ersteAnzeige = true; tausch.will = 0; tausch.von = ''; tausch.gibt = 0;
  document.querySelectorAll('dialog').forEach(d => d.close());
  zeige(); window.scrollTo(0, 0); $('inhalt').focus({ preventScroll: true });
});

// Alle 5 Minuten neu laden, solange die Seite sichtbar ist und niemand gerade tippt; Scroll-Position bleibt erhalten.
async function auffrischen() {
  if (document.hidden || !set || (document.activeElement && document.activeElement.tagName === 'INPUT') || document.querySelector('dialog[open]')) return;
  const vorher = standZeit && standZeit.getTime();
  try { await holeStand(); } catch (e) { return; }
  if (!standZeit || standZeit.getTime() !== vorher) { const y = window.scrollY; zeige(); window.scrollTo(0, y); }
  zeigeAlter();
}
setInterval(auffrischen, 300000);
setInterval(zeigeAlter, 30000);
start();
