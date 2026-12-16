#!/usr/bin/env python3
"""Deploy nur der geänderten Dateien (für lftp über FTPS). Gelöscht wird nie etwas.

Der Stand des letzten erfolgreichen Uploads liegt als .deploy-stand.json auf dem Webspace:
  { "v": 1, "dateien": { pfad: sha256 }, "uebrig": [pfade, die nicht mehr zum Paket gehören, aber noch auf dem Webspace liegen] }

Planen:
  python3 tools/ftpsync.py <paket> <alter-stand.json|-> <neuer-stand.json> <befehle.lftp> <zwischenstand.json> <pruefen.lftp> [--voll]
    - befehle.lftp: lädt die neuen und geänderten Dateien hoch – oder alle, wenn kein gültiger Stand vorliegt bzw. --voll (leer, wenn nichts zu tun ist)
    - zwischenstand.json: kommt VOR dem Upload auf den Webspace. Darin sind die Dateien, die gleich ersetzt werden, als unbekannt
      markiert („?“) – bricht der Upload ab, lädt der nächste Deploy sie auf jeden Fall neu hoch (auch wenn die Änderung inzwischen
      zurückgenommen wurde). Bei „alles übertragen“ ist der ganze Stand ungültig.
    - pruefen.lftp: fragt für übrig gebliebene Dateien ab, ob sie noch auf dem Webspace liegen (Ausgabe → --uebrig)
    - stdout: 1. Zeile MODE=voll|teil, danach Text für die Zusammenfassung des Laufs
Abschließen:
  python3 tools/ftpsync.py --uebrig <neuer-stand.json> <vorhanden.txt>
    - trägt in den neuen Stand nur die übrigen Dateien ein, die es laut Abfrage noch gibt, und meldet sie (stdout)
"""
import hashlib, json, os, sys

NIE = ('data/', 'config.local.php', '.deploy-stand.json')  # nie hochladen, nie melden
STAND = '.deploy-stand.json'


def fingerabdruecke(root):
    out = {}
    for d, _, files in os.walk(root):
        for n in files:
            p = os.path.join(d, n)
            rel = os.path.relpath(p, root).replace(os.sep, '/')
            if rel.startswith(NIE[0]) or rel in NIE[1:]:
                continue
            h = hashlib.sha256()
            with open(p, 'rb') as f:
                for b in iter(lambda: f.read(1 << 16), b''):
                    h.update(b)
            out[rel] = h.hexdigest()
    return out


def sicher(s):
    """Pfad ohne Zeichen, die in lftp innerhalb von Anführungszeichen etwas bedeuten, und ohne Ausbruch aus dem Ordner"""
    return isinstance(s, str) and s and not any(c in s for c in '"\\\n\r$`') and not s.startswith('/') and '..' not in s.split('/')


def q(s):
    if not sicher(s) and not (s.startswith('/') and not any(c in s for c in '"\\\n\r$`')):
        raise SystemExit(f'Dateiname mit Sonderzeichen: {s!r}')
    return f'"{s}"'


def schreibe(pfad, obj):
    with open(pfad, 'w', encoding='utf-8') as f:
        json.dump(obj, f, indent=0, sort_keys=True)


def planen(root, alt, neu, befehle, zwischen, pruefen, voll):
    jetzt = fingerabdruecke(root)
    vorher, uebrig_alt = None, []
    if alt != '-' and os.path.isfile(alt):
        try:
            d = json.load(open(alt, encoding='utf-8'))
            if isinstance(d.get('dateien'), dict):
                vorher = d['dateien']
            uebrig_alt = [x for x in (d.get('uebrig') or []) if sicher(x)]
        except (ValueError, AttributeError):
            pass
    # nicht mehr im Paket, aber früher hochgeladen: nur melden, nie löschen
    kandidaten = sorted({k for k in set(vorher or {}) | set(uebrig_alt) if sicher(k) and k not in jetzt and not k.startswith(NIE[0]) and k not in NIE[1:]})
    schreibe(neu, {'v': 1, 'dateien': jetzt, 'uebrig': kandidaten})
    with open(pruefen, 'w', encoding='utf-8') as f:
        f.write(''.join(f'cls -1 {q(k)}\n' for k in kandidaten) + (f'cls -1 {q(STAND)}\n' if kandidaten else ''))
    alles = voll or vorher is None
    hoch = sorted(jetzt) if alles else sorted(k for k, v in jetzt.items() if vorher.get(k) != v)
    schreibe(zwischen, {'v': 1, 'dateien': None if alles else {**vorher, **{k: '?' for k in hoch}}, 'uebrig': kandidaten})
    # je Ordner: anlegen, dann die Dateien mit put hochladen (bis zu 3 gleichzeitig). Bewusst kein „mirror“: Dort bleibt ein
    # Fehler bei einer einzelnen Datei ohne Folgen für den Rückgabewert – der Stand würde dann eine Datei behaupten, die fehlt.
    nach_ordner = {}
    for rel in hoch:
        nach_ordner.setdefault(rel.rsplit('/', 1)[0] if '/' in rel else '', []).append(rel)
    zeilen = []
    for d in sorted(nach_ordner):
        if d:
            zeilen.append(f'mkdir -p -f {q(d)}')
        dateien = nach_ordner[d]
        for i in range(0, len(dateien), 20):
            zeilen.append(f'put --parallel=3 -O {q(d or ".")} ' + ' '.join(q(os.path.join(os.path.abspath(root), r)) for r in dateien[i:i + 20]))
    with open(befehle, 'w', encoding='utf-8') as f:
        f.write('\n'.join(zeilen) + ('\n' if zeilen else ''))
    if alles:
        print('MODE=voll')
        print(f'{"Alles neu hochladen" if voll else "Kein gültiger früherer Stand auf dem Webspace"} – alle {len(jetzt)} Dateien werden übertragen.')
        return
    print('MODE=teil')
    print(f'{len(hoch)} von {len(jetzt)} Dateien neu oder geändert.')
    for rel in hoch[:60]:
        print(f'- hoch: `{rel}`')
    if len(hoch) > 60:
        print(f'- … und {len(hoch) - 60} weitere')


def abschliessen(neu, vorhanden):
    d = json.load(open(neu, encoding='utf-8'))
    kand = d.get('uebrig') or []
    da = {z.strip() for z in open(vorhanden, encoding='utf-8', errors='replace')} if os.path.isfile(vorhanden) else set()
    if STAND in da:  # Abfrage hat funktioniert: nur melden, was es wirklich noch gibt
        kand = [k for k in kand if k in da]
    d['uebrig'] = kand
    schreibe(neu, d)
    if kand:
        print(f'\n⚠ {len(kand)} Datei(en) liegen noch auf dem Webspace, gehören aber nicht mehr zum Paket. Der Deploy löscht nichts – bitte bei Bedarf von Hand löschen (die Meldung kommt bei jedem Deploy, bis sie weg sind):')
        for k in kand:
            print(f'- `{k}`')


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == '--uebrig':
        abschliessen(a[1], a[2])
    elif len(a) in (6, 7) and (len(a) == 6 or a[6] == '--voll'):
        planen(*a[:6], voll=len(a) == 7)
    else:
        raise SystemExit(__doc__)
