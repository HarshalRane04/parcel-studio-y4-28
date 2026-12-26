# /// script
# requires-python = ">=3.10"
# dependencies = ["pdfplumber>=0.11,<1"]
# ///
"""Measure finished PDFs, including any scaling added by the print pipeline.

Run after Y4_QA_OUTPUT=... node tests/print-browser.mjs <preview url>.
Checks the Soi 13 brief and all supported Lat Phrao 71 drawing sets. This does not test a physical
printer or make an assertion about the accuracy of the illustrative plot.
"""
from math import sqrt, hypot, dist
import json
from pathlib import Path
import re
import sys

import pdfplumber

# Expected metre spans from the 200 m² brief, aspect ratios and storey count.
# The missing corner of the L measures 45% of each bounding dimension.
def spans(plate, ratio):
    return sqrt(plate * ratio), sqrt(plate / ratio)


cases = {
    "low": [(10, 10)] * 2,
    "step": [(8, 10), (8, 10), (8, 5)],
    "court": [spans(100 / (1 - .45**2), .92)] * 2,
    "pavilion": [spans(200, .70)],
}
mm = 25.4 / 72


def measure(directory):
    errors = []
    for name, floors in cases.items():
        with pdfplumber.open(directory / (name + ".pdf")) as doc:
            assert len(doc.pages) == len(floors) + 1, (name, "unexpected page break")
            scale = None
            for i, (page, expected) in enumerate(zip(doc.pages[1:], floors), 1):
                text = page.extract_text()
                assert "Mapped roof overlap" in text and "Level " + str(i) in text
                ratio = int(re.search(r"Plan 1:(\d+)", text)[1])
                assert scale in (None, ratio), (name, "inconsistent scales")
                scale = ratio
                assert abs(page.width * mm - 210) < .35 and abs(page.height * mm - 297) < .35
                # The longest horizontal and vertical strokes are the dimension lines.
                # A stroke is measured separately from its text or the building fill.
                measured = tuple(max(v[axis] for v in page.lines) * mm for axis in ["width", "height"])
                ruler = next(v["width"] * mm for v in page.rects
                             if v["height"] * mm < .6 and 30 < v["width"] * mm < 60 and v["top"] * mm < 42)
                delta = [abs(paper - metres * 1000 / scale) for paper, metres in zip(measured, expected)]
                delta.append(abs(ruler - 50))
                assert max(delta) <= .1, (name, i, delta)
                print(f"{name} L{i} at 1:{ratio} measures {measured[0]:.3f} × {measured[1]:.3f} mm, bar {ruler:.3f} mm")
                errors.extend(delta)
    source = Path(__file__).resolve().parents[1] / "src"
    measured = json.loads((source / "corner-unit-layout-data.json").read_text())
    parcel = json.loads((source / "corner-library.json").read_text())["sites"][0]
    for primary in measured:
        for layout in [primary, *primary.get("alternates", [])]:
            name = "corner-" + layout["id"]
            pts = layout["worldRing"]
            actual = (dist(pts[0], pts[1]), dist(pts[1], pts[2]))
            edge = parcel["frontEdge"] if layout["gate"] == "main" else parcel["secondRoad"]["edge"]
            span = dist(parcel["plot"][edge], parcel["plot"][edge+1])
            with pdfplumber.open(directory / (name + ".pdf")) as doc:
                assert len(doc.pages) == layout["levels"]+1, (name, "page count")
                for i, page in enumerate(doc.pages):
                    text = page.extract_text()
                    assert ("Layout on hold" if layout["status"] == "held" else "Access and separation unverified") in text
                    assert abs(page.width * mm - 210) < .35 and abs(page.height * mm - 297) < .35
                    bar = next(v["width"]*mm for v in page.rects
                               if v["height"]*mm < .7 and 30 < v["width"]*mm < 60 and v["top"]*mm < 45)
                    delta = [abs(50-bar)]
                    if i == 0:
                        assert "1:400" in text
                        line_size = max(hypot(x["width"], x["height"])*mm for x in page.lines)
                        delta.append(abs(line_size - span*1000/400))
                    else:
                        assert "1:50" in text
                        if layout["levels"] > 1:
                            assert ("UP" if i < layout["levels"] else "DN") in text
                        # Check the shell path, not the dimension text, symbol or furniture.
                        # Chrome optimizes unbroken SVG rectangles into PDF 're'
                        # operators, so include rects and exclude the white page.
                        parts = [p for p in page.rects + page.curves
                                 if p["width"]*mm < 177 and p["height"]*mm < 171]
                        outline = max(parts, key=lambda c: c["width"]*c["height"])
                        delta.extend(abs(outline[key]*mm-length*1000/50)
                                     for key, length in zip(["width", "height"], actual))
                    assert max(delta) <= .1, (name, i, delta)
                    errors.extend(delta)
                print(f"{name} · 1:400 street line, {layout['levels']} floor plans at 1:50 and all print bars")
    print(f"Verified {len(errors)} dimensions, largest error {max(errors):.4f} mm on paper")


if __name__ == "__main__":
    measure(Path(sys.argv[1]))

