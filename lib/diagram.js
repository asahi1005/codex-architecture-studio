'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {insideWorkspace} = require('./architecture-store');
const {inspectSources,normalize} = require('./source-map');
const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const palette = ['#98a7bf','#6498ff','#58c58d','#efa746'];
const areas = ['Client','Server','Service / IPC','Shared Library'];
const statusText = {planned:'待開發','in-progress':'開發中',completed:'已完成',blocked:'受阻'};

function renderDiagram(model,root) {
  const groups = new Map(), moduleGroups = new Map(), options = [], edges = [], descriptions = [];
  const {missing,relations} = inspectSources(root,model);
  let index = 0;
  for (const m of model.modules) {
    const letter = /^([A-D])\s*[·.]/.exec(m.name)?.[1];
    const group = m.group || letter || m.name;
    if (!groups.has(group)) groups.set(group,[]);
    moduleGroups.set(m.id,group);
    for (const file of m.files) {
      const full = path.resolve(root,file);
      let present = false;
      try { present = insideWorkspace(root,fs.realpathSync(full)) && fs.statSync(full).isFile(); } catch {}
      const node = {id:index++,m,file,present};
      groups.get(group).push(node);
    }
  }
  const columns = [0,0], boxes = [], nodes = [];
  const keys = [...groups.keys()].sort();
  for (const [i,key] of keys.entries()) {
    const standard = /^[A-D]$/.test(key) && !groups.get(key).some(n=>n.m.group);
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
  function connect(n,d,kind,title) {
    const nh=n.h || 40, dh=d.h || 40;
    const x=n.x+n.w/2,y=n.y+nh/2,tx=d.x+d.w/2,ty=d.y+dh/2;
    const dx=tx-x,dy=ty-y;
    if (!dx && !dy) return;
    const a=Math.min(n.w/2/Math.abs(dx),nh/2/Math.abs(dy));
    const b=Math.min(d.w/2/Math.abs(dx),dh/2/Math.abs(dy));
    const attrs=kind==='dependsOn'?'stroke-dasharray="6 4"':'data-from="'+n.id+'" data-to="'+d.id+'"';
    edges.push('<line '+attrs+' style="pointer-events:stroke" x1="'+(x+dx*a)+'" y1="'+(y+dy*a)+'" x2="'+(tx-dx*b)+'" y2="'+(ty-dy*b)+'" marker-end="url(#arrow)"><title>'+escape(title)+'</title></line>');
  }
  const pairs=new Set();
  for (const m of model.modules) for (const dep of m.dependsOn || []) {
    const from=moduleGroups.get(m.id),to=moduleGroups.get(dep);
    descriptions.push(m.id+' → '+dep+' (dependsOn)');
    const key=JSON.stringify([from,to]);
    if (from===to || pairs.has(key)) continue;
    pairs.add(key);
    connect(boxes.find(b=>b.key===from),boxes.find(b=>b.key===to),'dependsOn',from+' → '+to+' (dependsOn)');
  }
  for (const edge of model.fileDependencies || []) {
    const from=normalize(edge.from), to=normalize(edge.to);
    if (!relations.some(r=>r.from===from && r.to===to)) relations.push({from,to,kind:'手動宣告'});
  }
  for (const r of relations) {
    const label=r.from+' → '+r.to+' ('+r.kind+')';
    descriptions.push(label);
    const targets=nodes.filter(n=>normalize(n.file)===r.to);
    for (const n of nodes.filter(n=>normalize(n.file)===r.from)) {
      connect(n,targets.find(d=>d.m===n.m) || targets[0],r.kind,label);
    }
  }
  const height=Math.max(...columns,100);
  const nodeHtml=nodes.map(n=>{
    const progress=n.m.fileStatus?.[n.file];
    const label=(n.present?'● ':'○ ')+escape(path.basename(n.file))+
      (progress?'<small>'+escape(statusText[progress])+'</small>':'');
    const note=n.m.fileNotes?.[n.file] || (n.m.description ? '模組用途：'+n.m.description : '尚無用途註記');
    const attrs=' class="vertex '+(n.present?'present':'missing')+'" data-node="'+n.id+'" title="'+escape(note+'\n'+n.file+' · '+n.m.status)+'" style="left:'+n.x+'px;top:'+n.y+'px;width:'+n.w+'px"';
    const query=new URLSearchParams({id:n.m.id,file:n.file});
    return n.present?'<a'+attrs+' target="_blank" rel="noopener" href="code?'+escape(query)+'">'+label+'</a>':'<button'+attrs+'>'+label+'</button>';
  }).join('');
  const disclosure=(label,items)=>'<details><summary>'+escape(label)+'</summary><ul>'+items.map(item=>'<li>'+escape(item)+'</li>').join('')+'</ul></details>';
  return '<label>選擇要分析的檔案 <select id="pick"><option value="">全部關係</option>'+options.join('')+'</select></label> <label>依賴方向 <select id="direction"><option value="both">雙向</option><option value="out">我依賴誰</option><option value="in">誰依賴我</option></select></label><p>● 本機已有　○ 本機未取得　｜　虛線：分區依賴　實線：檔案依賴（解析或手動宣告）</p>'+
    (missing.length?disclosure('有 '+missing.length+' 個原始檔尚未納入架構',missing):'')+disclosure('依賴明細',descriptions)+'<div class="scroll"><section class="canvas" style="height:'+height+'px">'+
    boxes.map(b=>{
      const modules=[...new Set(groups.get(b.key).map(n=>n.m))];
      const summary=modules.map(m=>m.description || m.name).join('\n');
      return '<div class="zone" title="'+escape(summary)+'" style="left:'+b.x+'px;top:'+b.y+'px;width:'+b.w+'px;height:'+b.h+'px;--accent:'+b.color+'"><strong>'+escape(b.title)+'</strong></div>';
    }).join('')+
    '<svg width="870" height="'+height+'"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>'+edges.join('')+'</svg>'+nodeHtml+'</section></div>';
}
module.exports={renderDiagram};
