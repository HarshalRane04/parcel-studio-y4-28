# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5", "pyarrow==26.0.1", "pyproj==3.8.0", "rasterio==1.5.2", "shapely==2.2.0"]
# ///
"""Regenerate the local UTM scene from dated open extracts, rechecking its safe interior.

Run with uv (see DATA.md). A cache may already contain site-context-buildings.parquet,
site-context-segments.parquet and heights.tif. No tokens are required.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import subprocess
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import pyarrow.parquet as pq
import rasterio
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.windows import Window, from_bounds
from shapely import affinity, from_wkb, transform
from shapely.geometry import Polygon, box, mapping

PROJECT = Path(__file__).resolve().parents[1]
RELEASE = "2026-11-18.0"
LON, LAT = 100.60415071846624, 13.794352076568481
PROJECT_METRES = Transformer.from_crs(4326, 32647, always_xy=True).transform
X, Y = PROJECT_METRES(LON, LAT)
REGION_BOUNDS = (672600, 1524480, 674520, 1525960)
REGION = box(*REGION_BOUNDS)
INTERIOR = box(-250, -400, 550, 50)
OFFICIAL = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer"
ZONE_URL = OFFICIAL + "/1/query?objectIds=565&outFields=LUP_ID,LUP_SUBZON,LUP_FAR,LUP_OSR&outSR=32647&returnGeometry=true&f=json"
HEIGHT_TILE = "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_TUbAVMbK-oo.tif"
DOWNLOAD_BBOX = "100.590,13.780,100.620,13.809"


def local_xy(x, y, precision=2):
    return [round(x - X, precision), round(y - Y, precision)]


def local_ring(coords, precision=2):
    points = [local_xy(*c[:2], precision) for c in coords]
    return points[:-1] if points[0] == points[-1] else points


def parts(geometry, kind):
    if geometry.geom_type == kind:
        yield geometry
    elif geometry.geom_type in ("Multi" + kind, "GeometryCollection"):
        for part in geometry.geoms:
            yield from parts(part, kind)


def ensure_inputs(cache):
    cache.mkdir(parents=True, exist_ok=True)
    for theme, filename in [("building","buildings"), ("segment","segments")]:
        path = cache / ("site-context-" + filename + ".parquet")
        if not path.exists():
            subprocess.run(["uvx", "--from", "overturemaps", "overturemaps", "download",
                            "-r", RELEASE, "--bbox", DOWNLOAD_BBOX, "-t", theme,
                            "-f", "geoparquet", "-o", str(path)], check=True)
    if not (cache / "heights.tif").exists():
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_CONNECTTIMEOUT="15",
                          GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="2"), rasterio.open(HEIGHT_TILE) as src:
            assert src.crs.to_epsg() == 32647
            win = from_bounds(*REGION_BOUNDS,src.transform).round_offsets().round_lengths()
            profile = dict(driver="GTiff", dtype="float32", width=int(win.width), height=int(win.height),
                           count=2, crs=src.crs, transform=src.window_transform(win), compress="deflate",
                           predictor=3,tiled=True)
            with rasterio.open(cache/"heights.tif","w",**profile) as out:
                out.write(src.read([2,3],window=win))


def height_at(polygon, grid, affine):
    """Median over supported interior pixels. Pixel count is never a count of independent samples."""
    interior = polygon.buffer(-1.0)
    if interior.area < 48.0:
        return None
    window = from_bounds(*interior.bounds,affine)
    c0 = max(0, math.floor(window.col_off))
    r0 = max(0, math.floor(window.row_off))
    c1 = min(grid.shape[2], math.ceil(window.col_off + window.width))
    r1 = min(grid.shape[1], math.ceil(window.row_off + window.height))
    if c0 >= c1 or r0 >= r1:
        return None
    patch = grid[:,r0:r1,c0:c1]
    mask = geometry_mask([mapping(interior)],out_shape=patch.shape[1:],
                         transform=rasterio.windows.transform(Window(c0,r0,c1-c0,r1-r0),affine),invert=True)
    supported = mask & (patch[0]>0) & (patch[1]>.5)
    count = np.count_nonzero(supported)
    if count*.25 < 48 or count < .55*np.count_nonzero(mask):
        return None
    low, med, high = np.percentile(patch[0][supported], [25,50,75])
    if med <= 0 or high-low > max(4.0,med*.75):
        return None
    return round(float(med),1)


def write_scene(cache):
    inputs = json.loads((PROJECT/"scripts/study-inputs.json").read_text())
    full = cache/"official-zone-565.json"
    if not full.exists():
        with urlopen(ZONE_URL,timeout=20) as response:
            full.write_bytes(response.read())
    feature = json.loads(full.read_text())["features"][0]
    assert feature["attributes"]["LUP_ID"] == 518
    assert len(feature["geometry"]["rings"]) == 1
    native_zone = Polygon(feature["geometry"]["rings"][0])
    interior_projected = affinity.translate(INTERIOR, X, Y)
    assert REGION.contains(native_zone)
    assert native_zone.contains(interior_projected) and native_zone.boundary.distance(interior_projected) > 25
    sites = []
    site_polygons = {}
    for key, raw in inputs["sites"].items():
        ring = [local_xy(*PROJECT_METRES(*p),precision=6) for p in raw["coordinates"]]
        poly = Polygon(ring)
        assert poly.is_valid and abs(poly.area-365) < .001 and INTERIOR.contains(poly)
        site_polygons[key] = affinity.translate(poly,X,Y)
        b = key == "B"
        sites.append(dict(id=key, name="Soi 13 redevelopment" if b else "Thep Sena branch",
                          roadName="Sangkhom Songkhro Soi 13" if b else "Soi Thep Sena",
                          plot=ring, frontEdge=0, roadWidth=5.4 if b else 4.0,
                          roadStatus="registered" if b else "unknown", roadWidthRange=[5.40,5.65] if b else None,
                          observedRoadWidth=4, roadOsmWay=156991417 if b else 156991508, roadObjectId=raw["roadObjectId"],
                          roadRegistryId=3466 if b else None, centerLonLat=raw["centroid"],
                          zoneClearance=raw["zoneClearance"], priorFootprint=raw["oldFootprintOverlap"],
                          existingFootprint=raw["oldFootprintOverlap"], frontageLength=16.0,
                          titleSurveyed=False, roadEdgesSurveyed=False,
                          residentialCount=raw["residentialCount"], inventoryCount=raw["inventoryCount"],
                          overlay="2005 retail/wholesale building controls, area 2",
                          overlayRecord=101))
    site_polys_utm = site_polygons
    places = []
    for raw in inputs["places"]:
        key = raw["key"]
        rep = key in ["flood_inventory_segment","permanent_pond_bank","named_canal_bank"]
        kind = {"school_private":"school","school_state":"school","school_bma":"school",
                "registered_market":"market","park":"park","hospital":"hospital","workshop":"business",
                "YL04":"transit","YL03":"transit","flood_inventory_segment":"flood",
                "permanent_pond_bank":"water","named_canal_bank":"water"}[key]
        places.append(dict(name=raw["name"], kind=kind, key=key, point=local_xy(*PROJECT_METRES(*raw["coordinates"])),
                           source=raw["source"],measurement="representative-point" if rep else "inventory-point",
                           surveyed=False, distances=raw["distances"]))
    with rasterio.open(cache/"heights.tif") as src:
        assert src.crs.to_epsg() == 32647
        grid=src.read()
        affine=src.transform
    buildings=[]
    geometric_sources={}
    wgs_region=transform(REGION,Transformer.from_crs(32647,4326,always_xy=True).transform,interleaved=False).envelope
    for row in pq.read_table(cache/"site-context-buildings.parquet",
                             columns=["id","sources","height","geometry","is_underground"]).to_pylist():
        g=from_wkb(row["geometry"])
        if row["is_underground"] or not wgs_region.intersects(g):
            continue
        g=transform(g,PROJECT_METRES,interleaved=False).intersection(REGION)
        for poly in parts(g,"Polygon"):
            if poly.area < 1:continue
            h=row["height"] or height_at(poly,grid,affine)
            source="+".join(sorted({s["dataset"] for s in row["sources"]}))
            geometric_sources[source]=geometric_sources.get(source,0)+1
            item=dict(ring=local_ring(poly.exterior.coords), h=h,
                      quality=("overture-recorded" if row["height"] else "modelled-2023") if h else "unknown",
                      id=row["id"],source=source)
            if poly.interiors:item["holes"]=[local_ring(r.coords) for r in poly.interiors]
            overlap=[key for key,site in site_polys_utm.items() if poly.intersects(site) and poly.intersection(site).area>.25]
            if overlap:item["existingOn"]=overlap
            buildings.append(item)
    roads=[]
    for row in pq.read_table(cache/"site-context-segments.parquet",
                             columns=["id","sources","geometry","subtype","class","names"]).to_pylist():
        g=from_wkb(row["geometry"])
        if not wgs_region.intersects(g):continue
        for line in parts(transform(g,PROJECT_METRES,interleaved=False).intersection(REGION),"LineString"):
            if line.length<.25: continue
            names=row["names"] or {}
            en=dict(names.get("common") or []).get("en")
            way=next((s["record_id"].split("@")[0][1:] for s in row["sources"] if s["dataset"]=="OpenStreetMap" and str(s.get("record_id","")).startswith("w")),None)
            roads.append(dict(line=[local_xy(*p[:2]) for p in line.coords],kind=row["class"] or row["subtype"],
                              subtype=row["subtype"],name=en or names.get("primary") or "",osmWay=int(way) if way and way.isdigit() else None,
                              id=row["id"]))
    result=dict(origin=dict(lon=LON,lat=LAT,easting=X,northing=Y,epsg=32647),
                sites=sites,buildings=buildings,roads=roads,places=places,
                zone=[list(p) for p in list(INTERIOR.exterior.coords)[:-1]],zoneKind="interior",
                zoneId=565,zoneName="Y.4-28",zoneSource=ZONE_URL,
                coverage=dict(boundsLocal=[*local_xy(*REGION_BOUNDS[:2]),*local_xy(*REGION_BOUNDS[2:])],
                              checkedArea=round(native_zone.area,1),interiorZoneMargin=round(native_zone.boundary.distance(interior_projected),2),
                              heightVintage=2023,release=RELEASE),
                provenance=dict(geometrySources=geometric_sources,sourceDate="2026-12-02",
                                modelledHeights=sum(b["quality"]=="modelled-2023" for b in buildings),
                                unknownHeights=sum(b["h"] is None for b in buildings)))
    path=PROJECT/"src/site-data.json"
    data=json.dumps(result,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(data)
    public=PROJECT/"public/data"
    public.mkdir(parents=True,exist_ok=True)
    (public/"scene.json.gz").write_bytes(gzip.compress(data,mtime=0))
    print(f"{len(buildings)} building polygons, {len(roads)} street/rail segments, {len(places)} local observations")
    print(result["provenance"])


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--cache",type=Path,required=True,help="Local source cache outside the app")
    args=parser.parse_args()
    ensure_inputs(args.cache)
    write_scene(args.cache)
