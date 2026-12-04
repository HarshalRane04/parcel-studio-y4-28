# /// script
# requires-python = ">=3.10"
# dependencies = ["shapely>=2.0,<3"]
# ///
"""Independent metre-scale checks for six-design studies, including rotated custom templates.

Run 'uv run tests/context_oracle.py [--report path]'. The Node engine supplies
candidate polygons. GEOS independently intersects, differences and measures them.
"""
import argparse
import json
import math
import subprocess
from pathlib import Path

from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union
from corner_oracle import AREA_TOL, DIST_TOL, ROOT, close, fixtures, solve_all


def cases():
    examples = fixtures()
    # Slender lot has enough clear width for low forms, but can lose the high
    # form to the windowed-wall rule. The smaller lot has no useful plate.
    for width in (4, 8, 28):
        examples['slender-'+str(width)] = dict(plot=[[0,0],[width,0],[width,35],[0,35]],
            frontEdge=0,roadWidth=4.2,roadStatus='assumed',target=145,use='residential',
            holes=[],retainedBuildings=[],paving=0)
    examples['irregular-with-exclusion'] = dict(plot=[[0,0],[32,0],[42,14],[39,30],[23,30],[23,15],[15,15],[15,34],[0,32]],
        frontEdge=0,roadWidth=4.6,roadStatus='assumed',target=550,use='office',
        holes=[[[4,21],[6,21],[6,24],[4,24]]],paving=5,
        retainedBuildings=[dict(ring=[[26,7],[29,7],[29,10],[26,10]],height=8,gfa=None)])
    for i,(name,s) in enumerate(examples.items()):
        n=1+i%3
        h=[2.9,3.25,3.15][i%3]
        shape=['pavilion','step','low'][i%3]
        options=[
            dict(id='local-court',name='Context court',form='court',storeys=n,
                 floorHeight=h,aspect=[.65,1.15,1.9][i%3],azimuth=(41+i*29)%180,
                 rationale='Observed dimensions inform the design exercise.'),
            dict(id='local-bar',name='Context bar',form=shape,storeys=n,
                 floorHeight=[3.85,3.4,3.25][i%3],aspect=[2.35,.68,1.45][i%3],azimuth=(101+i*19)%180,
                 rationale='Retain a lower occupied edge.')]
        if name.startswith('slender'):
            for o in options:o.update(storeys=3,floorHeight=3.2,azimuth=90,aspect=.65)
        s['designBrief']=dict(options=options)
    # Runtime context-building logic supplies actual design hypotheses for each
    # offline library polygon. GEOS still computes the expected measurements
    # from independently constructed polygons and the original title/road data.
    command = """import fs from 'node:fs';import {deriveDesignBrief} from './src/design-brief.js';
      const read=name=>JSON.parse(fs.readFileSync('./src/'+name+'.json','utf8'));
      const data=read('site-data'),sites=[...data.sites,...read('corner-library').sites,...read('parcel-library').sites];
      const result={};
      for(const site of sites.filter(s=>s.plot?.length))for(const use of ['residential','office']){
        const i={siteId:site.id,plot:site.plot,holes:site.holes??[],frontEdge:site.frontEdge??0,roadWidth:site.roadWidth,
          roadStatus:site.roadStatus,use,target:200,units:4,paving:0,secondRoad:site.secondRoad??null,
          retainedBuildings:site.retainedBuildings??[]};
        i.designBrief=deriveDesignBrief(i,{...data,sites});
        result[site.id+'-'+use+'-library']=i;
      }
      process.stdout.write(JSON.stringify(result));"""
    live_briefs = subprocess.run(['node','--input-type=module','-e',command], cwd=ROOT, text=True,check=True,capture_output=True)
    examples.update(json.loads(live_briefs.stdout))
    return examples


def measure(case,r):
    assert r['valid'],r['issues']
    plot=case['plot']
    parcel=Polygon(plot,case.get('holes',[]))
    orientation=1 if parcel.exterior.is_ccw else -1
    covered=unary_union([Polygon(v['ring'],v.get('holes',[])) for v in case.get('retainedBuildings',[])]).intersection(parcel)
    expected_reserved=max(covered.area,case.get('retainedFootprint',0))
    close(covered.area,r['retained']['locatedFootprint'],AREA_TOL)
    close(parcel.area,r['area'],AREA_TOL)
    roads={case['frontEdge']:case['roadWidth']}
    second=case.get('secondRoad')
    if second:roads[second['edge']]=second['width']
    ends=lambda i:(plot[i],plot[(i+1)%len(plot)])
    def depth(p,i):
        a,b=ends(i)
        return orientation*((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]))/math.dist(a,b)
    excluded=[LineString(ends(i)) for i in range(len(plot)) if i not in roads or
              second and i==second['edge'] and second['status'] in ('unknown','private')]
    excluded.extend(LineString([*ring,ring[0]]) for ring in case.get('holes',[]))
    chamfer=Polygon(r.get('corner',{}).get('chamferRing',[])) if r.get('corner') else Polygon()
    assert {d['id'] for d in r['designs']}=={'low','court','step','pavilion','local-court','local-bar'}
    total=custom=fallback=unfitted=0
    options={o['id']:o for o in case['designBrief']['options']}
    for d in r['designs']:
        key=d['id']
        source=options.get(key)
        h=source['floorHeight'] if source else 3.2
        plates=[Polygon(f['ring'],f['holes']) for f in d['floors']]
        n=len(plates)
        if source:
            assert d['isCustom'] and d['storeys']==n and d['requestedStoreys']==source['storeys']
            close(d['requestedAzimuth'],source['azimuth'],1e-6)
            siting=d['siting']
            site_obstacles=case['designBrief'].get('context',{}).get('siting',{}).get('obstacles',[])
            mapped=unary_union([Polygon(o['ring'],o.get('holes',[])) for o in site_obstacles]).intersection(parcel)
            keep=unary_union([covered,mapped])
            close(siting['mappedAreaM2'],mapped.area,AREA_TOL)
            close(siting['occupiedAllowanceM2'],max(keep.area,case.get('retainedFootprint',0)),AREA_TOL)
            if n:
                assert siting['status']=='fitted'
                ring=list(plates[0].exterior.coords)[:-1]
                assert len(ring)==(6 if key=='local-court' else 4)
                assert not plates[0].interiors
                for j,point in enumerate(ring):
                    a,b=ring[j-1],ring[(j+1)%len(ring)]
                    dot=(a[0]-point[0])*(b[0]-point[0])+(a[1]-point[1])*(b[1]-point[1])
                    close(dot,0,.001)
                approach=Polygon(siting['accessRing'])
                close(approach.area,1.5*siting['accessLengthM'],AREA_TOL)
                gate,door=siting['gate'],siting['entrance']
                dx,dy=door[0]-gate[0],door[1]-gate[1]
                travel=math.hypot(dx,dy)
                ax,ay=-dy*.75/travel,dx*.75/travel
                full_band=Polygon([(gate[0]+ax,gate[1]+ay),(gate[0]-ax,gate[1]-ay),
                                   (door[0]-ax,door[1]-ay),(door[0]+ax,door[1]+ay)])
                close(full_band.difference(approach).area,0,.0002)
                close(math.dist(*siting['gateEnds']),1.5,DIST_TOL)
                close(math.dist(*siting['entranceEnds']),1.5,DIST_TOL)

                close(approach.difference(parcel).area,0,AREA_TOL)
                close(approach.intersection(keep).area,0,AREA_TOL)
                close(approach.intersection(plates[0]).area,0,AREA_TOL)
                close(Point(siting['gate']).distance(LineString(ends(case['frontEdge']))),0,DIST_TOL)
                close(Point(siting['entrance']).distance(plates[0].exterior),0,DIST_TOL)
                close(math.dist(siting['gate'],siting['entrance']),siting['accessLengthM'],DIST_TOL)
                close(plates[0].intersection(mapped).area,0,AREA_TOL)
                assert siting['accessLengthM']<=siting['searchDepthM']+DIST_TOL
            else: assert not siting['accessRing'] and siting['gate'] is None

            if n==0:unfitted+=1;assert d['shortfallReason']
            elif n<source['storeys']:fallback+=1;assert 'did not fit' in d['rationale']
        close(n*h,d['height'],DIST_TOL)
        close(sum(p.area for p in plates),d['gfa'],AREA_TOL)
        assert d['gfa']<=case['target']+AREA_TOL
        reserved=max(case.get('retainedFootprint',0),keep.area) if source else expected_reserved
        close(d['open'],parcel.area-reserved-(plates[0].area if plates else 0),AREA_TOL)
        garden=unary_union([Polygon(ring) for ring in d['garden']])
        close(garden.area,d['permeable'],AREA_TOL)
        close(garden.difference(parcel).area,0,AREA_TOL)
        close(garden.intersection(covered).area,0,AREA_TOL)
        if source:
            close(garden.intersection(keep).area,0,AREA_TOL)
            if n:close(garden.intersection(approach).area,0,AREA_TOL)
        for i,(plate,floor) in enumerate(zip(plates,d['floors'])):
            total+=1
            if source:custom+=1
            close(floor['bottom'],i*h,DIST_TOL)
            close(floor['top'],(i+1)*h,DIST_TOL)
            assert plate.is_valid
            close(plate.area,floor['area'],AREA_TOL)
            close(plate.difference(parcel).area,0,AREA_TOL)
            close(plate.intersection(covered).area,0,AREA_TOL)
            close(plate.intersection(chamfer).area,0,AREA_TOL)
            if i:close(plate.difference(plates[i-1]).area,0,AREA_TOL)
            else:close(garden.intersection(plate).area,0,AREA_TOL)
            for edge,w in roads.items():
                tier=case['use']=='office' or n>2 or n*h>8
                setback=(6-w/2 if w<10 else w/10 if w<=20 else 2) if tier else (3-w/2 if w<6 else 0)
                min_depth=min(depth(point,edge) for point in plate.exterior.coords)
                assert min_depth>=max(1,setback)-DIST_TOL,(key,'setback',min_depth,setback)
                assert 2*(w+min_depth)>=floor['top']-DIST_TOL,(key,'road-height')
            for segment in excluded:
                assert plate.distance(segment)>=(3 if n*h>9 or i>=2 else 2)-DIST_TOL,(key,'private wall')
            for record in case.get('retainedBuildings',[]):
                height=record.get('height')
                outline=Polygon(record['ring'],record.get('holes',[]))
                if height is not None and height<23 and outline.intersection(parcel).area>.01:
                    required=4+int(height>9)+int(n*h>9)
                    assert plate.distance(outline)>=required-DIST_TOL,(key,'retained clearance')
    return total,custom,fallback,unfitted


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--report',type=Path)
    args=parser.parse_args()
    inputs=cases()
    results=solve_all(inputs)
    failures={}
    counts=[0,0,0,0]
    for key,s in inputs.items():
        try:counts=[a+b for a,b in zip(counts,measure(s,results[key]))]
        except Exception as err:failures[key]=repr(err)
    report=dict(scenarios=len(inputs),designs=len(inputs)*6,custom_designs=len(inputs)*2,
        all_floor_plates=counts[0],custom_floor_plates=counts[1],custom_reduced_storey_fits=counts[2],
        custom_no_feasible_plate=counts[3],linear_tolerance_m=DIST_TOL,area_tolerance_m2=AREA_TOL,failures=failures)
    print(json.dumps(report,indent=2))
    if args.report:args.report.write_text(json.dumps(report,indent=2)+'\n')
    if failures:raise SystemExit(1)


if __name__=='__main__':main()
