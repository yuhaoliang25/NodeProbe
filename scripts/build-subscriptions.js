#!/usr/bin/env node
'use strict';
const path=require('path');
const fs=require('fs'),yaml=require('js-yaml'),crypto=require('crypto');
const {timeDecayWeight,timeDecayedEvidence}=require('./time-decay');
const {normalizeProxyFlow}=require('./lib/proxy-flow');
const {isValidWireGuardPrivateKey}=require('./lib/wireguard-key');
const {ensureUniqueProxyNames}=require('./lib/proxy-names');
const raw=JSON.parse(fs.readFileSync('data/raw-sources.json','utf8'));
const proxies=[],seen=new Set(),usedNames=new Set(),sourcesById=new Map();
let invalidProxyCount=0,invalidSS2022KeyCount=0,invalidSSCipherCount=0,invalidFlowCount=0,ignoredNonVlessFlowCount=0,invalidWireGuardKeyCount=0;
const SUPPORTED_SS_CIPHERS=new Set([
  'aes-128-gcm','aes-192-gcm','aes-256-gcm',
  'chacha20-ietf-poly1305','xchacha20-ietf-poly1305',
  '2022-blake3-aes-128-gcm','2022-blake3-aes-256-gcm',
  '2022-blake3-chacha20-poly1305'
]);
// Mihomo VLESS flow compatibility: only xtls-rprx-vision is accepted.
function valid(p){
  if(!p||typeof p!=='object'||!p.name||!p.server||!p.port||!p.type)return false;
  const port=Number(p.port); if(!Number.isInteger(port)||port<1||port>65535)return false;
  const t=String(p.type).toLowerCase();
  const flowResult=normalizeProxyFlow(p);
  if(!flowResult.valid){invalidFlowCount++;return false;}
  if(flowResult.removed)ignoredNonVlessFlowCount++;
  if(['vless','vmess'].includes(t)&&(!p.uuid||!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(String(p.uuid))))return false;
  if(t==='wireguard'&&!isValidWireGuardPrivateKey(p['private-key'])){
    invalidWireGuardKeyCount++;
    return false;
  }
  if(['ss','shadowsocks'].includes(t)){
    if(!p.cipher)return false;
    // Reject unknown/legacy cipher labels before they can poison Mihomo config.
    // In particular, "chacha20-poly1305" is not the supported IETF method name.
    const cipher=String(p.cipher).trim().toLowerCase();
    if(!SUPPORTED_SS_CIPHERS.has(cipher)){
      invalidSSCipherCount++;
      return false;
    }
    // Shadowsocks 2022 keys must be canonical Base64 with the cipher's exact length.
    const keyBytes=cipher==='2022-blake3-aes-128-gcm'?16:
      ['2022-blake3-aes-256-gcm','2022-blake3-chacha20-poly1305'].includes(cipher)?32:0;
    if(keyBytes){
      const key=String(p.password||'');
      if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(key)){
        invalidSS2022KeyCount++;
        return false;
      }
      const decoded=Buffer.from(key,'base64');
      if(decoded.length!==keyBytes||decoded.toString('base64')!==key){
        invalidSS2022KeyCount++;
        return false;
      }
    }
  }
  if(t==='trojan'&&!p.password)return false;
  if(p['reality-opts']){
    const o=p['reality-opts'];
    if(!['vless','vmess','trojan'].includes(t)||typeof o!=='object'||!o['public-key'])return false;
    // Mihomo requires a 32-byte X25519 public key. Public VLESS links commonly
    // use unpadded base64url, while YAML feeds may use padded standard Base64.
    // Reject malformed values here instead of letting one source batch poison
    // the whole generated Mihomo config.
    const publicKey=String(o['public-key']);
    if(!/^[A-Za-z0-9+/_-]{43}=?$/.test(publicKey)||Buffer.from(publicKey,'base64').length!==32)return false;
    if(o['short-id']!==undefined&&(!/^[0-9a-fA-F]{2,16}$/.test(String(o['short-id']))||String(o['short-id']).length%2))return false;
  }
  return true;
}
function endpointIdentity(p){
  const t=String(p.type).toLowerCase();
  const auth=t==='shadowsocks'?[p.cipher||'',p.password||'']:t==='vmess'||t==='vless'?[p.uuid||'']:[p.password||''];
  const transport=p.network||'tcp';
  const tls=p.tls?'tls':'plain';
  const sni=p.sni||'';
  const reality=p['reality-opts']||{};
  const ws=p['ws-opts']||{}, grpc=p['grpc-opts']||{};
  const transportOpts={wsPath:ws.path||'',wsHost:ws.headers?.Host||'',grpcService:grpc['grpc-service-name']||''};
  return crypto.createHash('sha256').update(JSON.stringify([t,String(p.server).toLowerCase(),Number(p.port),auth,transport,transportOpts,tls,sni,p.flow||'',reality['public-key']||'',reality['short-id']||''])).digest('hex').slice(0,16);
}
function fingerprint(p){return endpointIdentity(p);}
function add(p,source){
  if(p&&p['reality-opts'])p.tls=true;
  if(!valid(p))return;
  const key=fingerprint(p);
  if(seen.has(key)){
    const meta=sourcesById.get(key);
    if(meta&&!meta.includes(source))meta.push(source);
    return;
  }
  seen.add(key);
  sourcesById.set(key,[source]);
  p['endpoint-id']=key;
  let name=String(p.name).trim()||String(p.server);
  if(usedNames.has(name))name=name+'-'+key;
  usedNames.add(name);
  proxies.push({...p,name,_source:source,_sources:[source],_id:key});
}
function decodeB64Json(s){try{return JSON.parse(Buffer.from(s.replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8'))}catch{return null}}
function vmessProxy(u,source){
 const d=decodeB64Json(u.slice(8)); if(!d||!d.add||!d.port||!d.id)return;
 const p={type:'vmess',name:d.ps||d.add,server:d.add,port:Number(d.port),uuid:d.id,alterId:Number(d.aid||0),cipher:d.scy||'auto',tls:d.tls==='tls'};
 if(d.sni)p.sni=d.sni;
 const net=d.net||'tcp';
 if(net==='ws'){p.network='ws';p['ws-opts']={path:d.path||'/'};if(d.host)p['ws-opts'].headers={Host:d.host}}
 else if(net==='grpc'){p.network='grpc';p['grpc-opts']={['grpc-service-name']:d.path||d.serviceName||''}}
 else p.network=net;
 add(p,source);
}
function uriProxy(u,source){
 try{
  if(/^vmess:\/\//i.test(u)){vmessProxy(u,source);return}
  const x=new URL(u), t=x.protocol.slice(0,-1).toLowerCase();
  if(t==='vless'||t==='trojan'){
   const p={type:t,name:decodeURIComponent(x.hash.slice(1))||x.hostname,server:x.hostname,port:Number(x.port),tls:x.searchParams.get('security')==='tls'};
   if(t==='vless')p.uuid=decodeURIComponent(x.username); else p.password=decodeURIComponent(x.username);
   const network=x.searchParams.get('type')||x.searchParams.get('network')||'tcp'; p.network=network;
   const sni=x.searchParams.get('sni')||x.searchParams.get('host'); if(sni)p.sni=sni;
   if(network==='ws'){p['ws-opts']={path:x.searchParams.get('path')||'/'};if(x.searchParams.get('host'))p['ws-opts'].headers={Host:x.searchParams.get('host')}}
   if(network==='grpc')p['grpc-opts']={'grpc-service-name':x.searchParams.get('serviceName')||x.searchParams.get('path')||''};
   if(x.searchParams.get('flow'))p.flow=x.searchParams.get('flow');
   if(x.searchParams.get('security')==='reality')p['reality-opts']={'public-key':x.searchParams.get('pbk')||'', 'short-id':x.searchParams.get('sid')||''};
   add(p,source);
  } else if(t==='ss'){
   const decoded=Buffer.from(x.username,'base64').toString('utf8'); const i=decoded.indexOf(':');
   if(i>0)add({type:'ss',name:decodeURIComponent(x.hash.slice(1))||x.hostname,server:x.hostname,port:Number(x.port),cipher:decoded.slice(0,i),password:decoded.slice(i+1)},source);
  }
 }catch{}
}
for(const s of raw){
 let d; try{d=yaml.load(s.text)}catch{}
 if(Array.isArray(d?.proxies))d.proxies.forEach(p=>add(p,s.name));
 else if(s.format==='uri'||s.format==='base64'||/^(vless|vmess|trojan|ss):\/\//im.test(s.text)){
   for(const line of s.text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))uriProxy(line,s.name);
 }
}
for(const p of proxies){
  const list=sourcesById.get(p._id)||[p._source];
  p._sources=[...new Set(list)];
}
console.log('source proxy validation:',proxies.length,'accepted;',invalidProxyCount,'invalid entries skipped;',invalidSSCipherCount,'unsupported Shadowsocks ciphers;',invalidSS2022KeyCount,'invalid Shadowsocks 2022 keys;',invalidFlowCount,'unsupported VLESS flows skipped;',ignoredNonVlessFlowCount,'irrelevant non-VLESS flow fields removed;',invalidWireGuardKeyCount,'invalid WireGuard private keys skipped');
// Snapshot only current Source discovery membership before historical Node Pool
// entries are merged; pool-only nodes must never reintroduce stale sources.
const currentSourceMembership=new Map([...sourcesById].map(([id,list])=>[id,[...new Set(list||[])]]));
const poolFile='data/node-pool.json';
let poolState={version:1,nodes:[],updatedAt:null,updatedRunId:null};
let normalizedPoolEntries=null;
try{
 const pool=JSON.parse(fs.readFileSync(poolFile,'utf8'));
 poolState=pool;

 // The persistent Node Pool is authoritative for known assets. Source data is
 // only an exploration feed: once an endpoint already exists in the pool, its
 // source-side proxy definition is discarded for asset monitoring and the
 // pool's own last-known proxy is used instead.
 const rejectedPoolIds=new Set();
 let normalizedPoolChanged=false;
 const normalizedPoolNodes=[];
 normalizedPoolEntries=normalizedPoolNodes;
 for(const entry of pool.nodes||[]){
   const id=entry.fingerprint||entry.proxy?.['endpoint-id'];
   const p=entry.proxy?{...entry.proxy}:{...entry};
   if(!id){normalizedPoolNodes.push(entry);continue;}
   if(!p.server||!p.port||!valid(p)){
     invalidProxyCount++;
     rejectedPoolIds.add(id);
     continue;
   }
   if(JSON.stringify(p)!==JSON.stringify(entry.proxy||entry))normalizedPoolChanged=true;
   normalizedPoolNodes.push(entry.proxy?{...entry,proxy:p}:{...entry,...p});
 }
 const poolEntries=normalizedPoolNodes.filter(entry=>entry.status!=='dead');
 const poolIds=new Set(poolEntries.map(entry=>{
   const p=entry.proxy||entry;
   return p.server&&p.port&&p.type?endpointIdentity(p):(entry.fingerprint||entry.proxy?.['endpoint-id']);
 }).filter(Boolean));
 const sourceProxies=proxies.filter(p=>!poolIds.has(p['endpoint-id']||p._id));

 proxies.length=0;
 seen.clear();
 usedNames.clear();

 for(const entry of poolEntries){
   const id=entry.fingerprint||entry.proxy?.['endpoint-id'];
   const p=entry.proxy?{...entry.proxy}:{...entry};
   if(!id||!p.server||!p.port)continue;
   p['endpoint-id']=id;
   p._id=id;
   p._poolOnly=true;
   p._source=null;
   p._sources=[];
   seen.add(id);
   let name=String(p.name||p.server).trim()||String(p.server);
   if(usedNames.has(name))name=name+'-pool-'+id;
   usedNames.add(name);
   proxies.push({...p,name});
 }

 if(rejectedPoolIds.size||normalizedPoolChanged){
   poolState.nodes=normalizedPoolNodes;
   fs.writeFileSync(poolFile,JSON.stringify(poolState,null,2)+'\n');
   console.log('persistent node pool compatibility cleanup: removed',rejectedPoolIds.size,'invalid entries; normalized valid entries:',normalizedPoolChanged);
 }
 // Only endpoints absent from the Node Pool remain eligible for exploration.
 // Their source metadata is kept solely for provenance/source evolution.
 for(const p of sourceProxies){
   const id=p['endpoint-id']||p._id;
   if(!id||seen.has(id))continue;
   seen.add(id);
   let name=String(p.name||p.server).trim()||String(p.server);
   if(usedNames.has(name))name=name+'-source-'+id;
   usedNames.add(name);
   proxies.push({...p,name});
 }
 const deadPoolIds=new Set((poolState.nodes||[]).filter(entry=>entry.status==='dead').map(entry=>entry.fingerprint||entry.proxy?.['endpoint-id']).filter(Boolean));
 const sourceKnownDead=sourceProxies.filter(p=>deadPoolIds.has(p['endpoint-id']||p._id)).length;
 console.log('persistent node pool merged:',poolEntries.length,
   'non-dead entries; source feed candidates before lifecycle classification:',sourceProxies.length,
   'already-known dead:',sourceKnownDead);
}catch(e){throw new Error('Persistent Node Pool could not be loaded or merged; refusing to continue with an incomplete inventory: '+e.message)}
// Enforce the display-name invariant after pool and source inventories converge.
const inventoryNames=ensureUniqueProxyNames(proxies);
proxies.splice(0,proxies.length,...inventoryNames.proxies);
if(inventoryNames.collisions.length){
 console.warn('inventory proxy-name collisions normalized:',inventoryNames.collisions.length,
   JSON.stringify(inventoryNames.collisions.slice(0,20)));
}
// Keep persisted pool labels aligned with the normalized inventory names so
// later Stable/Best selection views do not reintroduce ambiguous labels.
if(normalizedPoolEntries){
 const poolNamesById=new Map(proxies.filter(p=>p._poolOnly).map(p=>[p['endpoint-id']||p._id,p.name]));
 let poolNamesChanged=false;
 for(const entry of normalizedPoolEntries){
  const id=entry.fingerprint||entry.proxy?.['endpoint-id'];
  const normalizedName=poolNamesById.get(id);
  const storedProxy=entry.proxy||entry;
  if(normalizedName&&storedProxy.name!==normalizedName){
   if(entry.proxy)entry.proxy={...entry.proxy,name:normalizedName};
   else entry.name=normalizedName;
   poolNamesChanged=true;
  }
 }
 if(poolNamesChanged){
  poolState.nodes=normalizedPoolEntries;
  fs.writeFileSync(poolFile,JSON.stringify(poolState,null,2)+'\n');
  console.log('persistent node pool display names normalized:',poolNamesById.size);
 }
}
fs.writeFileSync('data/current-node-sources.json',JSON.stringify(Object.fromEntries(currentSourceMembership),null,2));

// Discovery backlog is persistent runtime memory. Current source snapshots add
// information to it, but disappearance from a source does not delete a pending
// endpoint. Once an endpoint enters the Node Pool (including DEAD), it is no
// longer a discovery item; its lifecycle is owned by the pool instead.
const discoveryQueueFile='data/node-discovery-queue.json';
let discoveryQueue={version:1,updatedAt:null,items:[]};
if(fs.existsSync(discoveryQueueFile)){
  let q;
  try{
    q=JSON.parse(fs.readFileSync(discoveryQueueFile,'utf8'));
  }catch(e){
    throw new Error('Persistent discovery queue is invalid JSON; refusing to reset the backlog: '+e.message);
  }
  if(!q||!Array.isArray(q.items)){
    throw new Error('Persistent discovery queue has an incompatible schema; refusing to reset the backlog.');
  }
  discoveryQueue=q;
}
const queueById=new Map((discoveryQueue.items||[]).filter(x=>x?.endpointId).map(x=>[x.endpointId,x]));
for(const [id,sources] of currentSourceMembership){
  const p=proxies.find(x=>(x['endpoint-id']||x._id)===id);
  if(!p)continue;
  const existing=queueById.get(id);
  if(existing){
    existing.proxy={...p};
    existing.sources=[...new Set([...(existing.sources||[]),...(sources||[])])];
    existing.lastDiscoveredAt=new Date().toISOString();
  }else{
    queueById.set(id,{
      endpointId:id,
      proxy:{...p},
      sources:[...new Set(sources||[])],
      firstDiscoveredAt:new Date().toISOString(),
      lastDiscoveredAt:new Date().toISOString(),
      lastSelectedAt:null,
    });
  }
}
const knownPoolIds=new Set((poolState.nodes||[]).map(entry=>entry.fingerprint||entry.proxy?.['endpoint-id']).filter(Boolean));
for(const id of [...queueById.keys()]) if(knownPoolIds.has(id)) queueById.delete(id);
discoveryQueue={version:1,updatedAt:new Date().toISOString(),items:[...queueById.values()]};
fs.mkdirSync(path.dirname(discoveryQueueFile),{recursive:true});
fs.writeFileSync(discoveryQueueFile,JSON.stringify(discoveryQueue,null,2)+'\n');
console.log('discovery queue:',queueById.size,'pending genuinely unpooled endpoints; selected later by candidate allocation');

// Complete inventory is kept for all.yaml; only selected work is written to candidates.json.
const candidateLimit=Math.max(1,Number(process.env.NODE_CANDIDATE_LIMIT||1500));
// Global is now primarily a discovery feeder for downstream probes. Maintenance
// must not consume the entire work budget and starve new source exploration.
const maintenanceShare=Math.max(0,Math.min(1,Number(process.env.NODE_MAINTENANCE_SHARE||0.4)));
const maintenanceLimit=Math.floor(candidateLimit*maintenanceShare);
const deadRecheckLimit=Math.max(0,Number(process.env.NODE_DEAD_RECHECK_LIMIT||50));
const nowMs=Date.now();
const poolById=new Map((poolState.nodes||[]).map(x=>[x.fingerprint,x]));
const currentRunId=process.env.GITHUB_RUN_ID||null;
let currentRunObserved=new Set();
if(currentRunId&&poolState.updatedRunId===currentRunId){
 try{
   const currentHealth=JSON.parse(fs.readFileSync('data/health.json','utf8'));
   currentRunObserved=new Set((currentHealth.results||[]).map(r=>r.fingerprint).filter(Boolean));
 }catch{}
}
const inventoryById=new Map(proxies.map(p=>[p['endpoint-id']||p._id,p]));
const maintenance=[];
for(const [id,entry] of poolById){
 if(entry.status==='dead')continue;
 const p=inventoryById.get(id);
 if(!p)continue;
 const dueAt=entry.nextProbeAt?Date.parse(entry.nextProbeAt):NaN;
 if(!Number.isFinite(dueAt)||dueAt<=nowMs){
   maintenance.push({id,proxy:p,overdueMs:Number.isFinite(dueAt)?Math.max(0,nowMs-dueAt):Number.MAX_SAFE_INTEGER});
 }
}
maintenance.sort((a,b)=>b.overdueMs-a.overdueMs||a.id.localeCompare(b.id));

/*
 * DEAD nodes are intentionally excluded from the normal inventory above:
 * they are not part of all.yaml and must only re-enter through a bounded
 * maintenance recheck. Reconstruct their last known proxy from the persistent
 * Node Asset record. This is supplemental to the normal candidate capacity.
 */
const deadRechecks=[];
for(const entry of poolState.nodes||[]){
  if(entry.status!=='dead')continue;
  const id=entry.fingerprint||entry.proxy?.['endpoint-id'];
  if(!id)continue;
  const dueAt=entry.nextProbeAt?Date.parse(entry.nextProbeAt):NaN;
  if(Number.isFinite(dueAt)&&dueAt>nowMs)continue;
  const p=entry.proxy?{...entry.proxy}:null;
  if(!p?.server||!p?.port)continue;
  p['endpoint-id']=id;
  p._id=id;
  p._poolOnly=true;
  p._source=null;
  p._sources=Array.isArray(entry.currentSources)?entry.currentSources:[];
  deadRechecks.push({
    id,
    proxy:p,
    overdueMs:Number.isFinite(dueAt)?Math.max(0,nowMs-dueAt):Number.MAX_SAFE_INTEGER
  });
}
deadRechecks.sort((a,b)=>b.overdueMs-a.overdueMs||a.id.localeCompare(b.id));
const exploration=[...queueById.values()]
  .filter(item=>!knownPoolIds.has(item.endpointId))
  .sort((a,b)=>{
    return String(a.firstDiscoveredAt||'').localeCompare(String(b.firstDiscoveredAt||''))
      || String(a.lastSelectedAt||'').localeCompare(String(b.lastSelectedAt||''));
  })
  .map(item=>item.proxy)
  .filter(Boolean);
const selectedIds=new Set(),selected=[];
const maintenanceSelected=maintenance.slice(0,maintenanceLimit);
for(const item of maintenanceSelected){
 selected.push(item.proxy); selectedIds.add(item.id);
}
// Exploration receives the remaining normal candidate capacity. This is the
// important anti-starvation rule: a large persistent pool cannot suppress
// discovery of newly published source nodes.
const explorationCapacity=Math.max(0,candidateLimit-selected.length);
for(const p of exploration.slice(0,explorationCapacity)){
 const id=p['endpoint-id']||p._id;
 if(selectedIds.has(id))continue;
 selected.push(p); selectedIds.add(id);
 const item=queueById.get(id);
 if(item)item.lastSelectedAt=new Date().toISOString();
}
// Persist the selection timestamp without consuming the backlog. A candidate
// that was selected but never observed because the workflow crashed remains in
// the queue and can be selected again on a later run. Successful observation
// removes it when Node Pool state is rebuilt.
discoveryQueue.updatedAt=new Date().toISOString();
discoveryQueue.items=[...queueById.values()];
fs.writeFileSync(discoveryQueueFile,JSON.stringify(discoveryQueue,null,2)+'\n');
console.log('candidate allocation: maintenance',maintenanceSelected.length,
  'exploration',selected.length-maintenanceSelected.length,
  'maintenanceDue',maintenance.length,'explorationAvailable',exploration.length,
  'discoveryBacklog',queueById.size,
  'limit',candidateLimit,'maintenanceShare',maintenanceShare);
// DEAD rechecks are a bounded supplemental workload: they never displace
// normal maintenance or exploration candidates from candidateLimit.
const explorationSelectedCount=selected.length-maintenanceSelected.length;
let deadRecheckSelectedCount=0;
for(const item of deadRechecks.slice(0,deadRecheckLimit)){
 if(selectedIds.has(item.id))continue;
 selected.push(item.proxy);
 selectedIds.add(item.id);
 deadRecheckSelectedCount++;
}
// Nodes observed in this workflow are retained for the later Best/Stable builds.
let retainedCurrentRunCount=0;
for(const id of currentRunObserved){
 if(selectedIds.has(id))continue;
 const p=inventoryById.get(id);
 if(!p)continue;
 selected.push(p); selectedIds.add(id);
 retainedCurrentRunCount++;
}
// Dead rechecks are reconstructed directly from persistent state and bypass
// the inventory merge above. Normalize names once more at the final workload
// boundary, after every candidate path has converged.
const candidateNames=ensureUniqueProxyNames(selected);
selected.splice(0,selected.length,...candidateNames.proxies);
if(candidateNames.collisions.length){
 console.warn('final candidate proxy-name collisions normalized:',candidateNames.collisions.length,
   JSON.stringify(candidateNames.collisions.slice(0,50)));
}
const clean=selected.map(({_source,_sources,_id,...p})=>{delete p['endpoint-id'];return p;});
const fullClean=proxies.map(({_source,_sources,_id,...p})=>{delete p['endpoint-id'];return p;});
fs.mkdirSync('subscriptions',{recursive:true});

// Keep generated subscriptions maximally compatible with stricter YAML parsers.
// In particular, public node names and credentials often contain punctuation
// such as |, :, #, %, or leading indicator-like characters. js-yaml can emit
// valid plain scalars for these, but some Clash clients use stricter YAML
// parsing rules. Quoting all strings avoids parser-dependent interpretation.
const yamlOptions={lineWidth:-1,noRefs:true,forceQuotes:true,quotingType:"'"};
function dumpSubscription(set){
  return yaml.dump({proxies:set},{...yamlOptions});
}
fs.writeFileSync('subscriptions/all.yaml',dumpSubscription(fullClean));
try{
 const h=JSON.parse(fs.readFileSync('data/health.json','utf8'));
 const history=JSON.parse(fs.readFileSync('data/history.json','utf8'));
 const hist={};
 // history.json includes the health report written earlier in this same run.
 // Exclude it here: the current result is evaluated separately by stableEligible/
 // bestEligible and must not satisfy (or block) the historical-evidence gate.
 for(const batch of history){
   if(batch.generatedAt===h.generatedAt)continue;
   for(const r of batch.results||[]) if(r.fingerprint){
     const x=hist[r.fingerprint]??={tests:0,successes:0,latencies:[]};
     x.tests+=r.rounds; x.successes+=r.successes; x.latencies.push(...(r.delays||[]).filter(v=>v>0));
   }
 }
 const metrics=new Map(Object.entries(hist).map(([id,x])=>{
   const s=[...x.latencies].sort((a,b)=>a-b), p=q=>s.length?s[Math.min(s.length-1,Math.ceil(s.length*q)-1)]:null;
   return [id,{longRate:x.tests?x.successes/x.tests:0,avg:s.length?Math.round(s.reduce((a,b)=>a+b,0)/s.length):null,p95:p(.95),tests:x.tests}];
 }));
 const stability=(()=>{try{return JSON.parse(fs.readFileSync('data/stability.json','utf8'))}catch{return null}})();
 const currentStability=new Map();
 for(const x of (stability?.healthGeneratedAt===h.generatedAt?(stability.results||[]):[])){ if(x.fingerprint)currentStability.set(x.fingerprint,x); if(x.name)currentStability.set(x.name,x); }
 const sourceQuality=new Map(Object.entries(h.sourceStats||{}).map(([name,x])=>[name,x])); const sourceReputation=(()=>{try{return JSON.parse(fs.readFileSync('data/source-reputation.json','utf8'))}catch{return {sources:{}}}})();
 // Stable/Best are persistent views of the Node Asset pool, not snapshots of
 // whichever nodes happened to be probed in this workflow. A maintenance
 // schedule deliberately leaves healthy assets untested between probe times.
 const poolProxyById=new Map();
 for(const entry of poolState.nodes||[]){
   const id=entry.fingerprint||entry.proxy?.['endpoint-id'];
   const p=entry.proxy?{...entry.proxy}:null;
   if(id&&p?.server&&p?.port&&p?.type){
     p['endpoint-id']=id;
     poolProxyById.set(id,p);
   }
 }
 const NODE_DECAY_HALF_LIFE_MS=Number(process.env.NODE_DECAY_HALF_LIFE_MS||72*60*60*1000);
 const histStats=new Map();
 for(const [id,x] of Object.entries(hist)){
   const observations=[];
   for(const batch of history) {
     if(batch.generatedAt===h.generatedAt)continue;
     const at=batch.generatedAt||batch.at||batch.timestamp;
     for(const r of batch.results||[]) if(r.fingerprint===id&&Array.isArray(r.delays)){
       for(const delay of r.delays) observations.push({at,success:Number(delay)>0,latencyMs:Number(delay)});
     }
   }
   const decayed=timeDecayedEvidence(observations,Date.now(),NODE_DECAY_HALF_LIFE_MS);
   const latencies=observations.filter(o=>o.success).map(o=>o.latencyMs).filter(Number.isFinite).sort((a,b)=>a-b);
   const avg=latencies.length?Math.round(latencies.reduce((a,b)=>a+b,0)/latencies.length):null;
   const p95=latencies.length?latencies[Math.min(latencies.length-1,Math.ceil(latencies.length*.95)-1)]:null;
   histStats.set(id,{...x,recentTests:decayed.effectiveObservations,weightedRate:decayed.rate,avg,p95,decayHalfLifeMs:NODE_DECAY_HALF_LIFE_MS});
 }
 function currentRate(r){return Number(r.successRate||0)}
 function currentLatency(r){return r.avgLatency==null?Infinity:Number(r.avgLatency)}
 function historyMetric(id){return histStats.get(id)||{tests:0,successes:0,latencies:[],recentTests:0,weightedRate:0}}
 function stableEligible(r){
   const m=historyMetric(r.fingerprint);
   // Stable is a discovery-grade gate, not China-grade trust. China
   // independently retests every newly imported node, so Global only needs
   // enough evidence to keep obviously broken endpoints out of the feed.
   const currentOk=r.rounds>=2&&currentRate(r)>=0.67&&currentLatency(r)<=8000;
   if(!currentOk)return false;
   if(m.tests===0)return r.successes>=1;
   return m.recentTests>=2&&m.weightedRate>=0.67;
 }
 function bestEligible(r){
   const m=historyMetric(r.fingerprint),st=currentStability.get(r.fingerprint)||currentStability.get(r.name);
   const currentOk=r.rounds>=3&&currentRate(r)>=0.9&&currentLatency(r)<=2500&&Number(r.p95Latency||Infinity)<=5000;
   if(!currentOk)return false;
   // When the current run has a stability confirmation, Best requires it. The
   // first build of a run happens before confirmation and therefore keeps the
   // provisional set; the final rebuild after confirmation applies this gate.
   if(stability?.healthGeneratedAt===h.generatedAt && (!st || !st.eligible))return false;
   if(m.tests===0)return r.successes>=3;
   return m.recentTests>=5&&m.weightedRate>=0.9;
 }
 const google=new Set(h.results.filter(r=>currentRate(r)>0).map(r=>r.name));
 // Node Pool lifecycle is authoritative for established Stable membership.
 // A stable asset that is not due this run must remain in Stable; otherwise a
 // normal maintenance interval would make the production feed disappear.
 const persistentStableIds=new Set(
   (poolState.nodes||[])
     .filter(entry=>entry.status==='stable')
     .map(entry=>entry.fingerprint||entry.proxy?.['endpoint-id'])
     .filter(Boolean)
 );
 const stable=new Set(
   [...persistentStableIds].map(id=>poolProxyById.get(id)?.name).filter(Boolean)
 );
 // Newly promoted nodes can enter Stable immediately from current evidence.
 for(const r of h.results) if(stableEligible(r)) stable.add(r.name);

 // Best is also a persistent selection view. When a node was not probed this
 // run, use its recent historical evidence rather than requiring a nonexistent
 // current result. Current-run evidence overrides that historical fallback.
 function historicalBestEligible(entry){
   const id=entry.fingerprint||entry.proxy?.['endpoint-id'];
   if(entry.status!=='stable'||!id)return false;
   const m=historyMetric(id);
   return m.recentTests>=5&&m.weightedRate>=0.9&&m.avg!=null&&m.avg<=2500&&m.p95!=null&&m.p95<=5000;
 }
 const bestIds=new Set(
   (poolState.nodes||[])
     .filter(historicalBestEligible)
     .map(entry=>entry.fingerprint||entry.proxy?.['endpoint-id'])
     .filter(Boolean)
 );
 for(const r of h.results) if(bestEligible(r)) bestIds.add(r.fingerprint);
 // A current run that actually observes a former Best node is authoritative:
 // if it no longer meets Best criteria, remove the historical membership.
 for(const r of h.results){
   if(!r.fingerprint)continue;
   const entry=poolById.get(r.fingerprint);
   if(entry?.status==='stable'&&!bestEligible(r))bestIds.delete(r.fingerprint);
 }
 if(stability?.healthGeneratedAt===h.generatedAt){
   for(const id of [...bestIds]){
     const result=currentStability.get(id);
     if(!result?.eligible)bestIds.delete(id);
   }
 }
 const best=new Set([...bestIds].map(id=>poolProxyById.get(id)?.name).filter(Boolean));
 function selectionScore(r,m){
  const success=Math.max(0,Math.min(1,r.successRate||0)),long=Math.max(0,Math.min(1,m?.weightedRate??m?.longRate??0));
  const latency=m?.avg?Math.max(0,1-Math.min(1,m.avg/5000)):0,p95=m?.p95?Math.max(0,1-Math.min(1,m.p95/10000)):0;
  const sourceList=Array.isArray(r.sources)?r.sources:[r.source].filter(Boolean);
  // Source reputation is deliberately not folded into node quality scoring.
  // Provenance is descriptive metadata only; node score comes from node evidence.
  const provenance=Math.min(1,Math.max(0,(sourceList.length-1)/3));
  return Math.round(100*(0.38*success+0.35*long+0.15*latency+0.09*p95+0.03*provenance));
 }
 const pick=set=>clean.filter(p=>set.has(p.name));

 // Country pool: keep a small, intentional set of well-known regions rather
 // than trying to maximize geographic coverage. Prefer nodes that already
 // passed the current health checks, and cap each country independently.
 const COUNTRY_TARGETS={
   US:'United States',JP:'Japan',KR:'South Korea',SG:'Singapore',
   GB:'United Kingdom',DE:'Germany',FR:'France',NL:'Netherlands',
   CA:'Canada',AU:'Australia',IN:'India',TW:'Taiwan',HK:'Hong Kong'
 };
 const COUNTRY_LIMIT=3;
 function countryCodeFromName(name){
   const m=String(name||'').match(/(?:^|\s|[^A-Za-z])([\u{1F1E6}-\u{1F1FF}]{2})(?=[A-Z]{2}_|\||\s|$)/u);
   if(m){
     const chars=[...m[1]];
     if(chars.length===2){
       const code=chars.map(c=>String.fromCharCode(c.codePointAt(0)-0x1F1E6+65)).join('');
       if(COUNTRY_TARGETS[code])return code;
     }
   }
   const iso=String(name||'').match(/(?:^|[^A-Za-z])([A-Z]{2})_\d+(?:\||$)/);
   return iso&&COUNTRY_TARGETS[iso[1]]?iso[1]:null;
 }
 const candidateByName=new Map(clean.map(p=>[p.name,p]));
 let geoByHost={};
 try{geoByHost=JSON.parse(fs.readFileSync('data/ip-geolocation.json','utf8'))}catch{}
 const countryBuckets=new Map(Object.keys(COUNTRY_TARGETS).map(k=>[k,[]]));
 for(const r of h.results){
   const p=candidateByName.get(r.name); if(!p)continue;
   const geo=geoByHost[String(p.server||'')];
   // Country membership is based on the resolved server IP. If geolocation
   // failed, fall back to the source-declared country so the pool does not
   // disappear completely; the record is marked as fallback in metadata.
   const detected=geo?.country_code&&COUNTRY_TARGETS[geo.country_code]?geo.country_code:null;
   const declared=countryCodeFromName(p.name);
   const code=detected||declared; if(!code)continue;
   const m=historyMetric(r.fingerprint);
   const usable=r.rounds>=2&&currentRate(r)>=0.8&&currentLatency(r)<=5000;
   if(!usable)continue;
   countryBuckets.get(code).push({
     proxy:p,result:r,score:selectionScore(r,m),
     detectedCountry:detected,declaredCountry:declared,
     countrySource:detected?'ip':'declared'
   });
 }
 const countrySelected=[];
 for(const [code,list] of countryBuckets){
   list.sort((a,b)=>b.score-a.score);
   const selected=[];
   const protocols=new Set();
   for(const item of list){
     const type=String(item.proxy.type||'').toLowerCase();
     if(selected.length>=COUNTRY_LIMIT)break;
     if(!protocols.has(type)){selected.push(item);protocols.add(type);}
   }
   for(const item of list){
     if(selected.length>=COUNTRY_LIMIT)break;
     if(!selected.includes(item))selected.push(item);
   }
   countrySelected.push(...selected.map(x=>x.proxy));
 }
 const countrySet=new Set(countrySelected.map(p=>p.name));
 fs.writeFileSync('subscriptions/country.yaml',dumpSubscription(countrySelected));
 fs.writeFileSync('data/country-pool.json',JSON.stringify({
   generatedAt:new Date().toISOString(),
   targets:COUNTRY_TARGETS,
   limitPerCountry:COUNTRY_LIMIT,
   countries:Object.fromEntries([...countryBuckets].map(([code,list])=>[
     code,
     {name:COUNTRY_TARGETS[code],available:list.length,selected:list.filter(x=>countrySet.has(x.proxy.name)).slice(0,COUNTRY_LIMIT).map(x=>({name:x.proxy.name,type:x.proxy.type,score:x.score,declaredCountry:x.declaredCountry,detectedCountry:x.detectedCountry,countrySource:x.countrySource}))}
   ]))
 },null,2));
 console.log('country pool:',countrySelected.length,'nodes across',Object.values(Object.fromEntries([...countryBuckets].map(([k,v])=>[k,v.length]))).filter(x=>x>0).length,'countries');
 fs.writeFileSync('subscriptions/google.yaml',dumpSubscription(pick(google)));
 // Persistent assets may not be in the current candidate set, so resolve
 // their proxy directly from the Node Pool when necessary.
 const stableOutput=[...persistentStableIds].map(id=>poolProxyById.get(id)).filter(Boolean);
 for(const p of clean) if(stable.has(p.name)&&!stableOutput.some(x=>x.name===p.name))stableOutput.push(p);
 fs.writeFileSync('subscriptions/stable.yaml',dumpSubscription(stableOutput));
 const bestOutput=[...bestIds].map(id=>poolProxyById.get(id)).filter(Boolean);
 for(const p of clean) if(best.has(p.name)&&!bestOutput.some(x=>x.name===p.name))bestOutput.push(p);
 fs.writeFileSync('subscriptions/best.yaml',dumpSubscription(bestOutput));
 const scored=h.results.map(r=>{const m=metrics.get(r.fingerprint)||{};return {...r,selectionScore:selectionScore(r,m)}}).sort((a,b)=>b.selectionScore-a.selectionScore);
 fs.writeFileSync('data/scores.json',JSON.stringify({generatedAt:new Date().toISOString(),results:scored,sourceQuality:Object.fromEntries(sourceQuality)},null,2));
 const sourceHistory=[];
 try{sourceHistory.push(...JSON.parse(fs.readFileSync('data/source-history.json','utf8')))}catch{}
 const nowIso=new Date().toISOString();
 sourceHistory.push({generatedAt:nowIso,sources:Object.fromEntries(sourceQuality)});
 const sourceRuns=sourceHistory.slice(-30),sourceReputationOut={generatedAt:nowIso,sources:{}};
 const sourceEvolution=(()=>{try{return JSON.parse(fs.readFileSync('data/source-evolution.json','utf8'))}catch{return {runs:[]}}})();
 const sourceNames=new Set([
   ...sourceRuns.flatMap(run=>Object.keys(run.sources||{})),
   ...Object.keys((sourceEvolution.runs?.at(-1)?.sources)||{})
 ]);
 const registryState=(()=>{try{return JSON.parse(fs.readFileSync('data/sources.json','utf8'))}catch{return {sources:[]}}})();
 const registryById=new Map((registryState.sources||[]).map(s=>[s.name||s.url,s]));
 for(const source of sourceNames){
   const observations=sourceRuns.flatMap(run=>{
     const x=run.sources?.[source];
     if(!x)return [];
     return [{at:run.generatedAt,successRate:Number(x.successRate||0),nodeSuccessRate:Number(x.nodeSuccessRate||0),avgLatency:x.avgLatency==null?null:Number(x.avgLatency),nodes:Number(x.nodes||0)}];
   });
   const recent=observations;
   const nowMs=Date.now();
   const totalWeight=recent.reduce((sum,x)=>sum+timeDecayWeight(nowMs,x.at,NODE_DECAY_HALF_LIFE_MS),0);
   const weightedNodeSuccess=totalWeight?recent.reduce((sum,x)=>sum+Number(x.nodeSuccessRate||0)*timeDecayWeight(nowMs,x.at,NODE_DECAY_HALF_LIFE_MS),0)/totalWeight:0;
   const weightedTestSuccess=totalWeight?recent.reduce((sum,x)=>sum+Number(x.successRate||0)*timeDecayWeight(nowMs,x.at,NODE_DECAY_HALF_LIFE_MS),0)/totalWeight:0;
   const weightedNodes=totalWeight?recent.reduce((sum,x)=>sum+Number(x.nodes||0)*timeDecayWeight(nowMs,x.at,NODE_DECAY_HALF_LIFE_MS),0)/totalWeight:0;
   const weightedSuccessfulNodes=totalWeight?recent.reduce((sum,x)=>sum+Number(x.nodes||0)*Number(x.nodeSuccessRate||0)*timeDecayWeight(nowMs,x.at,NODE_DECAY_HALF_LIFE_MS),0)/totalWeight:0;
   const alpha=2,beta=2,posteriorN=weightedNodes,posteriorS=weightedSuccessfulNodes,posteriorMean=(posteriorS+alpha)/(posteriorN+alpha+beta),phat=posteriorN>0?posteriorS/posteriorN:0,z=1.645;
   const denom=1+(z*z/Math.max(1,posteriorN));
   const wilsonLower=posteriorN>0?Math.max(0,(phat+(z*z/(2*posteriorN))-z*Math.sqrt((phat*(1-phat)/posteriorN)+(z*z/(4*posteriorN*posteriorN))))/denom):0;
   const usable=recent.filter(x=>x.avgLatency!=null),avgLatency=usable.length?Math.round(usable.reduce((s,x)=>s+x.avgLatency,0)/usable.length):null,last=recent.at(-1);
   const lastObservedAt=last?.at||registryById.get(source)?.lastSeen||null;
   const stalenessDays=lastObservedAt?Math.max(0,(Date.now()-Date.parse(lastObservedAt))/86400000):Infinity;
   const evolutionRuns=(sourceEvolution.runs||[]).map(run=>run.sources?.[source]).filter(Boolean).slice(-12);
   const churn=evolutionRuns.filter(x=>x.replacementRate!=null).map(x=>Number(x.replacementRate));
   const avgReplacementRate=churn.length?churn.reduce((a,b)=>a+b,0)/churn.length:null;
   const qualityTrend=evolutionRuns.length>=2?Number((Number(evolutionRuns.at(-1).quality||0)-Number(evolutionRuns[0].quality||0)).toFixed(4)):null;

   let status;
   if(stalenessDays>30)status='dead';
   else if(stalenessDays>7)status='stale';
   else if(recent.length>=6&&recent.slice(-6).every(x=>x.nodeSuccessRate<0.1))status='degraded';
   else if(posteriorN>=10&&wilsonLower<0.35)status='weak';
   else if(posteriorN>=20&&wilsonLower>=0.70)status='trusted';
   else status='normal';

   sourceReputationOut.sources[source]={
     runs:observations.length,
     weightedNodeSuccessRate:Number(weightedNodeSuccess.toFixed(4)),
     weightedTestSuccessRate:Number(weightedTestSuccess.toFixed(4)),
     effectiveNodes:Number(posteriorN.toFixed(2)),
     effectiveSuccessfulNodes:Number(posteriorS.toFixed(2)),
     posteriorMean:Number(posteriorMean.toFixed(4)),
     lowerBound90:Number(wilsonLower.toFixed(4)),
     avgLatency,
     currentNodeSuccessRate:last?.nodeSuccessRate??0,
     currentSuccessRate:last?.successRate??0,
     currentNodes:last?.nodes??0,
     lastObservedAt,
     stalenessDays:Number.isFinite(stalenessDays)?Number(stalenessDays.toFixed(2)):null,
     evolution:{observations:evolutionRuns.length,avgReplacementRate:avgReplacementRate==null?null:Number(avgReplacementRate.toFixed(4)),qualityTrend},
     status
   };
 }
fs.writeFileSync('data/source-history.json',JSON.stringify(sourceRuns,null,2));
 fs.writeFileSync('data/source-reputation.json',JSON.stringify(sourceReputationOut,null,2));
 try{
   const registry=JSON.parse(fs.readFileSync('data/sources.json','utf8')),fetched=new Set(raw.map(x=>x.name));
   for(const s of registry.sources||[]){
     const id=s.name||s.url,rep=sourceReputationOut.sources?.[id];
     if(rep){
       s.reputation=rep.weightedNodeSuccessRate;
       if(!s.fetchFailures)s.status=rep.status==='trusted'?'trusted'
         :rep.status==='degraded'?'weak'
         :rep.status==='weak'?'weak'
         :rep.status==='stale'?'stale'
         :rep.status==='dead'?'dead'
         :(s.status==='candidate'?'normal':s.status);
     }
     if(fetched.has(id)){s.fetchFailures=0;s.lastSeen=new Date().toISOString();}
     if(s.status==='dead')s.nextProbeAt=new Date(Date.now()+30*86400000).toISOString();
     else if(s.status==='stale')s.nextProbeAt=new Date(Date.now()+7*86400000).toISOString();
     else if(s.status==='trusted')s.nextProbeAt=new Date(Date.now()+24*3600000).toISOString();
     else if(s.status==='normal')s.nextProbeAt=new Date(Date.now()+12*3600000).toISOString();
     else if(s.status==='weak')s.nextProbeAt=new Date(Date.now()+72*3600000).toISOString();
     else s.nextProbeAt=new Date(Date.now()+6*3600000).toISOString();
   }
   registry.updatedAt=new Date().toISOString();
   fs.writeFileSync('data/sources.json',JSON.stringify(registry,null,2));
 }catch(e){console.log('source registry update skipped:',e.message)}
 console.log('google/stable/best:',google.size,stableOutput.length,bestOutput.length,'persistent stable:',persistentStableIds.size,'historical best:',bestIds.size);
}catch(e){console.log('health data unavailable; only all.yaml generated:',e.message)}
fs.writeFileSync('data/candidates.json',JSON.stringify(selected,null,2));
console.log('workload:','maintenance selected:',maintenanceSelected.length,'exploration selected:',explorationSelectedCount,'dead recheck selected:',deadRecheckSelectedCount,'retained current-run:',retainedCurrentRunCount,'total selected:',selected.length,'clean candidates:',clean.length,'maintenance due:',maintenance.length,'exploration available:',exploration.length,'dead rechecks due:',deadRechecks.length,'capacity:',candidateLimit,'dead recheck cap:',deadRecheckLimit);
