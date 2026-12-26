// Comparison drawings share a single pixels-per-metre ratio. Different
// parcels are centred separately, never superimposed as if they coincided.
import {sameBoundary,esc} from './review-core.js'
const round=n=>Number(n.toFixed(3))
const extent=plot=>{
  if(!plot?.length)return null
  const xs=plot.map(p=>p[0]),ys=plot.map(p=>p[1])
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys)
  return {x:(minX+maxX)/2,y:(minY+maxY)/2,width:maxX-minX,height:maxY-minY}
}
function diagram(item,other,scale,w,h,variant='A'){
  const geo=item.geometry,box=extent(geo?.plot)
  if(!box)return '<div class="rv-no-map">Boundary drawing unavailable</div>'
  const xy=([x,y])=>[round(w/2+(x-box.x)*scale),round(h/2-(y-box.y)*scale)].join(' ')
  const path=r=>r?.length?'M'+r.map(xy).join('L')+'Z':''
  const ink=(r,c,stroke,width=.85,more='')=>r?.length?
    '<path d="'+r.map(path).join('')+'" fill-rule="evenodd" fill="'+c+'" stroke="'+stroke+'" stroke-width="'+width+'" '+more+'/>':''
  const edge=(i,colour,width)=>Number.isInteger(i)&&geo.plot[i]?'<path d="M'+xy(geo.plot[i])+'L'+xy(geo.plot[(i+1)%geo.plot.length])+'" stroke="'+colour+'" stroke-width="'+width+'"/>':''
  const proposal=(g,id)=>{
    if(!g.plate?.length)return ''
    const a=id==='A',tint=a?'#157055':'#ce6a28',edge=a?'#155c48':'#a94e12'
    const dash=other&&!a?'stroke-dasharray="5 2.5"':''
    return ink([g.approach],tint,edge,1,'fill-opacity=".55"')+
      ink([g.plate,...g.voids],tint,edge,other?2.2:1.3,'fill-opacity="'+(other?'.28':'.68')+'" '+dash)
  }
  const ruler=[.1,.2,.5,1,2,5,10,20,50,100,200,500].filter(n=>n*scale<=w*.21).at(-1)??.1
  let s='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(other?'Footprint overlay, A and B':item.idea+' · option '+variant)+'" stroke-linejoin="round" font-family="Arial,sans-serif">'
  s+=ink([geo.plot,...geo.holes],'#fcf9ea','#748773',1.2)
  for(const r of geo.mapped)s+=ink([r],'#d9dfd4','#a6b09f')
  for(const r of geo.retained)s+=ink([r],'#a8b7ab','#6c8071')
  if(other)for(const r of other.geometry.retained){
    if(!geo.retained.some(q=>path(q)===path(r)))s+=ink([r],'#bbc6bf','#55655e',1.15,'stroke-dasharray="3 2"')
  }
  s+=ink([geo.plot,...geo.holes],'none','#667b63',1)
  s+=edge(geo.edge,'#435745',2.6)+edge(geo.second,'#74879a',2.5)
  s+=proposal(geo,variant)
  if(other)s+=proposal(other.geometry,'B')
  s+='<g fill="#28483d" transform="translate(14 '+(h-12)+')"><path d="M0 -5V0H'+round(ruler*scale)+'v-5" fill="none" stroke="#28483d" stroke-width="1.5"/>'+
    '<text y="-9" font-size="11">'+ruler+' m</text></g><g transform="translate('+(w-18)+' 20)" fill="#29463e"><text font-size="10" text-anchor="middle">N</text><path d="M0 4L4 18L0 15L-4 18Z"/></g>'
  return s+'</svg>'
}
export function reviewGraphic(a,b=null,overlay=true) {
  const paired=!!b,merged=paired&&overlay&&sameBoundary(a,b)
  const width=paired&&!merged?240:444,height=254
  const boxes=[a,b].filter(Boolean).map(x=>extent(x.geometry?.plot)).filter(Boolean)
  const scale=Math.min(...boxes.map(r=>Math.min((width-48)/r.width,(height-46)/r.height)))
  if(!boxes.length)return '<p class="rv-no-map">The map is unavailable for this record. Check the parcel evidence.</p>'
  return '<div class="rv-graphic">'+diagram(a,merged?b:null,scale,width,height)+
    (paired&&!merged?diagram(b,null,scale,width,height,'B'):'')+'</div>'
}
