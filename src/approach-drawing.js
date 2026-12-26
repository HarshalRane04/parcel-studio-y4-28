// A pair of north-up drawings of the *same* measured comparison extent.
// Only the redistributable Overture extract is drawn in the static story.
// Neither the additional city inventory nor assumed road limits are traced.
export function approachDrawing(site,buildings,layout) {
  const xs=site.plot.map(p=>p[0]),ys=site.plot.map(p=>p[1])
  const left=(Math.max(...xs)+Math.min(...xs))/2-27
  const top=(Math.max(...ys)+Math.min(...ys))/2+22.5
  const pt=([x,y])=>[x-left,top-y].map(n=>+n.toFixed(4))
  const points=ring=>ring.map(p=>pt(p).join(' ')).join('L')
  const path=ring=>'M'+points(ring)+'Z'
  const nearby=buildings.filter(b=>{
    const x=b.ring.map(p=>p[0]),y=b.ring.map(p=>p[1])
    return Math.min(...x)<left+54&&Math.max(...x)>left&&Math.min(...y)<top&&Math.max(...y)>top-45
  })
  const existing=nearby.map(b=>[b.ring,...(b.holes??[])].map(path).join(''))
  const p=site.plot, edge=layout.gate==='main'?site.frontEdge:site.secondRoad.edge
  const name=layout.gate==='main'?'Main road':'Assumed side gate'
  const [x,y]=pt(layout.gatePoint)
  const gateEdge=points([p[edge],p[(edge+1)%p.length]])
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1296" height="1080" viewBox="0 0 54 45" role="img" aria-label="${name} approach for ${layout.unitsRequested===1?'one home':'two homes'}" stroke-linejoin="round">
<title>Lat Phrao 71 · ${name}. Mapped roofs from Overture Maps and OpenStreetMap contributors.</title>
<defs>
  <pattern id="hatch" width="1.1" height="1.1" patternUnits="userSpaceOnUse" patternTransform="rotate(36)">
    <rect width="1.1" height="1.1" fill="#d1d9ce"/><path d="M0 0V1.1" stroke="#adbbaa" stroke-width=".2"/>
  </pattern>
  <clipPath id="site"><path d="${path(p)}"/></clipPath>
</defs>
<rect width="54" height="45" fill="#f4f5ee"/>
<path d="${path(p)}" fill="#fff9e8"/>
<g id="mapped-roofs" fill="#e2e7df" stroke="#c1cbbd" stroke-width=".14" fill-rule="evenodd">
  ${existing.map(s=>'<path d="'+s+'"/>').join('')}
</g>
<g id="kept" clip-path="url(#site)" fill="url(#hatch)" stroke="#77897a" stroke-width=".17" fill-rule="evenodd">
  ${existing.map(s=>'<path d="'+s+'"/>').join('')}
</g>
<path d="${path(p)}" stroke="#627468" stroke-width=".21" fill="none"/>
<path d="M${gateEdge}" stroke="#ae6229" stroke-width=".48"/>
<path d="${path(layout.approachRing)}" stroke="#af622a" stroke-width=".14" fill="#f4b46d"/>
<path d="M${points(layout.path)}" stroke="#995525" stroke-dasharray=".5 .35" fill="none" stroke-width=".19"/>
<path d="${path(layout.worldRing)}" fill="#216552" stroke="#143e34" stroke-width=".26"/>
<circle cx="${x}" cy="${y}" r=".9" stroke="#83431a" stroke-width=".2" fill="#fff8e2"/>
<circle cx="${x}" cy="${y}" r=".44" fill="#ae6229"/>
<g id="measure" fill="#234b3c" font-family="Arial,sans-serif" font-weight="bold" font-size="1.89">
  <text text-anchor="middle" x="3.5" y="3.5">N</text>
  <path d="M3.5 4.1L4.45 7.45L3.5 6.83L2.55 7.45Z"/>
  <text x="1.9" y="41.5">5 m</text>
  <path stroke="#234b3c" fill="none" d="M2 42.2V43H7V42.2" stroke-width=".24"/>
</g>
</svg>`
}
