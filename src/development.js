// Optional net programme estimates use achieved new gross floor area.
const fmt=new Intl.NumberFormat('en-GB',{maximumFractionDigits:1});
function readNumber(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const text = value.trim();
  if (!/^[+-]?(?:(?:(?:\d{1,3}(?:,\d{3})+)|\d+)(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
  const parsed = Number(text.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function getDevelopmentRanges(designs=[],values={}){
  const low=readNumber(values?.efficiencyLow),high=readNumber(values?.efficiencyHigh);
  let message='';
  if(low===null&&high===null)message='';
  else if(low===null||high===null)message='Enter both ends of the range.';
  else if(!Number.isFinite(low)||!Number.isFinite(high)||low<=0||high>100||low>high)message='Enter a range above 0% and up to 100%, with the low value first.';
  const status=message?'invalid':low===null?'empty':'ready';
  const rows=(Array.isArray(designs)?designs:[]).map(d=>{
    const gfa=Number.isFinite(d.gfa)&&d.gfa>0&&d.floors?.length!==0?d.gfa:null;
    return {id:d.id,name:d.name,gfa,netArea:gfa!==null&&status==='ready'?{low:gfa*low/100, high:gfa*high/100}:null};
  });
  return {efficiency:{low,high,status,message},rows};
}
function node(tag, text = '', className = '') {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

const panelCss = `
.y4-dev{color:var(--deep,#163b32);padding:.2rem 1rem .95rem}.y4-dev p{margin:.3rem 0 .8rem;font-size:.86rem;line-height:1.5;color:var(--muted,#5d6e65)}
.y4-dev-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:.6rem 1rem}
.y4-dev fieldset{min-width:0;margin:0;padding:0;border:none}.y4-dev legend{font-size:.85rem;font-weight:660;margin:0 0 .3rem;padding:0}
.y4-dev-pair{display:grid;grid-template-columns:1fr 1fr;gap:.45rem}.y4-dev label{min-width:0;font-size:.78rem;color:var(--muted,#5d6e65)}
.y4-dev input{display:block;width:100%;box-sizing:border-box;min-height:34px;padding:.35rem .48rem;margin-top:.1rem;border:1px solid #b5c3b8;border-radius:5px;font:inherit;color:var(--deep,#163b32);background:white;font-variant-numeric:tabular-nums}
.y4-dev input[aria-invalid="true"]{border-color:#ac5949}.y4-dev .y4-dev-error{margin:.2rem 0 0;color:#883e2e}
.y4-dev-table{margin:.85rem 0;overflow-x:auto}.y4-dev table{border-collapse:collapse;width:100%;font-size:.84rem;font-variant-numeric:tabular-nums}
.y4-dev th,.y4-dev td{text-align:end;border-bottom:1px solid var(--line,#d7ded6);padding:.42rem .35rem}.y4-dev th:first-child{text-align:start;padding-left:0}
.y4-dev thead th{color:var(--muted,#5d6e65);font-size:.76rem;font-weight:600}.y4-dev .y4-dev-scope{margin-bottom:0;font-size:.79rem}
`;
export function createDevelopmentPanel(host,{onChange}={}){
  const body=node('div','','y4-dev'),fields=node('fieldset'),pair=node('div','','y4-dev-pair');
  const error=node('p','','y4-dev-error'),wrapper=node('div','','y4-dev-table'),table=node('table'),head=table.createTHead().insertRow();
  const heading=node('th','Net programme area');head.append(node('th','Concept'),heading);const tbody=table.createTBody();
  const controls={};let assumptions={},result=null,use='residential';
  for(const [key,label] of [['efficiencyLow','Low (%)'],['efficiencyHigh','High (%)']]){
    const lab=node('label',label),input=node('input');input.type='text';input.inputMode='decimal';input.dataset.assumption=key;controls[key]=input;
    lab.append(input);pair.append(lab);input.addEventListener('input',()=>{
      const n=readNumber(input.value);assumptions={...assumptions,[key]:Number.isNaN(n)?input.value:n};onChange?.(assumptions);
    });
  }
  fields.append(node('legend','Net-to-gross efficiency'),pair);wrapper.append(table);
  body.append(node('p','Enter a design efficiency range to estimate net programme area. Individual usable areas need measured plans.'),fields,error,wrapper);
  host.replaceChildren(node('style',panelCss),body);
  return {update(state){
    ({result}=state);use=state.input.use;assumptions=state.assumptions??{};
    for(const [key,control] of Object.entries(controls))if(document.activeElement!==control)control.value=assumptions[key]??'';
    const r=getDevelopmentRanges(result?.valid?result.designs:[],assumptions);error.textContent=r.efficiency.message;error.hidden=!r.efficiency.message;
    Object.values(controls).forEach(c=>c.setAttribute('aria-invalid',String(r.efficiency.status==='invalid')));
    wrapper.hidden=r.efficiency.status!=='ready'||!r.rows.length;heading.textContent=use==='office'?'Net office programme':'Net housing programme';
    tbody.replaceChildren();for(const row of r.rows){const tr=tbody.insertRow();tr.append(node('th',row.name),node('td',row.netArea?fmt.format(row.netArea.low)+'–'+fmt.format(row.netArea.high)+' m²':'—'));}
  }};
}
