const num = value => +value.toFixed(4)
const pts = p => p.map(num).join(' ')
const stroke = '#253f38'
const outline = '#677b72'
const sequence = r => 'M' + r.map(pts).join('L') + 'Z'
const segment = (a,b,color=stroke,w=.025,dash='') =>
  '<path d="M' + pts(a) + 'L' + pts(b) + '" stroke="' + color + '" stroke-width="' + w + '" fill="none"' + (dash ? ' stroke-dasharray="'+dash+'"' : '') + '/>'
const block = (r,fill,edge='none',size=.022,rx=0) =>
  '<rect x="'+num(r[0])+'" y="'+num(r[1])+'" width="'+num(r[2])+'" height="'+num(r[3])+'" rx="'+rx+'" fill="'+fill+'" stroke="'+edge+'" stroke-width="'+size+'"/>'
const text = (p,label,size,color=stroke,weight=600,anchor='middle',turn=0) =>
  '<text transform="translate('+pts(p)+') rotate('+turn+') scale(1 -1)" text-anchor="'+anchor+'" dominant-baseline="central" font-size="'+num(size)+'" fill="'+color+'" font-weight="'+weight+'">'+label+'</text>'
const arrow = (p,angle,color,s) => '<path transform="translate('+pts(p)+') rotate('+angle+') scale('+s+')" d="M0 0L-.085 -.23L0 -.177L.085 -.23Z" fill="'+color+'"/>'

function furniture({rect:r,kind,side}) {
  const [x,y,w,d] = r
  const fill = '#fdfbf4', line = '#95a498', ink = '#738a80'
  const box = (u,v,a,b,fill='#fffdf7') => block([x+u,y+v,a,b],fill,line,.019,.038)
  let svg = block(r,fill,ink,.022,kind==='counter'?0:.055)
  if (kind === 'bed') {
    svg += box(.09,.09,.54,.35)+box(w-.63,.09,.54,.35)
    svg += block([x+.045,y+.53,w-.09,d-.575],'#dfe6db',line,.02,.048)
    svg += segment([x+.05,y+.72],[x+w-.05,y+.72],line)
  } else if (kind === 'sofa') {
    svg += box(side===1?w-.17:.04,.12,.13,d-.24,'#e1e4d9')
    for (const v of [.11,d/2+.02]) svg += box(side===1?.046:.20,v,w-.25,d/2-.14)
  } else if (kind === 'counter') {
    if(w>d) svg+=box(.1,.08,.4,d-.16,'#e4ece9')+box(w-.54,.07,.46,d-.14,'#edece2')
    else svg+=box(.08,.1,w-.16,.4,'#e4ece9')+box(.07,d-.54,w-.14,.46,'#edece2')
    for(const shift of [.415,.2]){
      const [u,v]=w>d?[w-shift,d/2]:[w/2,d-shift]
      svg+='<circle cx="'+num(x+u)+'" cy="'+num(y+v)+'" r=".083" fill="none" stroke="'+ink+'" stroke-width=".017"/>'
    }
  } else if (kind==='shower') {
    svg += segment([x,y],[x+w,y+d],line,.016)+segment([x+w,y],[x,y+d],line,.016)
  } else if (kind === 'wc' || kind === 'basin') {
    svg += '<ellipse cx="'+num(x+w/2)+'" cy="'+num(y+d/2)+'" rx="'+num(w*.32)+'" ry="'+num(d*.30)+'" fill="#e7efea" stroke="'+ink+'" stroke-width=".02"/>'
  } else if (kind === 'desk') {
    svg += box(w*.24,d*.22,w*.52,d*.48,'#e7e8dd')
  }
  return svg
}

function stairs(s) {
  const {x,y,run,landing,width,going,flight,hasUp} = s
  const colour = '#798e85'
  let svg = block([x,y,width,run+landing],'#f2f0e5',colour,.025)
  for (const u of [x,x+width-flight]) {
    for (let i=0; i<s.count/2; i++) {
      const v = y+i*going
      svg += segment([u,v],[u+flight,v],colour,.022)
    }
  }
  svg += block([x+flight,y,width-2*flight,run],'#788c80')
  const a = x+flight/2, b = x+width-flight/2
  const v = y+run+landing/2
  svg += '<path d="M'+pts([a,y+.16])+'V'+num(v)+'H'+num(b)+'V'+num(y+.16)+'" fill="none" stroke="#9e5527" stroke-width=".039"/>'
  svg += arrow([hasUp?b:a,y+.14],180,'#9e5527',1.32)
  svg += text([x+width/2,y-.35],hasUp?'UP':'DOWN',.255,'#894a25',700)
  return svg
}

// Use free floor space for room labels. Test a small grid in local metres
// before reducing the type size. Doors, bathroom walls and furniture are
// obstacles, including the opening arc on the inside of an entrance.
export function roomLabel(p,room) {
  const [x,y,w,d]=room.rect
  const [prefX,prefY]=room.label??[x+w/2,y+Math.min(d-2.55,5.85)]
  const free=[room.rect]
  if(room.extension)free.push([x,room.extension[1],w+room.extension[2],room.extension[3]])
  const obstacles=[room.bath,...p.fixtures.filter(a=>a.room===room.id).map(a=>a.rect),
    ...p.walls.filter(a=>a.room===room.id).map(a=>a.rect),
    ...p.doors.filter(a=>a.kind==='unit').map(a=>[Math.min(a.a[0],a.swing[0]),a.a[1],.9,.9])]
  for(const size of [.36,.32,.28,.24,.195]) {
    const u=size*2.5,v=size*1.14
    let best=null
    const test=(cx,cy)=>{
      if(!free.some(([a,b,m,n])=>cx-u>a+.05&&cy-v>b+.05&&cx+u<a+m-.05&&cy+v<b+n-.05))return
      if(obstacles.some(([a,b,m,n])=>cx+u>a-.06&&cy+v>b-.06&&cx-u<a+m+.06&&cy-v<b+n+.06))return
      const score=Math.hypot(cx-prefX,cy-prefY)
      if(!best||score<best.score)best={cx,cy,size,score}
    }
    test(prefX,prefY)
    if(best)return best
    for(const [a,b,m,n] of free)for(let i=0;i<15;i++)for(let j=0;j<29;j++)test(a+m*(i+1)/16,b+n*(j+1)/30)
    if(best)return best
  }
  return null
}

function drawRooms(p,selected=null) {
  let svg = block(p.hall,'#ebeadf')
  for (const r of p.rooms) {
    svg += block(r.rect,r.side<0?'#e6eee4':'#f1e8d8') + block(r.bath,'#d4e2e1')
    if(r.extension)svg+=block(r.extension,'#e6eee4')
  }
  for (const f of p.fixtures) svg += furniture(f)
  for (const w of p.walls) svg += block(w.rect,stroke)
  for (const {a,b,swing,slide=-1} of p.doors) {
    if (!swing) {
      svg += segment([a[0],a[1]+slide*.76],[a[0],b[1]+slide*.76],'#4b7669',.047)
      svg += segment(a,b,outline,.019,'.055 .05')
      continue
    }
    const right = (b[0]-a[0])*(swing[1]-a[1])-(b[1]-a[1])*(swing[0]-a[0]) > 0
    const radius = num(Math.hypot(b[0]-a[0],b[1]-a[1]))
    svg += segment(a,swing,stroke,.045)
    svg += '<path d="M'+pts(b)+'A'+radius+' '+radius+' 0 0 '+(right?1:0)+' '+pts(swing)+'" fill="none" stroke="#6b7f74" stroke-width=".018"/>'
  }
  for (const {a,b} of p.windows) {
    svg += segment(a,b,'#fcfffb',.138)+segment(a,b,'#688e89',.027)
    svg += segment(a.map((v,i)=>(v+b[i])/2+(a[i]===b[i]?.08:0)),a.map((v,i)=>(v+b[i])/2-(a[i]===b[i]?.08:0)),stroke,.035)
  }
  if (p.stair) svg += stairs(p.stair)
  for (const room of p.rooms) {
    const label=roomLabel(p,room)
    if(label){
      const {cx,cy,size}=label
      svg+=text([cx,cy+size*.54],room.name,size,stroke,710)
      svg+=text([cx,cy-size*.56],room.net.toFixed(1)+' m²',size*.87,'#455e54',540)
    }
    if(selected!==null) {
      const active=selected===room.id
      svg+='<g class="floor-hit" data-room="'+room.id+'" aria-hidden="true" fill="'+(active?'#13765b':'transparent')+'" fill-opacity=".13" stroke="'+(active?'#12654d':'none')+'" stroke-width=".045">'
      for(const [a,b,m,n] of [room.rect,room.extension].filter(Boolean))
        svg+='<rect x="'+num(a)+'" y="'+num(b)+'" width="'+num(m)+'" height="'+num(n)+'"/>'
      svg+='</g>'
    }
  }
  return svg
}

function dimension(from,to,off,size,label,vertical=false) {
  const len = to-from
  const u = size / .32
  let svg = '<g transform="translate('+(vertical?pts([off,from]):pts([from,off]))+') rotate('+(vertical?90:0)+')">'
  svg += segment([0,0],[len,0],outline,.021*u)
  for (const s of [0,len]) {
    svg += segment([s,.12*u],[s,-.55*u],outline,.018*u)
    svg += segment([s-.084*u,-.084*u],[s+.084*u,.084*u],stroke,.041*u)
  }
  svg += text([len/2,.245*u],label,size,stroke,610)
  return svg+'</g>'
}

// SVG is self contained so downloaded drawings work offline and can be placed
// directly in an architect's review pack. Each axis uses the same metre scale.
export function floorPaperSize(f){
  const u=Math.max(f.width,f.depth)/10
  return {width:f.width+2.94*u,height:f.depth+2.63*u}
}

export function floorDrawing(study,index=0,selected=null) {
  const f = study.levels[index]
  const {left,right,front,back,width,depth,ring,holes,plan} = f
  const u = Math.max(width,depth) / 10
  const {width:drawingWidth,height:drawingHeight}=floorPaperSize(f)
  const viewBox = [left-1.64*u,-back-1.55*u,drawingWidth,drawingHeight].map(num).join(' ')
  const title = 'Level '+(index+1)+' · '+f.area.toFixed(2)+' m² gross · '+(plan?'illustrative layout':'measured outline')
  let svg = '<svg xmlns="http://www.w3.org/2000/svg" class="floor-drawing" viewBox="'+viewBox+'" role="img" aria-label="'+title+'" font-family="DM Sans,Arial,sans-serif" stroke-linejoin="round"><title>'+title+'</title>'
  svg += '<g transform="scale(1 -1)">'
  svg += '<path d="'+[ring,...holes].map(sequence).join('')+'" fill="'+(plan?'#fbfaf5':'#e4ede4')+'" fill-rule="evenodd" stroke="'+stroke+'" stroke-width="'+(plan?.025:.06*u)+'"/>'
  if (plan) {
    svg += drawRooms(plan,selected)
    const entry = plan.doors.find(d=>d.kind==='entry')
    if(entry) {
      const x = (entry.a[0]+entry.b[0])/2
      svg += arrow([x,-.10],0,'#ad6124',1.7)
      svg += text([x,-.68],'ENTRY',.255,'#934c1c',750)
    }
  } else {
    // Label the actual boundary segments, never a fictitious rectangle.
    const ccw = ring.reduce((a,p,i)=>a+p[0]*ring[(i+1)%ring.length][1]-p[1]*ring[(i+1)%ring.length][0],0)>0?1:-1
    if (ring.length<=16) for (let i=0; i<ring.length; i++) {
      const [x,y]=ring[i], [x2,y2]=ring[(i+1)%ring.length]
      const vx=x2-x, vy=y2-y, length=Math.hypot(vx,vy)
      if(length<2.4*u)continue
      const a = Math.atan2(vy,vx)*180/Math.PI
      const p = [(x+x2)/2-ccw*vy*.32*u/length,(y+y2)/2+ccw*vx*.32*u/length]
      svg += text(p,length.toFixed(2)+' m',.257*u,'#416959',600,'middle',a>90?a-180:a< -90?a+180:a)
    }
    for(const h of holes) svg += '<path d="'+sequence(h)+'" fill="none" stroke="#985f38" stroke-width="'+(.05*u)+'" stroke-dasharray="'+.18*u+' '+.1*u+'"/>'
  }
  svg += dimension(left,right,back+.79*u,.315*u,width.toFixed(2)+' m')
  svg += dimension(front,back,left-.79*u,.315*u,depth.toFixed(2)+' m',true)
  const [nx,ny] = study.frame.north
  const bearing = Math.atan2(-nx,ny)*180/Math.PI
  svg += '<g transform="translate('+pts([right+.72*u,back+.78*u])+') scale('+u+')">'
  svg += text([0,.40],'N',.24)
  svg += '<g transform="rotate('+bearing+')"><path fill="#214e43" d="M0 .25L-.15 -.26L0 -.16L.15 -.26Z"/></g></g>'
  return svg + '</g></svg>'
}

