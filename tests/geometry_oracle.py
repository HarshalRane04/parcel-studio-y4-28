# /// script
# requires-python = ">=3.10"
# dependencies = ["shapely>=2.0,<3", "pyproj>=3.6,<4"]
# ///
"""Independently measure Y4 Studio results with PROJ and the GEOS kernel.

Run after npm install: uv run tests/geometry_oracle.py
The solver supplies the polygons under test, never the reference measurements.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import re
import subprocess
import sys
from pathlib import Path
from itertools import combinations

from pyproj import Transformer
from shapely import affinity
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union


ROOT = Path(__file__).resolve().parents[1]
LENGTH_TOLERANCE = 0.002  # millimetre-scale overlay/grid noise
AREA_TOLERANCE = 0.045
FAMILIES = {"low", "step", "court", "pavilion"}
DEFAULT_CENTRE = (100.60415071846624, 13.794352076568481)
# Two independently recorded geographic vertices of each 16-metre frontage.
WGS84_FRONTAGES = {
    "B": [(100.6040551281, 13.7944347454), (100.6040338980, 13.7942916210)],
    "A": [(100.6033948675, 13.7942997626), (100.6032485444, 13.7943213125)],
}
REGISTERED = {
    "frontEdge": 0,
    "roadWidth": 5.4,
    "roadStatus": "registered",
    "use": "residential",
    "target": 200,
    "siteId": "B",
    "paving": 0,
    "retainedGfa": 0,
    "retainedFootprint": 0,
    "units": 4,
}


def expect_close(actual, expected, tolerance, label):
    if not math.isfinite(actual) or abs(actual - expected) > tolerance:
        raise AssertionError(f"{label}: {actual:.6f} vs expected {expected:.6f} (±{tolerance})")


def open_ring(polygon):
    return list(map(list, list(polygon.exterior.coords)[:-1]))


def scenario_cases(sites):
    base = dict(REGISTERED, plot=sites["B"]["plot"])
    base_shape = Polygon(base["plot"])
    tests = {"registered": base, "ambiguous": {**base, "siteId": "A", "roadWidth": 4,
             "roadStatus": "assumed", "plot": sites["A"]["plot"]}}
    for width in (2.0, 5.4, 5.65, 5.999, 6, 8, 9.999, 10, 19.999, 20, 20.001, 30):
        for use in ("office", "residential"):
            tests[f"{use}-width-{width}"] = dict(base, roadWidth=width, roadStatus="assumed", use=use)
    for target in (20, 110, 199.5, 240, 300, 650, 1095, 2001):
        tests[f"target-{target}"] = dict(base, target=target)
    for retained_floor, retained_ground in ((35, 20), (220, 110), (800, 200)):
        tests[f"retained-{retained_ground}"] = dict(base, retainedGfa=retained_floor,
                                                    retainedFootprint=retained_ground)
    for value in (0.5, 2, 12, 350):
        tests[f"paving-{value}"] = dict(base, paving=value)
    tests["rotated"] = dict(base, siteId="custom", roadStatus="assumed",
                            plot=open_ring(affinity.rotate(base_shape, 53.2, origin="centroid")))
    oriented = base["plot"]
    tests["reversed"] = dict(base, siteId="custom", roadStatus="assumed",
                             plot=[oriented[1], oriented[0], *oriented[:1:-1]])
    tests["translated"] = dict(base, siteId="custom", roadStatus="assumed",
                               plot=open_ring(affinity.translate(base_shape, 11, 12)))
    shapes = {
        "rectangle": [[-13,-12],[13,-12],[13,12],[-13,12]],
        "concave-u": [[-24,-22],[24,-22],[24,19],[12,19],[12,-6],[-9,-6],[-9,19],[-24,19]],
        "narrow": [[-10,-1.5],[9,-1.5],[9,1.5],[-10,1.5]],
        "dumbbell": [[-20,-14],[-5,-14],[-5,-2],[5,-2],[5,-14],[20,-14],[20,14],
                     [5,14],[5,2],[-5,2],[-5,14],[-20,14]],
        "triangle": [[-15,-10],[15,-10],[4,20]],
        "rectangle-100": [[25*math.cos(2*math.pi*i/100),16*math.sin(2*math.pi*i/100)]
                          for i in range(100)],
        "bow-tie": [[-4,-4],[4,4],[-4,4],[4,-4]],
        "flat": [[-4,0],[0,0],[4,0]],
    }
    for name, points in shapes.items():
        tests[name] = dict(base, siteId="custom", roadStatus="assumed", plot=points)
    for idx in range(len(oriented)):
        tests[f"front-edge-{idx}"] = dict(base, siteId="custom", roadStatus="assumed", frontEdge=idx)
    for status in ("unknown", "private"):
        tests[f"road-{status}"] = dict(base, roadStatus=status)
    for edge in (1,2,3,4,5):
        for kind in ("unknown","under10","atleast10","large"):
            tests[f"bank-{edge}-{kind}"]=dict(base,waterEdge=edge,waterKind=kind)
    tests["second-frontage"] = dict(base,additionalFrontage=True)
    for target,units in [(79.5,4),(80,4),(200,10),(200,11),(200,80)]:
        tests[f"units-{units}-target-{target}"] = dict(base,target=target,units=units)
    outer=[[-20,-20],[20,-20],[20,20],[-20,20]]
    hole=[[-2,-3],[-2,3],[2,3],[2,-3]]
    second=[[-15,6],[-15,9],[-12,9],[-12,6]]
    for name,holes in {
        "single-cutout":[hole],
        "multiple-cutouts":[hole,second],
        "reversed-cutout":[list(reversed(hole))],
        "invalid-overlapping-cutouts":[hole, [[0,0],[3,0],[3,4],[0,4]]],
        "invalid-nested-cutouts":[hole,[[-1,-1],[1,-1],[1,1],[-1,1]]],
        "invalid-outside-cutout":[[[25,0],[29,0],[29,2],[25,2]]],
        "invalid-touching-exterior":[[[-20,0],[-18,0],[-18,8],[-20,8]]],
        "invalid-touching-cutouts":[hole,[[2,3],[4,3],[4,8],[2,8]]],
        "invalid-bowtie-cutout":[[[-2,-3],[2,3],[-2,3],[2,-3]]],
    }.items():
        tests[name] = dict(base,siteId="custom",roadStatus="assumed",plot=outer,holes=holes)
    tests["enclosed-courtyard"] = dict(base, siteId="custom", roadStatus="assumed", target=1800,
        plot=[[0,0],[40,0],[40,50],[0,50]], holes=[[[18,21],[22,21],[22,25],[18,25]]])
    # A wing may miss an exclusion completely or wrap around it. In either
    # configuration GEOS must find the documented clearance from every plate.
    tests["l-court-with-notched-title"] = dict(base, siteId="custom", roadStatus="assumed", target=520,
        plot=[[-21,-25],[21,-25],[21,20],[8,20],[8,5],[-3,5],[-3,20],[-21,20]],
        holes=[[[-12,-9],[-9,-9],[-9,-7],[-11,-7],[-11,-6],[-12,-6]]])
    tests["shallow-garden-site"] = dict(base, siteId="custom", roadStatus="assumed", target=240,
        plot=[[-20,0],[20,0],[20,7],[-20,7]])
    tests["split-elongated-pavilion"] = dict(base, siteId="custom", roadStatus="assumed", target=400,
        plot=[[-12,0],[12,0],[12,13],[1.5,13],[1.5,20],[12,20],[12,35],
              [-12,35],[-12,20],[-1.5,20],[-1.5,13],[-12,13]])
    for n, label in [(500, "maximum-vertices"), (501, "invalid-over-maximum-vertices")]:
        points = [[24*math.cos(i*math.tau/n), 20*math.sin(i*math.tau/n)] for i in range(n)]
        tests[label] = dict(base, siteId="custom", roadStatus="assumed", plot=points)
    # Every corner of the rectangle is inside this synthetic concave zone, but a
    # boundary notch cuts across the back of the plot. A vertex-only screen fails.
    notch=[[-25,-25],[25,-25],[25,25],[10,25],[10,-2],[8,-2],[8,25],[-25,25]]
    for name,plot,zone,kind in [
        ("invalid-official-zone-notch",outer,notch,"official"),
        ("offline-interior-notch",outer,notch,"interior"),
        ("official-limit-proximity",outer,[[-20.5,-21],[21,-21],[21,21],[-20.5,21]],"official"),
        ("official-well-inside",outer,[[-23,-23],[23,-23],[23,23],[-23,23]],"official"),
    ]:
        tests[name]=dict(base,siteId="custom",roadStatus="assumed",plot=plot,
                         oracleZone={"zone":zone,"zoneKind":kind})
    # Fixed seed exercises nonparallel edges, reentrant corners, and narrow necks.
    rng = random.Random(8531)
    for n in range(72):
        vertex_count = rng.randint(5, 20)
        angles = [(j+rng.uniform(-.20,.20))*math.tau/vertex_count for j in range(vertex_count)]
        shape = [[r*math.cos(a),r*math.sin(a)] for a,r in
                 ((angle,rng.uniform(9,28)) for angle in angles)]
        tests[f"irregular-{n}"] = dict(base, siteId="custom", roadStatus="assumed", plot=shape,
            use="office" if n%2 else "residential", target=140+2*n, roadWidth=3+.53*n)
    for suffix, values in {
        "zero-width":{"roadWidth":0}, "missing-width":{"roadWidth":None},
        "negative-target":{"target":-1}, "unsupported-use":{"use":"mixed"},
        "missing-edge":{"frontEdge":9}, "invalid-unit-count":{"units":1.5},
        "negative-paving":{"paving":-1}, "retained-over-lot":{"retainedFootprint":366},
        "bank-is-road":{"waterEdge":0,"waterKind":"under10"},
        "zero-length-edge":{"plot":oriented[:1]+oriented},
    }.items():
        tests["invalid-"+suffix] = dict(base, **values)
    return tests


def check_reference_positions(sites):
    project = Transformer.from_crs(4326, 32647, always_xy=True)
    ox, oy = project.transform(*DEFAULT_CENTRE)
    for site_id, vertices in WGS84_FRONTAGES.items():
        polygon = Polygon(sites[site_id]["plot"])
        for index, (lon, lat) in enumerate(vertices):
            ex, ey = project.transform(lon, lat)
            x, y = sites[site_id]["plot"][index]
            expect_close(math.hypot(x - (ex - ox), y - (ey - oy)), 0, .015, f"{site_id} vertex {index}")
        expect_close(polygon.area, 365, AREA_TOLERANCE, f"{site_id} area")
        expect_close(polygon.length, 82, .015, f"{site_id} perimeter")
        expect_close(math.dist(*sites[site_id]["plot"][:2]), 16, .015, f"{site_id} frontage")


def evaluate_engine(inputs):
    javascript = """
    import fs from 'node:fs';
    import {solve} from './src/engine.js';
    const data = JSON.parse(fs.readFileSync('src/site-data.json', 'utf8'));
    const scenarios = JSON.parse(fs.readFileSync(0, 'utf8'));
    const results = {};
    for (const [key, scenario] of Object.entries(scenarios)) {
      const {oracleZone, ...input} = scenario;
      results[key] = solve(input, {...data,...oracleZone});
    }
    process.stdout.write(JSON.stringify(results));
    """
    result = subprocess.run(["node", "--input-type=module", "-e", javascript], cwd=ROOT,
                            input=json.dumps(inputs), capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


def check_resolved_geometry(label, info, result):
    zone_expectation = None
    if "oracleZone" in info:
        parcel,zone=Polygon(info["plot"]),Polygon(info["oracleZone"]["zone"])
        if info["oracleZone"]["zoneKind"]=="official" and parcel.difference(zone).area>.002:
            assert not result["valid"] and result["issues"], f"{label}: outside zone while all vertices are inside"
        else:
            assert result["valid"], f"{label}: unexpectedly rejected"
            zone_expectation = "review" if not zone.covers(parcel) or parcel.distance(zone.boundary)<1 else "pass"
    if label in ("bow-tie", "flat") or label.startswith("invalid-"):
        assert not result["valid"], f"{label}: invalid input accepted"
        assert not any(d["floors"] for d in result.get("designs", [])), f"{label}: stale mass on invalid input"
        return 0
    parcel = Polygon(info["plot"], info.get("holes",[]))
    assert result["valid"], f"{label}: valid inputs were rejected: {result['issues']}"
    expect_close(result["area"], parcel.area, AREA_TOLERANCE, f"{label} input area")
    expect_close(result["perimeter"], parcel.length, .02, f"{label} perimeter")
    if info.get("holes"):
        expect_close(result["outerPerimeter"], parcel.exterior.length, .02, f"{label} exterior perimeter")
    assert len(result["designs"]) == len(FAMILIES)
    assert {d["id"] for d in result["designs"]} == FAMILIES, f"{label}: wrong design families"
    count = 0
    edge = info["frontEdge"]
    vertices = info["plot"]
    a, b = vertices[edge], vertices[(edge+1) % len(vertices)]
    ux, uy = (b[0]-a[0])/math.dist(a,b), (b[1]-a[1])/math.dist(a,b)
    direction = 1 if parcel.exterior.is_ccw else -1
    other_edges = [LineString([v, vertices[(i+1) % len(vertices)]])
                   for i,v in enumerate(vertices) if i != edge]
    for hole in info.get("holes",[]):
        other_edges.extend(LineString([v,hole[(i+1)%len(hole)]]) for i,v in enumerate(hole))
    for design in result["designs"]:
        prefix = f"{label}/{design['id']}"
        floors = design["floors"]
        if label in ("single-cutout","multiple-cutouts","reversed-cutout","enclosed-courtyard"):
            assert floors, f"{prefix}: feasible parcel unexpectedly empty"
        if label=="enclosed-courtyard" and design["id"] in ("low","step"):
            assert any(f.get("holes") for f in floors), f"{prefix}: floor lacks expected courtyard"
        if not floors:
            assert design["checks"], f"{prefix}: no cause of infeasibility"
            continue
        floor_polygons = [Polygon(f["ring"],f.get("holes",[])) for f in floors]
        numerical_gfa = 0
        side_clearances = []
        for i, (f, plate) in enumerate(zip(floors, floor_polygons)):
            assert plate.is_valid and plate.area > 0, f"{prefix}: invalid floor {i}"
            assert parcel.buffer(LENGTH_TOLERANCE).covers(plate), f"{prefix}: floor {i} crosses plot"
            assert f["top"] > f["bottom"] >= 0, f"{prefix}: vertical interval"
            expect_close(f["bottom"], floors[i-1]["top"] if i else 0, LENGTH_TOLERANCE, f"{prefix} vertical continuity")
            if i:
                assert floor_polygons[i-1].buffer(LENGTH_TOLERANCE).covers(plate), f"{prefix}: unsupported floor {i}"
            expect_close(f["area"], plate.area, AREA_TOLERANCE, f"{prefix} floor {i} area")
            absolute_depths = [direction*(ux*(y-a[1])-uy*(x-a[0])) for x,y in plate.exterior.coords]
            if info["roadStatus"] in ("registered","assumed"):
                min_depth = min(absolute_depths)
                road_limit = 2 * (info["roadWidth"] + min_depth)
                assert f["top"] <= road_limit + LENGTH_TOLERANCE, f"{prefix}: roof exceeds road plane"
                width = info["roadWidth"]
                if info["use"] == "office" or len(floors)>2 or design["height"]>8:
                    road_min = max(0, 6-width/2) if width<10 else width/10 if width<=20 else 2
                else:
                    road_min = max(0,3-width/2) if width<6 else 0
                assert min_depth >= road_min-LENGTH_TOLERANCE, f"{prefix}: front {min_depth:.3f} < {road_min:.3f}"
            side_required = 3 if design["height"]>9 or i>=2 else 2
            side_actual = min(plate.distance(line) for line in other_edges)
            side_clearances.append(side_actual)
            assert side_actual >= side_required-LENGTH_TOLERANCE, f"{prefix}: side {side_actual:.4f} < {side_required}"
            if info.get("waterEdge") is not None and info["waterKind"]!="unknown":
                water=info["waterEdge"]
                bank=LineString([vertices[water],vertices[(water+1)%len(vertices)]])
                setback={"under10":3,"atleast10":6,"large":12}[info["waterKind"]]
                assert plate.distance(bank)>=setback-LENGTH_TOLERANCE, f"{prefix}: public-water setback"
            numerical_gfa += plate.area
            count += 1
        cover = unary_union(floor_polygons)
        ground = parcel.area-cover.area-info["retainedFootprint"]
        expect_close(design["gfa"], numerical_gfa, .1, f"{prefix} schedule")
        expect_close(design["height"], max(f["top"] for f in floors), .01, f"{prefix} height")
        expect_close(design["open"], max(0,ground), .10, f"{prefix} open ground")
        expect_close(design["far"], (numerical_gfa+info["retainedGfa"])/parcel.area,.001, f"{prefix} FAR")
        planted = [Polygon(ring) for ring in design.get("garden",[]) if len(ring)>=3]
        if planted:
            union = unary_union(planted)
            assert parcel.buffer(LENGTH_TOLERANCE).covers(union), f"{prefix}: offsite planting"
            assert union.intersection(cover).area < AREA_TOLERANCE, f"{prefix}: planting under floor"
            # A ground allocation may include a scenario deduction for removable paving.
            assert design["permeable"] <= union.area + .10, f"{prefix}: claimed planting exceeds polygons"
        assert design["checks"] and all(c["status"] in ("pass","fail","review","na") for c in design["checks"])
        checks = {c["key"]:c for c in design["checks"]}
        if info["use"]=="residential":
            programme = checks["dwelling-program"]
            minimum=20*info["units"]
            assert programme["status"] == ("fail" if numerical_gfa+AREA_TOLERANCE<minimum else "review"), f"{prefix}: unit programme"
        else:
            assert "dwelling-program" not in checks, f"{prefix}: dwelling clause applied to office"
        expect_close(design["footprint"], cover.area, .10, f"{prefix} footprint")
        expect_close(design["totalGfa"], numerical_gfa+info["retainedGfa"], .10, f"{prefix} combined GFA")
        assert numerical_gfa <= info["target"]+.1, f"{prefix}: floor area exceeds request"
        if abs(numerical_gfa-info["target"])>.1:
            assert checks["target"]["status"] == "fail" and not design["targetMet"], f"{prefix}: hidden shortfall"
        elif abs(numerical_gfa-info["target"]) < .01:
            assert checks["target"]["status"] == "pass" and design["targetMet"], f"{prefix}: target misreported"
        if zone_expectation:
            assert checks["zone"]["status"]==zone_expectation, f"{prefix}: zone verification"
        # Compare the UI's claimed clearance to GEOS' full segment-to-polygon distance.
        # Checking just plate vertices misses a parcel corner opposite a long plate edge.
        reported_side = float(re.search(r"[0-9,.]+", checks["side"]["actual"])[0].replace(",",""))
        expect_close(reported_side, min(side_clearances), .012, f"{prefix} displayed private clearance")
        if info.get("holes"):
            hole_shapes=[Polygon(r) for r in info["holes"]]
            min_distance=min(f.distance(h) for f in floor_polygons for h in hole_shapes)
            recorded=float(re.search(r"[0-9,.]+",checks["exclusions"]["actual"])[0].replace(",",""))
            expect_close(recorded,min_distance,.012,f"{prefix} displayed exclusion clearance")
        combined = numerical_gfa+info["retainedGfa"]
        fraction = .1 if info["use"]=="office" else .3
        requirements = {"far":(parcel.area*3,combined),"osr":(design["open"],combined*.1),
                        "planting":(design["permeable"],design["open"]*.5),
                        "land-open":(design["open"],parcel.area*fraction)}
        if not info["retainedGfa"]:
            requirements["floor-open"] = (design["open"],max(f.area for f in floor_polygons)*fraction)
        for key,(actual,minimum) in requirements.items():
            if abs(actual-minimum)>AREA_TOLERANCE:
                assert checks[key]["status"] == ("pass" if actual>=minimum else "fail"), f"{prefix}: misclassified {key}"
        if info["roadStatus"] in ("unknown","private") or info.get("additionalFrontage"):
            assert all(checks[k]["status"]=="review" for k in ("road-edge","road-height")), f"{prefix}: unsupported public-road clearance"
        if label in ("registered", "ambiguous"):
            assert any(c["status"]=="review" for c in design["checks"]), f"{prefix}: survey uncertainty lost"
        if label == "registered" and design["id"] in ("low","step"):
            expected = (100,100) if design["id"]=="low" else (80,80,40)
            assert len(floors)==len(expected)
            for f,area in zip(floor_polygons, expected):
                expect_close(f.area,area,.10, f"{prefix} baseline floor")
            expect_close(design["open"],265 if design["id"]=="low" else 285,.10,f"{prefix} reference open")
            expect_close(design["permeable"],139 if design["id"]=="low" else 144,.10,f"{prefix} reference planting")
    return count


def check_family_distinctions(result):
    designs = {d["id"]: d for d in result["designs"]}
    plates = {k: [Polygon(f["ring"], f["holes"]) for f in d["floors"]] for k,d in designs.items()}
    assert all(plates.values()), "Every offered design should produce an actual Soi 13 volume"
    assert len(plates["pavilion"]) == 1, "Pavilion should be single-storey"
    ground_court=plates["court"][0]
    assert ground_court.convex_hull.area-ground_court.area > 4, "Side court is indistinguishable from a rectangle"
    # Compare occupied volumes one stratum at a time. Names and colours cannot
    # make two buildings pass this geometrical distinction.
    for a,b in combinations(sorted(designs),2):
        difference=0
        heights=sorted({h for key in (a,b) for f in designs[key]["floors"] for h in (f["bottom"], f["top"])})
        for bottom,top in zip(heights,heights[1:]):
            middle=(bottom+top)/2
            slices=[next((p for p,f in zip(plates[key],designs[key]["floors"]) if f["bottom"]<middle<f["top"]),Polygon())
                    for key in (a,b)]
            difference += (top-bottom)*slices[0].symmetric_difference(slices[1]).area
        assert difference>10, f"Soi 13: {a} and {b} differ by only {difference:.2f} m³"


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report",type=Path)
    args=parser.parse_args()
    data=json.loads((ROOT/"src/site-data.json").read_text())
    sites={s["id"]:s for s in data["sites"]}
    check_reference_positions(sites)
    cases=scenario_cases(sites)
    outputs=evaluate_engine(cases)
    floors,failures=0,{}
    for label,info in cases.items():
        try:
            floors+=check_resolved_geometry(label,info,outputs[label])
            if label=="registered":
                check_family_distinctions(outputs[label])
        except (AssertionError,ValueError,KeyError) as err:
            failures[label]=str(err) or "unexpected state"
    summary={"scenarios":len(cases),"design_families":len(FAMILIES),"fully_checked_floor_plates":floors,"failures":failures}
    if args.report: args.report.write_text(json.dumps(summary,indent=2)+"\n")
    print(json.dumps(summary,indent=2))
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
