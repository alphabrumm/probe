#!/usr/bin/env python3
"""Deploy nur der geänderten Dateien (für lftp über FTPS).

Vergleicht die Fingerabdrücke (SHA-256) des Pakets mit dem Stand des letzten erfolgreichen Uploads
(.deploy-stand.json auf dem Webspace) und schreibt eine lftp-Befehlsdatei, die nur neue und geänderte
Dateien hochlädt. Gelöscht wird nie etwas – Dateien, die im Paket fehlen, aber zuletzt hochgeladen
wurden, werden nur gemeldet.

  python3 tools/ftpsync.py <paket-ordner> <alter-stand.json|-> <neuer-stand.json> <befehle.lftp>

Ausgabe auf stdout (für die Zusammenfassung des Laufs); Rückgabe 0. Zeile „MODE=voll“, wenn kein alter
Stand vorliegt (dann lädt der Workflow alles mit mirror hoch), sonst „MODE=teil“.
"""
import hashlib, json, os, sys

NIE = ('data/', 'config.local.php', '.deploy-stand.json')  # nie hochladen, nie melden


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


def q(s):
    """für lftp in doppelten Anführungszeichen"""
    if any(c in s for c in '"\\\n$`'):
        raise SystemExit(f'Dateiname mit Sonderzeichen: {s!r}')
    return f'"{s}"'


def main(root, alt, neu, befehle):
    jetzt = fingerabdruecke(root)
    vorher = None
    if alt != '-' and os.path.isfile(alt):
        try:
            vorher = json.load(open(alt, encoding='utf-8')).get('dateien')
        except (ValueError, AttributeError):
            vorher = None
    json.dump({'v': 1, 'dateien': jetzt}, open(neu, 'w', encoding='utf-8'), indent=0, sort_keys=True)
    if not isinstance(vorher, dict):
        print('MODE=voll')
        print(f'Kein früherer Stand auf dem Webspace – alle {len(jetzt)} Dateien werden übertragen.')
        open(befehle, 'w').close()
        return
    hoch = sorted(k for k, v in jetzt.items() if vorher.get(k) != v)
    weg = sorted(k for k in vorher if k not in jetzt)
    zeilen, ordner = [], set()
    for rel in hoch:
        d = rel.rsplit('/', 1)[0] if '/' in rel else ''
        if d and d not in ordner:
            ordner.add(d)
            zeilen.append(f'mkdir -p -f {q(d)}')
        zeilen.append(f'put {q(os.path.join(os.path.abspath(root), rel))} -o {q(rel)}')
    with open(befehle, 'w', encoding='utf-8') as f:
        f.write('\n'.join(zeilen) + ('\n' if zeilen else ''))
    print('MODE=teil')
    print(f'{len(hoch)} von {len(jetzt)} Dateien neu oder geändert.')
    for rel in hoch[:60]:
        print(f'- hoch: `{rel}`')
    if len(hoch) > 60:
        print(f'- … und {len(hoch) - 60} weitere')
    if weg:
        print(f'\n⚠ {len(weg)} Datei(en) liegen noch auf dem Webspace, gehören aber nicht mehr zum Paket – bitte bei Bedarf von Hand löschen:')
        for rel in weg:
            print(f'- `{rel}`')


if __name__ == '__main__':
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
