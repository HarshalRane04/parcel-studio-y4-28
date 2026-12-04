# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "pyarrow==26.0.1", "pyproj==3.8.0", "shapely==2.2.0"]
# ///
"""Refresh the local activity & height reference. Requires curl and uvx. No credentials."""

import argparse
import concurrent.futures
import gzip
import json
import math
import subprocess
import unicodedata
from datetime import datetime
from zoneinfo import ZoneInfo
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
import pyarrow.parquet as pq
from pyproj import Transformer
from shapely import from_wkb
from shapely.geometry import Polygon, Point, box
from shapely.affinity import translate
from shapely.ops import nearest_points

APP = Path(__file__).resolve().parents[1]
VERSION = "2026-11-18.0"
SRC = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/"
CITY = SRC + "Basemap_Service/CPUD_Basemap_2568/MapServer/5"
STYLE = SRC + "Basemap_Service/CPUD_Bsemap1000Use_2568/MapServer/5"
DICT = SRC + "GI_Platform/BMAGI_Basemap_2564/MapServer/3"
PROPERTY = SRC + "BMA_Property/BMA_Property2566/MapServer/5"
CITY_FIELDS = "OBJECTID,BL_HEIGHT,BL_USE,UPDATE_DATA"
X, Y = 673406.6381855202, 1525561.775898666
REGION = (672300, 1524180, 674820, 1526260)
BBOX = "100.590,13.780,100.620,13.809"
PROJECT = Transformer.from_crs(4326, 32647, always_xy=True).transform
THAI_USE = {
    "ที่อยู่อาศัย": "residential",
    "พาณิชยกรรม": "commercial",
    "อุตสาหกรรม": "industrial",
    "คลังสินค้า": "warehouse",
    "การใช้ประโยชน์แบบผสม": "mixed",
    "รัฐวิสาหกิจ": "public-enterprise",
    "สถาบันการศึกษา": "education",
    "สถาบันศาสนา": "religious",
    "สถาบันราชการ, การสาธารณสุข": "government-or-health",
    "ศิลปวัฒนธรรม": "cultural",
    "พื้นที่อนุรักษ์เพื่อศิลปะและวัฒนธรรมไทย": "cultural",
    "นันทนาการ": "recreation",
    "เกษตรกรรม": "agricultural",
}
# These exact domain labels refine a broad official renderer class. 2100 covers offices
# AND car showrooms. 611x education and 63xx public/health do not identify a school or clinic.
DETAIL = {
    2210: "market",
    2220: "lodging",
    2230: "shopping",
    2231: "shopping",
    2232: "shopping",
    2233: "shopping",
    2260: "education",
    2270: "office",
    2410: "recreation",
    2420: "recreation",
    3300: "warehouse",
    5150: "transit",
    5160: "transit",
}
FOOD = {"restaurant", "casual_eatery", "fast_food_restaurant", "food_truck_stand"}
COFFEE = {"cafe", "coffee_shop", "smoothie_juice_bar", "non_alcoholic_beverage_venue"}
SCHOOLS = {
    "preschool",
    "elementary_school",
    "middle_school",
    "high_school",
    "college_university",
    "specialty_school",
}
OFFICES = {"corporate_or_business_office", "government_office"}
POINT_TYPES = {
    "shopping": "shopping",
    "education": "education",
    "health_care": "healthcare",
    "lodging": "lodging",
    "lifestyle_services": "services",
    "services_and_business": "services",
    "sports_and_recreation": "recreation",
    "arts_and_entertainment": "recreation",
    "community_and_government": "civic",
}


def category(basic, hierarchy):
    if basic in FOOD:
        return "restaurant"
    if basic in COFFEE:
        return "cafe"
    if basic in SCHOOLS:
        return "school"
    if basic in OFFICES:
        return "office"
    if basic in {"market", "farmers_market"}:
        return "market"
    if basic == "manufacturer":
        return "industrial"
    if basic in {"parking", "fueling_station", "gas_station"}:
        return "mobility"
    if basic in {
        "public_transit_facility_or_service",
        "air_transport_facility_or_service",
    }:
        return "transit"
    if basic in {"park", "dog_park", "playground", "garden"}:
        return "park"
    if basic in {
        "buddhist_place_of_worship",
        "christian_place_of_worship",
        "religious_organization",
    }:
        return "religious"
    if basic in {"bar", "brewery", "lounge", "alcoholic_beverage_venue"}:
        return "bar"
    return POINT_TYPES.get(hierarchy[0]) if hierarchy else None


def local_point(point):
    return [round(point.x - X, 3), round(point.y - Y, 3)]


def save(path, value, compact=False):
    path.write_text(
        json.dumps(
            value,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if compact else 2,
            separators=(",", ":") if compact else None,
        )
        + "\n"
    )


def get(cache, file, url):
    path = cache / file
    if not path.exists():
        result = subprocess.check_output(
            ["curl", "-fsSL", "--max-time", "40", "--retry", "2", url]
        )
        data = json.loads(result)
        if data.get("error"):
            raise RuntimeError(data["error"])
        path.write_bytes(result)
    return json.loads(path.read_bytes())


def source_link(id):
    return (
        CITY
        + "/query?"
        + urlencode(
            dict(objectIds=id, outFields=CITY_FIELDS, returnGeometry="false", f="pjson")
        )
    )


def dictionary(cache):
    style = get(cache, "official-2025-use.json", STYLE + "?f=pjson")
    raw = get(cache, "official-2021-use.json", DICT + "?f=pjson")
    field = next(f for f in raw["fields"] if f["name"] == "BL_USE")
    details = {int(r["code"]): r["name"] for r in field["domain"]["codedValues"]}
    out = {}
    for row in style["drawingInfo"]["renderer"]["uniqueValueInfos"]:
        code = int(row["value"])
        label = row["label"]
        cat = THAI_USE.get(label)
        if cat:
            out[str(code)] = {
                "category": DETAIL.get(code, cat),
                "labelThai": details.get(code, label),
                "broadLabelThai": label,
            }
    return out


def fetch_overture(cache, kind, name):
    path = cache / name
    if not path.exists():
        subprocess.run(
            [
                "uvx",
                "--from",
                "overturemaps",
                "overturemaps",
                "download",
                "-r",
                VERSION,
                "--bbox",
                BBOX,
                "-t",
                kind,
                "-f",
                "geoparquet",
                "-o",
                str(path),
            ],
            check=True,
        )
    return path


def norm(s):
    return "".join(
        c
        for c in unicodedata.normalize("NFKC", s).casefold()
        if c.isalnum() or unicodedata.category(c).startswith("M")
    )


def places(cache, scene):
    municipal = []
    for item in scene["places"]:
        current = dict(item)
        if item["kind"] == "school":
            # Field NAME preserves the local name independently of our English map label.
            url = item["source"].replace("outFields=*", "outFields=NAME")
            receipt = get(
                cache,
                "school-"
                + item["source"].split("/MapServer/")[1].split("/")[0]
                + "-"
                + item["source"].split("objectIds=")[1].split("&")[0]
                + ".json",
                url,
            )
            current["nativeName"] = receipt["features"][0]["attributes"]["NAME"]
        municipal.append(current)
    columns = [
        "id",
        "geometry",
        "confidence",
        "names",
        "operating_status",
        "basic_category",
        "taxonomy",
        "sources",
    ]
    rows = pq.read_table(
        fetch_overture(cache, "place", "places.parquet"), columns=columns
    ).to_pylist()
    keep = []
    counts = Counter()
    region = box(*REGION)
    for row in rows:
        geo = from_wkb(row["geometry"])
        lon, lat = geo.x, geo.y
        x, y = PROJECT(lon, lat)
        if not region.covers(Point(x, y)):
            continue
        counts["recordsInCoverage"] += 1
        basic = row["basic_category"]
        tax = row["taxonomy"] or {}
        cat = category(basic, tax.get("hierarchy") or [])
        name = (row["names"] or {}).get("primary")
        if not (name and basic and cat):
            continue
        if (row["confidence"] or 0) < 0.8 or row["operating_status"] in {
            "permanently_closed",
            "temporarily_closed",
        }:
            continue
        sources = row["sources"] or []
        providers = [s for s in sources if not s.get("property")]
        origin = providers[0] if providers else {}
        if not origin:
            continue
        point = [round(x - X, 2), round(y - Y, 2)]
        p = {
            "id": row["id"],
            "name": name.strip(),
            "category": cat,
            "point": point,
            "sourceUrl": "https://explore.overturemaps.org/?mode=inspect&feature=places.place."
            + row["id"]
            + "#18/"
            + format(lat, ".6f")
            + "/"
            + format(lon, ".6f"),
            "sourceDate": (origin.get("update_time") or VERSION)[:10],
            "geometryType": "Point",
            "sourceCategory": basic,
            "taxonomy": tax.get("primary"),
            "provider": origin["dataset"],
            "license": origin["license"],
            "confidence": round(row["confidence"], 4),
            "operatingStatus": row["operating_status"] or "unknown",
        }
        keep.append(p)
    keep.sort(key=lambda p: (-p["confidence"], p["id"]))
    unique = []
    seen = defaultdict(list)
    for p in keep:
        key = (norm(p["name"]), p["category"])
        if any(math.dist(p["point"], x) <= 25 for x in seen[key]):
            counts["sameNameLocalDuplicatesRemoved"] += 1
            continue
        seen[key].append(p["point"])
        for s in municipal:
            compatible = (
                s["kind"] == "school" and p["category"] in {"school", "education"}
            ) or (s["kind"], p["category"]) in {
                ("market", "market"),
                ("hospital", "healthcare"),
                ("park", "park"),
                ("transit", "transit"),
            }
            if compatible and math.dist(s["point"], p["point"]) <= 50:
                p["municipalCandidate"] = {
                    "name": s["name"],
                    "sourceUrl": s["source"],
                    "distanceM": round(math.dist(s["point"], p["point"]), 1),
                    "status": "same name"
                    if norm(p["name"])
                    in {norm(s["name"]), norm(s.get("nativeName", ""))}
                    else "nearby same type, identity unverified",
                }
        unique.append(p)
    counts["published"] = len(unique)
    return sorted(unique, key=lambda x: x["id"]), dict(counts)


def building_uses(cache, scene):
    path = fetch_overture(cache, "building", "buildings.parquet")
    a = pq.read_table(path, columns=["id", "class", "subtype", "sources"]).to_pylist()
    valid = {b["id"] for b in scene["buildings"]}
    out = {}
    for b in a:
        if b["id"] not in valid:
            continue
        cat = b["subtype"]
        if cat not in {
            "residential",
            "commercial",
            "civic",
            "medical",
            "education",
            "industrial",
            "agricultural",
            "religious",
            "transportation",
        }:
            continue
        out[b["id"]] = {
            "category": cat,
            "sourceClass": b["class"],
            "subtype": cat,
            "sourceUrl": "https://explore.overturemaps.org/?feature=buildings.building."
            + b["id"],
            "sourceDate": VERSION[:10],
        }
    return out


def site_records(cache, scene):
    src = APP / "src"
    listed = [
        *scene["sites"],
        *json.loads((src / "parcel-library.json").read_text())["sites"],
        *json.loads((src / "corner-library.json").read_text())["sites"],
    ]
    for s in listed:
        ring = s.get("plot")
        if s["id"].startswith("STATE-"):
            oid = s["id"].split("-")[1]
            url = (
                PROPERTY
                + "/query?"
                + urlencode(
                    dict(
                        objectIds=oid,
                        outFields="OBJECTID",
                        outSR=32647,
                        returnGeometry="true",
                        f="json",
                    )
                )
            )
            j = get(cache, "parcel-" + oid + ".json", url)
            rings = j["features"][0]["geometry"]["rings"]
            if len(rings) != 1:
                raise ValueError("State boundary changed")
            poly = Polygon(rings[0])
        elif ring:
            poly = translate(Polygon(ring, s.get("holes") or []), X, Y)
        else:
            continue
        if not poly.is_valid:
            raise ValueError("Invalid site polygon " + s["id"])
        yield s["id"], poly


def polygons(rings):
    # ArcGIS: exteriors clockwise, holes counterclockwise, single shell accepted in either order.
    ps = [Polygon(r) for r in rings]
    if len(ps) == 1:
        return ps[0]
    shell = [i for i, p in enumerate(ps) if not p.exterior.is_ccw]
    if len(shell) != 1:
        return None
    idx = shell[0]
    return Polygon(rings[idx], [r for i, r in enumerate(rings) if i != idx])


def study(cache, site, dictionary, poi):
    id, poly = site
    radius = 150
    x0, y0, x1, y1 = poly.bounds
    bounds = [x0 - radius, y0 - radius, x1 + radius, y1 + radius]
    native = []
    seen = set()
    offset = 0
    for page in range(12):
        url = (
            CITY
            + "/query?"
            + urlencode(
                dict(
                    geometry=",".join(str(round(x, 3)) for x in bounds),
                    geometryType="esriGeometryEnvelope",
                    spatialRel="esriSpatialRelIntersects",
                    inSR="32647",
                    outSR="32647",
                    outFields=CITY_FIELDS,
                    returnGeometry="true",
                    returnZ="false",
                    orderByFields="OBJECTID ASC",
                    resultRecordCount=750,
                    resultOffset=offset,
                    f="json",
                )
            )
        )
        j = get(cache, "inventory-" + id + "-" + str(page) + ".json", url)
        assert (
            j["spatialReference"].get("latestWkid", j["spatialReference"]["wkid"])
            == 32647
        )
        for f in j["features"]:
            a = f["attributes"]
            oid = a["OBJECTID"]
            assert oid not in seen
            seen.add(oid)
            geom = polygons(f["geometry"]["rings"])
            if geom is None or not geom.is_valid or geom.is_empty:
                continue
            if geom.intersection(poly).area > 0.001:
                continue
            d = geom.distance(poly)
            if d > radius:
                continue
            h = a["BL_HEIGHT"]
            uc = a.get("BL_USE")
            u = dictionary.get(str(uc))
            y = a.get("UPDATE_DATA")
            center = geom.representative_point()
            nearSite, nearBuilding = nearest_points(poly, geom)
            native.append(
                dict(
                    id=oid,
                    point=local_point(center),
                    pointBasis="Interior representative point of the municipal outline",
                    witness=[local_point(nearSite), local_point(nearBuilding)],
                    heightM=h if isinstance(h, (int, float)) and 0 < h <= 600 else None,
                    distanceM=round(d, 2),
                    year=int(y) - 543
                    if str(y).isdigit() and 2500 <= int(y) <= 2600
                    else None,
                    useCode=uc,
                    useCategory=u["category"] if u else None,
                    sourceUrl=source_link(oid),
                )
            )
        if not j.get("exceededTransferLimit"):
            break
        if not j["features"]:
            raise ValueError("Empty continuation")
        offset += len(j["features"])
    else:
        raise ValueError("Incomplete pagination")
    native.sort(key=lambda n: (n["distanceM"], n["id"]))
    vals = [n["heightM"] for n in native if n["heightM"] is not None]
    c = Counter(n["useCategory"] for n in native if n["useCategory"])
    pct = (
        [round(float(v), 2) for v in np.percentile(vals, [25, 50, 75], method="linear")]
        if vals
        else [None] * 3
    )
    local = translate(poly, -X, -Y)
    dist = [(p, local.distance(Point(p["point"]))) for p in poi]
    return {
        "id": id,
        "heights": {
            "radiusM": radius,
            "total": len(native),
            "count": len(vals),
            "p25": pct[0],
            "median": pct[1],
            "p75": pct[2],
            "source": "Bangkok CPUD 2568 building inventory",
            "sourceUrl": CITY + "?f=pjson",
            "nearest": native[:5],
            "useKnown": sum(c.values()),
            "useCounts": dict(sorted(c.items())),
            "yearCounts": dict(Counter(str(n["year"] or "unknown") for n in native)),
        },
        "venues": {
            "within150m": dict(
                sorted(Counter(p["category"] for p, d in dist if d <= 150).items())
            ),
            "within300m": dict(
                sorted(Counter(p["category"] for p, d in dist if d <= 300).items())
            ),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument(
        "--checked-on",
        default=datetime.now(ZoneInfo("Asia/Bangkok")).date().isoformat(),
    )
    args = parser.parse_args()
    cache = args.cache
    cache.mkdir(parents=True, exist_ok=True)
    scene = json.loads(
        gzip.decompress((APP / "public/data/scene.json.gz").read_bytes())
    )
    codes = dictionary(cache)
    poi, counts = places(cache, scene)
    buses = building_uses(cache, scene)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        sites = list(
            pool.map(lambda s: study(cache, s, codes, poi), site_records(cache, scene))
        )
    result = {
        "release": VERSION,
        "checkedOn": args.checked_on,
        "origin": scene["origin"],
        "coverage": {
            "bounds": [
                round(REGION[i] - (X if i % 2 == 0 else Y), 3) for i in range(4)
            ],
            "crs": "EPSG:32647 local metres",
            "minimumExistenceConfidence": 0.8,
            **counts,
        },
        "categories": sorted({p["category"] for p in poi}),
        "places": poi,
        "buildingUses": buses,
        "sites": sites,
    }
    save(APP / "src/neighborhood-context.json", result, True)
    save(APP / "src/building-use-dictionary.json", codes, True)
    print(
        "POIs",
        len(poi),
        "building uses",
        len(buses),
        "sites",
        len(sites),
        "coverage",
        counts,
    )
    for s in sites:
        print(
            s["id"],
            s["heights"]["count"],
            s["heights"]["median"],
            s["heights"]["useKnown"],
        )


if __name__ == "__main__":
    main()
