// True orthographic architectural drawing. In the plate frame x follows the
// front edge and y points into the lot. There is no perspective scale change.
import clipping from 'polygon-clipping'
import {finishFor} from './materials.js'
import {elevationFaces,roofDetails,roofInset,cutawayParts,setbackWell} from './architecture.js'
import {planting} from './landscape.js'
import {buildFloorStudy} from './floor-study.js'

const fmt = n=>String(+n.toFixed(3))
const pair = p=>p.map(fmt).join(' ')
const attr = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const signed = points=>points.reduce((n,p,i)=>{
  const [x,y]=points[(i+1)%points.length]
  return n+p[0]*y-p[1]*x
},0)
const tint=(hex,r)=>{
  if(r===1)return hex
  return '#'+hex.slice(1).match(/../g).map(a=>Math.max(0,Math.min(255,Math.round(parseInt(a,16)*r))).toString(16).padStart(2,'0')).join('')
}
function bounds(pts) {
  const ax=pts.map(p=>p[0]),ay=pts.map(p=>p[1])
  return [Math.min(...ax),Math.min(...ay),Math.max(...ax),Math.max(...ay)]
}
const camera = (x,y,z)=>[.8*x+.6*y, .36*x-.48*y-.8*z]
const path = points=>'M'+points.map(pair).join('L')+'Z'
const polygon=(points,col,border,width,extra='')=>'<path d="'+path(points)+'" fill="'+col+'"'+
  (border?' stroke="'+border+'" stroke-width="'+width+'"':'')+extra+'/>'
const wire=(a,b,c,w=.028,dash='')=>'<path d="M'+pair(a)+'L'+pair(b)+'" fill="none" stroke="'+c+'" stroke-width="'+w+'"'+
  (dash?' stroke-dasharray="'+dash+'"':'')+'/>'
function sideVisible(r,i) {
  const s=Math.sign(signed(r))
  const [a,b]=r[i],[x,y]=r[(i+1)%r.length]
  return s*(.8*(x-a)+.6*(y-b))>.000001
}
function block(r,base,top,fill,wall,edge,weight=.019,holes=[]) {
  const a=r.map(([x,y])=>camera(x,y,base)), b=r.map(([x,y])=>camera(x,y,top))
  let svg=''
  if(top>base)for(let i=0;i<r.length;i++){
    if(!sideVisible(r,i))continue
    const j=(i+1)%r.length
    svg+=polygon([a[i],a[j],b[j],b[i]],tint(wall,Math.abs(r[j][0]-r[i][0])<.01?.81:1),edge,weight)
  }
  if (holes.length){
    const loops=[b,...holes.map(h=>h.map(([x,y])=>camera(x,y,top)))]
    svg+='<path fill-rule="evenodd" d="'+loops.map(path).join('')+'" fill="'+fill+'" stroke="'+edge+'" stroke-width="'+weight+'"/>'
  }else svg+=polygon(b,fill,edge,weight)
  return svg
}

// Draw true 3D walls and floor components, culling the back faces. Quantize
// only the final print coordinates to a millimetre.
function model(study,d,frame,mini) {
  const finish=finishFor(d.id)
  const local=frame.local
  let svg=''
  for(const [index,f] of d.floors.entries()) {
    const r=f.ring.map(local)
    svg+='<g id="level-'+(index+1)+'">'
    const sides=elevationFaces(f,finish,study,index).filter(face=>sideVisible(r,face.i))
    const depth=({i})=>{
      const a=r[i],b=r[(i+1)%r.length]
      return .6*(a[0]+b[0])-.8*(a[1]+b[1])
    }
    for(const face of sides.sort((a,b)=>depth(a)-depth(b))){
      const {i}=face,p=r[i],q=r[(i+1)%r.length]
      const shape=[camera(...p,f.bottom),camera(...q,f.bottom),camera(...q,f.top),camera(...p,f.top)]
      const tone=Math.abs(q[0]-p[0])<Math.abs(q[1]-p[1])?.8:1
      svg+=polygon(shape,tint(finish.wall,tone))
      if (!mini) {
        for (const {points,c} of face.items) {
          const poly=points.map(([e,n,z])=>camera(...local([e,n]),z))
          const fill=tint(c,tone)
          svg+=polygon(poly,fill,fill,.013)
        }
      } else {
        for(const {points,c} of face.items){
          if(!['#f4eddc','#386463','#4a7270','#cc935b','#203f3d'].includes(c))continue
          svg+=polygon(points.map(([e,n,z])=>camera(...local([e,n]),z)),tint(c,tone))
        }
      }
      svg+=polygon(shape,'none',finish.trim,mini?.059:.032)
    }
    const inset=index===d.floors.length-1?roofInset(f):setbackWell(study,index)?.map(frame.world)
    const top=r.map(([x,y])=>camera(x,y,f.top))
    if(f.holes?.length)svg+=block(r,f.top,f.top,finish.roof,finish.wall,finish.trim,.035,f.holes.map(h=>h.map(local)))
    else svg+=polygon(top,inset?'#f4efdc':finish.roof,finish.trim,mini?.07:.036)
    if(inset){
      const cap=inset.map(local)
      const hole=cap.map(([x,y])=>camera(x,y,f.top))
      const base=cap.map(([x,y])=>camera(x,y,f.top-.23))
      svg+=polygon(hole,'#b3bcae',finish.trim,.016)
      svg+=polygon(base,finish.roof,finish.trim,.016)
      if(!mini)for(const part of roofDetails(study,index))
        svg+=block(part.ring.map(local),part.bottom,part.top,part.colour,part.side,part.side,0)
    }
    if(inset){
      // The near coping occludes the lower edge of the recessed deck.
      const rim=top.map(pair).join('L'),inner=inset.map(p=>pair(camera(...local(p),f.top))).join('L')
      svg+='<path d="M'+rim+'ZM'+inner+'Z" fill-rule="evenodd" fill="#f4efdc" stroke="'+finish.trim+'" stroke-width=".021"/>'
    }
    svg+='</g>'
  }
  return svg
}

function tree(t,frame) {
  const [x,y]=frame.local(t.pos),r=t.radius
  const pt=camera(x,y,0),h=r*1.58+.44
  const [a,b]=camera(x,y,h+r*.63)
  const stems=[[-.39,.06],[.3,.16],[.11,-.53]]
  let svg=wire(pt,[a,b],'#846541',.105)
  const c=t.seed%2?['#628966','#8fa866','#afc078']:['#557d5a','#85a267','#9bb570']
  for(const [i,[u,v]] of stems.entries()){
    const cx=a+r*u,cy=b+r*v
    const crown=Array.from({length:8},(_,j)=>{
      const angle=(j+i*.26)*Math.PI/4
      return [cx+r*.61*Math.cos(angle),cy+r*.68*Math.sin(angle)]
    })
    svg+=polygon(crown,c[i],i===1?'#739157':'#638858',.018)
    svg+=polygon([crown[2],crown[1],crown[0],crown[6],[cx-.04,cy+.11]],'#325b42',null,0,' opacity=".15"')
  }
  return svg
}

function dimension(a,b,actualLength) {
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
  const size=.57, x=(a[0]+b[0])/2,y=(a[1]+b[1])/2
  let svg='<g id="frontage" transform="translate('+pair([x,y])+') rotate('+fmt(Math.atan2(dy,dx)*180/Math.PI)+')">'
  const h=len/2,ink='#825937'
  for (const end of [-h,h]){
    svg+=wire([end,-.78],[end,.24],ink,.038)
    svg+=wire([end-.16,.18],[end+.16,-.18],ink,.061)
    svg+=wire([end,0],[Math.sign(end)*1.55,0],ink,.04)
  }
  svg+='<text x="0" y=".2" fill="'+ink+'" text-anchor="middle" font-size="'+size+'" font-family="Arial,sans-serif" font-weight="bold">'+
    actualLength.toFixed(2)+' m</text></g>'
  return svg
}
function sizeFor([x,y,right,bottom],margin) {
  return [x-margin,y-margin,right-x+margin*2,bottom-y+margin*2].map(fmt).join(' ')
}

export function massingDrawing(input,d,{mini=false,dimensioned=false,study=buildFloorStudy(input,d)}={}) {
  if(!study)return ''
  const {frame}=study
  const site=input.plot.map(frame.local), siteTop=site.map(([x,y])=>camera(x,y,0))
  const plans=d.floors.flatMap(f=>f.ring.map(p=>camera(...frame.local(p),f.top)))
  const base=mini?-.29:-.59
  const edges=[...plans,...siteTop,...site.map(([x,y])=>camera(x,y,base))]
  const trees=mini?[]:planting(d)
  for (const t of trees){
    const [x,y]=camera(...frame.local(t.pos),2.21*t.radius+.44)
    edges.push([x-1.15*t.radius,y-1.34*t.radius],[x+1.15*t.radius,y+t.radius])
  }
  const view=sizeFor(bounds(edges),mini?.8:1.73)
  const dim=mini?'width="240" height="176"':'width="1520" height="1160"'
  let svg='<svg xmlns="http://www.w3.org/2000/svg" '+dim+' viewBox="'+view+'" role="img" aria-label="'+attr(d.name)+' on the study parcel" stroke-linejoin="round" stroke-linecap="round">'
  svg+='<title>'+attr(d.name)+' · '+d.gfa.toFixed(1)+' m²</title>'
  svg+='<g id="land">'+block(site,base,0,'#f7ecd3','#d9c7a6','#a5916a',.035,(input.holes||[]).map(h=>h.map(frame.local)))
  for(const r of d.garden||[])svg+=polygon(r.map(p=>camera(...frame.local(p),.001)),'#c7d3aa')
  svg+=polygon(siteTop,'none','#b48243',.058)
  const a=site[input.frontEdge],b=site[(input.frontEdge+1)%site.length]
  if(a&&b){
    svg+=wire(camera(...a,0),camera(...b,0),'#ab7027',mini?.17:.13)
    if(dimensioned&&frame.frontAlignment>.999)svg+=dimension(camera(a[0],a[1]-1.12,base),camera(b[0],b[1]-1.12,base),Math.hypot(a[0]-b[0],a[1]-b[1]))
  }
  svg+='</g>'
  if(!mini){
    // A clipped cast shadow anchors the envelope on the modeled plot.
    const pieces=[]
    for (const level of study.levels){
      const ring=level.ring
      const offset=([x,y])=>[x+level.top*.42,y+level.top*.28]
      for (let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length]
        if(Math.abs((a[1]-b[1])*.42-(a[0]-b[0])*.28)<1e-6)continue
        pieces.push([[a,b,offset(b),offset(a)]])
      }
    }
    if(pieces.length&&pieces.length<50){
      try{
        const shade=clipping.intersection([site,...(input.holes??[]).map(h=>h.map(frame.local))],clipping.union(...pieces))
        const shapes=shade.flatMap(p=>p.map(r=>path(r.slice(0,-1).map(([x,y])=>camera(x,y,0)))))
        svg+='<path d="'+shapes.join('')+'" fill="#475738" fill-rule="evenodd" opacity=".19"/>'
      }catch{ /* A contact shadow is optional on complex imported outlines. */ }
    }
  }
  const mid=study.levels[0].width*.30-study.levels[0].depth*.4
  const behind=t=>{const [x,y]=frame.local(t.pos);return .6*x-.8*y<mid}
  for (const item of trees) {
    const [x,y]=camera(...frame.local(item.pos),0)
    svg+='<ellipse cx="'+fmt(x)+'" cy="'+fmt(y)+'" rx="'+fmt(item.radius*.97)+'" ry="'+fmt(item.radius*.56)+'" fill="#426637" opacity=".17"/>'
  }
  for (const t of trees.filter(behind))svg+=tree(t,frame)
  svg+='<g id="proposal">'+model(study,d,frame,mini)+'</g>'
  for (const t of trees.filter(t=>!behind(t)))svg+=tree(t,frame)
  if(mini)svg=svg.replace(/ id="[^"]*"/g,'')
  return svg+'</svg>'
}

// A simple centre-depth sort lets a bed hide its pillows and a long wall
// cover furniture in front of it. Use the separating axes of the real boxes
// wherever their screen projections can overlap. The eye is at (+x,-y,+z).
function visibleOrder(parts) {
  const objects=parts.map(part=>{
    const [x,y,right,back]=bounds(part.ring)
    const extent=bounds(part.ring.flatMap(([u,v])=>[camera(u,v,part.bottom),camera(u,v,part.top)]))
    const depth=.6*(x+right)-.8*(y+back)+.75*(part.top+part.bottom)
    return {part,x,y,right,back,extent,depth,before:new Set()}
  }).sort((a,b)=>a.depth-b.depth)
  const behind=(a,b)=>a.right<=b.x+1e-7||a.y>=b.back-1e-7||a.part.top<=b.part.bottom+1e-7
  for(let i=0;i<objects.length;i++)for(let j=i+1;j<objects.length;j++){
    const a=objects[i],b=objects[j]
    const [x,y,right,back]=a.extent,[u,v,r,s]=b.extent
    if(x>=r||u>=right||y>=s||v>=back)continue
    if(behind(a,b)===behind(b,a))continue
    if(behind(a,b))b.before.add(a)
    else a.before.add(b)
  }
  const ordered=[]
  while(objects.length){
    // Three edges meeting in a corner can form a cycle at finite precision.
    const index=Math.max(0,objects.findIndex(item=>!item.before.size))
    const [item]=objects.splice(index,1)
    ordered.push(item.part)
    for(const other of objects)other.before.delete(item)
  }
  return ordered
}

export function floorAxonometric(study,index) {
  const f=study.levels[index]
  if(!f?.plan)return ''
  const pieces=cutawayParts(study,index).map(p=>({
    ...p,ring:p.ring.map(study.frame.local),holes:p.holes.map(h=>h.map(study.frame.local)),
  }))
  const frame=bounds(f.ring.flatMap(([x,y])=>[camera(x,y,f.bottom-.25),camera(x,y,f.bottom+1.85)]))
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="1120" viewBox="'+sizeFor(frame,.58)+'" role="img" aria-label="Level '+(index+1)+' in cutaway" stroke-linejoin="round">'
  const slab=pieces.shift()
  const layer=p=>block(p.ring,p.bottom,p.top,p.colour,p.side,p.ink,.018,p.holes)
  // An isolated slab has no storey beneath it. Look into the stairwell
  // through its true upper edge so a lower tread cannot extend below the cut.
  const lower=pieces.filter(p=>p.top<f.bottom)
  if(lower.length&&slab.holes.length){
    const opening=slab.holes.at(-1).map(([x,y])=>camera(x,y,slab.top))
    const name='stairwell-'+index
    svg+='<defs><clipPath id="'+name+'"><path d="'+path(opening)+'"/></clipPath></defs>'
    svg+=polygon(opening,'#909e91')
    svg+='<g clip-path="url(#'+name+')">'
    for(const p of visibleOrder(lower))svg+=layer(p)
    svg+='</g>'
  }
  svg+=layer(slab)
  const furniture=pieces.filter(p=>p.top>=f.bottom)
  const finishes=furniture.filter(p=>p.top<=f.bottom+.18)
  for(const p of finishes)svg+=layer(p)
  const fixtures=furniture.filter(p=>!finishes.includes(p))
  for(const p of visibleOrder(fixtures))svg+=layer(p)
  return svg+'</svg>'
}

