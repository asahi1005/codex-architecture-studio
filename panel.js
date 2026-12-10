'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const {renderDiagram} = require('./lib/diagram');
const { loadArchitecture, insideWorkspace } = require('./lib/architecture-store');
const root = fs.realpathSync(process.argv[2] || process.cwd());
const prefix = '/' + randomBytes(24).toString('hex') + '/';
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const css = `body{font:16px system-ui;background:#15191e;color:#e4e8ef;max-width:960px;margin:auto;padding:32px}main{display:grid;gap:12px}article,pre{background:#222932;border:1px solid #46515c;border-radius:8px;padding:16px}article{border-left:5px solid #718096}article.completed{border-left-color:#49ca94}article.in-progress{border-left-color:#f3b44b}article.blocked{border-left-color:#ed7777}a{color:#a8d5ff}h2{font-size:19px;margin:0 0 8px}small{color:#aec0d1}pre{overflow:auto;tab-size:4}p{margin:8px 0}`;
const page = (title, body) => '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+'</title><style>'+css+'</style><h1>'+escape(title)+'</h1>'+body+'</html>';
const server = http.createServer((req,res) => {
  const origin = 'http://127.0.0.1:' + server.address().port;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'");
  const fail = (status, msg) => {res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});res.end(msg);};
  if (req.method !== 'GET' || req.headers.host !== origin.slice(7) || !req.url.startsWith(prefix)) return fail(404,'找不到頁面');
  try {
    const url = new URL(req.url,origin);
    const modelPath = fs.realpathSync(path.join(root,'architecture.json'));
    if (!insideWorkspace(root,modelPath)) return fail(403,'模型路徑超出專案');
    const model = loadArchitecture(modelPath,root);
    const route = url.pathname.slice(prefix.length);
    let html;
    if (!route || route === 'nodes') {
      const diagram = renderDiagram(model,root);
      html = route ? diagram : page(model.name,`<style>
      main{display:block}select{background:#252b34;color:white;padding:9px;border:1px solid #657084;border-radius:8px}main p{font-size:13px;color:#b2bfcc}.scroll{overflow:auto}.canvas{position:relative;width:870px}.canvas svg{position:absolute;inset:0;pointer-events:none}.zone,.vertex{position:absolute;box-sizing:border-box;border-radius:7px}.zone{border:1px solid var(--accent);background:color-mix(in srgb,var(--accent) 8%,#20242a);color:var(--accent);padding:14px}.vertex{height:40px;display:grid;place-items:center;font:14px system-ui;text-decoration:none;border:1px solid #8195b3;background:#263544;color:#edf4ff}.missing{color:#adb4c0;border-style:dashed;background:#272b31}.vertex.hot,.vertex:hover{outline:3px solid #689cff}.canvas line{stroke:#72849b;opacity:.38}.canvas line.hot{stroke:#5794ff;opacity:1;stroke-width:2.5}.canvas.focus line:not(.hot){opacity:.12}</style>
      <main>${diagram}</main><script>
      const main=document.querySelector("main");let last=main.innerHTML,selected="";
      let direction="both";
      function focusNode(id){
        const pick=main.querySelector("#pick");
        pick.value=id;
        selected=pick.value;
        main.querySelector("#direction").value=direction;
        const neighbors=new Set([selected]);
        for(const edge of main.querySelectorAll("line")){
          const {from,to}=edge.dataset;
          const matches=Boolean(selected) && ((direction!=="in" && from===selected) || (direction!=="out" && to===selected));
          edge.classList.toggle("hot",matches);
          edge.style.display=selected && direction!=="both" && !matches ? "none" : "";
          if(matches){neighbors.add(from);neighbors.add(to)}
        }
        for(const el of main.querySelectorAll("[data-node]"))el.classList.toggle("hot",neighbors.has(el.dataset.node));
        main.querySelector(".canvas").classList.toggle("focus",Boolean(selected));
      }
      main.onchange=e=>{if(e.target.id==="direction")direction=e.target.value;focusNode(main.querySelector("#pick").value)};
      main.onclick=e=>{const n=e.target.closest("[data-node]");if(n)focusNode(n.dataset.node)};
      async function refresh(){try{const r=await fetch("nodes");if(r.ok){const s=await r.text();if(last!==s){main.innerHTML=s;last=s;focusNode(selected)}}}finally{setTimeout(refresh,1500)}}setTimeout(refresh,1500)</script>`);
    } else if (route === 'code') {
      const m = model.modules.find(item => item.id === url.searchParams.get('id'));
      if (!m) return fail(404,'找不到模組');
      const file = url.searchParams.get('file') || m.files.find(f => fs.existsSync(path.resolve(root,f))) || m.files[0];
      if (!m.files.includes(file) || !insideWorkspace(root,file)) return fail(403,'無法讀取這個檔案');
      const links = m.files.map(f => '<a href="?id='+encodeURIComponent(m.id)+'&amp;file='+encodeURIComponent(f)+'">'+escape(f)+'</a>').join(' · ');
      let code = '這個檔案尚未建立。';
      if (fs.existsSync(path.resolve(root,file))) {
        const target = fs.realpathSync(path.resolve(root,file));
        if (!insideWorkspace(root,target)) return fail(403,'檔案路徑超出專案');
        const stat = fs.statSync(target);
        code = stat.isFile() && stat.size <= 1024*1024 ? fs.readFileSync(target,'utf8') : '此檔案無法提供文字預覽。';
      }
      html = page(file,links+'<p>'+escape(m.name)+'</p><pre><code>'+escape(code)+'</code></pre>');
    } else return fail(404,'找不到頁面');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);
  } catch {fail(422,'無法讀取架構模型或檔案。');}
});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+prefix));
