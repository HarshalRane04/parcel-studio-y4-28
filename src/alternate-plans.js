// Two other spatial arrangements use the same wall, door and fixture records
// as the central-hall layout. A layout is emitted only as a complete stack.
const eps = 1e-5
const outer = .18, divider = .15, hall = 2.58, inner = .10
const rectArea = r=>r[2]*r[3]
const equal = (a,b)=>Math.abs(a-b)<eps

function createPlan(f,office,levels,mid,hallFront,hallBack,stairFor) {
  const p={rooms:[],fixtures:[],doors:[],walls:[],windows:[],office,
    hall:[mid-hall/2,hallFront,hall,hallBack-hallFront]}
  if (levels>1) {
    const stair=stairFor(f.top-f.bottom)
    // A compact return is kept over the same footprint on every level.
    stair.going=.27
    stair.run=(stair.count/2-1)*stair.going
    stair.landing=1.22
    stair.x=p.hall[0]
    stair.y=hallBack-stair.landing-stair.run
    stair.width=hall
    stair.hasUp=f.index<levels-1
    stair.hasDown=f.index>0
    if (stair.y-hallFront<1.25-eps) return null
    p.stair=stair
  }
  const [x,y]=p.hall
  if(f.index===0){
    const end=mid+.6
    p.walls.push({rect:[0,0,mid-.6,outer],kind:'outside'},
      {rect:[end,0,f.width-end,outer],kind:'outside'})
    p.doors.push({a:[mid-.6,outer],b:[end,outer],swing:[mid-.6,outer+1.2],kind:'entry'})
  } else {
    p.walls.push({rect:[0,f.front,f.width,outer],kind:'outside'})
    p.windows.push({a:[x+.52,y-outer/2],b:[x+hall-.52,y-outer/2],side:'front'})
  }
  return p
}

function conclude(plan,f) {
  plan.net=plan.rooms.reduce((sum,r)=>sum+r.net,0)
  plan.common=rectArea(plan.hall)
  plan.wallsAndThresholds=f.area-plan.net-plan.common
  f.plan=plan
}

// One compact studio or work suite with its entry on the left edge. A slider
// opens onto a clear aisle running across the front of the bathroom.
function suite(plan,id,x,y,w,d,frontWindow,backWindow) {
  const {office}=plan
  if(w<4.28-eps || d<4.28-eps || w*d<20.65 || w>9.5 || d>14)return false
  const room={id,name:(office?'Office ':'Studio ')+String(id).padStart(2,'0'),
    rect:[x,y,w,d],side:1,width:w,depth:d,label:[x+w*.52,y+Math.min(d*.46,3.2)]}
  const box=(u,v,a,b)=>[x+u,y+v,a,b]
  const furnish=(kind,u,v,a,b,height)=>plan.fixtures.push({kind,rect:box(u,v,a,b),height,room:id,side:1})
  const partition=(u,v,a,b)=>{plan.walls.push({rect:box(u,v,a,b),kind:'inside',room:id});return a*b}
  const at=d-2.04
  const sub=partition(0,at,1.65,inner)+partition(1.55,at+inner,inner,.24)+partition(1.55,at+1.14,inner,.90)
  room.bath=box(0,at+inner,1.55,1.94)
  room.bathArea=rectArea(room.bath)
  room.net=w*d-sub
  plan.doors.push({a:[x+1.60,y+at+.34],b:[x+1.60,y+at+1.14],swing:null,kind:'slider',slide:1})
  plan.doors.push({a:[x,y+.14],b:[x,y+1.04],swing:[x+.90,y+.14],kind:'unit'})
  furnish(office?'cabinet':'shower',.055,d-.87,1.42,.82,office?1.25:.032)
  furnish('wc',.11,d-1.32,.59,.39,.47)
  furnish('basin',.08,d-1.86,.48,.46,.78)
  furnish('counter',1.85,d-.58,Math.min(1.85,w-2.05),.58,.9)
  furnish(office?'desk':'bed',w-1.48,.14,1.41,office?.72:1.98,office?.74:.48)
  if(office)furnish('chair',w-1.02,1.03,.51,.47,.47)
  // A compact table with a clear route to the entrance and service room.
  if(d>=6.55) {
    furnish(office?'desk':'sofa',w-.83,Math.max(2.41,d-3.05),.75,1.69,office?.74:.71)
    furnish(office?'chair':'table',w-1.68,Math.max(2.7,d-2.73),.56,.76,office?.49:.4)
  } else furnish('table',1.28,.15,.88,.52,.74)
  if(frontWindow)plan.windows.push({a:[x+.94,y-outer/2],b:[x+w-.42,y-outer/2],side:'front'})
  if(backWindow)plan.windows.push({a:[x+1.96,y+d+outer/2],b:[x+w-.26,y+d+outer/2],side:'rear'})
  const right=x+w+outer/2
  plan.windows.push({a:[right,y+.43],b:[right,y+2.03],side:'right'},
    {a:[right,y+d-1.86],b:[right,y+d-.33],side:'right'})
  plan.rooms.push(room)
  return true
}

function hallWall(plan,x,start,end,doorStarts) {
  let cursor=start
  for (const y of doorStarts) {
    if (y>cursor)plan.walls.push({rect:[x,cursor,divider,y-cursor],kind:'partition'})
    cursor=y+.90
  }
  if (end>cursor)plan.walls.push({rect:[x,cursor,divider,end-cursor],kind:'partition'})
}

export function attemptSideCore(input,levels,stairFor) {
  const {width:w,back}=levels[0], office=input.use==='office'
  if(levels.some(f=>!equal(f.left,0)||!equal(f.width,w)||!equal(f.back,back)||!equal(f.area,f.width*f.depth)))return false
  const total=office?levels.length:input.units
  if(!Number.isInteger(total)||total<levels.length||total>2*levels.length)return false
  const partitions=total-levels.length
  const split=levels.slice().sort((a,b)=>b.depth-a.depth||a.index-b.index).slice(0,partitions)
  const complete=[]
  let id=1
  for(const f of levels) {
    const count=split.includes(f)?2:1
    const start=f.front+outer, end=f.back-outer
    const p=createPlan(f,office,levels.length,outer+hall/2,start,end,stairFor)
    if(!p)return false
    const x=outer+hall+divider, roomWidth=w-outer-x
    const roomDepth=(end-start-(count-1)*divider)/count
    const doorStarts=[]
    for(let i=0;i<count;i++){
      const y=start+i*(roomDepth+divider)
      if (p.stair && y+1.04>p.stair.y-.09+eps)return false
      if (!suite(p,id++,x,y,roomWidth,roomDepth,!i,i===count-1))return false
      doorStarts.push(y+.14)
      if(i)p.walls.push({rect:[x,y-divider,roomWidth,divider],kind:'partition'})
    }
    hallWall(p,outer+hall,start,end,doorStarts)
    p.walls.push({rect:[0,end,w,outer],kind:'outside'},
      {rect:[0,start,outer,end-start],kind:'outside'},
      {rect:[w-outer,start,outer,end-start],kind:'outside'})
    p.windows.push({a:[outer/2,start+.42],b:[outer/2,start+Math.min(2.61,end-start-.35)],side:'left'})
    p.variant='Side stair'
    complete.push(p)
  }
  complete.forEach((p,i)=>conclude(p,levels[i]))
  return true
}

// A notched court has two different room depths. The long west room opens
// behind the stair and the short room faces the court. Recognise the six
// vertices, including the re-entrant corner, before using this arrangement.
export function attemptCourt(input,levels,stairFor) {
  const {width:w,depth:d,ring}=levels[0],office=input.use==='office'
  if(!office&&input.units!==levels.length*2)return false
  const notch=ring.find(([x,y])=>x>eps&&x<w-eps&&y>eps&&y<d-eps)
  if(!notch)return false
  const [nx,ny]=notch
  const expected=[[0,0],[w,0],[w,ny],[nx,ny],[nx,d],[0,d]]
  if(levels.some(f=>f.ring.length!==6 || !expected.every(([x,y])=>f.ring.some(([u,v])=>equal(x,u)&&equal(y,v)))||
    !equal(f.area,w*ny+nx*(d-ny))))return false
  const left=nx-divider-hall, a=left-divider, aw=a-outer
  if(aw<2.63 || aw>5.8 || d-ny<3.35 || d-ny>9 || ny<5.68 || ny>10)return false
  const complete=[]
  for (const f of levels) {
    const p=createPlan(f,office,levels.length,left+hall/2,outer,ny-outer,stairFor)
    if(!p)return false
    const id=f.index*2+1
    if(!suite(p,id+1,nx,outer,w-nx-outer,ny-2*outer,true,true))return false
    const rect=[outer,outer,aw,d-2*outer]
    const extension=[a,ny,nx-outer-a,d-outer-ny]
    const wide={id,side:-1,name:(office?'Office ':'Studio ')+String(id).padStart(2,'0'),
      rect,extension,width:aw,depth:d-outer*2,label:[nx/2,ny+1.23]}
    const furnish=(kind,x,y,width,depth,height)=>p.fixtures.push({kind,rect:[x,y,width,depth],height,room:id,side:-1})
    const wall=(x,y,width,depth)=>{
      p.walls.push({rect:[x,y,width,depth],kind:'inside',room:id})
      return width*depth
    }
    const lost=wall(a-1.65,2.60,1.65,.1)+wall(a-1.65,4.64,1.65,.1)+
      wall(a-1.65,2.70,.1,.91)+wall(a-1.65,4.41,.1,.23)
    wide.net=rectArea(rect)+rectArea(extension)-lost
    wide.bath=[a-1.55,2.7,1.55,1.94]
    wide.bathArea=rectArea(wide.bath)
    p.rooms.unshift(wide)
    p.doors.push({a:[a,outer+.14],b:[a,outer+1.04],swing:[a-.90,outer+.14],kind:'unit'},
      {a:[a-1.6,3.61],b:[a-1.6,4.41],swing:null,kind:'slider'})
    furnish(office?'cabinet':'shower',a-1.49,2.75,1.43,.83,office?1.25:.032)
    furnish('wc',a-.69,3.66,.60,.39,.48)
    furnish('basin',a-.57,4.11,.51,.45,.78)
    furnish(office?'desk':'bed',outer+.04,.33,1.4,office?.74:1.99,office?.74:.48)
    if(office)furnish('chair',outer+.38,1.24,.5,.48,.48)
    furnish('counter',nx-outer-.58,ny+.26,.58,Math.min(2.12,d-ny-.7),.9)
    furnish(office?'desk':'sofa',outer+.09,d-2.26,.79,1.88,office?.74:.72)
    furnish(office?'chair':'table',outer+1.45,d-1.72,.61,.81,office?.46:.39)
    hallWall(p,a,outer,ny-outer,[outer+.14])
    hallWall(p,nx-divider,outer,ny-outer,[outer+.14])
    p.walls.push({rect:[0,outer,outer,d-2*outer],kind:'outside'},
      {rect:[0,d-outer,nx,outer],kind:'outside'},
      {rect:[w-outer,outer,outer,ny-2*outer],kind:'outside'},
      {rect:[a,ny-outer,w-a,outer],kind:'outside'},
      {rect:[nx-outer,ny,outer,d-ny-outer],kind:'outside'})
    p.windows.push({a:[.54,outer/2],b:[a-.34,outer/2],side:'front'},
      {a:[.72,d-outer/2],b:[nx-.64,d-outer/2],side:'rear'},
      {a:[outer/2,3.20],b:[outer/2,5.03],side:'left'},
      {a:[outer/2,d-2.64],b:[outer/2,d-.71],side:'left'},
      {a:[nx-outer/2,ny+.72],b:[nx-outer/2,d-.77],side:'right'})
    p.variant='Court stair'
    complete.push(p)
  }
  complete.forEach((p,i)=>conclude(p,levels[i]))
  return true
}

