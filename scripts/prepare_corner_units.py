# /// script
# requires-python = ">=3.10"
# dependencies = ["shapely>=2.0,<3"]
# ///
"""Pack measured corner dwelling plans. Run from any directory with uv run."""

import json, math
from pathlib import Path
from collections import defaultdict
from shapely.geometry import box, LineString, Point, Polygon
from shapely import union_all
from shapely.ops import split

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
T = 0.12
P = 0.10
Z = 3.0
SLAB = 0.15
EPS = 1e-7
SITES = json.loads((SRC / "corner-unit-sites.json").read_text())["options"]


def corners(x, y, u, v):
    return [[x, y], [u, y], [u, v], [x, v]]


def polygon_list(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        if not geom.interiors:
            return [geom]
        hole = geom.interiors[0]
        x = (hole.bounds[0] + hole.bounds[2]) / 2
        y1, y2 = geom.bounds[1::2]
        return [
            p
            for g in split(geom, LineString([(x, y1 - 1), (x, y2 + 1)])).geoms
            for p in polygon_list(g)
        ]
    if geom.geom_type in ("MultiPolygon", "GeometryCollection"):
        return [p for g in geom.geoms for p in polygon_list(g)]
    return []


def ring(poly):
    return [[float(x), float(y)] for x, y in list(poly.exterior.coords)[:-1]]


def frames(s):
    r = s["ring"]
    for j in range(4):
        for sign in (1, -1):
            a = r[j]
            b = r[(j + sign) % 4]
            c = r[(j - sign) % 4]
            w = math.dist(a, b)
            d = math.dist(a, c)
            x = [(b[i] - a[i]) / w for i in (0, 1)]
            y = [(c[i] - a[i]) / d for i in (0, 1)]
            local = lambda p: [
                sum((p[i] - a[i]) * v[i] for i in (0, 1)) for v in (x, y)
            ]
            end = [local(p) for p in s["entranceEnds"]]
            if max(abs(p[1]) for p in end) < 0.001:
                yield a, x, y, w, d, "front", sorted(p[0] for p in end)
            if max(abs(p[0]) for p in end) < 0.001:
                yield a, x, y, w, d, "left", sorted(p[1] for p in end)


def spatial(spec):
    return dict(kind=spec[0], label=spec[1], unitId=spec[2])


def entrance_slot(ends, maxend, opening=0.90):
    lo, hi = max(T, ends[0]), min(maxend, ends[1])
    if hi - lo < opening - EPS:
        return None
    a = (lo + hi - opening) / 2
    return [a, a + opening]


def form_spec(n):
    if n == 1:
        return dict(
            clearWidth=0.90,
            landing=0.90,
            risersPerStorey=16,
            riser=3 / 16,
            going=0.22,
            counts=[8, 8],
            flightsPerStorey=2,
            headroomRequired=1.90,
            slabThickness=SLAB,
        )
    return dict(
        clearWidth=1.20,
        landing=1.20,
        risersPerStorey=18,
        riser=3 / 18,
        going=0.25,
        counts=[9, 9],
        flightsPerStorey=2,
        headroomRequired=2.10,
        slabThickness=SLAB,
    )


def wet_room(w, d, anchor, uid):
    # A sliding door preserves the drawn clear floor and fixture zone at the wet room.
    bw, bd = 1.58, 1.50
    right = "R" in anchor
    rear = "B" in anchor
    x = w - T - bw if right else T
    y = d - T - bd if rear else T
    box0 = box(x, y, x + bw, y + bd)
    wx = x - P if right else x + bw
    wy = y - P if rear else y + bd
    vertical = box(wx, y - (P if rear else 0), wx + P, y + bd + (0 if rear else P))
    horizontal = box(x, wy, x + bw, wy + P)
    # Door opens along the long wall facing the middle of the plan.
    off = 0.08 if right else bw - 0.08 - 0.80
    gate = [x + off, x + off + 0.8]
    cut = box(gate[0], wy, gate[1], wy + P)
    walls = vertical.union(horizontal).difference(cut)
    segment = [[gate[0], wy + P / 2], [gate[1], wy + P / 2]]

    # Mirror wet fixtures so the sliding-door line and its landing stay clear.
    def fixture(name, X, Y, W, H):
        xx = x + (bw - X - W if not right else X)
        yy = y + (bd - Y - H if not rear else Y)
        return dict(
            kind=name, label=name, unitId=uid, ring=corners(xx, yy, xx + W, yy + H)
        )

    fixtures = [
        fixture("Shower", 0.04, 0.69, 0.76, 0.76),
        fixture("WC", 0.96, 0.84, 0.49, 0.62),
        fixture("Basin", 1.17, 0.04, 0.36, 0.38),
    ]
    return (
        box0,
        walls,
        cut,
        dict(
            a=segment[0],
            b=segment[1],
            label="Sliding wet-room door",
            connects=[uid, uid + " bathroom"],
            clearWidth=0.80,
        ),
        fixtures,
    )


class Floor:
    def __init__(self, w, d, level, uid):
        self.w = w
        self.d = d
        self.level = level
        self.uid = uid
        self.space = {}
        self.doors = []
        self.fixtures = []
        self.stairs = []
        self.lines = []
        shell = box(0, 0, w, d)
        self.shell = shell
        self.inside = box(T, T, w - T, d - T)
        self.add(("wall", "Exterior wall", None), shell.difference(self.inside))
        self.add(("unit", "Living space", uid), self.inside)

    def add(self, key, g):
        if g.is_empty:
            return
        for k in list(self.space):
            if self.space[k].intersects(g):
                self.space[k] = self.space[k].difference(g)
        self.space[key] = self.space.get(key, box(0, 0, 0, 0)).union(g)

    def door(self, a, b, label, reach, clear):
        self.doors.append(dict(a=a, b=b, label=label, connects=reach, clearWidth=clear))

    def living(self):
        return self.space[("unit", "Living space", self.uid)]

    def as_dict(self):
        spaces = []
        for key, g in self.space.items():
            for p in polygon_list(g):
                if p.area < EPS:
                    continue
                value = {
                    **spatial(key),
                    "ring": ring(p),
                    "area": p.area,
                    "elevation": (self.level - 1) * Z,
                }
                if key[1] == "Half landing":
                    value["elevation"] += Z / 2
                spaces.append(value)
        return dict(
            level=self.level,
            elevation=(self.level - 1) * Z,
            gross=self.shell.area,
            spaces=spaces,
            doors=self.doors,
            stairs=self.stairs,
            fixtures=self.fixtures,
            lines=self.lines,
        )


def annotate_core(f, st, levels, n, side, slot):
    b = st["clearWidth"]
    l = st["landing"]
    stride = (st["counts"][0] - 1) * st["going"]
    cw = 2 * b + P
    ix, iy = T, T
    fx, fy = T + cw, T + l + stride + l
    start = T + l
    stop = start + stride
    z = (f.level - 1) * Z
    common = n == 2 and f.level == 1
    if n == 2 and f.level == 1:
        # Full separator from common stairs, with a lockable door directly off the entry landing.
        wx = fx
        partition = box(wx, T, wx + P, fy + P).union(box(T, fy, fx, fy + P))
        dy = T + (l - 0.90) / 2
        opening = box(wx, dy, wx + P, dy + 0.90)
        f.add(("wall", "Apartment separation", None), partition.difference(opening))
        f.add(("common", "Private entry threshold", None), opening)
        f.door(
            [wx + P / 2, dy],
            [wx + P / 2, dy + 0.9],
            "Unit A entry",
            ["common landing", "A"],
            0.9,
        )
    f.add(("landing", "Floor landing", None), box(T, T, fx, start))
    left = box(T, start, T + b, stop)
    right = box(T + b + P, start, fx, stop)
    f.add(
        ("stair", "Upper stair opening" if f.level == levels else "Stair flight", None),
        left.union(right),
    )
    # Same vertically aligned well at every level; top landing bridges the outer side at storey level.
    f.add(("wall", "Stair divider / guards", None), box(T + b, start, T + b + P, stop))
    if f.level < levels:
        f.add(("landing", "Half landing", None), box(T, stop, fx, fy))
    else:
        f.add(("stair", "Open above half landing", None), box(T, stop, fx, fy))
    if n == 2 and f.level == 2:
        # The arrival is in the left lane. A lockable transverse threshold separates
        # it from the private right landing, living rooms and the continuing stair.
        xx = T + b
        dy = T + (l - 0.90) / 2
        cut = box(xx, dy, xx + P, dy + 0.90)
        f.add(
            ("wall", "Upper entry divider", None),
            box(xx, T, xx + P, start).difference(cut),
        )
        f.add(("common", "Upper private entry threshold", None), cut)
        f.add(("landing", "Arrival landing", None), box(T, T, T + b, start))
        f.add(("landing", "Private upper landing", None), box(T + b + P, T, fx, start))
        f.door(
            [xx + P / 2, dy],
            [xx + P / 2, dy + 0.9],
            "Unit B entry",
            ["common stair", "B"],
            0.9,
        )
        f.add(("wall", "Upper stair separation", None), box(T, fy, fx, fy + P))
    if f.level < levels:
        for ix, yy0, yy1, no, lo in [
            (T + b + P, start, stop, 1, 0),
            (T, stop, start, 2, Z / 2),
        ]:
            a = [ix + b / 2, yy0]
            c = [ix + b / 2, yy1]
            rr = corners(ix, min(yy0, yy1), ix + b, max(yy0, yy1))
            number = st["counts"][no - 1]
            f.stairs.append(
                dict(
                    flight=no,
                    lowerLevel=f.level,
                    upperLevel=f.level + 1,
                    risers=number,
                    riser=st["riser"],
                    going=st["going"],
                    clearWidth=b,
                    headroom=st["headroom"],
                    ring=rr,
                    up=[a, c],
                    bottom=z + lo,
                    top=z + lo + Z / 2,
                )
            )
            for i in range(number):
                yy = yy0 + (yy1 - yy0) * i / (number - 1)
                f.lines.append(
                    dict(kind="tread", label="Stair nosing", a=[ix, yy], b=[ix + b, yy])
                )
    if f.level != 1:
        return
    a, e = slot
    if side == "front":
        f.add(("common", "Entrance threshold", None), box(a, 0, e, T))
        f.door(
            [a, T / 2],
            [e, T / 2],
            "Street entrance",
            ["approach", "common landing" if n == 2 else "A"],
            0.9,
        )
    else:
        f.add(("common", "Entrance threshold", None), box(0, a, T, e))
        f.door(
            [T / 2, a],
            [T / 2, e],
            "Street entrance",
            ["approach", "common landing" if n == 2 else "A"],
            0.9,
        )


def straight_core(f, st, levels, n, side, slot):
    width = st["clearWidth"]
    l = st["landing"]
    start = T + l
    run = (st["counts"][0] - 1) * st["going"]
    stop = start + run
    end = stop + l
    xx = T + width
    z = (f.level - 1) * Z
    flight = box(T, start, xx, stop)
    f.add(
        ("stair", "Stair flight" if f.level < levels else "Upper stair opening", None),
        flight,
    )
    if f.level < levels:
        f.add(("landing", "Departure landing", None), box(T, T, xx, start))
    if f.level > 1:
        f.add(("landing", "Arrival landing", None), box(T, stop, xx, end))
    if f.level == 1:
        # An upper landing can project over the ground dwelling. No enclosed area
        # under the inclined flight is credited as habitable ground-floor space.
        dy = T + (l - 0.90) / 2
        wx = xx
        doorcut = box(wx, dy, wx + P, dy + 0.90)
        f.add(
            ("wall", "Apartment separation", None),
            box(wx, T, wx + P, stop).difference(doorcut),
        )
        f.add(("common", "Private entry threshold", None), doorcut)
        f.door(
            [wx + P / 2, dy],
            [wx + P / 2, dy + 0.9],
            "Unit A entry",
            ["common landing", "A"],
            0.9,
        )
        f.add(("wall", "Stair end separation", None), box(T, stop, xx + P, stop + P))
        a, e = slot
        if side == "front":
            f.add(("common", "Entrance threshold", None), box(a, 0, e, T))
            f.door(
                [a, T / 2],
                [e, T / 2],
                "Street entrance",
                ["approach", "common landing"],
                0.9,
            )
        else:
            f.add(("common", "Entrance threshold", None), box(0, a, T, e))
            f.door(
                [T / 2, a],
                [T / 2, e],
                "Street entrance",
                ["approach", "common landing"],
                0.9,
            )
    if f.level == 2:
        # Private duplex entry from the end of the common stair. The next
        # stair starts at the opposite end and is reached within Unit B.
        dy = stop + (l - 0.90) / 2
        wx = xx
        opening = box(wx, dy, wx + P, dy + 0.90)
        wall = box(wx, stop, wx + P, end).union(box(T, end, xx + P, end + P))
        f.add(("wall", "Upper entry separation", None), wall.difference(opening))
        f.add(("common", "Upper entry threshold", None), opening)
        f.door(
            [wx + P / 2, dy],
            [wx + P / 2, dy + 0.9],
            "Unit B entry",
            ["common stair", "B"],
            0.9,
        )
    if f.level < levels:
        f.stairs.append(
            dict(
                flight=1,
                lowerLevel=f.level,
                upperLevel=f.level + 1,
                risers=st["counts"][0],
                riser=st["riser"],
                going=st["going"],
                clearWidth=width,
                headroom=st["headroom"],
                ring=ring(flight),
                up=[[T + width / 2, start], [T + width / 2, stop]],
                bottom=z,
                top=z + Z,
            )
        )
        for i in range(st["counts"][0]):
            y = start + i * st["going"]
            f.lines.append(
                dict(kind="tread", label="Stair nosing", a=[T, y], b=[xx, y])
            )


def passable(f, whole, bath, wetcut, fixtures, k):
    # Check a 0.60 m diameter walking body can reach the living and bathroom
    # spaces and the stair port(s) after fixed counters and fixtures are added.
    # This is a circulation sanity test, independent of accessibility approval.
    walk = [
        g
        for key, g in f.space.items()
        if key[0] not in ("wall", "stair") and key[1] != "Half landing"
    ]
    walk = union_all(walk)
    if f.level == 1:
        walk = walk.union(f.approach.buffer(0.000001, join_style="mitre"))
    if whole is not None:
        walk = walk.difference(whole).union(bath).union(wetcut)
    fixed = [
        box(
            min(pt[0] for pt in fx["ring"]),
            min(pt[1] for pt in fx["ring"]),
            max(pt[0] for pt in fx["ring"]),
            max(pt[1] for pt in fx["ring"]),
        )
        for fx in fixtures
    ]
    if k is not None:
        fixed.append(k)
    free = (
        walk.buffer(0.000001, join_style="mitre")
        .difference(union_all(fixed))
        .buffer(-0.30)
    )
    regions = (
        polygon_list(free)
        if free.geom_type == "MultiPolygon"
        else ([free] if free.geom_type == "Polygon" and not free.is_empty else [])
    )
    if not regions:
        return False
    targets = [f.living().difference(whole) if whole is not None else f.living()]
    if bath is not None:
        targets.append(bath)
    for d in f.doors:
        if d["connects"][0] == "approach":
            a, b = d["a"], d["b"]
            p = Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            targets.append(p.buffer(0.15))
    for key, g in f.space.items():
        if key[0] == "landing" and key[1] != "Half landing":
            targets.append(g)
    return any(all(r.intersection(g).area > 0.002 for g in targets) for r in regions)


def anchored_rect(g, w, d):
    if g.is_empty:
        return []
    polys = polygon_list(g)
    vert = [p for s in polys for p in ring(s)]
    xs = {round(x, 8) for x, y in vert}
    ys = {round(y, 8) for x, y in vert}
    options = []
    # All remaining-space boundaries and the alignments of the opposite face.
    for x in sorted(xs | {v - w for v in xs}):
        for y in sorted(ys | {v - d for v in ys}):
            px, py, X, Y = g.bounds
            if x < px - EPS or y < py - EPS or x + w > X + EPS or y + d > Y + EPS:
                continue
            sq = box(x, y, x + w, y + d)
            if g.buffer(2e-7, join_style="mitre").covers(sq):
                options.append(sq)
    return options


def furnish(floors, n, geometry):
    # Place bathroom at a free outer corner; kitchens and sleeping bays are
    # allocated on remaining clear surfaces, with no fixed-furniture overlap.
    results = []
    for uid in ["A", "B"] if n == 2 else ["A"]:
        ff = [f for f in floors if f.uid == uid]
        choices = []
        for f in ff:
            for pos in ("RB", "RF", "LB", "LF"):
                g, w, t, door, fixtures = wet_room(f.w, f.d, pos, uid)
                whole = union_all([g, w, t])
                living = f.living()
                if not living.buffer(EPS).covers(whole):
                    continue
                a, b = door["a"], door["b"]
                y = a[1] + (0.37 if pos[1] == "F" else -0.37)
                approach = box(a[0], y - 0.28, b[0], y + 0.28)
                if not living.covers(approach):
                    continue
                choices.append((f, g, w, t, door, fixtures, whole))
        chosen = None
        for choice in choices:
            wetlevel, bath, wall, threshold, door, fixtures, whole = choice
            living = {
                f.level: (f.living().difference(whole) if f is wetlevel else f.living())
                for f in ff
            }
            # Prefer cooktop on the same level as the wet services and an open sleeping bay on a different floor.
            kitchens = []
            for f in sorted(ff, key=lambda v: v is not wetlevel):
                for kw, kd in [(1.60, 0.60), (0.60, 1.60)]:
                    for k in anchored_rect(living[f.level], kw, kd):
                        a, b, c, d = k.bounds
                        adjacent = (
                            [box(a, b - 0.80, c, b), box(a, d, c, d + 0.80)]
                            if kw > kd
                            else [box(a - 0.80, b, a, d), box(c, b, c + 0.80, d)]
                        )
                        if not any(
                            living[f.level].buffer(EPS).covers(aisle)
                            for aisle in adjacent
                        ):
                            continue
                        scope = (
                            (whole, bath, threshold, fixtures)
                            if f is wetlevel
                            else (None, None, None, [])
                        )
                        if not passable(f, *scope, k) or (
                            f is not wetlevel
                            and not passable(
                                wetlevel, whole, bath, threshold, fixtures, None
                            )
                        ):
                            continue
                        kitchens.append((f, k))
            if not kitchens:
                continue
            selected = None
            for kf, k in kitchens:
                for f in sorted(ff, key=lambda v: v is kf):
                    avail = (
                        living[f.level].difference(k) if f is kf else living[f.level]
                    )
                    for sw, sd in [(2.50, 3.20), (3.20, 2.50)]:
                        boxes = anchored_rect(avail, sw, sd)
                        if boxes:
                            selected = (f, boxes[0])
                            break
                    if selected:
                        break
                if selected:
                    break
            # Even held trials draw the kitchen and shower when there is physical room.
            if selected:
                kitchen = (kf, k)
            else:
                kitchen = kitchens[0]
            if chosen is None or selected:
                chosen = (choice, kitchen, selected)
            if selected:
                break
        wet = bool(choices)
        cook = bool(chosen)
        sleep = bool(chosen and chosen[2])
        wet = bool(chosen or choices)
        if chosen or choices:
            (f, g, w, threshold, door, fixtures, _) = (
                chosen[0] if chosen else choices[0]
            )
            f.add(("unit", "Shower / WC", uid), g)
            f.add(("wall", "Wet-room partition", None), w)
            f.add(("common", "Wet-room threshold", None), threshold)
            f.doors.append(door)
            f.fixtures.extend(fixtures)
        if chosen:
            _, (f, k), sleeping = chosen
            f.fixtures.append(
                dict(kind="kitchen", label="Kitchen counter", unitId=uid, ring=ring(k))
            )
            if sleeping:
                f, bed = sleeping
                f.fixtures.append(
                    dict(
                        kind="sleeping-bay",
                        label="Sleeping bay 2.50 × 3.20 m",
                        unitId=uid,
                        ring=ring(bed),
                    )
                )
        results.append(dict(id=uid, wet=wet, kitchen=cook, sleep=sleep))
    return results


def analyze(s, fr, levels, n, straight=False):
    origin, xaxis, yaxis, w, d, side, ends = fr
    st = form_spec(n)
    b = st["clearWidth"]
    l = st["landing"]
    cw = 2 * b + P
    if straight:
        st.update(risersPerStorey=17, riser=3 / 17, counts=[17], flightsPerStorey=1)
        cw = b
    st["headroom"] = Z - (max(SLAB, st["riser"]) if levels >= 3 else SLAB)
    run = (st["counts"][0] - 1) * st["going"]
    coredepth = 2 * l + run
    core = levels > 1
    if core and (
        d < 2 * T + coredepth + (P if n == 2 else 0) - EPS or w < 2 * T + cw + 0.91
    ):
        return None
    maxend = (
        (T + (cw if side == "front" else l))
        if core
        else (w if side == "front" else d) - T
    )
    slot = entrance_slot(ends, maxend)
    if not slot:
        return None
    floors = []
    for level in range(1, levels + 1):
        uid = "A" if n == 1 or level == 1 else "B"
        f = Floor(w, d, level, uid)
        floors.append(f)
        f.approach = Polygon(
            [
                [
                    sum((p[i] - origin[i]) * axis[i] for i in (0, 1))
                    for axis in (xaxis, yaxis)
                ]
                for p in s["accessRing"]
            ]
        )
        if core:
            (straight_core if straight else annotate_core)(f, st, levels, n, side, slot)
        else:
            a, e = slot
            if side == "front":
                f.add(("common", "Entrance threshold", None), box(a, 0, e, T))
                f.door([a, T / 2], [e, T / 2], "Unit A entry", ["approach", "A"], 0.9)
            else:
                f.add(("common", "Entrance threshold", None), box(0, a, T, e))
                f.door([T / 2, a], [T / 2, e], "Unit A entry", ["approach", "A"], 0.9)
    # Fast area bound for ranking before fitting room equipment.
    areas = defaultdict(float)
    for f in floors:
        areas[f.uid] += f.living().area
    return dict(
        site=s,
        frame=fr,
        levels=levels,
        n=n,
        floors=floors,
        st=st,
        areas=list(areas.values()),
    )


def finish(test):
    s = test["site"]
    fr = test["frame"]
    levels = test["levels"]
    n = test["n"]
    floors = test["floors"]
    st = test["st"]
    origin, xaxis, yaxis, w, d, side, ends = fr
    b = st["clearWidth"]
    l = st["landing"]
    result = furnish(floors, n, fr)
    values = [f.as_dict() for f in floors]
    uu = []
    for result0 in result:
        uid = result0["id"]
        lv = [
            sum(
                sp["area"]
                for sp in f["spaces"]
                if sp["kind"] == "unit" and sp["unitId"] == uid
            )
            for f in values
        ]
        total = sum(lv)
        uu.append(dict(**result0, usable=total, levelAreas=lv))
    ok = all(
        u["wet"] and u["kitchen"] and u["sleep"] and (n == 1 or u["usable"] >= 20 - EPS)
        for u in uu
    )
    gate = s["gateRole"]
    status = "conditional" if ok else "held"
    lower = uu[0]["usable"]
    gateNote = (
        ("The main-road edge" if gate == "main" else "The assumed side-gate edge")
        + " and the connection across the intervening land need a survey and access rights."
    )
    if ok:
        reason = (
            "The modeled dwelling contains a clear sleeping bay, a kitchen and a shower/WC. "
            + gateNote
        )
    else:
        missing = []
        for u in uu:
            if n == 2 and u["usable"] < 20:
                missing.append(
                    "Unit "
                    + u["id"]
                    + " has "
                    + format(u["usable"], ".2f")
                    + " m² usable against "
                    + (
                        "the 20 m² dwelling minimum"
                        if n == 2
                        else "the 20 m² study benchmark"
                    )
                )
            if not u["sleep"]:
                missing.append(
                    "Unit " + u["id"] + " has no fitted 2.50 × 3.20 m sleeping bay"
                )
            if not u["wet"]:
                missing.append("Unit " + u["id"] + " has no fitted shower/WC")
            if not u["kitchen"]:
                missing.append(
                    "Unit " + u["id"] + " has no fitted kitchen counter and aisle"
                )
        reason = ". ".join(missing) + ". " + gateNote
    spec = dict(st)
    spec.update(
        floorHeight=Z,
        headroom=st["headroom"],
        wallThickness=T,
        partitionThickness=P,
        handrail="Clear width measured between the modeled handrail lines; detail rail posts and fixing separately.",
    )
    checks = [
        dict(
            label="Retained roofs and street approach",
            status="review",
            detail=f"Measured roof gap {s['roofClearance']:.2f} m. Survey wall openings and applicable building separation. The approach between gate and pavement remains unverified.",
        ),
        dict(
            label="Stairs and landings",
            status="pass" if levels > 1 else "na",
            detail=(
                f"{b:.2f} m clear. {st['flightsPerStorey']} flight(s) of {st['counts'][0]} rises per storey, {1000 * st['riser']:.1f} mm rise and {1000 * st['going']:.0f} mm going. At least {l:.2f} m landing depth, {st['headroom']:.3f} m minimum modeled headroom between successive flights. Structure, rails and escape detailing require review."
                if levels > 1
                else "Level-entry studio. No internal stair."
            ),
        ),
    ]
    if n == 2:
        # Test the opposite arrangement: ground duplex and top-storey studio.
        # Even the most space-efficient 17-rise straight collective flight must
        # keep its last twelve treads open below the storey slab for headroom.
        cap = max(r["footprint"] for r in SITES if r["gateRole"] == gate)
        inside = (math.sqrt(cap) - 2 * T) ** 2
        upper = inside - 12 * 0.25 * 1.20 - 1.20**2
        checks.append(
            dict(
                label="Alternative upper-floor studio",
                status="fail",
                detail=f"A ground duplex with a separate top-floor studio was also screened. At the largest tested {cap:.2f} m² plate, even an ideal square gives at most {inside:.2f} m² inside 120 mm walls. A 3 m rise, 150 mm slab, 2.10 m headroom and direct 1.20 m clear stair reserve at least 3.60 m² of void and a separate 1.44 m² top landing, leaving at most {upper:.2f} m² before any bathroom partitions. This bound uses the study’s net-area definition and enclosed straight or return stairs.",
            )
        )
    for u in uu:
        checks.extend(
            [
                dict(
                    label="Unit " + u["id"] + " usable area",
                    status="pass" if n == 1 or u["usable"] >= 20 else "fail",
                    detail=f"{u['usable']:.2f} m² inside finished walls, including bath and kitchen, excluding braces, walls, stairs, landings and thresholds. "
                    + (
                        "20 m² internal floor area screen for collective housing."
                        if n == 2
                        else "The collective-housing 20 m² rule does not apply to the single dwelling."
                    ),
                ),
                dict(
                    label="Unit " + u["id"] + " rooms",
                    status="pass"
                    if u["wet"] and u["kitchen"] and u["sleep"]
                    else "fail",
                    detail="Shower/WC "
                    + ("drawn" if u["wet"] else "missing")
                    + " · kitchen and aisle "
                    + ("drawn" if u["kitchen"] else "missing")
                    + " · 8 m² sleeping bay "
                    + ("drawn" if u["sleep"] else "missing")
                    + ". Natural light, mechanical ventilation and façade openings require a building survey.",
                ),
            ]
        )
    return dict(
        id=f"{gate}-{n}",
        gate=gate,
        unitsRequested=n,
        sourceId=s["id"],
        levels=levels,
        height=levels * Z,
        form=(
            "Studio"
            if levels == 1
            else "Duplex dwelling"
            if n == 1 and levels == 2
            else "Three-storey dwelling"
            if n == 1
            else "Ground flat and upper duplex"
            if levels == 3
            else "Two stacked flats"
        ),
        status=status,
        reason=reason,
        worldRing=[
            origin,
            [origin[i] + w * xaxis[i] for i in (0, 1)],
            [origin[i] + w * xaxis[i] + d * yaxis[i] for i in (0, 1)],
            [origin[i] + d * yaxis[i] for i in (0, 1)],
        ],
        gatePoint=s["gate"],
        approachRing=s["accessRing"],
        path=s["path"],
        origin=origin,
        xAxis=xaxis,
        yAxis=yaxis,
        width=w,
        depth=d,
        floors=values,
        units=uu,
        gross=w * d * levels,
        usable=sum(u["usable"] for u in uu),
        stairSpec=(
            spec
            if levels > 1
            else {
                **spec,
                "flightsPerStorey": 0,
                "risersPerStorey": 0,
                "counts": [],
                "headroom": None,
            }
        ),
        checks=checks,
        roofClearance=s["roofClearance"],
        pavementGapM=s["pavementGapM"],
    )


def run():
    allcases = []
    for gate in ["main", "side"]:
        for n in [1, 2]:
            accepted = []
            counts = {}
            sitecases = [s for s in SITES if s["gateRole"] == gate]
            for levels in (1, 2, 3) if n == 1 else (2, 3):
                possibles = []
                for s in sitecases:
                    if levels not in s["storeysAllowed"]:
                        continue
                    for fr in frames(s):
                        for straight in [False, True] if n == 2 else [False]:
                            v = analyze(s, fr, levels, n, straight)
                            if v:
                                possibles.append(v)
                possibles.sort(
                    key=lambda v: (min(v["areas"]), v["site"]["roofClearance"]),
                    reverse=True,
                )
                counts[levels] = len(possibles)
                # Check distinct plans largest first. Shapes with equal dimensions and entry
                # orientation differ only by mapped roof clearance, retained in tie ranking.
                seen = set()
                ranked = []
                for v in possibles:
                    fr = v["frame"]
                    key = (
                        v["st"]["flightsPerStorey"],
                        round(fr[3], 3),
                        round(fr[4], 3),
                        fr[5],
                        tuple(round(i, 1) for i in fr[6]),
                    )
                    if key in seen:
                        continue
                    seen.add(key)
                    plan = finish(v)
                    ranked.append(plan)
                    if plan["status"] == "conditional" and len(ranked) >= 4:
                        break
                    if len(ranked) >= 22:
                        break
                if ranked:

                    def merit(p):
                        return (
                            p["status"] == "conditional",
                            sum(
                                u["sleep"] + u["kitchen"] + u["wet"] for u in p["units"]
                            ),
                            min(u["usable"] for u in p["units"]),
                            p["roofClearance"],
                        )

                    accepted.append(max(ranked, key=merit))
            if not accepted:
                raise ValueError(
                    f"No dimensioned stair or landing from {gate} for {n} units"
                )
            # Draw the smallest successful multilevel home, or the most informative 2-unit underfit.
            winners = [
                p for p in accepted if p["status"] == "conditional" and p["levels"] > 1
            ]
            if n == 1 and winners:
                chosen = min(winners, key=lambda p: p["levels"])
            elif n == 2:
                chosen = max(
                    accepted,
                    key=lambda p: (
                        p["status"] == "conditional",
                        sum(u["wet"] + u["kitchen"] + u["sleep"] for u in p["units"]),
                        p["levels"],
                        min(u["usable"] for u in p["units"]),
                    ),
                )
            else:
                chosen = max(
                    accepted,
                    key=lambda p: (
                        p["status"] == "conditional",
                        sum(u["wet"] + u["kitchen"] + u["sleep"] for u in p["units"]),
                    ),
                )
            chosen["alternates"] = [
                {**p, "id": f"{gate}-{n}-level-{p['levels']}"}
                for p in accepted
                if p is not chosen
            ]
            chosen["tested"] = [
                dict(
                    sourceId=p["sourceId"],
                    levels=p["levels"],
                    gross=p["gross"],
                    usableByUnit=[u["usable"] for u in p["units"]],
                    form=p["form"],
                    result=p["status"],
                    reason=p["reason"],
                )
                for p in accepted
            ]
            chosen["searchSummary"] = dict(
                footprints=len(sitecases), layoutsByLevel=counts
            )
            allcases.append(chosen)
            print(
                gate,
                n,
                chosen["sourceId"],
                chosen["levels"],
                chosen["status"],
                [
                    (round(u["usable"], 2), u["wet"], u["kitchen"], u["sleep"])
                    for u in chosen["units"]
                ],
                flush=True,
            )
    return allcases


if __name__ == "__main__":
    arr = run()
    (SRC / "corner-unit-layout-data.json").write_text(
        json.dumps(arr, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
