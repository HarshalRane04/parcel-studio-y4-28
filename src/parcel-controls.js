import polygonClipping from 'polygon-clipping';
const area=ring=>Math.abs(ring.reduce((s,p,i)=>{const q=ring[(i+1)%ring.length];return s+p[0]*q[1]-q[0]*p[1];},0))/2;
function bounds(ring){return ring.reduce(([l,b,r,t],[x,y])=>[Math.min(l,x),Math.min(b,y),Math.max(r,x),Math.max(t,y)],[Infinity,Infinity,-Infinity,-Infinity]);}
let cachedBuildings,cachedIndex;const memo=new Map();
export function intersectingBuildings(plot,holes,buildings){
  if(plot.length<3)return [];
  if(cachedBuildings!==buildings){cachedBuildings=buildings;cachedIndex=buildings.map(record=>({record,box:bounds(record.ring)}));memo.clear();}
  const key=JSON.stringify([plot,holes]);if(memo.has(key))return memo.get(key);
  const [l,b,r,t]=bounds(plot),matches=[];
  for(const {record,box} of cachedIndex){
    if(box[0]>r||box[2]<l||box[1]>t||box[3]<b)continue;
    try{
      const intersection=polygonClipping.intersection([plot,...holes],[record.ring,...(record.holes??[])]);
      const overlap=intersection.reduce((s,[outer,...voids])=>s+area(outer)-voids.reduce((n,p)=>n+area(p),0),0);
      if(overlap>.05)matches.push({record,overlap});
    }catch{ /* Invalid draft geometry is handled by the main solver. */ }
  }
  matches.sort((a,b)=>b.overlap-a.overlap);
  if(memo.size>20)memo.clear();memo.set(key,matches);return matches;
}
const shortId=id=>id.startsWith('bma-2568-')?'BMA '+id.slice(9):id.slice(0,8);
const fmt=(v)=>Number.isFinite(v)?v.toLocaleString('en-GB',{maximumFractionDigits:2}):'Unknown';
export function createParcelControls(host,{change,importRetained}){
  const section=document.createElement('div');section.className='parcel-more';
  section.innerHTML='<div id="corner-fields" hidden><label for="second-edge" class="field-label">Second street edge</label><select id="second-edge"></select><label for="second-width" class="field-label">Second road width (m)</label><input type="number" id="second-width" step=".05" min=".1" max="200"><label class="field-label" for="second-status">Second frontage evidence</label><select id="second-status"><option value="unknown">Unknown legal status</option><option value="assumed">Assumed public road</option><option value="private">Private access</option><option value="registered" disabled>Street register only</option></select><p class="field-hint" id="corner-note"></p></div><details id="retained-map-details"><summary>Located retained buildings</summary><p class="field-hint">Choose a footprint to test keeping it. Its mapped outline is a scenario input. Verify walls, height, gross floor area and rights on site.</p><label class="field-label" for="retain-select">Intersecting mapped footprints</label><select id="retain-select"></select><div class="edit-actions"><button type="button" id="retain-add">Keep selected footprint</button><button type="button" id="retain-import">Import building outline</button></div><div id="retain-list"></div><label class="check-field"><input type="checkbox" id="retain-gfa-known"> I have checked the total retained floor area</label></details>';
  host.append(section);
  const el=id=>section.querySelector('#'+id);
  let current,mapped=[],sig=null;
  el('second-edge').onchange=e=>change(s=>{
    const selected=e.target.value;
    if(selected===''){s.secondRoad=null;return;}
    const ix=Number(selected);
    s.secondRoad={edge:ix,width:s.secondRoad?.width??s.roadWidth??5,status:'unknown',name:''};
    if(s.waterEdge===ix)s.waterEdge=null;
  });
  el('second-width').oninput=e=>{const width=e.target.value===''?null:e.target.valueAsNumber;change(s=>{if(s.secondRoad)s.secondRoad={...s.secondRoad,width,status:s.secondRoad.status==='registered'?'assumed':s.secondRoad.status};});};
  el('second-status').onchange=e=>change(s=>{if(s.secondRoad)s.secondRoad={...s.secondRoad,status:e.target.value};});
  el('retain-gfa-known').onchange=e=>change(s=>{s.retainedGfaConfirmed=e.target.checked;});
  el('retain-import').onclick=importRetained;
  el('retain-add').onclick=()=>{
    const selected=mapped.find(m=>m.record.id===el('retain-select').value);
    if(!selected)return;
    const b=selected.record;
    change(s=>{s.retainedGfaConfirmed=false;s.retainedBuildings=[...(s.retainedBuildings??[]),{id:b.id,name:'Mapped building '+shortId(b.id),ring:b.ring,holes:b.holes??[],height:b.quality==='city-recorded'?b.h:null,heightBasis:b.quality==='city-recorded'?'Municipal archive, scenario height':'Unverified',gfa:null,source:b.archive?.url??'https://docs.overturemaps.org/guides/buildings/'}];});
  };
  const update=()=>{
    if(!current)return;
    const {input:s,result,data}=current,second=s.secondRoad;
    el('corner-fields').hidden=!s.additionalFrontage;
    const choice=el('second-edge');const match=s.frontEdge+'-'+s.waterEdge+'-'+s.plot.length;
    if(choice.dataset.key!==match){
      choice.replaceChildren(new Option('Edge not established',''));
      s.plot.forEach((_,i)=>{if(i!==s.frontEdge&&i!==s.waterEdge)choice.add(new Option('Edge '+(i+1)+' to '+((i+1)%s.plot.length+1),i));});
      choice.dataset.key=match;
    }
    choice.value=second?.edge??'';
    el('second-width').disabled=el('second-status').disabled=!second;
    if(document.activeElement!==el('second-width'))el('second-width').value=second?.width??'';
    el('second-status').value=second?.status??'unknown';
    const m=result.secondFrontageMap;
    el('corner-note').textContent=second?(second.name?second.name+' · ':'')+(m?.status==='matched'?m.name+' has nearby mapped alignment. ':'')+'Two straight street scenarios. Survey both near and opposite legal edges and the junction before using these figures.':'Only the primary street is modeled until a second edge and width are supplied.';
    el('retain-gfa-known').checked=!!s.retainedGfaConfirmed;
    if(!el('retained-map-details').open)return;
    mapped=result.valid?intersectingBuildings(s.plot,s.holes??[],data.buildings):[];
    const kept=s.retainedBuildings??[],available=mapped.filter(v=>!kept.some(k=>k.id===v.record.id));
    const listKey=available.map(m=>m.record.id+':'+m.overlap.toFixed(2)).join(',');
    if(el('retain-select').dataset.key!==listKey){
      const select=el('retain-select');select.replaceChildren();
      if(!available.length)select.add(new Option('No additional mapped overlap',''));
      available.forEach(m=>select.add(new Option(shortId(m.record.id)+' · '+fmt(m.overlap)+' m² on plot',m.record.id)));
      select.dataset.key=listKey;
    }
    el('retain-add').disabled=available.length===0;
    const list=el('retain-list'),key=JSON.stringify(kept.map(v=>[v.id,v.name,v.height,v.gfa]));
    if(sig!==key){
      sig=key;list.replaceChildren();
      for(const [i,v] of kept.entries()){
        const row=document.createElement('div'),btn=document.createElement('button');btn.type='button';btn.textContent='Remove';btn.className='text-btn';
        btn.onclick=()=>change(s=>{s.retainedBuildings=s.retainedBuildings.filter((_,j)=>j!==i);s.retainedGfaConfirmed=false;});
        row.className='kept-building';const name=document.createElement('strong');name.textContent=v.name;
        row.append(name,btn);
        for(const [key,caption] of [['height','Height (m)'],['gfa','Gross floor area (m²)']]){
          const label=document.createElement('label'),field=document.createElement('input');label.textContent=caption;
          field.type='number';field.min='0';field.step='any';field.placeholder='Unknown';field.value=v[key]??'';
          field.onchange=()=>{const value=field.value===''?null:field.valueAsNumber;if(value!==null&&(!Number.isFinite(value)||value<0)){field.value=v[key]??'';return;}
            change(state=>{state.retainedBuildings=state.retainedBuildings.map((b,j)=>j===i?{...b,[key]:value,...(key==='height'?{heightBasis:'User entered'}:{})}:b);state.retainedGfaConfirmed=false;});};
          label.append(field);row.append(label);
        }
        list.append(row);
      }
    }
  };
  el('retained-map-details').ontoggle=update;
  return {update(state){current=state;update();}};
}
