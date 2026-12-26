// The model, canvas fallback and printable axonometric share these surfaces.
// Points use [east, north, elevation] in local metres. All recesses go IN from
// the solved facade. The coping and the high point both end at the solved roof.
import {boxRing} from './floor-study.js'
import clipping from 'polygon-clipping'

const concrete = '#f4eddc', brick = '#af6e3d', timber = '#cc935b'
const glass = '#386463', metal = '#203f3d', frame = '#204c45'
const distance = (p,q) => Math.hypot(p[0]-q[0],p[1]-q[1])
const sign = ring => Math.sign(ring.reduce((a,p,i)=>{
  const q = ring[(i+1)%ring.length]
  return a+p[0]*q[1]-p[1]*q[0]
},0)) || 1

function actualOpenings(plan, toWorld, point, u, v, length) {
  const project = p => {
    const [x,y] = toWorld(p)
    return [(x-point[0])*u[0]+(y-point[1])*u[1],(x-point[0])*v[0]+(y-point[1])*v[1]]
  }
  const openings = []
  for (const window of [...plan.windows,...plan.doors.filter(d=>d.kind==='entry')]) {
    const [x,d] = project(window.a), [end,depth] = project(window.b)
    if (Math.abs(depth-d) > .0001 || d < -.0001 || d > .19 || Math.min(x,end)<.14 || Math.max(x,end)>length-.14)continue
    openings.push({a:Math.min(x,end),b:Math.max(x,end),entry:window.kind==='entry'})
  }
  return openings.sort((a,b)=>a.a-b.a)
}

function genericOpenings(length) {
  // Limit the number of subdivisions even for very large uploaded plots.
  const n = Math.min(18,Math.max(1,Math.round(length/3.35)))
  return Array.from({length:n},(_,i)=>({a:(i+.16)*length/n,b:(i+.87)*length/n}))
}

export function elevationFaces(floor, finish, study, index) {
  const {ring,bottom:lo,top:hi} = floor
  const plan = study?.levels[index]?.plan
  const direction = sign(ring)
  const faces = []
  for (let i=0;i<ring.length;i++) {
    const p = ring[i], q = ring[(i+1)%ring.length], length = distance(p,q)
    if (length<.00001)continue
    const u = [(q[0]-p[0])/length,(q[1]-p[1])/length], v = [-direction*u[1],direction*u[0]]
    const at = (x,d,z) => [p[0]+x*u[0]+d*v[0], p[1]+x*u[1]+d*v[1],z]
    const items = []
    const add = (c, ...points) => items.push({c,points})
    const panel = (x1,x2,z1,z2,colour,depth=0) => {
      if (x2-x1<.00001 || z2-z1<.00001)return
      add(colour,at(x1,depth,z1),at(x2,depth,z1),at(x2,depth,z2),at(x1,depth,z2))
    }
    faces.push({i,items})
    if (length<1.25 || hi-lo<2 || ring.length>48) {
      panel(0,length,lo,hi,finish.wall)
      continue
    }
    const sill = lo+.59, head = hi-.48, base = lo+.22
    const openings = plan ? actualOpenings(plan,study.frame.world,p,u,v,length) : genericOpenings(length)
    const glassDepth = .132
    panel(0,length,hi-.31,hi,concrete)
    panel(0,length,head,hi-.31,finish.trim)
    let cursor = 0
    for (const [n,{a,b,entry}] of openings.entries()) {
      const bottom = entry ? lo+.135 : sill
      const pier = n%2===0 ? finish.wall : finish.trim
      panel(cursor,a,lo,base,finish.trim)
      panel(cursor,a,base,head,pier)
      if (!entry) {
        panel(a,b,lo,base,finish.trim)
        panel(a,b,base,sill,finish.wall)
      } else panel(a,b,lo,bottom,concrete)
      // Solid reveal and sill at each real opening. Side screens replace part
      // of the glass instead of floating in front of the setback line.
      for (const s of [a,b]) add(finish.trim,at(s,0,bottom),at(s,glassDepth,bottom),at(s,glassDepth,head),at(s,0,head))
      for (const z of [bottom,head]) add(z===bottom?concrete:metal,at(a,0,z),at(a,glassDepth,z),at(b,glassDepth,z),at(b,0,z))
      panel(a,b,bottom,head,entry?brick:metal,glassDepth)
      const louver = !entry && b-a>=1.85 && (n+index+i)%3!==1
      const start = louver ? a+.39 : a+.067
      if (louver) {
        for (let slat = 0;slat<4;slat++) {
          const x = a+.03+slat*.087
          panel(x,x+.054,bottom,head,slat%2 ? timber : '#dda874',.007)
          add(brick,at(x+.054,.007,bottom),at(x+.054,.08,bottom),at(x+.054,.08,head),at(x+.054,.007,head))
        }
      }
      if (entry) {
        panel(a+.055,b-.055,bottom+.05,head-.064,timber,.091)
        panel(a+.08,a+.27,bottom+.15,head-.15,metal,.08)
        panel(b-.17,b-.125,bottom+.85,bottom+1.38,metal,.077)
      } else {
        const divisions = Math.max(1,Math.min(5,Math.round((b-start)/.94)))
        for(let k=0;k<divisions;k++){
          const len = (b-.067-start)/divisions, l=start+k*len, r=l+len-.041
          panel(l,r,bottom+.075,head-.085,(k+n+i)%2 ? glass : '#4a7270',.116)
          panel(l,r,head-.39,head-.086,'#73928a',.109)
          panel(l,r,head-.433,head-.39,frame,.106)
        }
      }
      cursor=b
    }
    panel(cursor,length,lo,base,finish.trim)
    panel(cursor,length,base,head,finish.wall)
  }
  return faces
}

export function roofInset(floor) {
  const {ring,holes=[]} = floor
  if(holes.length || ring.length<4 || ring.length>16)return null
  const handed = sign(ring)
  const inset=[]
  for(let i=0;i<ring.length;i++) {
    const p=ring[i], a=ring[(i+ring.length-1)%ring.length], b=ring[(i+1)%ring.length]
    const la=distance(p,a), lb=distance(p,b)
    if (Math.min(la,lb)<.92)return null
    const e=[(p[0]-a[0])/la,(p[1]-a[1])/la], f=[(b[0]-p[0])/lb,(b[1]-p[1])/lb]
    if(Math.abs(e[0]*f[0]+e[1]*f[1])>.00001)return null
    inset.push([p[0]-handed*(e[1]+f[1])*.17,p[1]+handed*(e[0]+f[0])*.17])
  }
  // A narrow neck in a concave outline can collapse even if individual edges
  // are long. Keep a flat roof whenever two parallel faces are too close.
  for(let i=0;i<ring.length;i++)for(let j=0;j<ring.length;j++){
    if(j===i || j===(i+ring.length-1)%ring.length)continue
    const p=ring[i], a=ring[j], b=ring[(j+1)%ring.length]
    const dx=b[0]-a[0], dy=b[1]-a[1]
    const t=Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)))
    if(distance(p,[a[0]+t*dx,a[1]+t*dy])<.52)return null
  }
  return inset
}

// Top cut expressed as small prisms in the exact floor drawing frame.
// Three and Canvas receive the same surfaces. The stair shows the portion of
// the flight intersecting this level, with the lower flight visible from above.
export function stairOpening(study,index) {
  const stair=study?.levels[index]?.plan?.stair
  if(!stair?.hasDown)return null
  return boxRing([stair.x,stair.y,stair.width,stair.run+stair.landing]).map(study.frame.world)
}

export function cutawayParts(study,index) {
  const f=study.levels[index], plan=f.plan
  const result = []
  const pt = study.frame.world
  const part = (ring,bottom,top,colour,side,ink='#6c7d71',holes=[]) =>
    result.push({ring:ring.map(pt),holes:holes.map(h=>h.map(pt)),bottom,top,colour,side,ink})
  const z=f.bottom+.14
  const stair = plan?.stair
  const holes = [...f.holes]
  if (stair?.hasDown)holes.push(stairOpening(study,index).map(study.frame.local))
  part(f.ring,f.bottom,z,'#f3ecdd','#d4c9ac','#807764',holes)
  if(!plan)return result
  const box = (r,b,h,c,s,ink) => part(boxRing(r),z+b,z+h,c,s,ink)
  for (const r of plan.rooms) {
    box(r.rect,0,.013,r.side<0?'#dae6d5':'#ecdfc5','#c3cdbd')
    if(r.extension)box(r.extension,0,.013,'#dae6d5','#c3cdbd')
    box(r.bath,.013,.033,'#b5d2d2','#86aaad')
  }
  for (const {rect,kind} of plan.walls)
    box(rect,0,kind==='outside'?.94:1.16,'#f8f3e6',kind==='outside'?'#266055':'#809589','#506e5f')
  for (const {a,b} of plan.windows) {
    const vertical = Math.abs(a[0]-b[0])<1e-5
    const rect = [Math.min(a[0],b[0])-(vertical?.085:0),Math.min(a[1],b[1])-(vertical?0:.085),
      vertical?.17:Math.abs(a[0]-b[0]),vertical?Math.abs(a[1]-b[1]):.17]
    box(rect,.94,1.0,'#88b1ae','#365e5d')
  }
  for (const door of plan.doors) {
    const {a,swing:b}=door
    if(!b)continue
    const r = [Math.min(a[0],b[0])-.021,Math.min(a[1],b[1])-.021,
      Math.abs(b[0]-a[0])+.042,Math.abs(b[1]-a[1])+.042]
    box(r,.016,1.03,'#e3b384','#b77748')
  }
  for (const {rect,kind,height,side} of plan.fixtures) {
    const [x,y,w,d]=rect
    const finish = ['counter','table','desk','cabinet'].includes(kind)?['#ebc38c','#a66b34']:
      kind==='sofa'?['#a3b9ac','#5c8276']:['#fffef5','#c7c7b4']
    const legged=['desk','table','chair'].includes(kind)
    if(legged){
      for(const u of [.04,w-.095])for(const v of [.04,d-.095])
        box([x+u,y+v,.055,.055],.013,height-.07,'#835d41','#795638','#74553b')
    }
    const base=legged?height-.07:['basin','wc','shower','cabinet'].includes(kind)?.033:.013
    if(kind==='shower')box(rect,base,base+.021,'#d8e5de','#b2cfc8')
    else if(height>base)box(rect,base,height,...finish)
    if(kind==='bed'){
      for(const t of [.09,w-.64])box([x+t,y+.06,.55,.37],height,height+.09,'#fffefa','#d5d8d1')
      box([x+.035,y+.54,w-.07,d-.58],height,height+.05,'#c8dacd','#a4b9a8')
      box([x+.035,y+.64,w-.07,.14],height+.05,height+.061,'#dceae1','#b9c9bf')
    }
    if(kind==='sofa'){
      box([x+(side<0?0:w-.14),y,.14,d],height,height+.21,...finish)
      for(const v of [.06,d/2+.034])box([x+(side<0?.16:.037),y+v,w-.2,d/2-.109],height,height+.055,'#c6d6c9','#9ebcad')
    }
    if(kind==='counter'){
      const run=(u,v,a,b)=>w>d?[x+u,y+v,a,b]:[x+v,y+u,b,a]
      const length=Math.max(w,d)
      box(run(.10,.08,.40,.42),height,height+.028,'#a7c3c0','#92aca8')
      box(run(length-.54,.07,.46,.44),height,height+.02,'#3a5352','#314847')
      for(const v of [.415,.2])box(run(length-v-.068,.218,.136,.134),height+.02,height+.035,'#6e8e8a','#44645b')
    }
    if(kind==='wc'||kind==='basin'){
      box([x+w*.2,y+d*.2,w*.6,d*.6],height,height+.01,'#b4d4d0','#94b6b3')
    }
    if(kind==='desk')box([x+w*.24,y+d*.22,w*.52,d*.48],height,height+.028,'#57756e','#395144')
  }
  if(stair) {
    const {x,y,run,landing,flight,width,going,count,step,rise,hasUp,hasDown} = stair
    if(hasDown){
      // Keep the foot of the stair grounded in the opening even though the
      // opaque ceiling of the level below is removed for the cut.
      box([x,y,width,run+landing],-rise-.12,-rise,'#ede5d4','#bdb6a6')
      // Previous level's returning flight rises towards this level's landing.
      box([x,y+run,width,landing],-rise/2-.12,-rise/2,'#decaa4','#887862')
      for(let i=0;i<count/2-1;i++){
        const h=-(i+1)*step
        box([x+width-flight,y+i*going,flight,going],h-.13,h,'#decaa4','#9a8261')
      }
      if(!hasUp)for(let i=0;i<count/2-1;i++){
        const h=-rise+(i+1)*step
        box([x,y+i*going,flight,going],h-.13,h,'#ceb895','#9a8261')
      }
    }
    if(hasUp){
      for(let i=0;i<count/2-1;i++){
        const h=(i+1)*step
        box([x,y+i*going,flight,going],h-.14,h,'#e6bb88','#a87f52')
      }
      box([x,y+run,width,landing],rise/2-.14,rise/2,'#dfbd92','#af8e68')
    }
  }
  return result
}


// A step creates an exposed, inaccessible lower roof. Recess only the strip
// in front of the upper wall, leaving a solid slab beneath the upper storey.
export function setbackWell(study,index) {
  const f=study?.levels[index],upper=study?.levels[index+1]
  if(!upper?.plan || f?.plan?.variant!=='Side stair'||upper.front-f.front<.78)return null
  return boxRing([f.left+.17,f.front+.17,f.width-.34,upper.front-f.front-.17])
}

// Roof joints and a small glazed monitor are diagrammatic finish details.
// They sit within the parapet and never increase solved height or floor area.
export function roofDetails(study,index) {
  const level=study?.levels[index], plan=level?.plan
  if(!plan)return []
  const last=index===study.levels.length-1
  const {width:w,top,left,front}=level
  const d=last?level.depth:study.levels[index+1].front-front+.18
  const inset=last?roofInset(level):setbackWell(study,index)
  if(!inset)return []
  const deck=top-.23
  const pieces=[]
  const slab=(x,y,width,depth,from,to,colour,side='#455f59')=>{
    // Clip each joint to the *upper* deck. A stepped block can start several
    // metres behind the lower edge, and the court has a re-entrant corner.
    for(const [polygon] of clipping.intersection([inset],[boxRing([x,y,width,depth])])) {
      pieces.push({ring:polygon.slice(0,-1).map(study.frame.world),
        bottom:deck+from,top:deck+to,colour,side})
    }
  }
  const n=Math.ceil(w/1.05)
  for(let i=1;i<n;i++)slab(left+w*i/n-.012,front+.18,.024,d-.36,0,.005,'#689480')
  for(let i=2;i<d-.3;i+=2)slab(left+.18,front+i-.012,w-.36,.024,0,.008,'#699983')
  if(!last){
    slab(left+.18,front+.18,.12,d-.36,0,.009,'#80765b')
    slab(left+w-.30,front+.18,.12,d-.36,0,.009,'#80765b')
    slab(left+.18,front+.18,w-.36,.09,.009,.016,'#85765a')
    return pieces
  }
  const centre=plan.hall[0]+plan.hall[2]/2
  const x=centre-1.97/2,y=plan.stair?plan.stair.y+.2:front+d*.5-1.1
  slab(x,y,1.97,2.2,0,.119,'#e3e3d3')
  for(let i=0;i<3;i++)slab(x+.085,y+.09+.68*i,1.80,.65,.119,.151,i===1?'#577c7b':'#476f71')
  slab(centre-.026,y+.08,.052,2.04,.151,.164,'#c8d3c7')
  return pieces
}

