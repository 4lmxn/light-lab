const fs=require('node:fs');const vm=require('node:vm');const assert=require('node:assert/strict');
const source=fs.readFileSync('static/app.js','utf8');
const dsp=source.slice(source.indexOf('function bandEnergy'),source.indexOf('// End DSP.'));
const ctx={};vm.createContext(ctx);vm.runInContext(dsp+';globalThis.MusicTracker=MusicTracker;',ctx);
const db=new Float32Array(1024).fill(-Infinity);db[Math.round(100*2048/48000)]=-20;
assert(ctx.bandEnergy(db,48000,2048,40,250)>0);assert.equal(ctx.bandEnergy(db,48000,2048,2000,10000),0);
const tracker=new ctx.MusicTracker();
for(let i=0;i<120;i++)assert.equal(tracker.step([0,0,0],i*16,1.5,.55).hit,false);
let hits=0;for(let i=0;i<240;i++){const beat=i%30<3;const r=tracker.step([beat?.1:.001,.002,.001],2000+i*16,1.5,.55);if(r.hit)hits++;for(const n of r.bands)assert(n>=0&&n<=1)}
assert(hits>=6&&hits<=8,`Expected roughly 8 kicks, got ${hits}`);
const steady=new ctx.MusicTracker();let steadyHits=0;for(let i=0;i<300;i++)if(steady.step([.05,.02,.01],i*16,1.5,.55).hit)steadyHits++;
assert(steadyHits<=1,'Steady noise must not repeatedly trigger beats');
for(let i=0;i<180;i++)tracker.step([0,0,0],7000+i*16,1.5,.55);assert(Math.max(...tracker.smooth)<.001);
for(let h=-360;h<720;h+=7)for(const x of Object.values(ctx.hsv(h)))assert(Number.isInteger(x)&&x>=0&&x<=255);
console.log('PASS: band isolation, silence, rhythmic kick detection, steady-noise rejection, decay, RGB bounds');
for(const [genre,bpm] of [['techno',140],['house',124],['pop',100],['chill',80]]){
 for(const fps of [30,60,120]){
  const t=new ctx.MusicTracker();let result;
  for(let now=0;now<16000;now+=1000/fps){const kick=(now%(60000/bpm))<65;result=t.step([kick?.08:.001,.006,.002],now,1.5,.55,genre)}
  assert(result.bpm&&Math.abs(result.bpm-bpm)<8,`${genre} at ${fps}fps: expected ${bpm}, got ${result.bpm}`);
  assert(result.confidence>=.65);
 }
}
const calibrated=new ctx.MusicTracker();calibrated.noise=[.03,.02,.01];for(let now=0;now<1000;now+=16)assert.equal(calibrated.step([.029,.019,.009],now,1.5,.5).audible,false);
console.log('PASS: genre tempo estimates at 30/60/120 fps and calibrated noise rejection');
vm.runInContext('globalThis.BeatLatch=BeatLatch;',ctx);
const latch=new ctx.BeatLatch();latch.hit(100);assert.equal(latch.value(250),1);latch.clear();assert.equal(latch.value(260),0);latch.hit(300);assert.equal(latch.value(700),0);
const rumble=new ctx.MusicTracker();let falseHits=0;for(let now=0;now<10000;now+=16){const r=rumble.step([.02+.001*Math.sin(now/500),.003,.001],now,1.5,.55);if(r.hit)falseHits++}assert(falseHits<=1);
console.log('PASS: transient holding, expiry, consumption, and slow-rumble rejection');
vm.runInContext('globalThis.BeatPredictor=BeatPredictor;globalThis.AutoProfile=AutoProfile;',ctx);
const predictor=new ctx.BeatPredictor(),sent=[];
for(let now=0;now<=6000;now+=20){
 const hit=now%500===0;
 predictor.update({audible:true,bpm:120,confidence:.95,hit},now);
 const target=predictor.due(now,100);
 if(target!==null){assert(Math.abs(now+100-target)<=20);predictor.mark(target);sent.push(target);assert.equal(predictor.due(now,100),null)}
}
assert(sent.length>=10);assert.equal(new Set(sent).size,sent.length);
predictor.update({audible:false,bpm:120,confidence:1,hit:false},6020);assert.equal(predictor.due(6400,100),null);
const uncertain=new ctx.BeatPredictor();uncertain.update({audible:true,bpm:120,confidence:.5,hit:true},0);assert.equal(uncertain.due(400,100),null);
const lost=new ctx.BeatPredictor();lost.update({audible:true,bpm:120,confidence:1,hit:true},0);lost.update({audible:true,bpm:120,confidence:1,hit:false},800);assert.equal(lost.due(900,100),null);
const auto=new ctx.AutoProfile();let profile;
for(let now=0;now<20000;now+=20)profile=auto.step([.1,.02,.01],{audible:true,bpm:140,confidence:.95,energy:.65,dt:20},now);
assert.equal(profile,'techno');
for(let now=20000;now<23000;now+=20)profile=auto.step([.01,.1,.05],{audible:true,bpm:95,confidence:.8,energy:.6,dt:20},now);
assert.equal(profile,'techno','Brief change must not flap profiles');
for(let now=23000;now<42000;now+=20)profile=auto.step([.01,.1,.05],{audible:true,bpm:95,confidence:.8,energy:.6,dt:20},now);
assert.equal(profile,'pop');
assert.equal(auto.step([0,0,0],{audible:false,dt:20},43000),'pop');
console.log('PASS: predictive lead, no duplicate triggers, confidence/silence/lost-beat fallback, automatic switching hysteresis');
vm.runInContext('globalThis.TempoTracker=TempoTracker;',ctx);
// Deterministic PRNG so failures reproduce.
let seed=7;const rnd=()=>(seed=(seed*1664525+1013904223)>>>0)/4294967296;
function runTempo({bpm,seconds=14,drop=0,jitter=0,offset=130}){
 const t=new ctx.TempoTracker(),period=60000/bpm;let lockedAt=null,now=0,last;
 const kicks=[];for(let k=0;k*period<seconds*1000;k++)if(rnd()>=drop)kicks.push(offset+k*period);
 for(now=0;now<seconds*1000;now+=20+(rnd()-.5)*jitter){
  let kick=0;for(const k of kicks){const d=now-k;if(d>=0&&d<140)kick=Math.max(kick,Math.exp(-d/45))}
  const hat=(now%(period/2))<30?.01:0;
  t.push([.002+.08*kick+rnd()*.003,.004+hat+rnd()*.002,.002+rnd()*.001],now,true,[.0005,.0005,.0005]);
  if(t.locked&&lockedAt===null)lockedAt=now;last=now;
 }
 // Phase error vs true kick grid, wrapped to ±period/2.
 const err=t.phase===null?null:(((t.phase-offset)%period)+1.5*period)%period-period/2;
 return {t,lockedAt,err,period};
}
for(const bpm of [90,100,124,128,140,150]){
 for(const [label,opt] of [['clean',{}],['jittery ticks',{jitter:12}],['25% dropped kicks',{drop:.25}]]){
  const r=runTempo({bpm,...opt});
  assert(r.lockedAt!==null&&r.lockedAt<=(opt.drop?9000:6500),`${bpm} ${label}: lock at ${r.lockedAt}`);
  assert(Math.abs(r.t.bpm-bpm)<=2,`${bpm} ${label}: bpm ${r.t.bpm}`);
  assert(Math.abs(r.err)<=35,`${bpm} ${label}: phase err ${r.err}`);
 }
}
// Must not lock on steady tone, or on irregular onsets.
const flat=new ctx.TempoTracker();for(let now=0;now<15000;now+=20)flat.push([.05+rnd()*.001,.02,.01],now,true,[.0005,.0005,.0005]);assert.equal(flat.locked,false);
const chaos=new ctx.TempoTracker();let nextHit=0;for(let now=0;now<20000;now+=20){let k=0;if(now>=nextHit){k=.08;nextHit=now+150+rnd()*900}chaos.push([.002+k,.004,.002],now,true,[.0005,.0005,.0005])}
assert.equal(chaos.locked,false,'Random onsets must not lock');
// Silence for >2 s releases the lock.
const rel=runTempo({bpm:124}).t;for(let now=14000;now<17000;now+=20)rel.push([0,0,0],now,false);assert.equal(rel.locked,false);
console.log('PASS: autocorrelation tempo lock ≤6.5 s (≤9 s with 25% dropped kicks), ±2 BPM, phase ±35 ms, survives dropped kicks, rejects noise/random onsets, releases on silence');
