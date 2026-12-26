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


def check(directory):
    subprocess.run(["node", "tests/cad-samples.mjs", str(directory)], check=True)
    ref = json.loads((directory / "reference.json").read_text())
    origin = ref["origin"]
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

