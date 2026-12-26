# /// script
# requires-python = ">=3.10"
# dependencies = ["ezdxf>=1.4,<2", "shapely>=2,<3"]
# ///
"""Check DXF structure, units and drawn areas in a separate CAD library."""
import json
import math
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import ezdxf
from shapely.geometry import Polygon


def check_import(directory, origin):
    # Write third-party CAD files from scratch. Both a plot and its exclusion
    # survive model-space import. Paper space and building voids stay separate.
    x, y = origin["easting"], origin["northing"]
    outer = [(x-13.25,y+10), (x+12.1,y+8.12), (x+12.1,y-3.3),
             (x+8.2,y-4.12), (x+7.8,y-9), (x-12.3,y-7.6)]
    inner = [(x+1,y-1), (x-1,y-1), (x-1,y+1), (x+1,y+1)]
    fixtures = []
    for version in ["R2000", "R2007", "R2018"]:
        for layered in [True, False]:
            doc = ezdxf.new(version, units=6)
            model = doc.modelspace()
            name = directory / (version + ("-layers" if layered else "-single") + ".dxf")
            model.add_lwpolyline(outer, close=True, dxfattribs={"layer": "C-SITE" if layered else "0"})
            if layered:
                model.add_lwpolyline(inner, close=True, dxfattribs={"layer": "C-HOLE"})
                model.add_lwpolyline(outer, close=True, dxfattribs={"layer": "A-L01-PLATE"})
                doc.layout().add_lwpolyline(inner, close=True, dxfattribs={"layer": "C-SITE"})
            doc.saveas(name)
            fixtures.append((name, Polygon(outer, [inner] if layered else []), layered))
    script = """
        import {readFileSync} from 'node:fs'
        import {readBoundary} from './src/boundary-file.js'
        import base from './src/site-data.json' with {type:'json'}
        console.log(JSON.stringify(process.argv.slice(1).map(path=>
          readBoundary(readFileSync(path,'utf8'),'dxf',base.origin))))
    """
    loaded = json.loads(subprocess.check_output([
        "node", "--input-type=module", "-e", script, *[str(f[0]) for f in fixtures]
    ]))
    assert len(loaded) == len(fixtures)
    for actual, (name, expected, layered) in zip(loaded, fixtures):
        assert len(actual["holes"]) == int(layered), name
        assert abs(actual["net"] - expected.area) < 0.000001, name
        for local, world in zip(actual["plot"], outer):
            assert math.dist((local[0]+x,local[1]+y),world)<0.000001, name
    print("Read six independent ezdxf drawings from R2000 to R2018")


def check(directory):
    subprocess.run(["node", "tests/cad-samples.mjs", str(directory)], check=True)
    ref = json.loads((directory / "reference.json").read_text())
    origin = ref["origin"]
    check_import(directory, origin)
    points = 0
    largest = 0.
    room_count = 0

    def xy(p):
        nonlocal points
        points += 1
        return p[0] - origin["easting"], p[1] - origin["northing"]

    for sample in ref["manifest"]:
        doc = ezdxf.readfile(directory / (sample["name"] + ".dxf"))
        audit = doc.audit()
        assert not audit.errors and not audit.fixes, (sample["name"], audit.errors, audit.fixes)
        assert doc.units == 6 and doc.header["$MEASUREMENT"] == 1
        model = doc.modelspace()

        def loops(layer):
            paths = model.query('LWPOLYLINE[layer=="' + layer + '"]')
            assert all(p.closed for p in paths)
            return [[xy(p) for p in entity.get_points("xy")] for entity in paths]

        def matches(a, b):
            nonlocal largest
            assert len(a) == len(b)
            largest = max(largest, max(math.dist(p, q) for p, q in zip(a, b)))
            assert largest < .000002, (sample["name"], largest)

        matches(loops("C-SITE")[0], sample["plot"])
        for k, layer in [("edge", "C-FRONTAGE"), ("second", "C-SECOND")]:
            i = sample.get(k)
            if i is None:
                continue
            edge = model.query('LINE[layer=="' + layer + '"]')[0]
            matches([xy(edge.dxf.start), xy(edge.dxf.end)],
                    [sample["plot"][i], sample["plot"][(i+1) % len(sample["plot"])]])
        if sample.get("access"):
            matches(loops("C-APPROACH")[0], sample["access"])
        for i, kept in enumerate(sample.get("kept", [])):
            matches(loops("C-KEPT")[i], kept)
        for i, floor in enumerate(sample["floors"]):
            name = f"A-L{i+1:02}-"
            layer = name + "PLATE"
            matches(loops(layer)[0], floor["ring"])
            entity = model.query('LWPOLYLINE[layer=="' + layer + '"]')[0]
            assert abs(entity.dxf.elevation-floor["z"]) < .000002
            assert doc.layers.get(layer).is_frozen() == (i != sample["activeFloor"])
            actual = sorted(Polygon(r).area for r in loops(name+"ROOM"))
            required = sorted(floor["rooms"])
            assert len(actual) == len(required), (name, actual, required)
            room_count += len(actual)
            for a, b in zip(actual, required):
                assert abs(a-b) < .00008, (sample["name"], i, a, b)
        print(sample["name"], len(model), "entities")
    print(f"{len(ref['manifest'])} drawings, {points} coordinates, {room_count} room polygons, max vertex error {largest*1000:.6f} mm")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp))

