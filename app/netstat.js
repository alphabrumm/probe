// probe – Ausfälle für die Betriebsstatistik (Admin → Statistik) melden.
// Anfragen, die den Server nie erreichen (508 „Resource Limit“ des Hosters, Abbruch, Zeitüberschreitung), sieht der Server nicht.
// Das Gerät zählt sie hier – nur im Arbeitsspeicher der Seite, nichts bleibt auf dem Gerät (auch Leih-iPads) – und schickt die Anzahl
// mit der nächsten Anfrage als Kopfzeile X-Probe-NF mit. Keine Kennung, kein Zeitpunkt, keine eigene Anfrage.
let offen = 0;
/** Kopfzeilen für die nächste Anfrage */
export function nfHdr() { return offen > 0 ? { 'X-Probe-NF': String(Math.min(offen, 100)) } : {}; }
/** Antwort ist angekommen (JSON gelesen): gemeldete Ausfälle abziehen */
export function nfOk(h) { const n = +(h?.['X-Probe-NF'] || 0); if (n) offen = Math.max(0, offen - n); }
/** Anfrage ist gescheitert, ohne dass probe geantwortet hat */
export function nfFail() { offen++; }
/** Antwort ließ sich nicht lesen: Fehlerseiten von PHP (500–504) zählt der Server selbst, alles andere (z. B. 508 des Hosters) das Gerät */
export function nfBad(status) { if (!(status >= 500 && status <= 504)) offen++; }
