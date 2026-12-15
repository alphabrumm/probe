"""Hintergrundbilder für die fertigen pathfinder-Styles (viewBox 1600 × 1000, Motive an Rändern und unten).
Nur Elemente, die cleanSvg in app/playstyle.js erlaubt (keine Filter, kein style-Attribut)."""
import math, random, json, sys

W, H = 1600, 1000
def svg(inner, defs=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice"><defs>{defs}</defs>{inner}</svg>'
def f(x): return f'{x:.0f}' if abs(x - round(x)) < .05 else f'{x:.1f}'
def lg(id, stops, x1=0, y1=0, x2=0, y2=1):
    return f'<linearGradient id="{id}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">' + ''.join(f'<stop offset="{o}" stop-color="{c}"' + (f' stop-opacity="{a}"' if a is not None else '') + '/>' for o, c, *r in stops for a in [r[0] if r else None]) + '</linearGradient>'
def rg(id, stops, cx=.5, cy=.5, r=.5, fx=None, fy=None):
    fa = f' fx="{fx}" fy="{fy}"' if fx is not None else ''
    return f'<radialGradient id="{id}" cx="{cx}" cy="{cy}" r="{r}"{fa}>' + ''.join(f'<stop offset="{o}" stop-color="{c}"' + (f' stop-opacity="{a}"' if a is not None else '') + '/>' for o, c, *rr in stops for a in [rr[0] if rr else None]) + '</radialGradient>'
def star4(x, y, r, c, o=1):
    k = r * .22
    return f'<path d="M{f(x)} {f(y-r)}Q{f(x+k)} {f(y-k)} {f(x+r)} {f(y)}Q{f(x+k)} {f(y+k)} {f(x)} {f(y+r)}Q{f(x-k)} {f(y+k)} {f(x-r)} {f(y)}Q{f(x-k)} {f(y-k)} {f(x)} {f(y-r)}z" fill="{c}" opacity="{o}"/>'

# ---------------------------------------------------------------- Bonbon-Laden
def bonbon():
    R = random.Random(3)
    P = ['#ffb3d9', '#b8f0e0', '#fff0a8', '#cdb8ff', '#ffc9a8', '#a8dcff']
    D = lg('bb', [(0, '#ffe9f4'), (.55, '#fbe3ff'), (1, '#e3f3ff')])
    D += rg('cw1', [(0, '#ffffff'), (.6, '#ffd6ec'), (1, '#f7b6d8')], fx=.35, fy=.3)
    D += rg('cw2', [(0, '#ffffff'), (.6, '#e6dcff'), (1, '#c8b6f5')], fx=.35, fy=.3)
    D += rg('cw3', [(0, '#ffffff'), (.6, '#d8f6ec'), (1, '#a9e6d2')], fx=.35, fy=.3)
    D += rg('gl', [(0, '#ffffff', .9), (1, '#ffffff', 0)])
    o = f'<rect width="{W}" height="{H}" fill="url(#bb)"/>'
    # Streifen-Markise oben
    for i in range(0, 34):
        x = i * 50
        o += f'<path d="M{x} 0h50v62q-25 26 -50 0z" fill="{"#ffb3d9" if i % 2 else "#ffffff"}"/>'
    o += '<rect y="0" width="1600" height="8" fill="#f59ac8"/>'
    # Zuckerwatte-Wolken
    def cloud(cx, cy, s, g):
        out = ''
        for dx, dy, r in [(-90, 20, 70), (-30, -25, 85), (50, -10, 80), (110, 25, 62), (10, 35, 75), (-140, 45, 50), (150, 50, 48)]:
            out += f'<circle cx="{f(cx+dx*s)}" cy="{f(cy+dy*s)}" r="{f(r*s)}" fill="url(#{g})"/>'
        return out
    def stick(x, y, h, rot):
        return f'<rect x="{f(x-7)}" y="{f(y)}" width="14" height="{h}" rx="7" fill="#f4e7d0" stroke="#e2cfa8" stroke-width="3" transform="rotate({rot} {f(x)} {f(y)})"/>'
    o += stick(150, 860, 240, -8) + cloud(150, 800, 1.15, 'cw1')
    o += stick(1460, 830, 260, 10) + cloud(1460, 770, 1.25, 'cw2')
    o += cloud(-40, 150, 1.0, 'cw3') + cloud(1650, 190, .95, 'cw1')
    # Lollis
    def lolli(x, y, r, c1, c2, rot=0):
        s = f'<g transform="rotate({rot} {x} {y})"><rect x="{x-6}" y="{y}" width="12" height="{r*2.6:.0f}" rx="6" fill="#ffffff" stroke="#e8d6e6" stroke-width="3"/>'
        s += f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c1}"/>'
        pts = []
        for i in range(0, 220):
            a = i * .13; rr = r * .95 * i / 220
            pts.append(f'{f(x+rr*math.cos(a))},{f(y+rr*math.sin(a))}')
        s += f'<polyline points="{" ".join(pts)}" fill="none" stroke="{c2}" stroke-width="{r*.16:.1f}" stroke-linecap="round"/>'
        s += f'<ellipse cx="{x-r*.35:.0f}" cy="{y-r*.4:.0f}" rx="{r*.35:.0f}" ry="{r*.2:.0f}" fill="#fff" opacity=".55" transform="rotate(-30 {x-r*.35:.0f} {y-r*.4:.0f})"/></g>'
        return s
    o += lolli(360, 760, 95, '#ffd6ec', '#ff7ab8', -12) + lolli(1250, 700, 80, '#d6fff1', '#3cc9a0', 14)
    # eingewickelte Bonbons
    def wrapped(x, y, s, c, rot):
        d = f'#{"".join(f"{max(0,int(c[i:i+2],16)-40):02x}" for i in (1,3,5))}'
        g = f'<g transform="translate({x} {y}) rotate({rot}) scale({s})">'
        g += f'<path d="M-60 0L-110 -38Q-100 0 -110 38z" fill="{c}" opacity=".85"/><path d="M60 0L110 -38Q100 0 110 38z" fill="{c}" opacity=".85"/>'
        g += f'<path d="M-60 0L-110 -38M-60 0L-102 0M-60 0L-110 38M60 0L110 -38M60 0L102 0M60 0L110 38" stroke="{d}" stroke-width="3" opacity=".5"/>'
        g += f'<ellipse rx="64" ry="44" fill="{c}"/>'
        for k in (-30, 0, 30):
            g += f'<path d="M{k-12} -42Q{k+14} 0 {k-12} 42" fill="none" stroke="#ffffff" stroke-width="9" opacity=".7"/>'
        g += f'<ellipse cx="-22" cy="-20" rx="22" ry="9" fill="#fff" opacity=".6"/></g>'
        return g
    for x, y, s, c, rot in [(560, 900, 1.0, '#ff9ccc', -15), (820, 950, .9, '#9fe6cf', 10), (1060, 905, 1.05, '#c4b0ff', -6),
                            (250, 560, .75, '#ffe27a', 25), (1340, 470, .7, '#ff9ccc', -20), (1530, 600, .8, '#a8dcff', 18),
                            (700, 90, .6, '#ffe27a', 8), (960, 120, .55, '#9fe6cf', -12), (80, 420, .65, '#cdb8ff', 30)]:
        o += wrapped(x, y, s, c, rot)
    # runde Drops
    for x, y, r, c in [(470, 610, 30, '#ffd27a'), (1140, 820, 34, '#ffb3d9'), (1400, 330, 26, '#b8f0e0'), (230, 300, 24, '#ffb3d9'), (680, 820, 26, '#a8dcff'), (1550, 920, 30, '#ffe27a')]:
        o += f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/><circle cx="{x-r*.35:.0f}" cy="{y-r*.35:.0f}" r="{r*.3:.0f}" fill="#fff" opacity=".7"/>'
    # Streusel
    for _ in range(90):
        x, y = R.uniform(0, W), R.uniform(70, H)
        if 420 < x < 1180 and 230 < y < 720: continue
        c = R.choice(['#ff6fae', '#5fd3b3', '#ffc93c', '#9b84ff', '#6ab8ff'])
        o += f'<rect x="{f(x)}" y="{f(y)}" width="16" height="6" rx="3" fill="{c}" transform="rotate({R.randint(0,180)} {f(x+8)} {f(y+3)})"/>'
    for _ in range(14):
        o += star4(R.uniform(0, W), R.uniform(80, H), R.uniform(10, 20), '#ffffff', .9)
    return svg(o, D)

# ---------------------------------------------------------------- Lava-Vulkan
def lava():
    R = random.Random(5)
    D = lg('sky', [(0, '#12060a'), (.55, '#3a0d0b'), (1, '#8a2a0c')])
    D += lg('vul', [(0, '#3a1612'), (1, '#160806')])
    D += lg('vul2', [(0, '#2a100d'), (1, '#0d0504')])
    D += lg('flow', [(0, '#fff1a1'), (.25, '#ffb020'), (.7, '#ff4a14'), (1, '#b81d0a')])
    D += rg('glow', [(0, '#ffd27a', .95), (.35, '#ff6a1f', .55), (1, '#ff3a00', 0)])
    D += lg('lake', [(0, '#ffcf4a'), (.4, '#ff6a14'), (1, '#9c1706')])
    D += rg('smoke', [(0, '#5a4a48', .75), (1, '#3a2a28', 0)])
    o = f'<rect width="{W}" height="{H}" fill="url(#sky)"/>'
    o += f'<ellipse cx="800" cy="520" rx="520" ry="300" fill="url(#glow)" opacity=".7"/>'
    # Rauch
    for i, (x, y, r) in enumerate([(800, 360, 120), (740, 260, 150), (860, 170, 170), (700, 80, 190), (950, 60, 160), (620, 190, 120), (990, 260, 120)]):
        o += f'<circle cx="{x}" cy="{y}" r="{r}" fill="url(#smoke)"/>'
    # Berge hinten
    o += '<path d="M-20 1000L-20 720L180 560L330 640L470 560L560 640L560 1000z" fill="url(#vul2)"/>'
    o += '<path d="M1040 1000L1150 620L1290 700L1430 560L1620 680L1620 1000z" fill="url(#vul2)"/>'
    # Hauptvulkan
    o += '<path d="M300 1000L690 470Q730 440 760 455L800 470L840 455Q872 440 910 470L1300 1000z" fill="url(#vul)"/>'
    o += '<ellipse cx="800" cy="462" rx="100" ry="22" fill="#ff7a1f"/><ellipse cx="800" cy="458" rx="70" ry="12" fill="#ffe08a"/>'
    # Lavaströme
    for d, w in [('M770 468C740 560 700 600 690 690S620 820 560 1000', 34), ('M820 468C840 560 900 620 890 720S980 860 1010 1000', 30),
                 ('M795 470C800 560 780 640 800 760S770 900 790 1000', 22)]:
        o += f'<path d="{d}" fill="none" stroke="#ff4a14" stroke-width="{w+10}" stroke-linecap="round" opacity=".55"/>'
        o += f'<path d="{d}" fill="none" stroke="url(#flow)" stroke-width="{w}" stroke-linecap="round"/>'
        o += f'<path d="{d}" fill="none" stroke="#fff3b0" stroke-width="{w*.25:.0f}" stroke-linecap="round" opacity=".8"/>'
    # Lavasee
    o += '<path d="M0 930Q400 900 800 940T1600 920V1000H0z" fill="url(#lake)"/>'
    o += '<path d="M60 950q60 -12 120 0M420 940q80 -14 160 0M1100 955q70 -12 140 0M1380 942q50 -10 100 0" fill="none" stroke="#fff1a1" stroke-width="5" stroke-linecap="round" opacity=".8"/>'
    # Funken
    for _ in range(70):
        a = R.uniform(-2.6, -.5); dist = R.uniform(60, 460)
        x, y = 800 + math.cos(a) * dist * 1.2, 450 + math.sin(a) * dist
        r = R.uniform(2, 6)
        o += f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="{R.choice(["#ffd27a", "#ff9a2a", "#fff1a1"])}" opacity="{R.uniform(.5,1):.2f}"/>'
    for _ in range(26):
        x, y = R.uniform(0, W), R.uniform(0, 300)
        o += f'<circle cx="{f(x)}" cy="{f(y)}" r="{R.uniform(1,2.2):.1f}" fill="#ffb27a" opacity=".6"/>'
    return svg(o, D)

# ---------------------------------------------------------------- Weltraum
def weltraum():
    R = random.Random(9)
    D = lg('sp', [(0, '#03051a'), (.6, '#0b0d38'), (1, '#1d0b3d')])
    D += rg('n1', [(0, '#ff5fd2', .55), (1, '#ff5fd2', 0)]) + rg('n2', [(0, '#38e0ff', .45), (1, '#38e0ff', 0)]) + rg('n3', [(0, '#8f6bff', .5), (1, '#8f6bff', 0)])
    D += rg('pl', [(0, '#ffd49a'), (.45, '#ff8a5c'), (1, '#7a2a6a')], fx=.32, fy=.3)
    D += rg('moon', [(0, '#f4f2ff'), (1, '#9a97c4')], fx=.35, fy=.3)
    D += lg('ring', [(0, '#ffe6b0', .2), (.5, '#ffe6b0', .95), (1, '#ffe6b0', .2)], 0, 0, 1, 0)
    D += lg('fl', [(0, '#fff3a0'), (1, '#ff5a1f', 0)])
    o = f'<rect width="{W}" height="{H}" fill="url(#sp)"/>'
    o += '<ellipse cx="260" cy="260" rx="520" ry="300" fill="url(#n1)" transform="rotate(-20 260 260)"/>'
    o += '<ellipse cx="1350" cy="820" rx="560" ry="300" fill="url(#n2)" transform="rotate(15 1350 820)"/>'
    o += '<ellipse cx="1000" cy="150" rx="480" ry="220" fill="url(#n3)"/>'
    for _ in range(260):
        x, y = R.uniform(0, W), R.uniform(0, H); r = R.choice([.8, 1, 1.2, 1.6, 2.2])
        o += f'<circle cx="{f(x)}" cy="{f(y)}" r="{r}" fill="#ffffff" opacity="{R.uniform(.35,1):.2f}"/>'
    for _ in range(12):
        o += star4(R.uniform(0, W), R.uniform(0, H), R.uniform(9, 18), '#ffffff', .9)
    # Ringplanet
    o += '<g transform="rotate(-18 1320 790)">'
    o += '<path d="M1060 790A260 62 0 0 1 1580 790" fill="none" stroke="url(#ring)" stroke-width="22"/>'
    o += '<circle cx="1320" cy="790" r="175" fill="url(#pl)"/>'
    o += '<path d="M1160 720q160 -30 320 0M1150 790q170 -26 340 0M1170 860q150 -22 300 0" fill="none" stroke="#ffd7a8" stroke-width="12" opacity=".35"/>'
    o += '<path d="M1060 790A260 62 0 0 0 1580 790" fill="none" stroke="url(#ring)" stroke-width="22"/></g>'
    # Mond
    o += '<circle cx="230" cy="190" r="80" fill="url(#moon)"/>'
    for x, y, r in [(205, 170, 14), (255, 215, 10), (240, 150, 7), (200, 225, 8)]:
        o += f'<circle cx="{x}" cy="{y}" r="{r}" fill="#8a87b8" opacity=".55"/>'
    # Sternschnuppe
    o += '<path d="M560 120L860 260" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity=".25"/><circle cx="860" cy="260" r="5" fill="#fff"/>'
    # Rakete unten links
    o += '<g transform="translate(330 760) rotate(35)">'
    o += '<path d="M0 90L-22 150L0 130L22 150z" fill="url(#fl)"/>'
    o += '<path d="M-34 40L-58 96L-30 84zM34 40L58 96L30 84z" fill="#ff4d6d"/>'
    o += '<path d="M0 -110C45 -60 42 40 30 90H-30C-42 40 -45 -60 0 -110z" fill="#f2f4ff"/>'
    o += '<path d="M0 -110C22 -86 32 -62 36 -40H-36C-32 -62 -22 -86 0 -110z" fill="#ff4d6d"/>'
    o += '<circle cx="0" cy="0" r="20" fill="#38e0ff" stroke="#9aa3d8" stroke-width="7"/><circle cx="-6" cy="-6" r="6" fill="#fff" opacity=".7"/>'
    o += '<rect x="-30" y="80" width="60" height="12" rx="4" fill="#9aa3d8"/></g>'
    # kleiner Planet
    o += '<circle cx="1460" cy="160" r="40" fill="#38e0ff" opacity=".85"/><path d="M1425 145q35 -8 70 0M1424 170q36 -8 72 0" stroke="#bff6ff" stroke-width="6" fill="none" opacity=".6"/>'
    return svg(o, D)

# ---------------------------------------------------------------- Dschungel
def dschungel():
    R = random.Random(11)
    D = lg('js', [(0, '#0b3a22'), (.5, '#145c34'), (1, '#0a2e1b')])
    D += rg('lt', [(0, '#d8ff9a', .35), (1, '#d8ff9a', 0)])
    D += lg('l1', [(0, '#7ed957'), (1, '#2f8f3a')]) + lg('l2', [(0, '#3fae4f'), (1, '#16632b')]) + lg('l3', [(0, '#a6e05a'), (1, '#4e9e2a')])
    o = f'<rect width="{W}" height="{H}" fill="url(#js)"/><ellipse cx="800" cy="420" rx="620" ry="420" fill="url(#lt)"/>'
    def leaf(x, y, L, wdt, rot, g, rib='#0f4d23'):
        s = f'<g transform="translate({f(x)} {f(y)}) rotate({f(rot)})">'
        s += f'<path d="M0 0C{f(wdt)} {f(-L*.15)} {f(wdt*1.05)} {f(-L*.75)} 0 {f(-L)}C{f(-wdt*1.05)} {f(-L*.75)} {f(-wdt)} {f(-L*.15)} 0 0z" fill="url(#{g})"/>'
        s += f'<path d="M0 0L0 {f(-L*.95)}" stroke="{rib}" stroke-width="{max(2,wdt*.06):.1f}" opacity=".6"/>'
        for k in range(1, 4):
            yy = -L * k / 4.2
            s += f'<path d="M0 {f(yy)}Q{f(wdt*.45)} {f(yy-L*.06)} {f(wdt*.75)} {f(yy-L*.13)}M0 {f(yy)}Q{f(-wdt*.45)} {f(yy-L*.06)} {f(-wdt*.75)} {f(yy-L*.13)}" stroke="{rib}" stroke-width="2.5" fill="none" opacity=".4"/>'
        return s + '</g>'
    # Hintergrundblätter
    for _ in range(12):
        x = R.choice([R.uniform(-60, 420), R.uniform(1180, 1660)]); y = R.uniform(100, 1050)
        o += f'<g opacity=".45">{leaf(x, y, R.uniform(180, 280), R.uniform(60, 90), R.uniform(-60, 60), "l2", "#082a14")}</g>'
    # Lianen von oben
    for x, L in [(180, 520), (420, 330), (640, 210), (1000, 260), (1220, 420), (1430, 560)]:
        d = f'M{x} -10C{x+40} {L*.3:.0f} {x-40} {L*.6:.0f} {x+10} {L}'
        o += f'<path d="{d}" fill="none" stroke="#5a3d1e" stroke-width="7" stroke-linecap="round"/>'
        for k in range(1, 6):
            t = k / 6; yy = L * t; xx = x + 10 * t + (25 if k % 2 else -25) * math.sin(t * 3)
            o += leaf(xx, yy, 46, 16, 120 if k % 2 else -120, 'l3', '#2f6b1c')
    # große Blätter unten
    for x, y, L, wd, rot, g in [(60, 1060, 430, 140, 25, 'l1'), (300, 1080, 380, 120, -10, 'l2'), (520, 1090, 300, 100, 22, 'l1'),
                                (1090, 1090, 300, 100, -25, 'l1'), (1300, 1080, 400, 125, 12, 'l2'), (1560, 1060, 440, 140, -28, 'l1'),
                                (800, 1110, 240, 90, 0, 'l3'), (-40, 380, 300, 100, 80, 'l1'), (1640, 330, 320, 105, -80, 'l1')]:
        o += leaf(x, y, L, wd, rot, g)
    # Blüten
    def flower(x, y, r, c, cc='#ffd23f'):
        s = ''
        for k in range(5):
            a = k * 72; s += f'<ellipse cx="{f(x)}" cy="{f(y-r*.6)}" rx="{f(r*.42)}" ry="{f(r*.62)}" fill="{c}" transform="rotate({a} {f(x)} {f(y)})"/>'
        return s + f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r*.22)}" fill="{cc}"/>'
    for x, y, r, c in [(240, 820, 46, '#ff4f6d'), (1380, 780, 52, '#ff7ab6'), (470, 900, 36, '#ff9f1c'), (1170, 900, 40, '#ff4f6d'), (120, 470, 34, '#ff7ab6'), (1500, 430, 38, '#ff9f1c')]:
        o += flower(x, y, r, c)
    # Papagei auf der Liane rechts
    o += '<g transform="translate(1235 430)">'
    o += '<path d="M-6 40L-30 150L-4 130L6 160L14 128L26 150L10 40z" fill="#2b6cff"/>'
    o += '<ellipse cx="0" cy="0" rx="40" ry="62" fill="#e8302a"/>'
    o += '<path d="M10 -10C45 0 48 60 18 82C2 60 -4 20 10 -10z" fill="#2b6cff"/><path d="M14 30C34 36 36 64 20 78" fill="none" stroke="#ffd23f" stroke-width="8"/>'
    o += '<circle cx="-4" cy="-56" r="30" fill="#e8302a"/><circle cx="-12" cy="-60" r="11" fill="#fff"/><circle cx="-14" cy="-60" r="5" fill="#111"/>'
    o += '<path d="M-28 -52C-50 -50 -52 -26 -38 -20C-36 -34 -30 -40 -22 -42z" fill="#ffd23f"/>'
    o += '<path d="M-14 60h28" stroke="#5a3d1e" stroke-width="6" stroke-linecap="round"/></g>'
    # Lichtpunkte
    for _ in range(30):
        o += f'<circle cx="{f(R.uniform(0,W))}" cy="{f(R.uniform(0,H))}" r="{R.uniform(2,5):.1f}" fill="#eaffb0" opacity="{R.uniform(.2,.55):.2f}"/>'
    return svg(o, D)

# ---------------------------------------------------------------- Retro-Konsole
def retro():
    R = random.Random(13); P = 20
    D = lg('rs', [(0, '#0a0018'), (.6, '#2a0a4a'), (1, '#5a1a6a')])
    o = f'<rect width="{W}" height="{H}" fill="url(#rs)"/>'
    def px(x, y, w, h, c, op=1): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{c}"' + (f' opacity="{op}"' if op != 1 else '') + '/>'
    # Sterne als Pixel
    for _ in range(90):
        x, y = R.randrange(0, W, P // 2), R.randrange(0, 520, P // 2)
        o += px(x, y, 6 if R.random() < .7 else 10, 6 if R.random() < .7 else 10, R.choice(['#ffffff', '#3df2ff', '#ff3df2']), round(R.uniform(.4, 1), 2))
    # Pixel-Sonne (Streifen)
    cx, cy, r = 800, 560, 260
    for yy in range(cy - r, cy, P):
        w = int(math.sqrt(max(0, r * r - (cy - yy) ** 2)) // P * P)
        gap = (yy - (cy - r)) / r
        if gap > .55 and (yy // P) % 3 == 0: continue
        c = '#ffe14d' if gap < .35 else '#ff9a3d' if gap < .7 else '#ff3d8a'
        o += px(cx - w, yy, 2 * w, P, c)
    # Berge, gestuft
    def mount(x0, peak, h, c):
        s = ''
        for k in range(0, h, P):
            w = (h - k) * 1.3 // P * P
            s += px(x0 - w, H - 220 - k, 2 * w, P, c)
        return s
    o += mount(260, 0, 320, '#3a1260') + mount(1380, 0, 360, '#3a1260') + mount(560, 0, 220, '#5a1f8a') + mount(1080, 0, 240, '#5a1f8a')
    # Gitterboden
    o += px(0, H - 220, W, 220, '#12002a')
    for k in range(0, 12):
        y = H - 220 + int(220 * (k / 11) ** 1.8)
        o += px(0, y, W, 4, '#ff3df2', .7)
    for k in range(-16, 17):
        x2 = 800 + k * 130
        o += f'<line x1="{800 + k * 18}" y1="{H-220}" x2="{x2}" y2="{H}" stroke="#ff3df2" stroke-width="4" opacity=".7"/>'
    # Pixel-Wolken
    def cloud(x, y, s=1):
        rows = ['00111100', '01111110', '11111111', '01111110']
        return ''.join(px(x + i * P * s, y + j * P * s, P * s, P * s, '#3df2ff', .35) for j, r in enumerate(rows) for i, b in enumerate(r) if b == '1')
    o += cloud(120, 120) + cloud(1250, 80, 1.2) + cloud(520, 260, .8) + cloud(1380, 330, .7)
    # Münzen
    def coin(x, y):
        rows = ['0011100', '0122210', '1223221', '1223221', '1223221', '0122210', '0011100']
        cols = {'1': '#b87d00', '2': '#ffd23f', '3': '#fff3a0'}
        return ''.join(px(x + i * 8, y + j * 8, 8, 8, cols[b]) for j, r in enumerate(rows) for i, b in enumerate(r) if b != '0')
    for x, y in [(240, 520), (300, 520), (360, 520), (1180, 470), (1240, 470), (1300, 470), (90, 300), (1500, 560)]:
        o += coin(x, y)
    # Pixel-Kristalle
    def gem(x, y, c1, c2):
        rows = ['0011100', '0122210', '1222221', '0122210', '0012100', '0001000']
        cols = {'1': c1, '2': c2}
        return ''.join(px(x + i * 10, y + j * 10, 10, 10, cols[b]) for j, r in enumerate(rows) for i, b in enumerate(r) if b != '0')
    o += gem(150, 640, '#1fb8ff', '#9ff0ff') + gem(1380, 610, '#ff3df2', '#ffb0f8') + gem(1500, 420, '#39ff6a', '#b8ffcb')
    # Pixel-Palme
    o += ''.join(px(1490 + (k // 3) * 4, 760 - k * P, P, P, '#8a4a1a') for k in range(0, 14))
    for dx, dy in [(-80, 0), (-60, -20), (-40, -20), (-20, -20), (20, -20), (40, -20), (60, -20), (80, 0), (-100, 20), (100, 20), (0, -40), (-20, -40), (20, -40)]:
        o += px(1500 + dx, 480 + dy, P, P, '#39ff6a')
    return svg(o, D)

# ---------------------------------------------------------------- Zitronenbrause
def zitrone():
    R = random.Random(17)
    D = lg('zs', [(0, '#fffbd0'), (.6, '#fff3a0'), (1, '#e9f9d2')])
    D += rg('zl', [(0, '#fff9c4'), (.75, '#ffe34d'), (1, '#f7c600')])
    D += lg('gl', [(0, '#e9fbff', .55), (1, '#c9f0ff', .35)], 0, 0, 1, 0)
    D += lg('dr', [(0, '#f6ff9c', .9), (1, '#d9f26a', .9)])
    o = f'<rect width="{W}" height="{H}" fill="url(#zs)"/>'
    def slice_(x, y, r, rot=0):
        s = f'<g transform="translate({x} {y}) rotate({rot})"><circle r="{r}" fill="#f2b800"/><circle r="{r*.9:.0f}" fill="#fff6c2"/><circle r="{r*.82:.0f}" fill="url(#zl)"/>'
        for k in range(10):
            a = k * 36
            s += f'<path d="M0 0L{f(r*.8*math.cos(math.radians(a-16)))} {f(r*.8*math.sin(math.radians(a-16)))}A{r*.8:.0f} {r*.8:.0f} 0 0 1 {f(r*.8*math.cos(math.radians(a+16)))} {f(r*.8*math.sin(math.radians(a+16)))}z" fill="#ffe96a" stroke="#fff6c2" stroke-width="{r*.05:.1f}" stroke-linejoin="round"/>'
        s += f'<circle r="{r*.1:.0f}" fill="#fff6c2"/>'
        for k in range(6):
            a = math.radians(k * 60 + 20); s += f'<ellipse cx="{f(r*.45*math.cos(a))}" cy="{f(r*.45*math.sin(a))}" rx="{r*.05:.0f}" ry="{r*.09:.0f}" fill="#fff6c2" transform="rotate({k*60+110} {f(r*.45*math.cos(a))} {f(r*.45*math.sin(a))})"/>'
        return s + '</g>'
    def leaf(x, y, L, rot):
        return f'<g transform="translate({x} {y}) rotate({rot})"><path d="M0 0C{L*.35:.0f} {-L*.25:.0f} {L*.75:.0f} {-L*.2:.0f} {L} 0C{L*.75:.0f} {L*.2:.0f} {L*.35:.0f} {L*.25:.0f} 0 0z" fill="#5cbf3a"/><path d="M0 0L{L*.95:.0f} 0" stroke="#3a8f22" stroke-width="4"/></g>'
    o += leaf(60, 160, 170, -30) + slice_(150, 140, 150, 10) + leaf(1480, 860, 170, 200) + slice_(1440, 860, 170, -15)
    o += slice_(1500, 150, 100, 30) + slice_(120, 860, 110, -20) + slice_(330, 960, 80, 5) + slice_(1210, 60, 70, 12)
    # Glas mit Brause und Strohhalm
    o += '<g transform="translate(330 470)">'
    o += '<rect x="40" y="-210" width="22" height="260" rx="10" fill="#00a396" transform="rotate(14 51 -80)"/><path d="M44 -200l18 -2M43 -170l18 -2M42 -140l18 -2" stroke="#ffffff" stroke-width="8" transform="rotate(14 51 -80)"/>'
    o += '<path d="M-90 -120L-70 230Q-68 250 -48 250H48Q68 250 70 230L90 -120z" fill="url(#gl)" stroke="#bfe8f4" stroke-width="6"/>'
    o += '<path d="M-84 -60L-68 222Q-66 238 -50 238H50Q66 238 68 222L84 -60z" fill="url(#dr)"/>'
    o += '<ellipse cx="0" cy="-60" rx="84" ry="10" fill="#fbffc8"/>'
    for _ in range(26):
        o += f'<circle cx="{f(R.uniform(-60,60))}" cy="{f(R.uniform(-40,220))}" r="{R.uniform(3,9):.1f}" fill="none" stroke="#ffffff" stroke-width="2.5" opacity=".85"/>'
    o += slice_(70, -120, 55, 20) + '</g>'
    # aufsteigende Blasen
    for _ in range(80):
        x, y = R.uniform(0, W), R.uniform(0, H)
        if 470 < x < 1130 and 220 < y < 760: continue
        r = R.uniform(6, 30)
        o += f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="#ffffff" fill-opacity=".25" stroke="#ffffff" stroke-width="{max(2,r*.12):.1f}" opacity=".85"/><circle cx="{f(x-r*.35)}" cy="{f(y-r*.35)}" r="{f(r*.22)}" fill="#fff"/>'
    return svg(o, D)

# ---------------------------------------------------------------- Unterwasser
def unterwasser():
    R = random.Random(19)
    D = lg('ws', [(0, '#3fb6d9'), (.45, '#0f6f9e'), (1, '#062f52')])
    D += lg('ray', [(0, '#ffffff', .35), (1, '#ffffff', 0)])
    D += lg('sand', [(0, '#e9c98a'), (1, '#c79b55')])
    o = f'<rect width="{W}" height="{H}" fill="url(#ws)"/>'
    for x, w, sk in [(220, 140, 120), (520, 90, 60), (820, 170, -40), (1120, 110, -110), (1420, 150, -170)]:
        o += f'<polygon points="{x},0 {x+w},0 {x+w+sk+160},1000 {x+sk-60},1000" fill="url(#ray)"/>'
    o += '<path d="M0 30Q100 10 200 30T400 30T600 30T800 30T1000 30T1200 30T1400 30T1600 30" fill="none" stroke="#bff0ff" stroke-width="6" opacity=".4"/>'
    # Sand
    o += '<path d="M0 900Q300 860 600 900T1200 890T1600 880V1000H0z" fill="url(#sand)"/>'
    for _ in range(50):
        o += f'<circle cx="{f(R.uniform(0,W))}" cy="{f(R.uniform(910,995))}" r="{R.uniform(1.5,3.5):.1f}" fill="#a87d3a" opacity=".5"/>'
    # Seegras
    for x0, h, c in [(60, 420, '#2fae6a'), (110, 330, '#1f8a52'), (1500, 460, '#2fae6a'), (1555, 360, '#1f8a52'), (700, 200, '#2fae6a'), (930, 240, '#1f8a52'), (1300, 260, '#2fae6a')]:
        pts = f'M{x0} 940'
        for k in range(1, 7):
            pts += f' Q{x0 + (40 if k % 2 else -40)} {940 - h * (k - .5) / 6:.0f} {x0} {940 - h * k / 6:.0f}'
        o += f'<path d="{pts}" fill="none" stroke="{c}" stroke-width="22" stroke-linecap="round"/>'
    # Korallen (verzweigt)
    def coral(x, y, s, c, depth=4, a=-90, L=90):
        out = ''
        def br(x, y, a, L, d):
            nonlocal out
            x2, y2 = x + L * math.cos(math.radians(a)), y + L * math.sin(math.radians(a))
            out += f'<path d="M{f(x)} {f(y)}L{f(x2)} {f(y2)}" stroke="{c}" stroke-width="{max(6, d*7)*s:.1f}" stroke-linecap="round"/>'
            if d > 0:
                br(x2, y2, a - R.uniform(18, 34), L * .72, d - 1); br(x2, y2, a + R.uniform(18, 34), L * .72, d - 1)
            else:
                out += f'<circle cx="{f(x2)}" cy="{f(y2)}" r="{7*s:.1f}" fill="{c}"/>'
        br(x, y, a, L * s, depth); return out
    o += coral(330, 930, 1.1, '#ff7a59') + coral(1180, 920, 1.0, '#ff5fa2') + coral(500, 940, .7, '#ffb703') + coral(1420, 930, .75, '#ff7a59')
    # Hirnkoralle / Muschel
    o += '<ellipse cx="820" cy="920" rx="90" ry="50" fill="#c86bfa"/><path d="M750 915q20 -30 40 0t40 0t40 0" fill="none" stroke="#e6b3ff" stroke-width="6"/>'
    o += '<path d="M240 960a50 50 0 0 1 100 0z" fill="#ffd0b0"/><path d="M290 960L262 920M290 960L290 912M290 960L318 920" stroke="#e8a77f" stroke-width="5"/>'
    # Fische
    def fish(x, y, s, c, c2, flip=1):
        g = f'<g transform="translate({x} {y}) scale({s*flip} {s})">'
        g += f'<path d="M-70 0L-110 -34L-102 0L-110 34z" fill="{c2}"/><ellipse rx="80" ry="44" fill="{c}"/>'
        g += f'<path d="M-15 -42Q5 0 -15 42M15 -40Q35 0 15 40" stroke="{c2}" stroke-width="12" fill="none"/>'
        g += f'<path d="M-10 -44L20 -70L30 -40z" fill="{c2}"/><circle cx="48" cy="-10" r="11" fill="#fff"/><circle cx="51" cy="-10" r="6" fill="#111"/></g>'
        return g
    o += fish(240, 300, .9, '#ffb703', '#fb8500') + fish(1360, 220, 1.0, '#ff7ab6', '#d63b8a', -1) + fish(1220, 600, .6, '#8ecae6', '#219ebc', -1)
    o += fish(330, 640, .55, '#ffd166', '#f4a261') + fish(1480, 660, .5, '#ffd166', '#f4a261', -1)
    # Blasen
    for _ in range(60):
        x, y = R.uniform(0, W), R.uniform(0, 880)
        if 480 < x < 1120 and 200 < y < 760: continue
        r = R.uniform(4, 18)
        o += f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="#ffffff" fill-opacity=".12" stroke="#dff7ff" stroke-width="2.5" opacity=".8"/>'
    return svg(o, D)

# ---------------------------------------------------------------- Comic-Heft
def comic():
    R = random.Random(23)
    D = '<pattern id="dt" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="13" cy="13" r="5" fill="#f4b400"/></pattern>'
    D += rg('cv', [(0, '#ffe66b'), (1, '#ffc800')])
    o = f'<rect width="{W}" height="{H}" fill="url(#cv)"/><rect width="{W}" height="{H}" fill="url(#dt)" opacity=".55"/>'
    # Speedlines aus den Ecken
    for cx, cy, a0, a1 in [(0, 0, 5, 85), (1600, 1000, 185, 265), (1600, 0, 95, 175), (0, 1000, 275, 355)]:
        for k in range(14):
            a = math.radians(R.uniform(a0, a1)); L = R.uniform(260, 520); w = R.uniform(4, 14)
            x2, y2 = cx + L * math.cos(a), cy + L * math.sin(a)
            nx, ny = -math.sin(a) * w, math.cos(a) * w
            o += f'<polygon points="{f(cx+nx)},{f(cy+ny)} {f(cx-nx)},{f(cy-ny)} {f(x2)},{f(y2)}" fill="#111" opacity=".85"/>'
    # Explosion mit POW
    def boom(x, y, r, c1, c2, word, size, rot):
        pts1 = ' '.join(f'{f(x + (r if i % 2 == 0 else r*.62) * math.cos(math.radians(i*15)) * (1 + .12 * math.sin(i*2.3)))},{f(y + (r if i % 2 == 0 else r*.62) * math.sin(math.radians(i*15)) * (1 + .12 * math.cos(i*1.7)))}' for i in range(24))
        pts2 = ' '.join(f'{f(x + (r*.78 if i % 2 == 0 else r*.5) * math.cos(math.radians(i*15+7)))},{f(y + (r*.78 if i % 2 == 0 else r*.5) * math.sin(math.radians(i*15+7)))}' for i in range(24))
        s = f'<polygon points="{pts1}" fill="#111" transform="translate(10 12)"/><polygon points="{pts1}" fill="{c1}" stroke="#111" stroke-width="8" stroke-linejoin="round"/><polygon points="{pts2}" fill="{c2}"/>'
        s += f'<text x="{x}" y="{y + size*.35:.0f}" font-size="{size}" font-weight="900" text-anchor="middle" fill="#111" transform="rotate({rot} {x} {y})">{word}</text>'
        s += f'<text x="{x-5}" y="{y + size*.35 - 6:.0f}" font-size="{size}" font-weight="900" text-anchor="middle" fill="#ffffff" stroke="#111" stroke-width="5" transform="rotate({rot} {x} {y})">{word}</text>'
        return s
    o += boom(1320, 230, 210, '#e63946', '#ffd60a', 'POW!', 110, -10)
    o += boom(250, 790, 170, '#3a86ff', '#ffffff', 'ZACK!', 80, 8)
    # Sprechblase
    o += '<path d="M90 140h330a40 40 0 0 1 40 40v110a40 40 0 0 1 -40 40H230l-60 70l10 -70H90a40 40 0 0 1 -40 -40V180a40 40 0 0 1 40 -40z" fill="#111" transform="translate(9 10)"/>'
    o += '<path d="M90 140h330a40 40 0 0 1 40 40v110a40 40 0 0 1 -40 40H230l-60 70l10 -70H90a40 40 0 0 1 -40 -40V180a40 40 0 0 1 40 -40z" fill="#ffffff" stroke="#111" stroke-width="7"/>'
    o += '<text x="255" y="260" font-size="64" font-weight="900" text-anchor="middle" fill="#111">LOS!</text>'
    # Sterne und Blitze
    def bolt(x, y, s, c):
        return f'<path transform="translate({x} {y}) scale({s})" d="M0 -60L-28 6H-4L-18 64L30 -12H6L20 -60z" fill="{c}" stroke="#111" stroke-width="6" stroke-linejoin="round"/>'
    o += bolt(1480, 760, 1.4, '#ffffff') + bolt(560, 900, 1.0, '#e63946') + bolt(1080, 880, 1.1, '#3a86ff') + bolt(700, 90, .9, '#e63946')
    for x, y, r in [(1500, 520, 30), (130, 520, 26), (980, 80, 24), (420, 640, 20), (1180, 700, 22)]:
        pts = ' '.join(f'{f(x + (r if i % 2 == 0 else r*.45) * math.cos(math.radians(i*36-90)))},{f(y + (r if i % 2 == 0 else r*.45) * math.sin(math.radians(i*36-90)))}' for i in range(10))
        o += f'<polygon points="{pts}" fill="#ffffff" stroke="#111" stroke-width="5" stroke-linejoin="round"/>'
    return svg(o, D)

BILDER = {'Lava-Vulkan': lava(), 'Bonbon-Laden': bonbon(), 'Weltraum': weltraum(), 'Dschungel': dschungel(), 'Retro-Konsole': retro(),
          'Zitronenbrause': zitrone(), 'Unterwasser': unterwasser(), 'Comic-Heft': comic()}
if __name__ == '__main__':
    import pathlib
    for k, v in BILDER.items():
        print(k, len(v), 'Zeichen' + ('  ZU GROSS (cleanSvg erlaubt 60000)' if len(v) > 60000 else ''))
    if len(sys.argv) > 1:
        pathlib.Path(sys.argv[1]).write_text('// erzeugt von tools/style-bilder.py (python3 tools/style-bilder.py app/playstyle-bilder.js) – Hintergrundbilder der fertigen Styles (viewBox 1600 × 1000)\nexport const BILDER = ' + json.dumps(BILDER, ensure_ascii=False) + ';\n', encoding='utf-8')
