'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {WebSocketServer}=require('ws');
const T=require('./public/track.js');
const PORT=process.env.PORT||3000,PUB=path.join(__dirname,'public'),LBF=path.join(__dirname,'leaderboard.json');
const MAX=10,LAPS=T.LAPS,PLANES=['falcon','viper','nova'];
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css'};
let LB={best:{},wins:{}};try{LB=JSON.parse(fs.readFileSync(LBF,'utf8'))}catch(e){}
const saveLB=()=>fs.writeFile(LBF,JSON.stringify(LB),()=>{});
const top=(o,d)=>Object.entries(o).sort((a,b)=>d*(a[1]-b[1])).slice(0,10).map(([name,v])=>({name,v}));

const server=http.createServer((req,res)=>{
  const u=req.url.split('?')[0];
  if(u==='/health'){res.end('ok');return;}
  if(u==='/lb'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({best:top(LB.best,1),wins:top(LB.wins,-1)}));return;}
  const f=path.join(PUB,u==='/'?'index.html':u);
  if(!f.startsWith(PUB)){res.writeHead(403);res.end();return;}
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('404');return;}res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'});res.end(d);});
});
const wss=new WebSocketServer({server,maxPayload:4096});

const rooms=new Map();
const send=(ws,m)=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify(m))};
const bc=(r,m)=>{for(const p of r.ps.values())send(p.ws,m)};
const rid=()=>crypto.randomBytes(4).toString('hex');
const clean=s=>String(s||'').replace(/[^\p{L}\p{N} _.-]/gu,'').trim().slice(0,14)||'Pilot';
const normCode=s=>{const d=String(s||'').replace(/\D/g,'');return d.length===4?'FLY-'+d:''};
function newCode(){let c;do{c='FLY-'+(1000+Math.floor(Math.random()*9000))}while(rooms.has(c));return c}
function lobby(r){bc(r,{t:'lobby',host:r.host,state:r.state,ps:[...r.ps.values()].map(p=>({id:p.id,name:p.name,pl:p.pl,lv:p.lv,off:!p.ws}))})}
function addPlayer(r,ws,m){
  const names=[...r.ps.values()].map(p=>p.name),b=clean(m.name);let n=b,k=2;while(names.includes(n))n=b.slice(0,11)+' '+k++;
  const lv=Number(m.lv);
  const p={id:rid(),token:crypto.randomBytes(12).toString('hex'),name:n,ws,pl:PLANES.includes(m.pl)?m.pl:'falcon',lv:lv>=0&&lv<5?lv|0:0,st:null,t:0,cp:0,lap:0,fin:null,slot:0,dc:null};
  r.ps.set(p.id,p);ws.ctx={r,p};send(ws,{t:'joined',code:r.code,id:p.id,token:p.token});return p;
}
function destroy(r){clearInterval(r.tick);clearTimeout(r.end);clearTimeout(r.cdT);clearTimeout(r.fd);rooms.delete(r.code)}
function removePlayer(r,p){
  clearTimeout(p.dc);r.ps.delete(p.id);if(p.ws&&p.ws.ctx)p.ws.ctx={r:null,p:null};
  if(!r.ps.size){destroy(r);return}
  if(r.host===p.id)r.host=([...r.ps.values()].find(x=>x.ws)||[...r.ps.values()][0]).id;
  lobby(r);if(r.state==='racing')checkEnd(r);
}
function startRace(r){
  r.state='countdown';const slots={};let i=0;
  for(const p of r.ps.values()){p.slot=i;slots[p.id]=i++;const s=T.slot(p.slot);p.st={p:[s.x,s.y,s.z],q:[0,0,0,1],s:0};p.cp=0;p.lap=0;p.fin=null;}
  bc(r,{t:'countdown',ms:3000,slots,laps:LAPS});lobby(r);
  r.cdT=setTimeout(()=>{
    if(!rooms.has(r.code))return;
    r.state='racing';r.t0=Date.now();for(const p of r.ps.values())p.t=r.t0;
    bc(r,{t:'go'});r.tick=setInterval(()=>snap(r),66);r.end=setTimeout(()=>finish(r),6*60*1000);
  },3000);
}
function snap(r){
  const ps=[];for(const p of r.ps.values())if(p.ws&&p.st)ps.push({i:p.id,p:p.st.p.map(v=>Math.round(v*10)/10),q:p.st.q.map(v=>Math.round(v*1000)/1000),c:p.cp,l:p.lap,f:p.fin});
  bc(r,{t:'snap',ps});
}
function checkEnd(r){if(r.state!=='racing')return;if([...r.ps.values()].filter(p=>p.ws).every(p=>p.fin!=null))finish(r)}
function finish(r){
  if(r.state!=='racing')return;
  r.state='lobby';clearInterval(r.tick);clearTimeout(r.end);clearTimeout(r.fd);r.fd=null;
  const list=[...r.ps.values()].sort((a,b)=>(a.fin??1e12)-(b.fin??1e12)||(b.lap*100+b.cp)-(a.lap*100+a.cp));
  list.forEach((p,i)=>{if(p.fin!=null){const s=p.fin/1000;if(!(LB.best[p.name]<=s))LB.best[p.name]=s;if(i===0)LB.wins[p.name]=(LB.wins[p.name]||0)+1}});saveLB();
  bc(r,{t:'results',list:list.map(p=>({id:p.id,name:p.name,time:p.fin!=null?p.fin/1000:null}))});
  for(const p of [...r.ps.values()])if(!p.ws)removePlayer(r,p);
  if(rooms.has(r.code))lobby(r);
}
function onState(ws,m){
  const {r,p}=ws.ctx;if(!r||!p)return;
  const ok=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite);
  if(!ok(m.p,3)||!ok(m.q,4))return;
  if(r.state==='countdown'){p.st.q=m.q;return}
  if(r.state!=='racing'||m.p.some(v=>Math.abs(v)>4000))return;
  const now=Date.now(),dt=Math.min(1,(now-p.t)/1000);p.t=now;
  const pv=p.st.p,d=Math.hypot(m.p[0]-pv[0],m.p[1]-pv[1],m.p[2]-pv[2]);
  if(m.r){ // Respawn nach Crash: nur nahe dem letzten Checkpoint/Start erlaubt
    const ref=(p.cp>0||p.lap>0)?T.pts[(p.cp+T.N-1)%T.N]:T.slot(p.slot);
    if(Math.hypot(m.p[0]-ref.x,m.p[1]-ref.y,m.p[2]-ref.z)>150){send(ws,{t:'corr',p:pv});return}
  }else if(d>330*Math.max(dt,.03)+25){send(ws,{t:'corr',p:pv});return}
  p.st={p:m.p,q:m.q,s:+m.s||0};
  if(!p.fin){ // Checkpoints serverseitig
    const c=T.pts[p.cp];
    if(Math.hypot(m.p[0]-c.x,m.p[1]-c.y,m.p[2]-c.z)<T.R&&++p.cp>=T.N){
      p.cp=0;
      if(++p.lap>=LAPS){p.fin=now-r.t0;send(ws,{t:'fin',time:p.fin/1000});if(!r.fd)r.fd=setTimeout(()=>finish(r),60000);checkEnd(r)}
    }
  }
}
function handle(ws,m){
  const {r,p}=ws.ctx;
  switch(m.t){
    case 'create':{
      if(r)return;const room={code:newCode(),host:null,state:'lobby',ps:new Map()};rooms.set(room.code,room);
      const np=addPlayer(room,ws,m);room.host=np.id;lobby(room);break;}
    case 'join':{
      if(r)return;const c=normCode(m.code),room=rooms.get(c);
      if(!c||!room){send(ws,{t:'err',m:'Ungültiger Code.'});return}
      if(room.state!=='lobby'){send(ws,{t:'err',m:'Das Rennen läuft bereits.'});return}
      if(room.ps.size>=MAX){send(ws,{t:'err',m:'Raum ist voll (max. 10).'});return}
      addPlayer(room,ws,m);lobby(room);break;}
    case 'rejoin':{
      const room=rooms.get(String(m.code||'').toUpperCase()),pp=room&&[...room.ps.values()].find(x=>x.token===m.token);
      if(!pp){send(ws,{t:'err',m:'Raum nicht mehr verfügbar.',rejoin:1});return}
      if(pp.ws&&pp.ws!==ws){pp.ws.ctx={r:null,p:null};pp.ws.close()}
      clearTimeout(pp.dc);pp.ws=ws;ws.ctx={r:room,p:pp};
      send(ws,{t:'joined',code:room.code,id:pp.id,token:pp.token});lobby(room);break;}
    case 'start':
      if(r&&p&&p.id===r.host&&r.state==='lobby')startRace(r);break;
    case 'state':onState(ws,m);break;
    case 'leave':if(r&&p)removePlayer(r,p);break;
  }
}
wss.on('connection',ws=>{
  ws.ctx={r:null,p:null};ws.alive=true;ws.n=0;
  ws.on('pong',()=>{ws.alive=true});
  ws.on('message',raw=>{
    if(++ws.n>90)return;let m;try{m=JSON.parse(raw)}catch(e){return}
    if(!m||typeof m.t!=='string')return;try{handle(ws,m)}catch(e){console.error(e)}
  });
  ws.on('close',()=>{
    const {r,p}=ws.ctx;if(!r||!p||p.ws!==ws)return;
    p.ws=null;lobby(r);
    p.dc=setTimeout(()=>{if(rooms.has(r.code)&&r.ps.get(p.id)===p&&!p.ws)removePlayer(r,p)},20000);
    if(r.state==='racing')checkEnd(r);
  });
  ws.on('error',()=>{});
});
setInterval(()=>wss.clients.forEach(ws=>{ws.n=0}),1000);
setInterval(()=>wss.clients.forEach(ws=>{if(!ws.alive)return ws.terminate();ws.alive=false;ws.ping()}),25000);
server.listen(PORT,()=>console.log('SkyRace läuft auf http://localhost:'+PORT));
