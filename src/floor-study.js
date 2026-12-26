import {attemptSideCore,attemptCourt} from './alternate-plans.js'

// All geometry stays in metres. A drawing rotates the building to put the face
// closest in bearing to the selected frontage at the bottom. No rescaling,
// orthogonalisation of the outline or change to the legal calculation occurs.
const EPS = 1e-6
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const diff = (a, b) => [a[0] - b[0], a[1] - b[1]]
const magnitude = a => Math.hypot(...a)
const normalized = a => a.map(t => t / magnitude(a))
const signed = ring => ring.reduce((sum, a, i) => {
  const b = ring[(i + 1) % ring.length]
  return sum + a[0] * b[1] - a[1] * b[0]
}, 0) * .5
export const boxRing = ([x, y, w, d]) => [[x,y], [x+w,y], [x+w,y+d], [x,y+d]]
const measures = r => {
  const x = r.map(p => p[0]), y = r.map(p => p[1])
  return {left: Math.min(...x), right: Math.max(...x), front: Math.min(...y), back: Math.max(...y)}
}
function frameFor(input, ring) {
  const {plot, frontEdge: i = 0} = input
  const street = diff(plot[(i + 1) % plot.length], plot[i])
  const along = normalized(signed(plot) < 0 ? street.map(n => -n) : street)
  const align = ring.map((p, j) => diff(ring[(j + 1) % ring.length], p))
    .filter(edge => magnitude(edge) > EPS)
    .map(edge => {
      const u = normalized(edge)
      return {length: magnitude(edge), u, match: dot(u, along)}
    })
  // Use the long straight edges. A tiny corner clip should never set the axes.
  const longest = Math.max(...align.map(a => a.length))
  const best = align.filter(a => a.length >= longest * .18)
    .sort((a,b) => Math.abs(b.match) - Math.abs(a.match) || b.length - a.length)[0]
  const x = best.match < 0 ? best.u.map(n => -n) : best.u
  const y = [-x[1], x[0]]
  const ref = ring[0]
  const transform = p => [dot(diff(p, ref), x), dot(diff(p, ref), y)]
  const {left, front} = measures(ring.map(transform))
  const local = p => {
    const [u, v] = transform(p)
    return [u - left, v - front]
  }
  const world = ([u, v]) => [
    ref[0] + (u + left) * x[0] + (v + front) * y[0],
    ref[1] + (u + left) * x[1] + (v + front) * y[1]
  ]
  return {local, world, north: [x[1], y[1]], frontAlignment: Math.abs(best.match)}
}

const ext = .18, shared = .15, internal = .10, hall = 2.58
const widthOf = rect => rect[2] * rect[3]
const stairFor = rise => {
  const count = Math.ceil(rise / (.18 * 2)) * 2
  const run = (count / 2 - 1) * .275
  return {rise, count, step: rise / count, run, going: .275, landing: 1.25, flight: 1.22}
}

// A conservative two-sided access layout. Use it only when every floor can
// share the same core and all requested studios fit. No partial unit counts.
function fitPlan(input, design, levels, frame) {
  const original=centralHall(input,design,levels,frame)
  if(!original||frame.frontAlignment<.995||design.siting?.status==='fitted'||levels.some(f=>f.holes.length))return original
  const rise=levels[0].top-levels[0].bottom
  if(rise<2.7||rise>4.2||levels.some(f=>Math.abs(f.top-f.bottom-rise)>EPS))return original
  if(attemptSideCore(input,levels,stairFor)||attemptCourt(input,levels,stairFor))return ''
  return original
}

function centralHall(input, design, levels, frame) {
  if (levels.some(f => f.holes.length))
    return 'An internal opening cuts this floor. Place a core around the opening before assigning rooms.'
  if (levels.some(f => Math.abs(f.width * f.depth - f.area) > .00001 ||
      f.ring.some(([x,y]) => x > f.left + EPS && x < f.right - EPS && y > f.front + EPS && y < f.back - EPS)))
    return 'The outline turns or tapers. A rectangular room grid would cross the building edge.'
  const {width, depth} = levels[0]
  if (levels.some(f => Math.max(Math.abs(f.left), Math.abs(f.front),
      Math.abs(width - f.width), Math.abs(depth - f.depth)) > EPS))
    return 'The floors step back. The same stair and landing cannot be assumed to fit on every level.'
  if (frame.frontAlignment < .995 || design.siting?.status === 'fitted')
    return 'The entrance needs a layout tied to the tested approach. Only the measured shell is shown.'
  const office = input.use === 'office'
  const bays = office ? 1 : input.units / (2 * levels.length)
  if (!Number.isInteger(bays) || bays < 1 || bays > 4)
    return 'The requested unit count does not fit the tested room and hall arrangements on this footprint.'
  const roomWidth = (width - hall) / 2 - ext - shared
  const roomDepth = (depth - 2 * ext - (bays - 1) * shared) / bays
  if (roomWidth < 3.1 - EPS)
    return 'There is less than 3.1 m per room beside the hall and walls. A narrower layout needs a separate study.'
  if (roomDepth < 7.15 - EPS)
    return 'Each bay needs 7.15 m of clear depth for the entrance, wet room and living or work space.'
  if (roomWidth > 7.5 || roomDepth > 15)
    return 'The plate extends beyond the tested room sizes. Subdivide the floor before assigning rooms.'
  const rise = levels[0].top - levels[0].bottom
  if (levels.length > 1) {
    if (rise < 2.7 || rise > 4.2 || levels.some(f => Math.abs(f.top - f.bottom - rise) > EPS))
      return 'The floor heights need a separate stair design.'
    const stair = stairFor(rise)
    if (roomDepth - stair.run - stair.landing - 2.2 < 1.25)
      return 'The upper floors need a deeper common landing beside the studio entrances.'
  }
  for (const f of levels) draft(f, office, bays, roomWidth, roomDepth, levels.length)
  return ''
}

function draft(f, office, bays, roomWidth, roomDepth, count) {
  const {width: w, depth: d, index} = f
  const mid = w / 2, left = mid - hall / 2, right = mid + hall / 2
  const walls = [], doors = [], rooms = [], windows = [], fixtures = []
  const wall = (x,y,width,depth,kind='partition') => walls.push({rect:[x,y,width,depth],kind})
  const opening = (a,b,swing,kind) => doors.push({a,b,swing,kind})
  // The front entry is a gap in the exterior wall, including in the 3D cut.
  if (!index) {
    wall(0,0,mid-.6,ext,'outside')
    wall(mid+.6,0,mid-.6,ext,'outside')
    opening([mid-.6,ext],[mid+.6,ext],[mid-.6,ext+1.2],'entry')
  } else wall(0,0,w,ext,'outside')
  wall(0,d-ext,w,ext,'outside')
  wall(0,ext,ext,d-2*ext,'outside')
  wall(w-ext,ext,ext,d-2*ext,'outside')
  const hallRect = [left,ext,hall,d-2*ext]
  const stair = count > 1 ? stairFor(f.top-f.bottom) : null
  if (stair) {
    stair.x = left
    stair.y = d - ext - stair.run - stair.landing
    stair.width = hall
    stair.hasUp = index < count - 1
    stair.hasDown = index > 0
  }
  for (const side of [-1,1]) {
    const edge = side < 0 ? left : right
    const origin = edge + side * shared
    const X = u => origin + side * u
    let cursor = ext
    for (let k=0; k<bays; k++) {
      const y0 = ext + k * (roomDepth + shared)
      const Y = v => y0 + v
      const rect = (u,v,width,depth) => [Math.min(X(u),X(u+width)),Y(v),width,depth]
      const id = index * 2 * bays + 2*k + (side < 0 ? 1 : 2)
      const room = {id, name: (office ? 'Office ' : 'Studio ') + String(id).padStart(2,'0'),
        side, rect:rect(0,0,roomWidth,roomDepth), width:roomWidth, depth:roomDepth}
      const partition = (u,v,width,depth) => {
        const r = rect(u,v,width,depth)
        walls.push({rect:r,kind:'inside',room:id})
        return widthOf(r)
      }
      if (k) wall(Math.min(origin,X(roomWidth)),y0-shared,roomWidth,shared)
      wall(Math.min(edge,origin),cursor,shared,Y(1.23)-cursor)
      cursor = Y(2.13)
      opening([X(0),Y(1.23)],[X(0),Y(2.13)],[X(.9),Y(1.23)],'unit')
      // Sliding wet-room door keeps its clear route outside the service zone.
      const bath = rect(0,2.62,1.55,1.94)
      const lost = partition(0,2.52,1.55,internal) + partition(0,4.56,1.55,internal)
        + partition(1.55,2.52,internal,.98) + partition(1.55,4.3,internal,.36)
      opening([X(1.60),Y(3.5)],[X(1.60),Y(4.30)],null,'slider')
      room.bath = bath
      room.net = widthOf(room.rect) - lost
      room.bathArea = widthOf(bath)
      rooms.push(room)
      const furnish = (kind,u,v,width,depth,height) =>
        fixtures.push({kind,rect:rect(u,v,width,depth),height,room:id,side})
      furnish(office ? 'desk' : 'bed',roomWidth-1.4,.20,1.4,office?.76:2.02,office?.74:.48)
      if (office) furnish('chair',roomWidth-1,1.10,.50,.5,.48)
      furnish('counter',0,4.76,.58,1.75,.89)
      furnish('basin',.06,3.90,.48,.54,.78)
      furnish('wc',.13,3.53,.59,.33,.47)
      furnish(office?'cabinet':'shower',.06,2.68,1.39,.81,office?1.35:.035)
      furnish(office?'desk':'sofa',roomWidth-.83,roomDepth-1.98,.77,1.78,office?.74:.72)
      furnish(office?'chair':'table',roomWidth-1.79,roomDepth-1.46,.55,.72,office?.48:.38)
      // Window centrelines are also used by the exterior elevation.
      if (!k) windows.push({a:[X(.58),ext/2],b:[X(roomWidth-.36),ext/2],side:'front'})
      if (k===bays-1) windows.push({a:[X(.58),d-ext/2],b:[X(roomWidth-.36),d-ext/2],side:'rear'})
      const outside = side < 0 ? ext/2 : w-ext/2
      for (const [a,b] of [[.5,2.02],[2.87,4.02],[roomDepth-2.33,roomDepth-.37]])
        windows.push({a:[outside,Y(a)],b:[outside,Y(b)],side:side<0?'left':'right'})
    }
    wall(Math.min(edge,origin),cursor,shared,d-ext-cursor)
  }
  if (index) windows.push({a:[mid-.64,ext/2],b:[mid+.64,ext/2],side:'front'})
  const net = rooms.reduce((sum,r) => sum + r.net, 0)
  const common = widthOf(hallRect)
  f.plan = {walls,doors,rooms,windows,fixtures,hall:hallRect,stair,net,common,
    wallsAndThresholds: f.area - common - net, office}
}

export function buildFloorStudy(input, design) {
  if (!design?.floors?.length || !input?.plot?.length || (design.siting && design.siting.status !== 'fitted')) return null
  const frame = frameFor(input, design.floors[0].ring)
  const levels = design.floors.map((floor,index) => {
    const ring = floor.ring.map(frame.local)
    const holes = (floor.holes || []).map(r => r.map(frame.local))
    const b = measures(ring)
    return {index, ...b, ring, holes, width:b.right-b.left, depth:b.back-b.front,
      area:floor.area, bottom:floor.bottom, top:floor.top}
  })
  const reason = fitPlan(input,design,levels,frame)
  if(!reason)for(const f of levels)f.plan.rooms.sort((a,b)=>a.id-b.id)
  return {frame, levels, reason, gross:levels.reduce((sum,f) => sum + f.area,0),
    net:reason ? null : levels.reduce((sum,f) => sum + f.plan.net, 0),
    count:reason ? null : levels.reduce((sum,f) => sum + f.plan.rooms.length, 0)}
}

