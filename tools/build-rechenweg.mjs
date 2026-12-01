// Baut die probe-App „Rechenweg“ (apps/rechenweg.html) aus dem Rechenweg-Werkzeug von PathFinder:
//   node tools/build-rechenweg.mjs          schreibt die Datei
//   node tools/build-rechenweg.mjs --check  meldet nur, ob sie veraltet ist
// Rechenkern (pfrwcore.js) und Oberfläche (pfrechenweg.js) werden unverändert übernommen – es gibt nur eine Fassung des
// Werkzeugs. Die App-Datei lädt nichts nach und nutzt keinen Browser-Speicher (die Fenster-Ablage entfällt).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), PF = path.join(ROOT, 'vendor/pathfinder/core');
const read = f => fs.readFileSync(f, 'utf8');
const core = read(path.join(PF, 'pfrwcore.js')), ui = read(path.join(PF, 'pfrechenweg.js'));
const names = [...core.matchAll(/^export (?:const|function|async function) ([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
const cut = (s, tag, by) => { const re = new RegExp(`/\\*<${tag}>\\*/[\\s\\S]*?/\\*</${tag}>\\*/`); if (!re.test(s)) throw new Error('Markierung fehlt: ' + tag); return s.replace(re, by); };
const uiJs = cut(cut(ui, 'rw-kern', 'const K = RWK;'), 'rw-ablage', 'const UI = { get: async () => null, set: async () => {} };').replace(/^export /gm, '');
if (/\bindexedDB\b|\blocalStorage\b|\bfetch\(|import\(/.test(uiJs + core)) throw new Error('Das Werkzeug nutzt etwas, das eine probe-App nicht darf (Speicher oder Nachladen).');

const DEMO = `# Demo: Rechenweg
Untertitel: Rechenwege notieren, ohne jede Zeile neu zu schreiben
Art: Lernpfad
Kopfzeile: probe-App · Mathematik und Physik
Kopfbild: anhang:kopf
Kopfbild-Art: klein

## Station: Drei Stufen | Wie viel hilft dir die App?
Stations-Deko: anhang:stift | rechts
Links ist der **Rechenweg**. Jede Zeile entsteht dort aus der vorigen – du formst um, statt abzuschreiben. Wie viel die App dabei übernimmt, stellt deine Lehrkraft ein. Hier probierst du alle drei Stufen an fast derselben Gleichung aus:

- **Geführt:** Du entscheidest den Schritt, die App rechnet ihn aus.
- **Halb:** Die App formt um, das Ausrechnen übernimmst du.
- **Frei:** Du wählst erst die Rechenart und ziehst dann selbst; jede Zahl und Variable hat einen eigenen Griff. Die App zeigt dir vorher, was entsteht, rechnet nur einfache Zahlenrechnungen aus und prüft.

Die Zeile, an der du gerade arbeitest, ist groß dargestellt. Mit **+** und **−** rechts daneben machst du sie noch größer oder wieder kleiner. Unter jedem Teil hängt ein **Stab mit Griff** in seiner Farbe: Am Griff kannst du ziehen, ohne die Formel zu verdecken. Ziehst du eine Kugel auf eine andere Kugel derselben Seite, **koppelst** du beide zu einer Einheit – so nimmst du mehrere Teile zusammen. Mit „Stäbe“ blendest du die Stäbe aus.

### App-Aufgabe: Geführt – du entscheidest, die App rechnet
Löse $2x + 6 = 14$. Leg den Finger auf die **6** – oder auf ihren grünen Griff darunter – und zieh sie über das Gleichheitszeichen. Danach ziehst du die **2** hinüber. Am Rand steht, was du getan hast (z. B. „| − 6“).
\`\`\`vorlage
führung: geführt
start: 2x + 6 = 14
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 4
Tipp: Erst der Summand (die 6), dann der Faktor (die 2). Tippst du einen Griff an, erscheinen darunter die Griffe seiner Teile. Mit dem Pfeil unten links nimmst du einen Schritt zurück.
XP: 10

### App-Aufgabe: Halb – du rechnest selbst aus
Löse $3x + 4 = 19$. Zieh die 4 hinüber – rechts steht jetzt „19 − 4“. Zieh die Kugel der **4** auf die Kugel der **19**: Beide koppeln zu „19 − 4“. Tippe die neue Kugel an, dann auf **Zusammenfassen** und gib das Ergebnis ein. Nach dem Teilen koppelst du Zähler und Nenner genauso.
\`\`\`vorlage
führung: halb
start: 3x + 4 = 19
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 5
Tipp: Eine gekoppelte Kugel zeigt beim Antippen ihre Teile; mit „Entkoppeln“ löst du die Kopplung wieder.
XP: 10

### App-Aufgabe: Frei – du koppelst, rechnest und ziehst selbst
Löse $5x = 2x + 12$. In „frei“ hat **jede Zahl und jede Variable einen eigenen Griff**. Was zusammengehört, koppelst du selbst:
1. Solange du keine Rechenart gewählt hast, kannst du koppeln: Zieh die Kugel der **2** auf die Kugel des **x** daneben – beide verschmelzen zu einer Kugel „2x“.
2. Tippe unten auf **−** – die Taste pulsiert. Zieh den Griff „2x“ nach links hinter die 5x. Die **Vorschau** über der Zeile zeigt schon beim Ziehen, was entsteht.
3. „2x“ ist in der neuen Zeile noch gekoppelt – Kopplungen bleiben, bis du sie löst. Zieh nun die Kugel der **5** auf die Kugel „2x“ – die Kugel umfasst jetzt „5x − 2x“. Tippe ihn an und dann auf **Zusammenfassen**, gib „3x“ ein. (Ein gekoppelter Griff zeigt beim Antippen seine Teile; mit „Entkoppeln“ löst du ihn wieder.)
4. Wähle **:** und zieh die **3** nach rechts. Einfache Rechnungen mit Zahlen rechnet die App nach dem Loslassen selbst aus – 12 : 3 wird zu 4.

Ein grüner Haken zeigt, dass deine Zeile stimmt – ein Kreuz, dass du dich verrechnet hast (z. B. mit der falschen Rechenart).
\`\`\`vorlage
führung: frei
start: 5x = 2x + 12
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 4
Tipp: Deine Rechnung gilt immer für beide Seiten: Was sich dort nicht weghebt, bleibt stehen (z. B. „(−3)·3“) und wird danach ausgerechnet. Wo du loslässt, entscheidet, wohin der Teil kommt; ziehst du ganz nach rechts, kommt bei · und : mehr in die Klammer.
XP: 10

## Station: Handgriffe | Was du im Rechenweg tun kannst
Stations-Deko: anhang:stift | links
Jetzt übst du jeden Handgriff einzeln. Die Knöpfe findest du unter dem Rechenweg.

### App-Aufgabe: Einen Term hinüberziehen
Leg den Finger auf die **7** und zieh sie über das Gleichheitszeichen nach rechts. Lass los, sobald die rechte Seite aufleuchtet.
\`\`\`vorlage
führung: geführt
start: x + 7 = 10
\`\`\`
Ereignis: term-gezogen
Tipp: Aus „+ 7“ wird auf der anderen Seite „− 7“. Das steht auch als Vermerk am Rand.
XP: 5

### App-Aufgabe: Auf beiden Seiten rechnen
Statt zu ziehen, kannst du sagen, was auf beiden Seiten geschehen soll: Tippe unten auf **−**, gib 2 ein und bestätige mit dem grünen Haken.
\`\`\`vorlage
führung: halb
start: x/4 + 2 = 5
\`\`\`
Ereignis: operation
XP: 5

### App-Aufgabe: Zusammenfassen
Links steht „+ 2 − 2“. Zieh die Kugel der einen 2 auf die Kugel der anderen – sie koppeln zu „2 − 2“. Tippe die gekoppelte Kugel an, dann auf **Zusammenfassen** und gib ein, was herauskommt.
\`\`\`vorlage
führung: halb
start: x + 2 - 2 = 5 - 2
\`\`\`
Ereignis: zusammengefasst
Tipp: 2 − 2 ist 0. Mehr als zwei Teile koppelst du nacheinander: Kugel auf Kugel.
XP: 5

### App-Aufgabe: Eine Zeile selbst schreiben
Tippe auf **Nächste Zeile**. Die Gleichung steht zum Ändern bereit: Lösche sie mit der Rücktaste und schreib $x = 5$. Der grüne Haken zeigt, dass deine Zeile zur vorigen passt.
\`\`\`vorlage
führung: frei
start: 2x = 10
\`\`\`
Ereignis: zeile-richtig
Tipp: Das x findest du in der Reihe über den Zahlen, das Gleichheitszeichen unten rechts.
XP: 5

### App-Aufgabe: Klammer auflösen
Löse $2(x + 3) = 16$. Zieh die Kugel der **2** auf die Kugel der Klammer – beide koppeln zu „2(x + 3)“. Tippe die gekoppelte Kugel an und dann auf **Vereinfachen** – die App multipliziert aus. Danach wie gewohnt.
\`\`\`vorlage
führung: geführt
start: 2(x + 3) = 16
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 5
XP: 10

## Station: Physik | Gegeben, gesucht, Formel
Stations-Deko: anhang:stift | rechts
Bei Sachaufgaben notierst du zuerst, was **gegeben** und was **gesucht** ist. Dann wählst du eine **Formel**, stellst sie um und setzt die Werte ein. Auch hier gibt es die drei Stufen.

### App-Aufgabe: Gegeben und gesucht notieren
Ein Radfahrer fährt 120 m in 8 s. Unter „Gegeben“ schlägt die App **120 m** und **8 s** vor. Tippe einen Vorschlag an, gib den Buchstaben der Größe ein (s für die Strecke, t für die Zeit) und bestätige. Mit dem **+** bei „Gesucht“ trägst du v ein.
\`\`\`vorlage
führung: geführt
fach: Physik
text: Ein Radfahrer fährt 120 m in 8 s.
\`\`\`
Ereignis: gegeben-notiert
Anzahl: 2
Tipp: Ohne Vorschlag geht es über das + bei „Gegeben“: Größe, Gleichheitszeichen, Zahl und dann die Taste „Einheit“.
XP: 5

### App-Aufgabe: Eine Formel holen
Tippe bei „Formeln“ auf **Sammlung** und wähle die Formel für die Geschwindigkeit. Sie erscheint als erste Zeile im Rechenweg.
\`\`\`vorlage
führung: geführt
fach: Physik
jg: 8
\`\`\`
Ereignis: formel-gewaehlt
XP: 5

### App-Aufgabe: Geführt – vom Text zum Ergebnis
Ein Radfahrer fährt 120 m in 8 s. Wie schnell ist er?
1. Unter „Gegeben“ schlägt die App **120 m** und **8 s** vor. Tippe sie an und gib an, welche Größe das ist (s und t).
2. Tippe die Formel $v = \\frac{s}{t}$ an.
3. **Werte einsetzen**, dann **Vereinfachen**.
\`\`\`vorlage
führung: geführt
fach: Physik
text: Ein Radfahrer fährt 120 m in 8 s.
gesucht: v in m/s
formel: Geschwindigkeit :: v = s/t
\`\`\`
Prüfung: ergebnis: v = 15 m/s; gegeben: 2
Tipp: Die gesuchte Größe v ist schon eingetragen. Buchstaben findest du auf der Tastatur unter „abc“.
XP: 15

### App-Aufgabe: Halb – umstellen und selbst rechnen
Ein Zug fährt mit 25 m/s. Wie lange braucht er für 400 m? Die Größen sind schon notiert.
1. Tippe die Formel an und stelle sie nach **t** um: Zieh erst t, dann v auf die andere Seite.
2. **Werte einsetzen**.
3. Rechts steht jetzt ein Bruch: Zieh die Kugel des Zählers auf die des Nenners, tippe die gekoppelte Kugel an, dann **Zusammenfassen**. Gib die Zahl ein und wähle über **Einheit** die Sekunde.
\`\`\`vorlage
führung: halb
fach: Physik
gegeben: v = 25 m/s; s = 400 m
gesucht: t in s
formel: Geschwindigkeit :: v = s/t
\`\`\`
Prüfung: ergebnis: t = 16 s
Tipp: Nach dem Umstellen steht da „t = s/v“. Steht t rechts, tauschst du die Seiten mit dem Doppelpfeil.
XP: 15

### App-Aufgabe: Frei – alles selbst
Ein Auto fährt 3,5 s lang mit 20 m/s. Wie weit kommt es? Notiere Gegeben mit dem **+**, hol dir die Formel und schreib die Zeilen selbst. Gegebene Werte fügst du beim Schreiben ein, indem du ihren Chip antippst.
\`\`\`vorlage
führung: frei
fach: Physik
gesucht: s in m
formel: Geschwindigkeit :: v = s/t
\`\`\`
Prüfung: ergebnis: s = 70 m
Tipp: Eine mögliche Folge: „s = v·t“, dann „s = 20 m/s · 3,5 s“, dann „s = 70 m“.
XP: 20

## Station: Noch mehr | Einheiten und verbundene Formeln
Stations-Deko: anhang:stift | links

### App-Aufgabe: Einheit umrechnen
Tippe die Kugel von **8 m/s** an, dann auf **Einheit** und wähle km/h.
\`\`\`vorlage
führung: geführt
fach: Physik
start: v = 8 m/s
\`\`\`
Ereignis: einheit-umgerechnet
XP: 5

### App-Aufgabe: Eine Formel in eine andere einsetzen
Tippe $F = m \\cdot a$ an. Tippe in der Zeile die Kugel des **a** an und dann **Ersetzen** – die App setzt $a = \\frac{\\Delta v}{\\Delta t}$ ein. So setzt du auch zwei Gleichungen gleich.
\`\`\`vorlage
führung: geführt
fach: Physik
formel: Kraft :: F = m*a
formel: Beschleunigung :: a = Δv/Δt
sammlung: aus
\`\`\`
Ereignis: formel-eingesetzt
XP: 5

### App-Aufgabe: Alles zusammen – die Kraft
Ein Auto (1200 kg) wird in 5 s um 10 m/s schneller. Welche Kraft wirkt? Setze wie eben die Formel für a ein, dann **Werte einsetzen**, **Vereinfachen** und über **Einheit** in N umrechnen.
\`\`\`vorlage
führung: geführt
fach: Physik
gegeben: m = 1200 kg; Δv = 10 m/s; Δt = 5 s
gesucht: F in N
formel: Kraft :: F = m*a
formel: Beschleunigung :: a = Δv/Δt
sammlung: aus
\`\`\`
Prüfung: ergebnis: F = 2400 N
Tipp: Nach dem Vereinfachen steht da „2400 kg·m/s²“ – das ist dasselbe wie 2400 N.
XP: 20

### Quiz
? Bei welcher Stufe musst du nach dem Hinüberziehen selbst ausrechnen?
[ ] geführt
[x] halb
[ ] frei // bei „frei“ rechnet die App gar nichts aus – du ziehst und fasst selbst zusammen

### Quiz
? Was bedeutet der Vermerk „| : 3“ am Rand einer Zeile?
[x] Beide Seiten wurden durch 3 geteilt.
[ ] Die Zeile ist die dritte.
[ ] Es fehlen noch 3 Schritte.

## Anhang
kopf: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="36" fill="#e0e7ff"/><rect x="26" y="40" width="148" height="34" rx="9" fill="#fff" stroke="#312e81" stroke-width="5"/><rect x="26" y="84" width="148" height="34" rx="9" fill="#fff" stroke="#312e81" stroke-width="5"/><rect x="26" y="128" width="148" height="34" rx="9" fill="#fff" stroke="#4f46e5" stroke-width="6"/><path d="M42 57h30M82 52v10M77 57h10M97 57h18M125 53h12M125 61h12M147 57h14" stroke="#4f46e5" stroke-width="6" stroke-linecap="round"/><path d="M42 101h30M125 97h12M125 105h12M147 101h14" stroke="#4f46e5" stroke-width="6" stroke-linecap="round"/><path d="M52 145h14M125 141h12M125 149h12M147 145h8" stroke="#0e7490" stroke-width="6" stroke-linecap="round"/><path d="M104 66c20 8 22 22 6 30" fill="none" stroke="#f59e0b" stroke-width="5" stroke-linecap="round" stroke-dasharray="2 9"/><circle cx="104" cy="57" r="9" fill="#fde68a" stroke="#f59e0b" stroke-width="4"/></svg>
stift: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 300"><path d="M40 0v120" stroke="#a5b4fc" stroke-width="3"/><rect x="28" y="120" width="24" height="110" rx="4" fill="#6366f1"/><rect x="28" y="120" width="24" height="18" rx="4" fill="#f9a8d4"/><path d="M28 230h24l-12 34z" fill="#fcd34d"/><path d="M36 252h8l-4 12z" fill="#312e81"/></svg>
`;

const MANIFEST = {
  name: 'Rechenweg', icon: '🧮',
  beschreibung: 'Rechenwege Zeile für Zeile notieren, ohne abzuschreiben: Gleichungen umformen (Term über das Gleichheitszeichen ziehen, Operation auf beiden Seiten, zusammenfassen), Gegeben/Gesucht als Chips, Formeln aus der Aufgabe oder der Sammlung, Werte einsetzen, Formel in Formel einsetzen, Einheiten umrechnen. Drei Stufen der Führung: geführt, halb, frei. Dasselbe Werkzeug wie der Knopf „Rechenweg“ an Rechenaufgaben.',
  fach: 'Mathematik, Physik, Chemie, Informatik, Natur und Technik', jg: '5-13', version: '1',
  summary: 'Anteil der erfüllten Bedingungen der geöffneten Aufgabe (Ergebnis erreicht, Zeilen, Gegeben)',
  layout: 'geteilt',
  events: [
    { name: 'term-gezogen', text: 'einen Term über das Gleichheitszeichen auf die andere Seite gezogen' },
    { name: 'operation', text: 'eine Operation auf beiden Seiten ausgeführt (+, −, ·, :, Quadrat, Wurzel)' },
    { name: 'zusammengefasst', text: 'Terme zusammengefasst oder ausgerechnet' },
    { name: 'zeile-richtig', text: 'eine selbst geschriebene Zeile passt zur vorigen (Führung „frei“)' },
    { name: 'gegeben-notiert', text: 'eine gegebene Größe notiert' },
    { name: 'gesucht-notiert', text: 'die gesuchte Größe notiert' },
    { name: 'formel-gewaehlt', text: 'eine Formel aus der Aufgabe oder der Sammlung in den Rechenweg geholt' },
    { name: 'werte-eingesetzt', text: 'gegebene Werte in eine Gleichung eingesetzt' },
    { name: 'formel-eingesetzt', text: 'eine Variable durch eine andere Formel oder Zeile ersetzt (auch Gleichsetzen)' },
    { name: 'einheit-umgerechnet', text: 'ein Ergebnis in eine andere Einheit umgerechnet' },
  ],
  regeln: 'Werkzeug zum Notieren von Rechenwegen in Mathematik und Physik. Jede App-Aufgabe hat ihr eigenes Blatt; ohne Aufgabe gibt es ein freies Blatt, auf dem die Schüler die Führung selbst wählen. Aufbau: oben Gegeben und Gesucht (Chips), darunter Formeln (aus der Vorlage und aus der eingebauten Sammlung für Physik, Mathematik, Chemie), darunter der Rechenweg als nummerierte Zeilen mit Vermerk (z. B. „| − 5“). Führung „geführt“: Term mit dem Finger über das Gleichheitszeichen ziehen oder Rechenzeichen wählen, die App rechnet sofort aus; „Vereinfachen“ multipliziert aus und fasst zusammen. Führung „halb“: dieselben Gesten, aber das Zusammenfassen und Ausrechnen tippen die Schüler selbst ein (die App prüft es). Führung „frei“: die Schüler wählen zuerst die Rechenart (+ − · : x² √); dann ziehen sie einen Teil an die gewünschte Stelle (eine Live-Vorschau zeigt die entstehende Zeile, hinter dem letzten Teil kommt bei · und : je nach Zugweite mehr in die Klammer) bzw. tippen bei x² und √ an, was quadriert oder unter die Wurzel soll; neue Zahlen ziehen sie als gelben Chip auf eine oder beide Seiten und übernehmen dann. Die App rechnet nichts aus und zeigt nur, ob die Zeile zu einer früheren passt (Haken, Kreuz oder Warnung, wenn eine Lösung verloren geht); Zeilen lassen sich auch mit der Formel-Tastatur schreiben. Mit Führung schlägt die App Zahlen mit Einheit aus dem Aufgabentext („text:“) als gegebene Größen vor. Einheiten rechnen mit (120 m : 8 s = 15 m/s; Umrechnen z. B. in km/h, N, kJ). Kann: lineare Gleichungen, Klammern, Brüche, Formeln mit Produkten, Quotienten, Quadraten und Wurzeln, Formel in Formel einsetzen. Kann nicht: quadratische Gleichungen per Geste lösen (nur prüfen), Gleichungssysteme, Trigonometrie, Ungleichungen, Funktionsgraphen. Kein Prüfungsmodus. Aufgaben so stellen, dass das Ergebnis eine Zahl (mit Einheit) ist, und im Aufgabentext sagen, welche Handgriffe geübt werden.',
  vorlagen: 'Zeilen „Schlüssel: Wert“ (alle optional). „führung: geführt | halb | frei“ (ohne Angabe: halb). „start: 3x + 5 = 11“ – Gleichung, mit der der Rechenweg beginnt (für reine Gleichungsaufgaben). „gegeben: s = 120 m; t = 8 s“ – gegebene Größen vorbelegen (sonst tragen die Schüler sie ein). „gesucht: v in km/h“ – gesuchte Größe, auf Wunsch mit Einheit. „formel: Geschwindigkeit :: v = s/t“ – Formel zur Aufgabe, mehrere Zeilen möglich (Name vor „::“ ist optional). „sammlung: aus“ – nur die Formeln der Vorlage anbieten. „fach: Physik“ und „jg: 8“ – sortieren die Formelsammlung. „text: …“ – der Aufgabentext noch einmal in einer Zeile; daraus schlägt die App (mit Führung) Zahlen mit Einheit als gegebene Größen vor. Schreibweise von Formeln: * für mal, / für Bruch, ^ für hoch, sqrt(…) für Wurzel, Indizes als E_kin oder v_{0}, griechische Buchstaben und Δ direkt (Δv). Einheiten: m, km, cm, s, min, h, kg, g, m/s, km/h, m/s², N, J, kJ, W, Pa, V, A, Ω, l, %, … (auch zusammengesetzt wie kg/m³).',
  vorlageBeispiel: 'führung: halb\nfach: Physik\ntext: Ein Zug fährt mit 25 m/s. Wie lange braucht er für 400 m?\ngesucht: t in s\nformel: Geschwindigkeit :: v = s/t',
  pruefung: 'Bedingungen durch „;“ getrennt, alle müssen erfüllt sein (Teilpunkte nach Anteil). „ergebnis: v = 54 km/h“ – irgendeine Zeile lautet „v = Wert“ und der Wert stimmt (andere Einheit derselben Größe zählt, z. B. 15 m/s); ohne Einheit: „ergebnis: x = 2“. „toleranz: 2 %“ – erlaubte Abweichung des Ergebnisses (ohne Angabe 0,5 %). „zeilen: 3“ – mindestens so viele Zeilen. „gegeben: 2“ – mindestens so viele gegebene Größen notiert. „gesucht“ – die gesuchte Größe ist notiert. „fehlerfrei“ – keine Zeile ist als falsch markiert. Die Schüler sehen die Bedingungen als Ziele über dem Blatt (ohne den Ergebniswert).',
  pruefungBeispiel: 'ergebnis: t = 16 s; gegeben: 2',
  pruefungsmodus: false,
  theme: { farben: {
    hell: { hintergrund: '#f2f3fb', flaeche: '#ffffff', schrift: '#1c1f2e', linien: '#d9dcea', akzent1: '#4f46e5', akzent2: '#0e7490', knoepfe: '#4f46e5', kopf: ['#312e81', '#4f46e5', '#0e7490'], kopfschrift: '#ffffff' },
    dunkel: { hintergrund: '#11131c', flaeche: '#1b1e2b', schrift: '#e8eaf4', linien: '#313650', akzent1: '#a5b4fc', akzent2: '#67e8f9', knoepfe: '#6366f1', kopf: ['#1e1b4b', '#3730a3', '#155e75'], kopfschrift: '#ffffff' } },
    stationen: 'rund', bausteine: 'rund, Schatten, Fläche', knoepfe: 'Pille, gefüllt', schrift: 'schlicht', trenner: 'Linie', muster: 'Karo',
    deko: 'Karopapier-Zettel mit Rechenzeilen, ein Bleistift, ein Gleichheitszeichen und kleine Pfeile, die einen Term auf die andere Seite tragen – in Indigo, Petrol und Gelb' },
  demo: DEMO,
};

const SHELL_CSS = `
  :root { --bg: #f2f3fb; --card: #fff; --ink: #1c1f2e; --ink2: #5a6078; --line: #d9dcea; --acc: #4f46e5; --ok: #15803d; --okbg: #dcfce7; }
  @media (prefers-color-scheme: dark) { :root { --bg: #11131c; --card: #1b1e2b; --ink: #e8eaf4; --ink2: #a3a9c2; --line: #313650; --acc: #a5b4fc; --ok: #4ade80; --okbg: #14331f; } }
  :root { --surface: var(--card); --ink-2: var(--ink2); --a1: var(--acc); } /* Namen, die der Rechenweg übernimmt */
  * { box-sizing: border-box; } [hidden] { display: none !important; }
  html, body { margin: 0; height: 100%; }
  body { display: flex; flex-direction: column; background: var(--bg); color: var(--ink); font: 15px/1.4 -apple-system, system-ui, "Segoe UI", Helvetica, Arial, sans-serif; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; overflow: hidden; }
  button { font: inherit; color: inherit; }
  #hd { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 8px 6px 12px; background: linear-gradient(110deg, #312e81, #4f46e5 55%, #0e7490); color: #fff; }
  #hd svg { width: 22px; height: 22px; flex: none; }
  #hd h1 { margin: 0; font-size: 17px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 0 1 auto; }
  #hd .sp { flex: 1; }
  .badge { font-size: 12.5px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: rgba(255,255,255,.2); white-space: nowrap; }
  .seg { display: inline-flex; border-radius: 999px; background: rgba(255,255,255,.16); padding: 3px; }
  .seg button { min-height: 38px; padding: 0 12px; border: 0; border-radius: 999px; background: transparent; color: #fff; font-weight: 700; font-size: 13.5px; cursor: pointer; }
  .seg button[aria-pressed="true"] { background: #fff; color: #312e81; }
  .hb { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 4px 12px; border-radius: 999px; border: 1.5px solid rgba(255,255,255,.55); background: transparent; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; }
  @media (max-width: 520px) { .hb span { display: none; } }
  #ziele { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 6px 12px; background: var(--card); border-bottom: 1px solid var(--line); font-size: 13.5px; }
  #ziele b { margin-right: 4px; }
  .cond { display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px 2px 6px; border-radius: 999px; background: var(--bg); color: var(--ink2); font-weight: 600; }
  .cond svg { width: 16px; height: 16px; } .cond.ok { background: var(--okbg); color: var(--ok); }
  #mount { position: relative; flex: 1; min-height: 0; }
  .modal { position: fixed; inset: 0; z-index: 2000; background: rgba(10, 12, 30, .45); display: flex; align-items: center; justify-content: center; padding: 16px; }
  .modal .box { background: var(--card); color: var(--ink); border-radius: 16px; padding: 18px; max-width: 400px; width: 100%; box-shadow: 0 10px 40px rgba(0,0,0,.3); }
  .modal h3 { margin: 0 0 6px; } .modal p { margin: 0 0 14px; color: var(--ink2); }
  .row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
  .btn { min-height: 44px; padding: 6px 16px; border-radius: 12px; border: 2px solid #4f46e5; background: var(--card); color: var(--ink); font-weight: 700; cursor: pointer; }
  .btn.danger { background: #b91c1c; border-color: #b91c1c; color: #fff; }
`;

const SHELL_JS = String.raw`
/* ================= probe-App: Blatt je Aufgabe, Protokoll, Prüfung ================= */
(function () {
  'use strict';
  const K = RWK, $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const post = m => { m.type = 'probe-app'; try { parent.postMessage(m, '*'); } catch (e) { } };
  const norm = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').trim();
  const IC = { calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M12 12h4M8 16h2M12 16h4"/>', reset: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/>', check: '<path d="m5 12 5 5 9-10"/>', circle: '<circle cx="12" cy="12" r="7"/>' };
  const ic = n => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>';
  const GUIDE = { gefuehrt: 'geführt', halb: 'halb', frei: 'frei' };
  let S = fresh(), T = null, readonly = false, exam = false, loaded = false, api = null, saveT = 0;
  function fresh() { return { v: 1, aufg: {}, frei: null, fg: 'halb', gel: {} }; }
  const valid = s => s && typeof s === 'object' && s.v === 1 && s.aufg && typeof s.aufg === 'object';

  /** Vorlage lesen: Zeilen „Schlüssel: Wert“ */
  function parseVorlage(v) {
    const c = { guide: 'halb', geg: [], ges: [], formeln: [], start: '', nur: false, fach: '', jg: 0, text: '' };
    for (const line of String(v || '').replace(/\r/g, '').split('\n')) {
      const m = line.match(/^\s*([A-Za-zÄÖÜäöüß]+)\s*:\s*(.*)$/); if (!m) continue; const k = norm(m[1]), val = m[2].trim(); if (!val) continue;
      if (k === 'fuehrung') { const g = norm(val); c.guide = /^gef/.test(g) || g === 'voll' ? 'gefuehrt' : g === 'frei' ? 'frei' : 'halb'; }
      else if (k === 'start') c.start = c.start || val;
      else if (k === 'gegeben') c.geg.push(...val.split(/\s*;\s*/).filter(Boolean));
      else if (k === 'gesucht') c.ges.push(...val.split(/\s*;\s*/).filter(Boolean));
      else if (k === 'formel' || k === 'formeln') c.formeln.push(...val.split(/\s*;\s*/).filter(Boolean));
      else if (k === 'sammlung') c.nur = /^(aus|nein|ohne|keine)$/.test(norm(val));
      else if (k === 'fach') c.fach = val;
      else if (k === 'jg' || k === 'jahrgangsstufe' || k === 'klasse') c.jg = parseInt(val, 10) || 0;
      else if (k === 'text') c.text = val;
    }
    return c;
  }
  const cfgNow = () => (T ? parseVorlage(T.vorlage) : { guide: S.fg || 'halb', geg: [], ges: [], formeln: [], start: '', nur: false, fach: '', jg: 0, text: '' });
  const sheet = () => (T ? S.aufg[T.id] || null : S.frei);

  /* ---------- Prüfung ---------- */
  function parsePruefung(p) { return String(p || '').split(/[;\n]+/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^([A-Za-zÄÖÜäöüß]+)\s*(?::\s*(.*))?$/); return m ? { k: norm(m[1]), v: (m[2] || '').trim() } : null; }).filter(Boolean); }
  function resultsOf(st) { const out = []; for (const L of (st && st.lines) || []) { try { const r = K.fromSrc(L.src); if (!r.eq) continue; const x = K.resultOf(r.eq); if (x) out.push({ ...x, st: L.st || '' }); } catch (e) { } } return out; }
  function bewerte(st, cfg, pr) {
    const C = parsePruefung(pr), list = [], lines = (st && st.lines) || [], res = resultsOf(st);
    let tol = 0.005; for (const c of C) if (c.k === 'toleranz') { const n = parseFloat(c.v.replace(',', '.')); if (isFinite(n)) tol = /%/.test(c.v) ? n / 100 : n; }
    for (const c of C) {
      const n = Math.max(1, parseInt(c.v, 10) || 1);
      if (c.k === 'ergebnis') {
        let q = /=/.test(c.v) ? K.parseQuantity(c.v) : null, sym = q ? q.sym : '', val, unit = null;
        if (q && q.val) { val = K.rNum(q.val); unit = q.unit; }
        else { const m = c.v.match(/^(-?\d+(?:[.,]\d+)?)\s*(.*)$/); if (!m) continue; val = parseFloat(m[1].replace(',', '.')); unit = m[2].trim() ? (K.parseUnit(m[2]) || { f: null }).f : null; const g = cfg.ges[0] && K.parseQuantity(cfg.ges[0]); sym = g ? g.sym : ''; }
        const want = unit ? K.unitBase(unit) : null;
        const ok = res.some(r => { if (sym && r.name !== sym) return false; let have = r.value, target = val;
          if (want) { if (!r.unit) return false; const u = K.parseUnit(r.unit); if (!u) return false; const b = K.unitBase(u.f); if (Object.keys(b.b).some(d => b.b[d] !== want.b[d])) return false; have *= b.f; target *= want.f; }
          return Math.abs(have - target) <= tol * Math.abs(target) + 1e-12; });
        list.push({ ok, label: 'Ergebnis' + (sym ? ' für ' + sym.replace('_', '') : ''), note: 'Ergebnis' + (sym ? ' ' + sym.replace('_', '') : '') + (ok ? ' richtig' : res.length ? ' falsch' : ' fehlt') });
      }
      else if (c.k === 'zeilen') list.push({ ok: lines.length >= n, label: Math.min(lines.length, n) + '/' + n + ' Zeilen', note: 'Zeilen ' + lines.length + '/' + n });
      else if (c.k === 'gegeben') { const h = ((st && st.geg) || []).length; list.push({ ok: h >= n, label: Math.min(h, n) + '/' + n + ' gegebene Größen', note: 'Gegeben ' + h + '/' + n }); }
      else if (c.k === 'gesucht') { const h = ((st && st.ges) || []).length; list.push({ ok: h >= 1, label: 'Gesucht notiert', note: 'Gesucht ' + (h ? 'notiert' : 'fehlt') }); }
      else if (c.k === 'fehlerfrei') { const bad = lines.filter(l => l.st === 'falsch').length; list.push({ ok: lines.length > 0 && !bad, label: 'keine falsche Zeile', note: bad ? bad + ' falsche Zeile(n)' : 'fehlerfrei' }); }
    }
    if (!list.length) { const ok = lines.length > 0; return { ok, score: ok ? 1 : 0, note: lines.length + ' Zeilen', list }; }
    const k = list.filter(x => x.ok).length;
    return { ok: k === list.length, score: Math.round(k / list.length * 100) / 100, note: list.map(x => (x.ok ? '✓ ' : '✗ ') + x.note).join(' · '), list };
  }
  function summary() {
    const st = sheet(), n = ((st && st.lines) || []).length, res = resultsOf(st), last = res[res.length - 1];
    const text = (T ? '' : 'Freies Blatt: ') + n + (n === 1 ? ' Zeile' : ' Zeilen') + (last ? ', zuletzt ' + last.name.replace('_', '') + ' = ' + String(+last.value.toPrecision(5)).replace('.', ',') + (last.unit ? ' ' + last.unit : '') : '');
    return { pct: exam ? 0 : T ? Math.round(bewerte(st, cfgNow(), T.pruefung).score * 100) : n ? 100 : 0, text };
  }

  /* ---------- Anzeige ---------- */
  function drawHead() {
    const g = cfgNow().guide;
    $('#hd').innerHTML = ic('calc') + '<h1>' + esc(T && T.title ? T.title : 'Rechenweg') + '</h1>'
      + (T || exam ? '<span class="badge" title="Führung: von der Aufgabe festgelegt">' + (exam ? 'frei' : GUIDE[g]) + '</span>' : readonly ? '' : '<span class="seg" role="group" aria-label="Führung">' + ['gefuehrt', 'halb', 'frei'].map(k => '<button data-g="' + k + '" aria-pressed="' + (g === k) + '">' + GUIDE[k] + '</button>').join('') + '</span>')
      + '<span class="sp"></span>' + (readonly ? '' : '<button class="hb" data-reset title="Neu beginnen">' + ic('reset') + '<span>Neu beginnen</span></button>');
  }
  function drawZiele() {
    const z = $('#ziele'); if (!T || exam || !T.pruefung) { z.hidden = true; return; }
    const L = bewerte(sheet(), cfgNow(), T.pruefung).list; z.hidden = !L.length;
    z.innerHTML = '<b>Ziel</b>' + L.map(c => '<span class="cond' + (c.ok ? ' ok' : '') + '">' + ic(c.ok ? 'check' : 'circle') + esc(c.label) + '</span>').join('');
  }
  function mount() {
    if (api) { const a = api; api = null; try { a.close(); } catch (e) { } }
    const cfg = cfgNow(), key = T ? T.id : null;
    api = RW.openRechenweg({ mount: $('#mount'), view: 'voll', guide: exam ? 'frei' : cfg.guide, text: cfg.text, cfg, state: sheet(), readonly, feedback: !exam, prefs: S.prefs || {},
      onPrefs(p) { S.prefs = p; save(); },
      onChange(s) { if (key) S.aufg[key] = s; else S.frei = s; drawZiele(); save(); },
      onEvent(n) { if (!readonly && !exam && n !== 'ergebnis') post({ action: 'event', name: n }); } });
    drawHead(); drawZiele();
  }
  function save(now) {
    if (readonly) return; clearTimeout(saveT);
    const go = () => { post({ action: 'state', state: S, summary: summary() });
      if (T && !exam && T.pruefung && !S.gel[T.id] && bewerte(sheet(), cfgNow(), T.pruefung).ok) { S.gel[T.id] = 1; post({ action: 'solved', task: T.id }); post({ action: 'state', state: S, summary: summary() }); } };
    if (now) go(); else saveT = setTimeout(go, 300);
  }
  function ask(title, text, okLabel) {
    return new Promise(res => { const w = document.createElement('div'); w.className = 'modal';
      w.innerHTML = '<div class="box" role="dialog" aria-modal="true"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p><div class="row"><button class="btn" data-no>Abbrechen</button><button class="btn danger" data-yes>' + esc(okLabel) + '</button></div></div>';
      document.body.appendChild(w); const done = v => { w.remove(); res(v); };
      w.addEventListener('click', e => { if (e.target === w || e.target.closest('[data-no]')) done(false); else if (e.target.closest('[data-yes]')) done(true); }); });
  }
  $('#hd').addEventListener('click', async e => {
    const g = e.target.closest('[data-g]'); if (g && !T && !readonly) { S.fg = g.dataset.g; mount(); save(); return; }
    if (e.target.closest('[data-reset]') && !readonly) {
      if (!(await ask('Neu beginnen?', T ? 'Dein Rechenweg zu dieser Aufgabe wird gelöscht.' : 'Das freie Blatt wird geleert.', 'Löschen'))) return;
      if (T) { delete S.aufg[T.id]; delete S.gel[T.id]; } else S.frei = null; mount(); save(true);
    }
  });

  /* ---------- Protokoll ---------- */
  addEventListener('message', e => {
    const m = e.data; if (!m || m.type !== 'probe-app') return;
    if (m.action === 'load') { loaded = true; readonly = !!m.readonly; exam = !!m.exam; S = valid(m.state) ? m.state : fresh(); S.gel = S.gel || {}; mount(); }
    if (m.action === 'task' && m.task) { T = m.task; mount(); if (!readonly && api && !S.aufg[T.id]) { S.aufg[T.id] = api.state(); save(true); } }
    if (m.action === 'check') { const tk = m.task || {}, r = S.aufg[tk.id] ? bewerte(S.aufg[tk.id], parseVorlage(tk.vorlage), tk.pruefung) : { ok: false, score: 0, note: 'nicht bearbeitet' }; post({ action: 'checked', req: m.req, ok: r.ok, score: r.score, note: String(r.note).slice(0, 300) }); }
    if (m.action === 'flush') post({ action: 'state', state: S, summary: summary(), req: m.req });
  });
  mount();
  post({ action: 'ready', v: 4 });
  const iv = setInterval(() => { if (loaded) clearInterval(iv); else post({ action: 'ready', v: 4 }); }, 1000);
})();
`;

const coreJs = core.replace(/^export /gm, '');
const script = `const RWK = (() => {\n'use strict';\n${coreJs}\nreturn { ${names.join(', ')} };\n})();\nconst RW = (() => {\n'use strict';\n${uiJs}\nreturn { openRechenweg, summaryOf };\n})();\n${SHELL_JS}`.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Rechenweg</title>
<!-- Erzeugt mit tools/build-rechenweg.mjs aus vendor/pathfinder/core/pfrwcore.js und pfrechenweg.js – nicht von Hand ändern. -->
<script type="application/json" id="probe-app">
${JSON.stringify(MANIFEST, null, 1).replace(/<\//g, '<\\/')}
</script>
<style>${SHELL_CSS}</style>
</head>
<body>
<header id="hd"></header>
<div id="ziele" hidden></div>
<main id="mount"></main>
<script>
${script}
</script>
</body></html>
`;
const out = path.join(ROOT, 'apps/rechenweg.html');
if (process.argv.includes('--check')) { const cur = fs.existsSync(out) ? read(out) : ''; if (cur === html) console.log('apps/rechenweg.html ist aktuell.'); else { console.log('Veraltet: apps/rechenweg.html → node tools/build-rechenweg.mjs'); process.exit(1); } }
else { fs.writeFileSync(out, html); console.log(`geschrieben: apps/rechenweg.html (${Math.round(Buffer.byteLength(html) / 1024)} kB)`); }
