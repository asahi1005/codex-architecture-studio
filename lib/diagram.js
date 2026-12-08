'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {insideWorkspace} = require('./architecture-store');
const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const palette = ['#98a7bf','#6498ff','#58c58d','#efa746'];
const areas = ['Client','Server','Service / IPC','Shared Library'];

function renderDiagram(model,root) {
  const groups = new Map(), anchors = new Map(), options = [], edges = [];
  let index = 0;
  for (const m of model.modules) {
    const letter = /^([A-D])\s*[·.]/.exec(m.name)?.[1];
    const group = letter || m.name;
    if (!groups.has(group)) groups.set(group,[]);
    const sources = m.files.filter(f=>/\.c$/i.test(f));
    for (const file of sources.length ? sources : m.files) {
      const full = path.resolve(root,file);
      let present = false;
      try { present = insideWorkspace(root,fs.realpathSync(full)) && fs.statSync(full).isFile(); } catch {}
      const node = {id:index++,m,file,present};
      groups.get(group).push(node);
      if (!anchors.has(m.id)) anchors.set(m.id,node);
    }
  }
  const columns = [0,0], boxes = [], nodes = [];
  const keys = [...groups.keys()].sort();
  for (const [i,key] of keys.entries()) {
    const standard = /^[A-D]$/.test(key);
    const side = standard ? Number(key==='D') : Number(columns[1]<columns[0]);
    const x = side ? 590 : 12, w = side ? 260 : 550;
    const y = standard && key==='D' ? (boxes.find(b=>b.key==='B')?.y || 12) : columns[side]+12;
    const items = groups.get(key);
    const perRow = side ? 1 : 3;
    const rows = Math.ceil(items.length/perRow);
    const color = palette[standard ? key.charCodeAt(0)-65 : i%4];
    boxes.push({key,x,y,w,h:58+rows*80,color,title:standard?key+' · '+areas[key.charCodeAt(0)-65]:key});
    columns[side]=y+70+rows*80;
    items.forEach((n,j)=>{
      const row=Math.floor(j/perRow), count=Math.min(perRow,items.length-row*perRow);
      n.w=Math.min(194,(w-36)/perRow-8);
      n.x=x+w/2+(j%perRow-(count-1)/2)*(n.w+10)-n.w/2;
      n.y=y+54+row*80;
      nodes.push(n);
      options.push('<option value="'+n.id+'">'+escape(n.file)+'</option>');
    });
  }
  for (const n of nodes) for (const dep of n.m.dependsOn || []) {
    const d=anchors.get(dep);
    if (!d) continue;
    const dx=d.x+d.w/2-n.x-n.w/2, dy=d.y-n.y;
    if (!dx && !dy) continue;
    const a=Math.min(dx?n.w/2/Math.abs(dx):Infinity,dy?20/Math.abs(dy):Infinity);
    const b=Math.min(dx?d.w/2/Math.abs(dx):Infinity,dy?20/Math.abs(dy):Infinity);
    edges.push('<line data-from="'+n.id+'" data-to="'+d.id+'" x1="'+(n.x+n.w/2+dx*a)+'" y1="'+(n.y+20+dy*a)+'" x2="'+(d.x+d.w/2-dx*b)+'" y2="'+(d.y+20-dy*b)+'" marker-end="url(#arrow)"/>');
  }
  const height=Math.max(...columns,100);
  const nodeHtml=nodes.map(n=>{
    const label=(n.present?'● ':'○ ')+escape(path.basename(n.file));
    const attrs=' class="vertex '+(n.present?'present':'missing')+'" data-node="'+n.id+'" title="'+escape(n.file+' · '+n.m.status)+'" style="left:'+n.x+'px;top:'+n.y+'px;width:'+n.w+'px"';
    const query=new URLSearchParams({id:n.m.id,file:n.file});
    return n.present?'<a'+attrs+' target="_blank" rel="noopener" href="code?'+escape(query)+'">'+label+'</a>':'<button'+attrs+'>'+label+'</button>';
  }).join('');
  return '<label>選擇要分析的檔案 <select id="pick"><option value="">全部關係</option>'+options.join('')+'</select></label><p>● 本機已有　○ 本機未取得　｜　箭頭指向依賴模組</p><div class="scroll"><section class="canvas" style="height:'+height+'px">'+
    boxes.map(b=>'<div class="zone" style="left:'+b.x+'px;top:'+b.y+'px;width:'+b.w+'px;height:'+b.h+'px;--accent:'+b.color+'"><strong>'+escape(b.title)+'</strong></div>').join('')+
    '<svg width="870" height="'+height+'"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>'+edges.join('')+'</svg>'+nodeHtml+'</section></div>';
}
module.exports={renderDiagram};
