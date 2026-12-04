# /// script
# requires-python = ">=3.10"
# dependencies = ["shapely>=2.0,<3"]
# ///
"""Reference measurements for two streets, junction splays and retained footprints.

Run with uv run tests/corner_oracle.py. Inputs use metre-local coordinates.
Shapely/GEOS calculates intersections, areas and minimum boundary distances;
the Node engine supplies only the geometry and ledger under test.
"""
import argparse
import json
import math
import subprocess
from pathlib import Path

from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
DIST_TOL = .002
AREA_TOL = .045


def close(value, expected, tolerance):
    assert abs(value - expected) <= tolerance, (value, expected, tolerance)


def fixtures():
    def rotated(point, angle, reflect):
        return [
            round(138.64 + reflect * (point[0]*math.cos(angle)-point[1]*math.sin(angle)), 6),
            round(-217.96 + point[0]*math.sin(angle)+point[1]*math.cos(angle), 6),
        ]

    fixtures = {}
    # Moving or reflecting a fixture also moves the reference streets, title
    # hole and buildings. The original source geometry never supplies answers.
    for theta in (55, 90, 118, 135, 150):
        ray = math.radians(180-theta)
        x, y = 30+26*math.cos(ray), 26*math.sin(ray)
        outline = [[0,0],[30,0],[x,y],[min(-3,x-5),y+5]]
        for use in ('office', 'residential'):
            for label, second_edge, widths, variant in [
                ('corner', 1, (3, 8), 0), ('oblique', 1, (.16, 5.4), 1),
                ('flanking', 2, (6.0, 11.9), 2), ('unknown', 1, (5.4, 3.0), 3),
            ]:
                angle, reflect = math.radians(31*variant+7), -1 if variant % 2 else 1
                transform = lambda ring: [rotated(p, angle, reflect) for p in ring]
                recs = [
                    dict(name='First retention',ring=transform([[4,8],[8,8],[8,12],[4,12]]),
                         height=[8,9,9.01,None][variant],gfa=None if variant==3 else 40),
                    dict(name='Second retention',ring=transform([[6,10],[11,10],[11,15],[6,15]]),
                         gfa=20,height=[6,23,7,None][variant]),
                ] if variant >= 2 else [dict(name='First retention',
                    ring=transform([[3,9],[8,9],[8,14],[3,14]]),gfa=45,height=8+2*variant)]
                info = dict(plot=transform(outline), frontEdge=0,roadWidth=widths[0],roadStatus='assumed',
                            secondRoad=dict(edge=second_edge,width=widths[1],status='unknown' if variant==3 else 'assumed'),
                            retainedBuildings=recs, use=use, target=235,units=5,
                            retainedFootprint=68 if variant==2 else 0,retainedGfa=105 if variant==2 else 0,
                            paving=5, holes=[transform([[5,9],[6,9],[6,10],[5,10]])] if variant==2 else [])
                fixtures[f'{theta}-{label}-{use}'] = info

    data = json.loads((ROOT/'src/site-data.json').read_text())
    soi = next(s for s in data['sites'] if s['id']=='B')
    for use in ('residential','office'):
        # The 2nd street is an assumption on this georeferenced example.
        # It is not a surveyed legal feature.
        info=dict(plot=soi['plot'],frontEdge=0,roadWidth=5.4,roadStatus='registered',target=200,
                  use=use,secondRoad=dict(edge=1,width=4,status='assumed'),
                  retainedBuildings=[],holes=[],paving=0,units=4)
        fixtures['Soi-13-scenario-'+use]=info
    # Municipal road-polygon edges and an intersecting open-map roof support
    # this actual junction study. The title outline, legal road lines and
    # decision to retain the roof remain expressly modeled assumptions.
    corner = json.loads((ROOT/'src/corner-library.json').read_text())['sites']
    showcase = next(s for s in corner if s['id']=='CORNER-71')
    for use in ('residential','office'):
        fixtures['Lat-Phrao-71-'+use] = dict(plot=showcase['plot'],holes=showcase['holes'],
            frontEdge=showcase['frontEdge'],roadWidth=showcase['roadWidth'],roadStatus=showcase['roadStatus'],
            secondRoad=showcase['secondRoad'],retainedBuildings=showcase['retainedBuildings'],
            target=200,use=use,paving=0,units=4)
    return fixtures


def solve_all(cases):
    js = """import {solve} from './src/engine.js';import {readFileSync} from 'node:fs';
    const cases=JSON.parse(readFileSync(0,'utf8'));const output={};
    for(const [key,value] of Object.entries(cases)){output[key]=solve(value);}
    process.stdout.write(JSON.stringify(output));"""
    cmd = subprocess.run(['node','--input-type=module','-e',js],cwd=ROOT,input=json.dumps(cases),
                         text=True,check=True,capture_output=True)
    return json.loads(cmd.stdout)


def measure(primary, output):
    assert output['valid'],output['issues']
    ring = primary['plot']
    title = Polygon(ring,primary.get('holes',[]))
    buildings = [Polygon(r['ring'],r.get('holes',[])) for r in primary.get('retainedBuildings',[])]
    covered = title.intersection(unary_union(buildings))
    close(output['area'], title.area, AREA_TOL)
    close(output['retained']['locatedFootprint'], covered.area, AREA_TOL)
    budget = max(primary.get('retainedFootprint',0),covered.area)
    close(output['retained']['footprint'],budget,AREA_TOL)
    placed = [unary_union([Polygon(p[0],p[1:]) for p in b['polygons']]) for b in output['retained']['buildings']]
    close(unary_union(placed).symmetric_difference(covered).area,0,AREA_TOL)
    roads=[(primary['frontEdge'],primary['roadWidth']),
           (primary['secondRoad']['edge'],primary['secondRoad']['width'])]
    sign = 1 if title.exterior.is_ccw else -1
    def depth(point,edge):
        a,b = ring[edge],ring[(edge+1)%len(ring)]
        return sign*((b[0]-a[0])*(point[1]-a[1])-(b[1]-a[1])*(point[0]-a[0]))/math.dist(a,b)
    cut = Polygon()
    if roads[1][0]==1:
        a=LineString([ring[1],ring[0]]); b=LineString([ring[1],ring[2]])
        angle=math.acos(max(-1,min(1,(a.length*a.length+b.length*b.length-math.dist(ring[0],ring[2])**2)/(2*a.length*b.length))))
        close(output['corner']['angleDeg'],math.degrees(angle),1e-5)
        if all(3<=w<=8 for _,w in roads) and math.degrees(angle)<135-1e-10:
            along=2/math.sin(angle/2)
            cut=Polygon([ring[1],a.interpolate(along).coords[0],b.interpolate(along).coords[0]])
            reported=Polygon(output['corner']['chamferRing'])
            close(reported.symmetric_difference(cut).area,0,AREA_TOL)
        else:
            assert not output['corner']['chamferRing']
    count=0
    assert {d['id'] for d in output['designs']}=={'low','step','court','pavilion'}
    for design in output['designs']:
        plates=[Polygon(f['ring'],f['holes']) for f in design['floors']]
        close(sum(p.area for p in plates),design['gfa'],AREA_TOL)
        close(design['open'],title.area-budget-(plates[0].area if plates else 0),AREA_TOL)
        planting=unary_union([Polygon(r) for r in design['garden']])
        close(planting.area,design['permeable'],AREA_TOL)
        close(planting.intersection(covered).area,0,AREA_TOL)
        for idx, (plate,floor) in enumerate(zip(plates,design['floors'])):
            count+=1
            close(plate.area,floor['area'],AREA_TOL)
            close(plate.difference(title).area,0,AREA_TOL)
            close(plate.intersection(covered).area,0,AREA_TOL)
            close(plate.intersection(cut).area,0,AREA_TOL)
            if idx: close(plate.difference(plates[idx-1]).area,0,AREA_TOL)
            for edge,w in roads:
                tier=primary['use']=='office' or design['id']=='step'
                inset=(6-w/2 if w<10 else w/10 if w<=20 else 2) if tier else (3-w/2 if w<6 else 0)
                for p in plate.exterior.coords:
                    side=depth(p,edge)
                    assert side>=max(inset,1)-DIST_TOL,(side,inset)
                    assert floor['top']<=2*(side+w)+DIST_TOL,(floor['top'],side,w)
            for source,building in zip(primary.get('retainedBuildings',[]),buildings):
                old=source.get('height')
                if old is not None and old<23 and building.intersection(title).area>.01:
                    required=4+int(old>9)+int(design['height']>9)
                    assert plate.distance(building)>=required-DIST_TOL,(plate.distance(building),required)
    return count


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--report',type=Path)
    args=parser.parse_args();cases=fixtures();results=solve_all(cases)
    failures={};floors=0
    for name,case in cases.items():
        try: floors+=measure(case,results[name])
        except Exception as e: failures[name]=repr(e)
    report=dict(scenarios=len(cases),design_runs=len(cases)*4,independently_checked_floors=floors,
                linear_tolerance_m=DIST_TOL,area_tolerance_m2=AREA_TOL,failures=failures)
    print(json.dumps(report,indent=2))
    if args.report: args.report.write_text(json.dumps(report,indent=2)+'\n')
    if failures: raise SystemExit(1)

if __name__=='__main__': main()
