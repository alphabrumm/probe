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
Links ist der **Rechenweg**. Jede Zeile entsteht dort aus der vorigen – du formst um, statt abzuschreiben. Unter jeder Zahl und jeder Variable hängt ein **Stab mit einer Kugel**. Mit den Kugeln machst du alles:

- **Koppeln:** Zieh eine Kugel auf eine andere Kugel derselben Seite – beide werden zu einer Einheit (z. B. 5 und x zu „5x“). Kopplungen bleiben bestehen, bis du sie löst. Tippst du eine gekoppelte Kugel an, siehst du ihre Teile und den Knopf „Entkoppeln“.
- **Rechnen:** Wähle unten zuerst die Rechenart (+ − · :) – die Taste pulsiert. Dann ziehst du eine Kugel über das Gleichheitszeichen. Die **Vorschau** über der Zeile zeigt schon beim Ziehen, was entsteht; die Rechnung gilt für beide Seiten.

Wie viel die App dir abnimmt, stellt deine Lehrkraft ein:
- **Geführt:** Die App schlägt den nächsten Schritt vor – die passende Kugel und die Rechenart pulsieren schon.
- **Halb:** Du entscheidest selbst. Einfaches (12 − 4, 5x − 2x, 120 m : 8 s) rechnet die App nach dem Loslassen aus.
- **Frei:** Die App rechnet nur Zahlen aus. Alles andere fasst du selbst zusammen und tippst das Ergebnis in ein kleines Eingabefeld.

Mit **+** und **−** rechts über der Zeile machst du sie größer oder kleiner.

### App-Aufgabe: Geführt – die App zeigt den nächsten Schritt
Löse $2x + 6 = 14$. Die Kugel der **6** pulsiert, und die Rechenart **−** ist schon gewählt: Zieh die Kugel über das Gleichheitszeichen nach rechts. Danach pulsiert die **2** mit **:** – zieh sie ebenfalls hinüber. Am Rand steht, was du getan hast (z. B. „| − 6“).
\`\`\`vorlage
führung: geführt
start: 2x + 6 = 14
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 4
Tipp: Willst du etwas anderes tun, tippst du auf „Abbrechen“ oder eine andere Rechenart. Mit dem Pfeil unten links nimmst du einen Schritt zurück.
XP: 10

### App-Aufgabe: Halb – du entscheidest selbst
Löse $3x + 4 = 19$. Wähle **−** und zieh die Kugel der **4** nach rechts – aus „19 − 4“ wird nach dem Loslassen gleich 15. Dann wählst du **:** und ziehst die **3** hinüber.
\`\`\`vorlage
führung: halb
start: 3x + 4 = 19
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 5
Tipp: Die gelb blinkenden Stellen rechnet die App für dich aus.
XP: 10

### App-Aufgabe: Frei – du koppelst, rechnest und fasst selbst zusammen
Löse $5x = 2x + 12$.
1. Zieh die Kugel der **2** auf die Kugel des **x** daneben – beide verschmelzen zu einer Kugel „2x“.
2. Wähle **−** und zieh die Kugel „2x“ nach links hinter die 5x.
3. „2x“ ist in der neuen Zeile noch gekoppelt. Zieh die Kugel der **5** auf die Kugel „2x“ – die Kugel umfasst jetzt „5x − 2x“. Tippe sie an, dann **Zusammenfassen …** und tippe „3x“ in das Eingabefeld.
4. Wähle **:** und zieh die **3** nach rechts – 12 : 3 wird zu 4.
\`\`\`vorlage
führung: frei
start: 5x = 2x + 12
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 4
Tipp: Wo du loslässt, entscheidet, wohin der Teil kommt; ziehst du bei · und : ganz nach rechts, kommt mehr in die Klammer.
XP: 10

## Station: Handgriffe | Koppeln, vereinfachen, ausklammern
Stations-Deko: anhang:stift | links
Jetzt übst du die Handgriffe einzeln – alles mit den Kugeln.

### App-Aufgabe: Einen Term hinüberziehen
Die Rechenart **−** ist schon gewählt. Zieh die Kugel der **7** über das Gleichheitszeichen nach rechts.
\`\`\`vorlage
führung: geführt
start: x + 7 = 10
\`\`\`
Ereignis: term-gezogen
Tipp: Aus „+ 7“ wird auf beiden Seiten „− 7“ – links hebt es sich weg. Das steht auch als Vermerk am Rand.
XP: 5

### App-Aufgabe: Selbst ziehen – die App prüft
In „frei“ wählst du die Rechenart selbst. Wähle **−** und zieh die Kugel der **3** nach rechts. Der grüne Haken zeigt, dass deine neue Zeile zur vorigen passt.
\`\`\`vorlage
führung: frei
start: x + 3 = 10
\`\`\`
Ereignis: zeile-richtig
Tipp: Wählst du die falsche Rechenart, erscheint ein Kreuz – mit dem Pfeil unten links nimmst du den Schritt zurück.
XP: 5

### App-Aufgabe: Wurzel ziehen
Löse $x^2 = 49$. Wähle **√**, tippe die Kugeln beider Seiten an und dann **Übernehmen**. Die App rechnet √49 = 7 aus – und erinnert dich daran, dass dabei eine Lösung verloren geht: Auch (−7)² ist 49.
\`\`\`vorlage
führung: halb
start: x^2 = 49
\`\`\`
Ereignis: operation
Tipp: Was unter die Wurzel kommt, wählst du durch Antippen; noch einmal tippen nimmt mehr dazu.
XP: 5

### App-Aufgabe: Koppeln und zusammenfassen
Links steht „+ 2 − 2“. Zieh die Kugel der einen 2 auf die Kugel der anderen – sie koppeln zu „2 − 2“. Tippe die gekoppelte Kugel an und dann auf **Zusammenfassen**.
\`\`\`vorlage
führung: halb
start: x + 2 - 2 = 5 - 2
\`\`\`
Ereignis: zusammengefasst
Tipp: Mehr als zwei Teile koppelst du nacheinander: Kugel auf Kugel.
XP: 5

### App-Aufgabe: Klammer auflösen
Löse $2(x + 3) = 16$. Zieh die Kugel der **2** auf eine Kugel in der Klammer – beide koppeln zu „2(x + 3)“. Tippe die gekoppelte Kugel an und dann **Vereinfachen**: Die 2 leuchtet türkis und wandert zu jedem Summanden in der Klammer – es entsteht die Zwischenzeile „2x + 2 · 3“. Dann blinkt 2 · 3 gelb und wird zu 6. Danach wie gewohnt.
\`\`\`vorlage
führung: halb
start: 2(x + 3) = 16
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 5
Tipp: Der Knopf „Vereinfachen“ erscheint, sobald in deiner Kopplung eine Klammer steckt.
XP: 10

### App-Aufgabe: Ausklammern
Löse $3x + 6 = 21$. Kopple **3x** und **6** (Kugel der 6 auf die Kugel der 3), tippe die Kugel an und dann **Ausklammern**. Schau zu: Erst wird aus 6 der Ausdruck 3 · 2 (gelb), dann leuchten beide 3er türkis, dann gleiten sie nach vorn – 3(x + 2). Der Zwischenschritt bleibt als eigene Zeile stehen. Danach teilst du durch 3.
\`\`\`vorlage
führung: halb
start: 3x + 6 = 21
gesucht: x
\`\`\`
Prüfung: ergebnis: x = 5
XP: 10

### App-Aufgabe: Ausklammern – du wählst den Faktor
Links steht $2ab + 4a$. Kopple die beiden Summanden (Kugel der 4 auf die Kugel der 2) und tippe auf **Ausklammern**. Jetzt wird die Kopplung grau und ihre Teile erscheinen als einzelne Kugeln: Zieh die **2** auf das **a** daneben – das gibt „2a“. Tippe **OK**: Die App schreibt erst jeden Summanden als „2a · …“ und klammert dann aus.
\`\`\`vorlage
führung: halb
start: 2ab + 4a = 12
\`\`\`
Ereignis: zusammengefasst
Tipp: Was du ausklammerst, muss in jedem Summanden stecken – sonst meldet sich die App.
XP: 10

## Station: Physik | Gegeben, gesucht, Formel
Stations-Deko: anhang:stift | rechts
Bei Sachaufgaben notierst du zuerst, was **gegeben** und was **gesucht** ist. Dann wählst du eine **Formel**, stellst sie um und setzt die Werte ein.

### App-Aufgabe: Gegeben und gesucht notieren
Ein Radfahrer fährt 120 m in 8 s. Tippe bei „Gegeben“ auf **+**: Die App zeigt eine Liste mit Vorschlägen aus dem Text. Wähle **s = 120 m** und **t = 8 s**.
\`\`\`vorlage
führung: geführt
fach: Physik
text: Ein Radfahrer fährt 120 m in 8 s.
\`\`\`
Ereignis: gegeben-notiert
Anzahl: 2
Tipp: Zu jeder Einheit schlägt die App passende Größen vor – zu „m“ zum Beispiel s für die Strecke oder h für die Höhe.
XP: 5

### App-Aufgabe: Gegeben und gesucht selbst zusammenstellen
Ein Wagen (30 kg) wird 2 s lang angeschoben und wird dabei um 0,8 m/s schneller. Mit welcher Kraft wurde geschoben?
1. Tippe bei „Gegeben“ auf **+** und wähle eine Größe, z. B. **m**. Für eine Zeitspanne oder Geschwindigkeitsänderung schalte vorher **Δ Delta** ein – so wird aus t die Zeitspanne **Δt** und aus v die Geschwindigkeitsänderung **Δv**.
2. Wähle dann aus der Liste den passenden Wert aus der Angabe.
3. Notiere so **m**, **Δt** und **Δv** und bei „Gesucht“ die Kraft **F**.
\`\`\`vorlage
führung: halb
fach: Physik
jg: 8
angaben: zusammenstellen
größen: m, t, v, F
text: Ein Wagen (30 kg) wird 2 s lang angeschoben und wird dabei um 0,8 m/s schneller.
formel: Kraftstoß :: F*Δt = m*Δv
\`\`\`
Prüfung: gegeben: 3
Tipp: Δt ist die Zeitspanne, in der geschoben wird, Δv die Zunahme der Geschwindigkeit.
XP: 10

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
1. Wähle unter „Gegeben“ **s = 120 m** und **t = 8 s** aus der Liste.
2. Tippe die Formel $v = \\frac{s}{t}$ an.
3. **Werte einsetzen** pulsiert – tippe darauf. Die App rechnet 120 m : 8 s aus.
\`\`\`vorlage
führung: geführt
fach: Physik
text: Ein Radfahrer fährt 120 m in 8 s.
gesucht: v in m/s
formel: Geschwindigkeit :: v = s/t
\`\`\`
Prüfung: ergebnis: v = 15 m/s; gegeben: 2
XP: 15

### App-Aufgabe: Halb – umstellen und ausrechnen
Ein Zug fährt mit 25 m/s. Wie lange braucht er für 400 m? Die Größen sind schon notiert.
1. Tippe die Formel an. Wähle **·** und zieh die Kugel des **t** nach links – es entsteht „v · t = s“.
2. Wähle **:** und zieh die Kugel des **v** nach rechts – jetzt steht „t = s/v“ da.
3. Tippe auf **Werte einsetzen** – die App rechnet 400 m : 25 m/s aus.
\`\`\`vorlage
führung: halb
fach: Physik
gegeben: v = 25 m/s; s = 400 m
gesucht: t in s
formel: Geschwindigkeit :: v = s/t
\`\`\`
Prüfung: ergebnis: t = 16 s
Tipp: Steht t rechts, tauschst du die Seiten mit dem Doppelpfeil unten.
XP: 15

### App-Aufgabe: Frei – selbst umstellen
Ein Auto fährt 3,5 s lang mit 20 m/s. Wie weit kommt es? Wähle unter „Gegeben“ die beiden Werte, tippe die Formel an, stelle sie mit **·** nach s um und setze die Werte ein.
\`\`\`vorlage
führung: frei
fach: Physik
text: Ein Auto fährt 3,5 s lang mit 20 m/s.
gesucht: s in m
formel: Geschwindigkeit :: v = s/t
\`\`\`
Prüfung: ergebnis: s = 70 m
Tipp: Zieh mit **·** die Kugel des t nach links: „v · t = s“. Dann die Seiten tauschen und die Werte einsetzen.
XP: 20

## Station: Noch mehr | Einheiten und verbundene Formeln
Stations-Deko: anhang:stift | links

### App-Aufgabe: Einheit umrechnen
Tippe die Kugel von **8 m/s** an, dann auf **Einheit** und wähle km/h. Die App schreibt erst hin, wie umgerechnet wird („1 m/s = 3,6 km/h“, also 8 · 3,6 km/h), und rechnet dann aus.
\`\`\`vorlage
führung: geführt
fach: Physik
start: v = 8 m/s
\`\`\`
Ereignis: einheit-umgerechnet
XP: 5

### App-Aufgabe: Umwandlung verfolgen
Tippe die Kugel von **2 N·s/kg** an, dann **Einheit**. Schalte **Umwandlung verfolgen** ein und wähle m/s. Mit **Nächster Schritt** siehst du, wie aus N·s/kg die Einheit m/s wird: N auflösen, kürzen, fertig.
\`\`\`vorlage
führung: halb
fach: Physik
start: Δv = 2 N*s/kg
\`\`\`
Ereignis: umwandlung-verfolgt
XP: 5

### App-Aufgabe: Wegheben
Stell nach $\Delta v$ um: Wähle **:** und dann **Beide Seiten : …**, gib **m** ein. Links stehen dann m im Zähler und im Nenner – die App hebt sie weg (lavendel: m : m wird 1). Auch + b − b und √(v²) hebt sie so weg.
\`\`\`vorlage
führung: halb
fach: Physik
start: m*Δv = F*Δt
\`\`\`
Ereignis: weggehoben
XP: 5

### App-Aufgabe: Beide Seiten mal 2
Wähle **·** und dann **Beide Seiten · …**. Gib **2** ein – die 2 fällt auf beiden Seiten hinein.
\`\`\`vorlage
führung: halb
fach: Physik
start: E/2 = m*v^2/4
\`\`\`
Ereignis: beide-seiten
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
Ein Auto (1200 kg) wird in 5 s um 10 m/s schneller. Welche Kraft wirkt? Setze wie eben die Formel für a ein, dann **Werte einsetzen** – die App rechnet aus. Rechne über **Einheit** in N um.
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
Tipp: Steht da „2400 kg·m/s²“, ist das dasselbe wie 2400 N – die Einheit rechnest du über „Einheit“ um.
XP: 20

## Station: Brüche | Zerlegen, wegheben, kürzen
Mit **+ Term** unten schreibst du einen Term oder Bruch – auf einem Pad wie am Taschenrechner: **a/b** legt einen Bruch an (was davor steht, wird der Zähler), mit **▲ ▼** wechselst du zwischen Zähler und Nenner.

Bei einem Bruch steht jeder Faktor in einem eigenen Kästchen:
- **Zerlegen:** Tippe eine Zahl an und dann auf „Zerlegen“ – aus 12 wird z. B. 2 · 2 · 3.
- **Wegheben:** Zieh einen Faktor auf denselben Faktor auf der anderen Seite des Bruchstrichs. Beide werden durchgestrichen. Ist nichts Gleiches mehr übrig, schreibt die App den Rest hin.
- **Kürzen mit …** und **Erweitern mit …** machen es in einem Schritt.

### App-Aufgabe: Kürzen durch Wegheben
Kürze $\\frac{12}{18}$ vollständig. Tippe die 12 an, dann „Zerlegen“ → Primfaktoren. Zerlege auch die 18. Zieh dann jede 2 und jede 3 aus dem Zähler auf ihren Partner im Nenner.
\`\`\`vorlage
term: 12/18
ziel: kürzen
\`\`\`
Prüfung: term: 2/3; gekürzt
Tipp: Eine 2 im Zähler hebt sich nur mit einer 2 im Nenner weg – zerlege also zuerst, bis überall nur noch kleine Faktoren stehen.
XP: 15

### App-Aufgabe: Kürzen mit einer Zahl
Kürze $\\frac{24}{36}$ vollständig – diesmal mit „Kürzen mit …“. Du darfst auch in mehreren Schritten kürzen (erst mit 2, dann mit 6 …).
\`\`\`vorlage
term: 24/36
ziel: kürzen
\`\`\`
Prüfung: term: 2/3; gekürzt
Tipp: Mit „Gekürzt?“ prüfst du, ob noch ein gemeinsamer Teiler übrig ist.
XP: 15

### App-Aufgabe: Erweitern
Erweitere $\\frac{3}{8}$ auf den Nenner 24.
\`\`\`vorlage
term: 3/8
ziel: erweitern auf 24
\`\`\`
Prüfung: term: 9/24
Tipp: Womit musst du 8 malnehmen, damit 24 herauskommt?
XP: 10

### App-Aufgabe: Mit Variablen
Kürze $\\frac{6x^2}{9xy}$. Auch Variablen stehen als eigene Kästchen da – x² sind zwei x.
\`\`\`vorlage
term: 6x^2/(9x*y)
ziel: kürzen
\`\`\`
Prüfung: term: 2x/(3y); gekürzt
XP: 15

### Quiz
? Bei welcher Stufe fasst du „5x − 2x“ selbst zusammen und tippst das Ergebnis ein?
[ ] geführt
[ ] halb // bei „halb“ rechnet die App gleichartige Terme selbst aus
[x] frei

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
  beschreibung: 'Rechenwege Zeile für Zeile notieren, ohne abzuschreiben: Gleichungen umformen nur mit Kugeln an Stäben (koppeln, Rechenart wählen und über das Gleichheitszeichen ziehen, vereinfachen, ausklammern, zusammenfassen), Gegeben/Gesucht aus Vorschlagslisten, Formeln aus der Aufgabe oder der Sammlung, Werte einsetzen, Formel in Formel einsetzen, Einheiten umrechnen. Drei Stufen der Führung: geführt, halb, frei. Dasselbe Werkzeug wie der Knopf „Rechenweg“ an Rechenaufgaben.',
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
    { name: 'umwandlung-verfolgt', text: 'eine Umrechnung Schritt für Schritt verfolgt (Einheiten aufgelöst, gekürzt)' },
    { name: 'beide-seiten', text: 'auf beiden Seiten dieselbe Rechnung angewendet („Beide Seiten …“)' },
    { name: 'weggehoben', text: 'ein Gegenpaar weggehoben (+ b − b, m im Zähler und Nenner, √(v²))' },
  ],
  regeln: 'Werkzeug zum Notieren von Rechenwegen in Mathematik und Physik. Jede App-Aufgabe hat ihr eigenes Blatt; ohne Aufgabe gibt es ein freies Blatt, auf dem die Schüler die Führung selbst wählen. Aufbau: oben Gegeben und Gesucht (Chips), darunter Formeln (aus der Vorlage und aus der eingebauten Sammlung für Physik, Mathematik, Chemie), darunter der Rechenweg als nummerierte Zeilen mit Vermerk (z. B. „| − 5“). Bedienung in allen Stufen gleich: unter jeder Zahl und Variable hängt eine Kugel an einem Stab; Kugel auf eine Kugel derselben Seite ziehen koppelt (Kopplungen bleiben über die Zeilen bestehen, bis man entkoppelt); zum Umformen zuerst die Rechenart wählen (+ − · : x² √), dann eine Kugel über das Gleichheitszeichen ziehen – mit Live-Vorschau, die Rechnung gilt für beide Seiten. Eine gekoppelte Kugel antippen bietet „Vereinfachen“ (Klammern), „Ausklammern“ (gemeinsamer Faktor; nicht eindeutig: Faktor durch Koppeln wählen) oder „Zusammenfassen“. Führung „geführt“: die App schlägt den nächsten Schritt vor (Kugel gekoppelt, Rechenart vorgewählt, beides pulsiert). Führung „halb“ (Standard): Zahlen (auch mit Einheiten) und gleichartige Terme rechnet die App nach dem Loslassen aus. Führung „frei“: nur Zahlen werden ausgerechnet; anderes fassen die Schüler zusammen und tippen das Ergebnis in ein kleines Eingabefeld, eigene Zeilen dürfen sie auch schreiben. Die App prüft jede Zeile gegen die vorige.',
  vorlagen: 'Zeilen „Schlüssel: Wert“ (alle optional). „führung: geführt | halb | frei“ (ohne Angabe: halb). „start: 3x + 5 = 11“ – Gleichung, mit der der Rechenweg beginnt (für reine Gleichungsaufgaben). „term: 12/18“ – Term statt Gleichung: die Schüler zerlegen Zahlen, heben gleiche Faktoren in Zähler und Nenner weg, kürzen, erweitern oder schreiben selbst um (oben stehen dann keine Gegeben/Gesucht/Formeln). „ziel: kürzen | erweitern auf 24 | vereinfachen“ – zum Term; die App meldet, wenn das Ziel erreicht ist. „reihenfolge: formeln-zuerst | gesucht-zuerst“ – erst Formeln sammeln bzw. Gesucht → Formeln → Gegeben (sonst Gegeben/Gesucht oben). „gegeben: s = 120 m; t = 8 s“ – gegebene Größen vorbelegen (sonst tragen die Schüler sie ein). „gesucht: v in km/h“ – gesuchte Größe, auf Wunsch mit Einheit. „formel: Geschwindigkeit :: v = s/t“ – Formel zur Aufgabe, mehrere Zeilen möglich (Name vor „::“ ist optional). „sammlung: aus“ – nur die Formeln der Vorlage anbieten. „fach: Physik“ und „jg: 8“ – sortieren die Formelsammlung. „text: …“ – der Aufgabentext noch einmal in einer Zeile; daraus schlägt die App (mit Führung) Zahlen mit Einheit als gegebene Größen vor. „angaben: vorgegeben | symbole | zusammenstellen | frei“ – wie viel bei Gegeben/Gesucht schon dasteht: symbole = die Werte aus „gegeben“ bzw. dem Text stehen da, die Schüler wählen das Größensymbol; zusammenstellen = die Schüler wählen eine Größe (Schalter „Δ Delta“ setzt Δ davor) und ordnen ihr einen Wert aus der Angabe zu; frei = selbst eintippen. „größen: m, t, s, x, v“ – Größen zur Auswahl (z. B. Kinematik). „umrechnen: direkt | vorschrift“ – Angaben in andere Einheiten umrechnen: direkt rechnet die App, mit Vorschrift wählen die Schüler z. B. „· 3,6“ (ohne Angabe: direkt, bei Führung frei mit Vorschrift). Schreibweise von Formeln: * für mal, / für Bruch, ^ für hoch, sqrt(…) für Wurzel, Indizes als E_kin oder v_{0}, griechische Buchstaben und Δ direkt (Δv). Einheiten: m, km, cm, s, min, h, kg, g, m/s, km/h, m/s², N, J, kJ, W, Pa, V, A, Ω, l, %, … (auch zusammengesetzt wie kg/m³).',
  vorlageBeispiel: 'führung: halb\nfach: Physik\ntext: Ein Zug fährt mit 25 m/s. Wie lange braucht er für 400 m?\ngesucht: t in s\nformel: Geschwindigkeit :: v = s/t',
  pruefung: 'Bedingungen durch „;“ getrennt, alle müssen erfüllt sein (Teilpunkte nach Anteil). „ergebnis: v = 54 km/h“ – irgendeine Zeile lautet „v = Wert“ und der Wert stimmt (andere Einheit derselben Größe zählt, z. B. 15 m/s); ohne Einheit: „ergebnis: x = 2“. „toleranz: 2 %“ – erlaubte Abweichung des Ergebnisses (ohne Angabe 0,5 %). „zeilen: 3“ – mindestens so viele Zeilen. „gegeben: 2“ – mindestens so viele gegebene Größen notiert. „gesucht“ – die gesuchte Größe ist notiert. „fehlerfrei“ – keine Zeile ist als falsch markiert. „term: 2/3“ – der letzte Schritt eines Terms lautet genau so (gleich viel wert und in dieser Form, also 2/3 und nicht 4/6). „gekürzt“ – der letzte Schritt eines Terms ist ein vollständig gekürzter Bruch. Die Schüler sehen die Bedingungen als Ziele über dem Blatt (ohne den Ergebniswert).',
  pruefungBeispiel: 'ergebnis: t = 16 s; gegeben: 2',
  pruefungsmodus: true, // als App-Aufgabe in Prüfungen (ohne Rückmeldung, Führung frei); das Werkzeug an Rechenaufgaben bleibt dort aus
  loesungsansicht: true,
  loesung: 'Optional: der Musterweg, eine Zeile je Schritt. „gegeben: s = 400 m; v = 25 m/s“ und „gesucht: t in s“ (sonst aus der Vorlage), danach die Gleichungen in ihrer Reihenfolge, z. B. „v = s/t“, „t = s/v“, „t = 400 m / (25 m/s)“, „t = 16 s“. Bei Term-Aufgaben (Vorlage „term:“) je Zeile ein Term bzw. „12/18 = 6/9 = 2/3“. Leer = die App zeigt Start und Ergebnis aus der Prüfung („ergebnis: …“, „term: …“).',
  loesungBeispiel: 'gegeben: s = 400 m; v = 25 m/s\ngesucht: t in s\nv = s/t\nt = s/v\nt = 400 m / (25 m/s)\nt = 16 s',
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
  .badge.sol { background: #15803d; color: #fff; }
  .seg { display: inline-flex; border-radius: 999px; background: rgba(255,255,255,.16); padding: 3px; }
  .seg button { min-height: 38px; padding: 0 12px; border: 0; border-radius: 999px; background: transparent; color: #fff; font-weight: 700; font-size: 13.5px; cursor: pointer; }
  .seg button[aria-pressed="true"] { background: #fff; color: #312e81; }
  .seg.spd button { padding: 0 9px; display: inline-flex; align-items: center; } .seg.spd svg { width: 22px; height: 22px; }
  .hb.ico { padding: 4px; width: 44px; justify-content: center; } .hb.ico svg { width: 22px; height: 22px; }
  .hb.wb[aria-pressed="true"] { background: #fff; color: #312e81; border-color: #fff; }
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
  const spdNow = () => { const v = (S.prefs || {}).speed; return ({ lang: 'schritt', normal: 'schnell' })[v] || (['schritt', 'schnell', 'aus'].includes(v) ? v : 'schnell'); }; // 🐢 Schritt · 🐇 schnell · aus
  const IC = { waage: '<path d="M12 3v18M7 21h10M5 7h14"/><path d="M5 7l-3 7a3.2 3.2 0 0 0 6 0z"/><path d="M19 7l-3 7a3.2 3.2 0 0 0 6 0z"/>', eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2.5 12 2.5 12s3.5 7 9.5 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>', pdf: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>', turtle: '<path d="M3.5 15.5c0-4.4 3.8-8 8.5-8s8.5 3.6 8.5 8z"/><path d="M20.5 13.5h1a1.7 1.7 0 0 0 0-3.4h-.6"/><path d="M6.5 15.5v2.5M17.5 15.5v2.5"/><path d="M8.5 9.2l2 6.3M15.5 9.2l-2 6.3"/><path d="M3.5 15.5l-1.5 1.5"/>', runner: '<circle cx="15" cy="4.5" r="1.9"/><path d="M14 8.5l-3.2 4.3 3 2.4-1.3 5.8"/><path d="M14 8.5l2.8 3.2 3.2-.9"/><path d="M14 8.5L9.6 9.6 7.4 12.6"/><path d="M10.8 12.8L7.6 16.4 4 16.4"/>', hare: '<path d="M4 18.5c0-3.6 3-6.5 7-6.5h2.6c2.8 0 5 1.6 5.6 4l1.8.5-.4 2z"/><path d="M14.6 12l-1.4-7.6c1.8.2 3 2.2 3 4.4"/><path d="M17.2 12.6l1.6-6.8c1.5.6 1.8 2.6.9 4.8"/><circle cx="18.2" cy="14.6" r=".6" fill="currentColor"/><path d="M4 18.5l-1.6-.6"/>', calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M12 12h4M8 16h2M12 16h4"/>', reset: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/>', check: '<path d="m5 12 5 5 9-10"/>', circle: '<circle cx="12" cy="12" r="7"/>' };
  const ic = n => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>';
  const GUIDE = { gefuehrt: 'geführt', halb: 'halb', frei: 'frei' };
  let S = fresh(), T = null, readonly = false, exam = false, loaded = false, api = null, saveT = 0, SOL = false; // SOL: Lösungsansicht der Lehrkraft
  function fresh() { return { v: 1, aufg: {}, frei: null, fg: 'halb', gel: {} }; }
  const valid = s => s && typeof s === 'object' && s.v === 1 && s.aufg && typeof s.aufg === 'object';

  /** Vorlage lesen: Zeilen „Schlüssel: Wert“ */
  function parseVorlage(v) {
    const c = { guide: 'halb', geg: [], ges: [], formeln: [], start: '', nur: false, fach: '', jg: 0, text: '', groessen: [], angaben: '', umrechnen: '', term: '', ziel: '', reihe: '' };
    for (const line of String(v || '').replace(/\r/g, '').split('\n')) {
      const m = line.match(/^\s*([A-Za-zÄÖÜäöüß]+)\s*:\s*(.*)$/); if (!m) continue; const k = norm(m[1]), val = m[2].trim(); if (!val) continue;
      if (k === 'fuehrung') { const g = norm(val); c.guide = /^gef/.test(g) || g === 'voll' ? 'gefuehrt' : g === 'frei' ? 'frei' : 'halb'; }
      else if (k === 'start') c.start = c.start || val;
      else if (k === 'term') c.term = c.term || val;
      else if (k === 'reihenfolge' || k === 'reihe') { const w = norm(val); c.reihe = /^form/.test(w) ? 'formeln-zuerst' : /^ges/.test(w) ? 'gesucht-zuerst' : ''; }
      else if (k === 'ziel') { const w = norm(val), n = (w.match(/\d+/) || [])[0]; c.ziel = /^k/.test(w) ? 'kürzen' : /^erw/.test(w) ? 'erweitern' + (n ? ' auf ' + n : '') : /^verein/.test(w) ? 'vereinfachen' : ''; }
      else if (k === 'gegeben') c.geg.push(...val.split(/\s*;\s*/).filter(Boolean));
      else if (k === 'gesucht') c.ges.push(...val.split(/\s*;\s*/).filter(Boolean));
      else if (k === 'formel' || k === 'formeln') c.formeln.push(...val.split(/\s*;\s*/).filter(Boolean));
      else if (k === 'sammlung') c.nur = /^(aus|nein|ohne|keine)$/.test(norm(val));
      else if (k === 'fach') c.fach = val;
      else if (k === 'jg' || k === 'jahrgangsstufe' || k === 'klasse') c.jg = parseInt(val, 10) || 0;
      else if (k === 'text') c.text = val;
      else if (k === 'groessen') c.groessen.push(...val.split(/[,;]+/).map(x => x.trim()).filter(Boolean));
      else if (k === 'angaben') { const w = norm(val); c.angaben = /^vorgeg/.test(w) ? 'vorgegeben' : /^symbol/.test(w) ? 'symbole' : /^zusammen|^selbst/.test(w) ? 'zusammenstellen' : /^frei/.test(w) ? 'frei' : ''; }
      else if (k === 'umrechnen') { const w = norm(val); c.umrechnen = /^direkt/.test(w) ? 'direkt' : /^vorschrift|^selbst/.test(w) ? 'vorschrift' : ''; }
    }
    return c;
  }
  const cfgNow = () => (T ? parseVorlage(T.vorlage) : { guide: S.fg || 'halb', geg: [], ges: [], formeln: [], start: '', nur: false, fach: '', jg: 0, text: '' });
  const sheet = () => (T ? S.aufg[T.id] || null : S.frei);

  /* ---------- Prüfung ---------- */
  function parsePruefung(p) { return String(p || '').split(/[;\n]+/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^([A-Za-zÄÖÜäöüß]+)\s*(?::\s*(.*))?$/); return m ? { k: norm(m[1]), v: (m[2] || '').trim() } : null; }).filter(Boolean); }
  function resultsOf(st) { const out = []; for (const L of (st && st.lines) || []) { try { const r = K.fromSrc(L.src); if (!r.eq) continue; const x = K.resultOf(r.eq); if (x) out.push({ ...x, st: L.st || '' }); } catch (e) { } } return out; }
  /** letzter (nicht falscher) Schritt jedes Terms als Baum */
  function lastTerms(st) { const out = []; for (const T of (st && st.terms) || []) { const S2 = (T.steps || []).filter(x => x.st !== 'falsch'), y = S2[S2.length - 1]; if (y && (T.steps || []).length > 1) try { out.push(K.termOf(y.src)); } catch (e) { } } return out; }
  const termSteps = st => ((st && st.terms) || []).reduce((n, T) => n + (T.steps || []).length, 0);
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
      else if (c.k === 'term') { // letzter Schritt eines Terms lautet so (gleich viel wert und in dieser Form)
        let want = null; try { want = K.parseExpr(c.v); } catch (e) { continue; }
        const L = lastTerms(st), ok = L.some(x => K.sameExpr(x, want) && K.toText(x) === K.toText(want));
        list.push({ ok, label: 'Term umgeformt', note: 'Term ' + (ok ? 'richtig' : L.length ? 'noch nicht am Ziel' : 'fehlt') }); }
      else if (c.k === 'gekuerzt') { const ok = lastTerms(st).some(x => { const v = K.fracView(x); return v ? K.isReduced(v) : false; }) && termSteps(st) > 1;
        list.push({ ok, label: 'vollständig gekürzt', note: ok ? 'gekürzt' : 'nicht vollständig gekürzt' }); }
      else if (c.k === 'zeilen') list.push({ ok: lines.length >= n, label: Math.min(lines.length, n) + '/' + n + ' Zeilen', note: 'Zeilen ' + lines.length + '/' + n });
      else if (c.k === 'gegeben') { const h = ((st && st.geg) || []).length; list.push({ ok: h >= n, label: Math.min(h, n) + '/' + n + ' gegebene Größen', note: 'Gegeben ' + h + '/' + n }); }
      else if (c.k === 'gesucht') { const h = ((st && st.ges) || []).length; list.push({ ok: h >= 1, label: 'Gesucht notiert', note: 'Gesucht ' + (h ? 'notiert' : 'fehlt') }); }
      else if (c.k === 'fehlerfrei') { const bad = lines.filter(l => l.st === 'falsch').length + ((st && st.terms) || []).reduce((n, T) => n + (T.steps || []).filter(x => x.st === 'falsch').length, 0); list.push({ ok: (lines.length > 0 || termSteps(st) > 1) && !bad, label: 'keine falsche Zeile', note: bad ? bad + ' falsche Zeile(n)' : 'fehlerfrei' }); }
    }
    if (!list.length) { const ok = lines.length > 0 || termSteps(st) > 1; return { ok, score: ok ? 1 : 0, note: lines.length + ' Zeilen', list }; }
    const k = list.filter(x => x.ok).length;
    return { ok: k === list.length, score: Math.round(k / list.length * 100) / 100, note: list.map(x => (x.ok ? '✓ ' : '✗ ') + x.note).join(' · '), list };
  }
  function summary() {
    const st = sheet(), n = ((st && st.lines) || []).length, res = resultsOf(st), last = res[res.length - 1], tc = ((st && st.terms) || []).length;
    const text = (T ? '' : 'Freies Blatt: ') + (tc && !n ? tc + (tc === 1 ? ' Term' : ' Terme') + ', zuletzt ' + K.termChainText(st.terms[tc - 1].steps || []).split(' = ').pop() : n + (n === 1 ? ' Zeile' : ' Zeilen')) + (last ? ', zuletzt ' + last.name.replace('_', '') + ' = ' + String(+last.value.toPrecision(5)).replace('.', ',') + (last.unit ? ' ' + last.unit : '') : '');
    return { pct: exam ? 0 : T ? Math.round(bewerte(st, cfgNow(), T.pruefung).score * 100) : n || tc ? 100 : 0, text };
  }

  /* ---------- Lösungsansicht (Lehrkraft, probe v4): Musterweg als schreibgeschütztes Blatt ---------- */
  function loesungBlatt(t) {
    const cfg = parseVorlage(t.vorlage), st = { v: 1, geg: [], ges: [], gp: [], lines: [], act: null, terms: [] };
    const qG = x => { const q = K.parseQuantity(x); return q && q.val ? { s: q.sym, v: K.numText(q.val).replace('−', '-'), u: q.unit ? K.unitText(q.unit) : '' } : null; };
    const qS = x => { const q = K.parseQuantity(x); return q ? { s: q.sym, u: q.unit ? K.unitText(q.unit) : '' } : null; };
    const steps = []; let bad = 0;
    for (const l of String(t.loesung || '').replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean)) {
      const m = l.match(/^(gegeben|gesucht)\s*:\s*(.*)$/i);
      if (!m) { steps.push(l); continue; }
      for (const x of m[2].split(/\s*;\s*/).filter(Boolean)) { const geg = /^gegeben/i.test(m[1]), g = geg ? qG(x) : qS(x); if (g) (geg ? st.geg : st.ges).push(g); else bad++; }
    }
    if (!st.geg.length) cfg.geg.forEach(x => { const g = qG(x); if (g) st.geg.push(g); });
    if (!st.ges.length) cfg.ges.forEach(x => { const g = qS(x); if (g) st.ges.push(g); });
    if (!steps.length) { // ohne Musterweg: Start aus der Vorlage und Ergebnis aus der Prüfung
      if (cfg.term) steps.push(cfg.term); else if (cfg.start) steps.push(cfg.start);
      for (const c of parsePruefung(t.pruefung)) if ((c.k === 'ergebnis' && /=/.test(c.v)) || c.k === 'term') steps.push(c.v);
    }
    if (cfg.term) { const T2 = []; for (const x of steps) for (const part of x.split('=').map(y => y.trim()).filter(Boolean)) { try { T2.push({ src: K.toSrc(K.parseExpr(part)), ...(T2.length ? {} : { note: 'Aufgabe' }) }); } catch (e) { bad++; } }
      if (T2.length) st.terms.push({ id: 'm1', k: 'start', ziel: cfg.ziel || '', steps: T2 }); }
    else steps.forEach((x, i) => { try { const eq = K.parseEq(x); st.lines.push({ id: 'm' + i, src: K.eqSrc(eq), k: st.lines.length ? 'op' : 'start' }); } catch (e) { bad++; } });
    if (st.lines.length) st.act = st.lines[st.lines.length - 1].id;
    return { st, bad, n: st.lines.length + st.terms.reduce((n, x) => n + x.steps.length, 0) };
  }

  /* ---------- Anzeige ---------- */
  function drawHead() {
    const g = cfgNow().guide;
    $('#hd').innerHTML = ic('calc') + '<h1>' + esc(T && T.title ? T.title : api && api.waage && api.waage() ? 'Rechenwaage' : 'Rechenweg') + '</h1>'
      + (SOL ? '<span class="badge sol">✓ Musterlösung – nur ansehen</span>' : T || exam ? '<span class="badge" title="Führung: von der Aufgabe festgelegt">' + (exam ? 'frei' : GUIDE[g]) + '</span>' : readonly ? '' : '<span class="seg" role="group" aria-label="Führung">' + ['gefuehrt', 'halb', 'frei'].map(k => '<button data-g="' + k + '" aria-pressed="' + (g === k) + '">' + GUIDE[k] + '</button>').join('') + '</span>')
      + '<span class="sp"></span>' + (readonly ? '' : '<button class="hb ico wb" data-waage aria-pressed="' + !!(api && api.waage && api.waage()) + '" title="Rechenwaage an/aus – Gleichung in den Schalen einer Waage" aria-label="Rechenwaage">' + ic('waage') + '</button><span class="seg spd" role="group" aria-label="Vorschau beim Umformen">' + [['schritt', 'turtle', 'Vorschau Schritt für Schritt (mit „▶ Schritt“)'], ['schnell', 'hare', 'Vorschau schnell durchspielen'], ['aus', 'eyeoff', 'Vorschau aus']].map(([k, i, t]) => '<button data-spd="' + k + '" title="' + t + '" aria-label="' + t + '" aria-pressed="' + (spdNow() === k) + '">' + ic(i) + '</button>').join('') + '</span>'
        + (exam ? '' : '<button class="hb ico" data-pdf title="Rechenwege fürs Heft (PDF)" aria-label="Rechenwege fürs Heft als PDF">' + ic('pdf') + '</button>')
        + '<button class="hb ico" data-reset title="Neu beginnen" aria-label="Neu beginnen">' + ic('reset') + '</button>');
  }
  /** Rechenwege fürs Heft: alle Blätter mit Inhalt (Aufgaben in der Reihenfolge des ersten Öffnens, dann das freie Blatt) */
  function heftList() {
    const has = x => !!(x && ((x.lines || []).length || (x.geg || []).length)), L = [];
    for (const id of Object.keys(S.aufg || {})) if (has(S.aufg[id])) { const t = (S.titel || {})[id] || {}; L.push({ title: t.t || 'Aufgabe', html: t.x ? '<p>' + esc(t.x) + '</p>' : '', state: S.aufg[id], solved: !!(S.gel || {})[id] }); }
    if (has(S.frei)) L.push({ title: 'Freies Blatt', html: '', state: S.frei, solved: false });
    return L;
  }
  async function heftPdfOffer() {
    const items = heftList(); if (!items.length) return;
    try { const hand = (() => { try { const b = atob(HAND_B64), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; } catch (e) { return null; } })(); const u8 = await RW.heftPdf({ title: 'Rechenweg', sub: '', items, hand }); post({ action: 'file', cmd: 'offer', blob: new Blob([u8], { type: 'application/pdf' }), name: 'Rechenwege.pdf', title: 'Rechenwege fürs Heft', text: 'Füge das PDF in dein digitales Heft ein.' }); }
    catch (e) { console.error(e); }
  }
  function drawZiele() {
    const z = $('#ziele'); if (!T || exam || !T.pruefung) { z.hidden = true; return; }
    const L = bewerte(sheet(), cfgNow(), T.pruefung).list; z.hidden = !L.length;
    z.innerHTML = '<b>Ziel</b>' + L.map(c => '<span class="cond' + (c.ok ? ' ok' : '') + '">' + ic(c.ok ? 'check' : 'circle') + esc(c.label) + '</span>').join('');
  }
  function mount() {
    if (api) { const a = api; api = null; try { a.close(); } catch (e) { } }
    const cfg = cfgNow(), key = T ? T.id : null;
    api = RW.openRechenweg({ mount: $('#mount'), view: 'voll', jg: cfg.jg || 0, guide: exam ? 'frei' : cfg.guide, text: cfg.text, cfg, state: sheet(), readonly, feedback: !exam, prefs: S.prefs || {},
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
    const wb = e.target.closest('[data-waage]'); if (wb && !readonly && api) { const v = !api.waage(); S.prefs = { ...(S.prefs || {}), waage: v }; api.setPrefs({ waage: v }); save(); drawHead(); return; } // ⚖ Waage ↔ Ziehen
    const sp = e.target.closest('[data-spd]'); if (sp && !readonly) { S.prefs = { ...(S.prefs || {}), speed: sp.dataset.spd }; if (api && api.setPrefs) api.setPrefs({ speed: sp.dataset.spd }); save(); drawHead(); return; }
    const g = e.target.closest('[data-g]'); if (g && !T && !readonly) { S.fg = g.dataset.g; mount(); save(); return; }
    if (e.target.closest('[data-pdf]')) { heftPdfOffer(); return; }
    if (e.target.closest('[data-reset]') && !readonly) {
      if (!(await ask('Neu beginnen?', T ? 'Dein Rechenweg zu dieser Aufgabe wird gelöscht.' : 'Das freie Blatt wird geleert.', 'Löschen'))) return;
      if (T) { delete S.aufg[T.id]; delete S.gel[T.id]; } else S.frei = null; mount(); save(true);
    }
  });

  /* ---------- Protokoll ---------- */
  addEventListener('message', e => {
    const m = e.data; if (!m || m.type !== 'probe-app') return;
    if (m.action === 'load') { loaded = true; readonly = !!m.readonly; exam = !!m.exam; S = valid(m.state) ? m.state : fresh(); S.gel = S.gel || {}; mount(); }
    if (m.action === 'task' && m.task) { T = m.task; if (!readonly && T.id) { S.titel = S.titel || {}; S.titel[T.id] = { t: String(T.title || '').slice(0, 120), x: String(parseVorlage(T.vorlage).text || '').slice(0, 400) }; } mount(); if (!readonly && api && !S.aufg[T.id]) { S.aufg[T.id] = api.state(); save(true); } }
    if (m.action === 'check') { const tk = m.task || {}, r = S.aufg[tk.id] ? bewerte(S.aufg[tk.id], parseVorlage(tk.vorlage), tk.pruefung) : { ok: false, score: 0, note: 'nicht bearbeitet' }; post({ action: 'checked', req: m.req, ok: r.ok, score: r.score, note: String(r.note).slice(0, 300) }); }
    if (m.action === 'flush') post({ action: 'state', state: S, summary: summary(), req: m.req });
    if (m.action === 'loesung' && m.task) { // Lösungsansicht (nur bei der Lehrkraft): nichts speichern
      const t = m.task; let r = null; try { r = loesungBlatt(t); } catch (er) { }
      if (!r || !r.n) { post({ action: 'loesung-ok', task: t.id, ok: false, note: 'kein Musterweg (Lösungsblock bzw. „ergebnis:“ in der Prüfung)' }); return; }
      SOL = true; readonly = true; clearTimeout(saveT); T = Object.assign({}, t, { pruefung: '' }); S = fresh(); S.aufg[t.id] = r.st; mount();
      post({ action: 'loesung-ok', task: t.id, ok: !r.bad, note: r.bad ? r.bad + ' Zeile(n) nicht lesbar' : r.n + ' Schritte' });
    }
  });
  mount();
  post({ action: 'ready', v: 4 });
  const iv = setInterval(() => { if (loaded) clearInterval(iv); else post({ action: 'ready', v: 4 }); }, 1000);
})();
`;

const coreJs = core.replace(/^export /gm, '');
const HAND_B64 = fs.readFileSync(new URL('../vendor/pathfinder/fonts/Caveat-Heft.ttf', import.meta.url)).toString('base64'); // Handschrift fürs Heft-PDF (Caveat, OFL)
const script = `const HAND_B64 = '${HAND_B64}';
const RWK = (() => {\n'use strict';\n${coreJs}\nreturn { ${names.join(', ')} };\n})();\nconst RW = (() => {\n'use strict';\n${uiJs}\nreturn { openRechenweg, summaryOf, heftPdf };\n})();\n${SHELL_JS}`.replace(/<\/script/gi, '<\\/script');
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
