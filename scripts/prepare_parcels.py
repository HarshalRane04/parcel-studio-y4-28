#!/usr/bin/env python3
"""Build the archive register with uv run --with requests --with shapely --with pyproj.

Run from any directory, e.g. uv run --with requests --with shapely --with pyproj
scripts/prepare_parcels.py --cache /tmp/bangkok-parcel-sources. Municipal outlines
are fetched from the city for measurement and remain outside the distributed data.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import urlencode
import xml.etree.ElementTree as ET

from pyproj import Transformer
import requests
from shapely import make_valid
from shapely.affinity import translate
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree

PROJECT = Path(__file__).resolve().parents[1]
BASE = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/'
STATE = BASE + 'BMA_Property/BMA_Property2566/MapServer'
MAP = BASE + 'Basemap_Service/CPUD_Basemap_2568/MapServer'
ZONE = BASE + 'GI_Platform/BMAGI_Planing/MapServer/1'
TREASURY = 'https://gdcatalog.go.th/api/3/action/datastore_search'
RESOURCE = 'ee0a3992-98b6-4a67-8599-0822044ceab2'
FIELDS = '_id,UTMMAP1,UTMMAP2,UTMMAP3,UTMMAP4,UTMSCALE,LAND_NO'
TREASURY_DATA = 'https://gdcatalog.go.th/dataset/gdpublish-land-valuation'
DOL = 'https://gdcatalog.go.th/dataset/gdpublish-mapland-parcel'
SHEET = '5136 IV / 7224-8'
KEY = dict(UTMMAP1=5136, UTMMAP2=4, UTMMAP3=7224, UTMMAP4=8, UTMSCALE=1000)
FWD = Transformer.from_crs(4326, 32647, always_xy=True)
INV = Transformer.from_crs(32647, 4326, always_xy=True)
OSM = 'https://www.openstreetmap.org'
OSM_LICENSE = OSM + '/copyright'
SHEET_INDEX = [('Indian 1975', 2650, 'BMAIndexIndian1975Map'), ('WGS 1984', 5442, 'BMAIndexWGS1984Map')]
STATES = [(505, 'กท3125', 4, 'Lat Phrao Road', 7341, 'archived public-way polygon', 24416, 55952),
          (342, 'กท2313', 20, 'Lat Phrao 69 side lane', 38606, 'mapped road surface', 36268, 53831)]
# In source-ring order. Centreline and road-surface IDs are independent of OSM.
# Acreage figures are derived from the archived coordinates below, never inferred from a block.
MAPPED = [
    (544451439, 'Lat Phrao parking area', 'parking', 0, 'Lat Phrao Road', 7341, 'archived public-way polygon', 24416, 55952),
    (557975106, 'Wang Thong 1 Park', 'park', 1, 'Soi Lat Phrao 73', 82335, 'mapped road surface', 70994, 52852),
    (1377349132, 'Wang Thong 2 Park', 'park', 1, 'Soi Lat Phrao 73', 82335, 'mapped road surface', 70994, 52852),
    (1377349935, 'Piam Suk residential estate', 'residential estate', 0, 'Soi Lat Phrao 63 Yaek 10 (BMA)', 83494, 'mapped road surface', 67019, 57381),
    (1377349936, 'Suk San 1 residential estate', 'residential estate', 13, 'Soi Lat Phrao 63 Yaek 10 (BMA)', 83494, 'mapped road surface', 67019, 57381),
    (1377349937, 'Nawaminthrachinuthit Bodindecha School', 'school', 7, 'Unnamed mapped lane', 83495, 'mapped road surface', 49314, 57381),
    (1377349939, 'Lat Phrao 69 orchard', 'orchard', 3, 'Lat Phrao 69 side lane', 38606, 'mapped road surface', 36268, 53831),
]


def src(label, url):
    return {'label': label, 'url': url}


def query(layer, ids, fields='OBJECTID', geom=True):
    params = dict(objectIds=','.join(map(str, ids)), outFields=fields, outSR=32647, returnGeometry=str(geom).lower(), f='json')
    return layer + '/query?' + urlencode(params)


def load(args, name, url):
    path = args.cache / name
    if not path.exists():
        response = requests.get(url, timeout=35)
        response.raise_for_status()
        if name.endswith('.json') and 'error' in response.json():
            raise ValueError(f'Archive query failed: {url}')
        path.write_bytes(response.content)
    return path.read_text()


def geometry(record):
    polygon = Polygon()
    for ring in record['geometry']['rings']:
        polygon = polygon.symmetric_difference(make_valid(Polygon(ring)))
    return polygon


def register_url(filters, limit):
    return TREASURY + '?' + urlencode(dict(resource_id=RESOURCE, filters=json.dumps(filters, separators=(',', ':')),
                                            fields=FIELDS, sort='_id asc', limit=limit))


def oval(x):
    return round(x, 2)


def bounds_metrics(ring):
    p = Polygon(ring)
    return dict(areaM2=oval(p.area), perimeterM=oval(p.length),
                edgeLengthsM=[oval(math.dist(a, b)) for a, b in zip(ring, ring[1:])])


def sample_width(ring, edge, surface):
    a, b = ring[edge:edge+2]
    line = LineString((a, b))
    normal = (-(b[1]-a[1])/line.length, (b[0]-a[0])/line.length)
    widths = []
    for fraction in (.25, .5, .75):
        point = line.interpolate(fraction, normalized=True)
        probe = LineString([tuple(point.coords[0][k] + sense*80*normal[k] for k in (0, 1)) for sense in (-1, 1)])
        clipped = surface.intersection(probe)
        parts = list(clipped.geoms) if hasattr(clipped, 'geoms') else [clipped]
        spans = [part for part in parts if part.geom_type == 'LineString' and part.length > .5 and part.distance(point) < 10]
        if not spans:
            raise ValueError(f'Cross-section no longer aligns on edge {edge} at {fraction}')
        picked = min(spans, key=lambda part: part.distance(point))
        widths.append(oval(picked.length))
    return widths


def prepare(args):
    args.cache.mkdir(exist_ok=True, parents=True)
    local = json.loads((PROJECT / 'src/site-data.json').read_text())
    origin = local['origin']
    x0, y0 = origin['easting'], origin['northing']
    zone_url = query(ZONE, [565], 'OBJECTID,LUP_SUBZON')
    zone = geometry(json.loads(load(args, 'official-zone.json', zone_url))['features'][0])
    sheet_sources, sheets = [], []
    for label, oid, service in SHEET_INDEX:
        url = query(BASE + service + '/MapServer/0', [oid], 'OBJECTID,SH50000,SH4000,SH1000')
        f = json.loads(load(args, f'sheet-{oid}.json', url))['features'][0]
        assert f['attributes']['SH1000'].replace(' ', '') == '7224-8'
        p = geometry(f)
        assert zone.contains(p)
        sheets.append(dict(datum=label, objectId=oid, zoneMarginM=oval(zone.boundary.distance(p))))
        sheet_sources.append(src(f'BMA {label} 1:1,000 map-sheet index {oid}', url))

    by_id = {}
    for oid, *_ in STATES:
        url = query(STATE+'/5', [oid], 'OBJECTID,GROUP_REG,LAND_AREA1,LAND_AREA2,LAND_AREA3')
        record = json.loads(load(args, f'state-{oid}.json', url))['features'][0]
        assert record['attributes']['OBJECTID'] == oid
        by_id[oid] = (record, url)

    buildings = []
    for b in local['buildings']:
        footprint = Polygon(b['ring'], b.get('holes', []))
        if footprint.is_valid:
            buildings.append(translate(footprint, x0, y0))
    tree = STRtree(buildings)
    surfaces = {}
    sources = {}
    for oid in {7341, 38590, 38606, 82331, 82335, 83494, 83495}:
        layer = STATE+'/7' if oid == 7341 else MAP+'/9'
        url = query(layer, [oid])
        surfaces[oid] = geometry(json.loads(load(args, f'road-surface-{oid}.json', url))['features'][0])
        sources[oid] = src(f'BMA road geometry {oid}', url)

    def record(id_, name, ring, edge, road, surface_id, basis, center, road_edge):
        p = Polygon(ring)
        if not p.is_valid or not zone.contains(p):
            raise ValueError(f'Archive outline invalid or crosses the zone: {id_}')
        widths = sample_width(ring, edge, surfaces[surface_id])
        count, within = 0, 0
        for idx in tree.query(p):
            building = buildings[idx]
            if p.intersection(building).area >= 1:
                count += 1
            if p.covers(building):
                within += 1
        x, y = p.centroid.coords[0]
        return dict(id=id_, name=name, titleSurveyed=False, roadEdgesSurveyed=False, roadName=road, roadStatus='unknown',
                    roadWidth=widths[1], observedRoadWidth=widths[1], frontEdge=edge, secondRoad=None, roadWidthRange=None,
                    refVerifiedZone=True, zoneCheckedDate='2026-12-02', zoneClearance=oval(zone.boundary.distance(p)), centerLonLat=[round(v, 8) for v in INV.transform(x, y)],
                    zoneStatus='Complete archived outline lies within BMA zoning feature 565.',
                    metrics=bounds_metrics(ring), existingFootprint=None, priorFootprint=None,
                    retainedStatus='unverified', retainedBuildings=[], footprintIntersectionCount=count,
                    fullyInsideFootprintCount=within, widthSamplesM=widths,
                    evidence=dict(roadStatus=f'Quarter, midpoint and three-quarter widths across the {basis} are '
                                            + ', '.join(f'{v:.2f}' for v in widths)
                                            + ' m. The midpoint initializes the scenario. The certified right-of-way is unresolved.',
                                  buildingStatus=f'{count} bundled mapped footprints intersect by at least 1 m²; {within} lie fully inside. An owner instruction and current measured building survey are required to classify retention.',
                                  notes=[], sources=[sources[surface_id], src(f'BMA street centreline {center}', query(MAP+'/7', [center], 'OBJECTID,ROAD_NAME_T',False)),
                                                      src(f'BMA mapped road edge {road_edge}', query(MAP+'/8', [road_edge])), src('BMA zoning polygon 565', zone_url)]))

    sites = []
    for oid, number, edge, road, surface, basis, center, road_edge in STATES:
        f, url = by_id[oid]
        att = f['attributes']
        ring = f['geometry']['rings'][0]
        assert len(f['geometry']['rings']) == 1 and att['GROUP_REG'] == number
        area = 1600*att['LAND_AREA1']+400*att['LAND_AREA2']+4*att['LAND_AREA3']
        site = record(f'STATE-{oid}', f'Lat Phrao 65/1 · {number}' if oid == 505 else f'State land · {number}', ring, edge, road, surface, basis, center, road_edge)
        canonical = json.dumps([[[math.floor(v*10000+.5) for v in xy[:2]] for xy in r] for r in f['geometry']['rings']], separators=(',', ':'))
        source = dict(url=url, objectId=oid, format='esri-json', registerNumber=number, epsg=32647,
                      ringCount=len(f['geometry']['rings']), coordinatesSha256=hashlib.sha256(canonical.encode()).hexdigest(),
                      bounds=[round(n, 3) for n in Polygon(ring).bounds], edgeCount=len(ring)-1)
        site.update(plot=None, boundaryClass='municipal-parcel', geometrySource=source, dimensionBasis='BMA 2566 state-property map; projected grid metres',
                    declaredAreaM2=oval(area), currentUse='State-property archive; specific tenure, occupier and redevelopment authority require separate evidence.')
        ev = site['evidence']
        ev['register'] = dict(authority='BMA / State Property', registerNumber=number, recordId=oid, rai=att['LAND_AREA1'], ngan=att['LAND_AREA2'], squareWa=att['LAND_AREA3'])
        ev['sources'].insert(0, src(f'BMA state-land archive {number} / {oid}', url))
        ev['areaStatus'] = f"Register {area:,.2f} m²; mapped {site['metrics']['areaM2']:,.2f} m². Survey reconciliation required."
        ev['notes'] += ['State-property registration does not establish an applicant’s lease, land-use rights, permission to build or authority to remove an existing use.',
                        'The archive supplies projected map vertices. Signed title survey, control monuments, positional tolerance and current site inspection remain outstanding.']
        if oid == 505:
            ev['sources'].append(src('BMA 2568 building archive 1639251',query(MAP+'/5',[1639251],'OBJECTID,BL_HEIGHT,BL_FRONTAGE,BL_DEPTH,BL_NSTOREY,UPDATE_DATA,BL_AREA,BL_AREA_FLAG')))
            ev['buildingStatus'] += ' The 2568 city building archive also places asset 1639251 entirely within the parcel. Its mapped footprint is 1,807.89 m², oriented extents 65.70 × 31.11 m and recorded height 24.78 m. The row records data year 2564 (2021). Gross floor area and current retention intent remain unknown.'
            site['archiveBuildingCandidate'] = dict(objectId=1639251,areaM2=1807.89,orientedDimensionsM=[65.70,31.11],heightM=24.78,storeys=None,gfaM2=None,retention='unverified')
            widths = sample_width(ring, 0, surfaces[38590])
            site['secondRoad'] = dict(edge=0, width=widths[1], name='Soi Lat Phrao 65/1', status='unknown', source='BMA mapped road surface 38590', widthSamplesM=widths)
            ev['sources'] += [sources[38590], src('Soi 65/1 BMA centreline 46278', query(MAP+'/7',[46278],'OBJECTID,ROAD_NAME_T')),
                              src('Soi 65/1 BMA road edge 52384', query(MAP+'/8',[52384])),
                              src('Duplicate Lat Phrao public-way archive 12826',query(STATE+'/7',[12826],'OBJECTID,PBW_NAME'))]
            ev['notes'] += ['Adjacent map segments 5 and 1 meet at the western corner. Their midpoints lie about 0.4 m and 1.4 m from the respective BMA mapped road-edge lines.',
                            'Public-way records 7341 and 12826 describe identical Lat Phrao geometry. Soi 65/1 has a 4.00 m mapped surface across all three transects. Its legal public-road status, exact opposite line and continuous legal width remain open.',
                            'OSM parking area 544451439 occupies part of this archive parcel. A small BMA asset outline (1835) crosses it by about 1.05 m². Neither observation establishes retained gross floor area.']
        else:
            ev['sources'].append(src('School operator: existing campus buildings', 'https://www.bodin3.ac.th/building'))
            ev['sources'] += [src('BMA public-way archives 7371 and 7596',query(STATE+'/7',[7371,7596],'OBJECTID,PBW_NAME'))]
            ev['notes'] += ['Public-way records 7371 and 7596 approach different parts of the outline. The near-contact patches are about 110 m apart.',
                            'About 23,876 m² overlaps the independently mapped Nawaminthrachinuthit Bodindecha School grounds. The operator lists a nine-storey teaching building and sports facilities on campus. The records do not identify which footprint is the nine-storey building. Confirm ongoing use and authority for any study.']
        sites.append(site)

    osm_url = OSM + '/api/0.6/map?bbox=100.596,13.788,100.614,13.800'
    doc = ET.fromstring(load(args, 'osm.txt', osm_url))
    nodes = {n.get('id'): FWD.transform(float(n.get('lon')), float(n.get('lat'))) for n in doc.findall('node')}
    ways = {int(w.get('id')): w for w in doc.findall('way')}
    for oid, name, use, edge, road, surface, basis, center, road_edge in MAPPED:
        way = ways[oid]
        ring = [nodes[n.get('ref')] for n in way.findall('nd')]
        site = record(f'OSM-{oid}', name, ring, edge, road, surface, basis, center, road_edge)
        site.update(plot=[[round(x-x0, 6), round(y-y0, 6)] for x,y in ring[:-1]], boundaryClass='mapped-site',
                    dimensionBasis='OSM mapped use outline projected to UTM 47N (grid metres)', currentUse=use)
        ev=site['evidence']
        ev['areaStatus'] = 'Area and individual edge lengths describe the mapped use footprint. No title area or certified boundary was supplied.'
        ev['sources'].insert(0,src(f'OpenStreetMap way {oid} / version {way.get("version")}', OSM+f'/way/{oid}/history/{way.get("version")}'))
        ev['sources'] += [src('Current way and its member nodes', OSM+f'/api/0.6/way/{oid}/full'), src('OpenStreetMap attribution and ODbL', OSM_LICENSE)]
        ev['notes'] += [f'Closed {use} feature, OSM version {way.get("version")} edited {way.get("timestamp")[:10]}. Edits to member nodes may be newer. The use area may cover multiple legal parcels.',
                        'Designs are hypothetical scale tests. Verify use restrictions, access authority, every affected title, and continued public or third-party use.']
        if oid in (557975106,1377349132):
            widths = sample_width(ring, 3, surfaces[82331])
            site['secondRoad'] = dict(edge=3, width=widths[1], name='Soi Lat Phrao 71', status='unknown', source='BMA mapped road surface 82331', widthSamplesM=widths)
            other_edge = 52445 if oid==557975106 else 52609
            ev['sources'] += [sources[82331], src('BMA Soi Lat Phrao 71 centreline 30916', query(MAP+'/7',[30916],'OBJECTID,ROAD_NAME_T')),
                              src(f'BMA Soi Lat Phrao 71 mapped edge {other_edge}',query(MAP+'/8',[other_edge]))]
            ev['notes'].append('Two opposing mapped sides face Sois 73 and 71. They do not meet at a corner. The second road surface measures 15.00 m on all three transects and overlaps the community-mapped use outline. Neither line fixes the legal boundary. Existing park use requires authority review.')
        if oid==544451439:
            ev['notes'] += ['About 1,241 m² overlaps state parcel กท3125. A mapped service loop runs partly within the parking use area; access and retention require confirmation.']
        if oid==1377349937:
            ev['notes'] += ['About 23,876 m² overlaps state parcel กท2313. The school grounds mapping and state-property register use different boundaries.']
        if oid in (1377349935,1377349936):
            ev['notes'].append('The city centreline uses Soi Lat Phrao 63 Yaek 10; the community map shortens the name to Soi Lat Phrao 63. Confirm street identity on site.')
        if oid==1377349939:
            ev['notes'].append('The city centreline is labelled Yaek 1 and OpenStreetMap gives Yaek 3. A mapped track enters the use area; public legal access is unknown.')
        sites.append(site)

    ds_url=register_url(KEY,1000)
    raw=json.loads(load(args,'treasury-sheet.json',ds_url))['result']
    if len(raw['records']) != raw['total']:
        raise ValueError('The source now requires pagination; review the sheet before publishing.')
    unique={}
    for r in raw['records']:
        assert all(r[k] == v for k,v in KEY.items())
        if r['LAND_NO'] is not None: unique.setdefault(r['LAND_NO'],r)
    values=sorted(unique)
    if len(values)<15: raise ValueError('Fewer than fifteen unique independent records.')
    for n in [values[round((len(values)-1)*i/14)] for i in range(15)]:
        r=unique[n]; row_url=register_url({'_id':r['_id']},1)
        sites.append(dict(id=f'TR-{r["_id"]}',name=f'Land no. {n} · sheet 7224-8',plot=None,metrics=None,boundaryClass='registry-only',
                    titleSurveyed=False,roadEdgesSurveyed=False,roadName=None,roadWidth=None,frontEdge=None,secondRoad=None,
                    dimensionBasis='Individual boundary, legal frontage, area and dimensions absent from this record.',
                    zoneStatus='Both published sheet outlines lie inside feature 565. An individual parcel may cross its map-sheet boundary.',
                    evidence=dict(register=dict(authority='Thailand Treasury Department',landNumber=n,recordId=r['_id'],sheet=SHEET,scale=1000),
                                  roadStatus='Individual frontage, public-road status, access, alignment and width unresolved.',
                                  buildingStatus='Individual location and existing or retained structures unresolved.',
                                  areaStatus='This open row has no coordinates, dimensions, area, title number or tenure.',
                                  notes=['The Treasury land number is an identifier on the named sheet. No surveyed boundary or individual site pin is available.'],
                                  sources=[src(f'Treasury Bangkok land-number record {r["_id"]}',row_url),*sheet_sources,src('DOL parcel-data access procedure',DOL)])))
    return dict(version=1, checkedOn='2026-12-02', srid=32647, sites=sites, mapSheets=sheets, treasurySheetRecords=raw['total'],
                uniqueTreasuryLandNumbers=len(unique), evidenceSources=[src('Thailand Treasury / Bangkok resource',TREASURY_DATA),src('Treasury filtered land-number records',ds_url),*sheet_sources,src('Official BMA state-property archive',STATE),src('OSM/ODbL',OSM_LICENSE),src('DOL parcel-data application',DOL)])


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', required=True, type=Path)
    parser.add_argument('--output', type=Path, default=PROJECT/'src/parcel-library.json')
    args=parser.parse_args()
    args.output.write_text(json.dumps(prepare(args),ensure_ascii=False,indent=2)+'\n')
