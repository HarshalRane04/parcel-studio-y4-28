// Design marks, never a survey of existing trees. Keep the entire projected
// crown within one solved planting polygon. Avoid speculative off-site trees.
const cache = new WeakMap()
const distance = (p,a,b) => {
  const x=b[0]-a[0], y=b[1]-a[1]
  const f=Math.min(1,Math.max(0,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)))
  return Math.hypot(p[0]-a[0]-x*f,p[1]-a[1]-y*f)
}
export function clearance(point,ring) {
  let inside=false,nearest=Infinity
  const [x,y]=point
  for(let i=0;i<ring.length;i++){
    const a=ring[i], b=ring[(i+1)%ring.length]
    if ((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside
    nearest=Math.min(nearest,distance(point,a,b))
  }
  return inside ? nearest : -nearest
}
function sequence(seed){
  let state=seed>>>0
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
}
export function planting(design) {
  if(!design?.garden?.length||!design.floors?.length||design.permeable<10)return []
  if(cache.has(design))return cache.get(design)
  const trees=[], random=sequence(239)
  const limit=Math.min(19,Math.max(1,Math.round(design.permeable/29)))
  const candidates=[]
  for(const [idx,ring] of design.garden.slice(0,52).entries()) {
    if(ring.length<3)continue
    const xs=ring.map(a=>a[0]),ys=ring.map(a=>a[1])
    const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,d=Math.max(...ys)-y
    if(w<1.3||d<1.3)continue
    const trials=Math.min(100,Math.ceil(w*d/2))
    for(let i=0;i<trials;i++){
      const pos=[x+random()*w,y+random()*d]
      const room=clearance(pos,ring)
      if(room<.74)continue
      const radius=Math.min(.85+.71*random(),room-.09)
      if(design.floors.some(f=>clearance(pos,f.ring)>-radius-.32))continue
      if(design.siting?.accessRing && clearance(pos,design.siting.accessRing)>-radius-.1)continue
      candidates.push({pos,radius,idx,weight:radius+.43*random(),seed:Math.ceil(999*random())})
    }
  }
  for(const c of candidates.sort((a,b)=>b.weight-a.weight)) {
    if(trees.length===limit)break
    if(trees.some(t=>Math.hypot(c.pos[0]-t.pos[0],c.pos[1]-t.pos[1])<t.radius+c.radius+.76))continue
    trees.push(c)
  }
  cache.set(design,trees)
  return trees
}

const palettes = [
  ['#577d50','#6f945b','#80a864','#91b074'],
  ['#4b7050','#5e8550','#76a163','#83a860'],
  ['#668054','#7b985b','#91ad67','#a6b96a']
]
// Low-poly botanical silhouettes derived directly from the same radius used
// for containment. Overlapping crowns share one trunk and taper upwards.
export function treeFaces(tree,emit) {
  const {pos:[x,y],radius:r,seed}=tree
  const rand=sequence(seed), palette=palettes[seed%palettes.length]
  const angle=rand()*Math.PI*2
  const h=r*1.58+.44
  const point=(a,z)=>[x+.068*Math.cos(a),y+.068*Math.sin(a),z]
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3,b=a+Math.PI/3
    emit(point(a,.13),point(b,.13),point(a,h),'#715f44')
    emit(point(b,.13),point(b,h),point(a,h),'#806e50')
  }
  for(let j=0;j<4;j++) {
    const shift=j?.36*r:0, az=angle+j*2.0944, cx=x+shift*Math.cos(az), cy=y+shift*Math.sin(az)
    const width=j?.61*r:.68*r, base=h+r*(j?.14+rand()*.34:.72)
    const ring=(z,m)=>Array.from({length:8},(_,i)=>{
      const a=az+(i+rand()*.36)*Math.PI/4
      const len=width*m*(.78+rand()*.22)
      return [cx+len*Math.cos(a),cy+len*Math.sin(a),base+width*(z+(rand()-.5)*.23)]
    })
    const layers=[ring(-.72,.59),ring(-.15,1),ring(.53,.86),ring(.86,.47)]
    for(let i=0;i<8;i++){
      const k=(i+1)%8
      for(let n=0;n<3;n++){
        const lo=layers[n], hi=layers[n+1]
        emit(lo[i],lo[k],hi[i],palette[n+Math.round(rand())])
        emit(lo[k],hi[k],hi[i],palette[n+Math.round(rand())])
      }
      emit(layers[3][i],layers[3][k],[cx,cy,base+width*1.06],palette[3])
      emit(layers[0][k],layers[0][i],[cx,cy,base-width*.92],palette[0])
    }
  }
}

