const $=s=>document.querySelector(s), token=$('meta[name="light-token"]').content;
let linkDelay=100;
let pilot={}, mode=null, stream=null, audio=null, loop=null, generation=0, busy=false, pending=null;
const scenes=[15,16,3,1,5,4];
// Hidden tabs throttle main-thread timers to ~1/s; worker timers keep live audio modes at full rate in the background.
const timerWorker=new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'],{type:'text/javascript'})));
const timerCallbacks=new Map();let timerId=0;
timerWorker.onmessage=e=>{const fn=timerCallbacks.get(e.data);timerCallbacks.delete(e.data);fn?.()};
function later(fn,ms){const id=++timerId;timerCallbacks.set(id,fn);timerWorker.postMessage([id,ms]);return id}
function cancelLater(id){timerCallbacks.delete(id)}
function notice(text,error=false){$('#notice').textContent=text;$('#notice').classList.toggle('error',error)}
async function api(path,data){const r=await fetch('/api/'+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','X-Light-Token':token}:{},body:data?JSON.stringify(data):undefined});const j=await r.json();if(!r.ok)throw Error(j.error||'Could not reach light');return j}
function paint(){ $('#power').disabled=false;$('#power').textContent=pilot.state?'Turn off':'Turn on';$('#power').setAttribute('aria-pressed',!!pilot.state);$('#orb').classList.toggle('off',!pilot.state);if(pilot.dimming){$('#brightness').value=pilot.dimming;$('#brightnessValue').textContent=pilot.dimming+'%'}if(pilot.temp){$('#warmth').value=pilot.temp;$('#warmthValue').textContent=pilot.temp+' K'}if(pilot.r!==undefined)document.documentElement.style.setProperty('--glow',`rgb(${pilot.r},${pilot.g},${pilot.b})`);document.querySelectorAll('[data-scene]').forEach(b=>b.classList.toggle('active',+b.dataset.scene===pilot.sceneId))}
async function refresh(){if(mode||busy)return;try{const s=await api('status');pilot=s.pilot;paint();$('#connection').textContent='● Connected · '+s.ip;showTimer(s.deadline)}catch(e){$('#connection').textContent='○ Light unavailable';notice(e.message,true)}}
async function send(params,quiet=false){if(busy){pending={params,quiet};return}busy=true;try{const sentAt=performance.now();await api('pilot',params);linkDelay=linkDelay*.75+(performance.now()-sentAt)*.25;$('#latency').textContent=Math.round(linkDelay)+' ms';if('temp'in params||'r'in params){delete pilot.temp;delete pilot.r;delete pilot.g;delete pilot.b;pilot.sceneId=0}Object.assign(pilot,params);paint();if(!quiet)notice('Light updated.')}catch(e){notice(e.message,true);if(mode)stop(false)}finally{busy=false;if(pending){const next=pending;pending=null;send(next.params,next.quiet)}}}
function stop(tell=true){if(typeof extraCleanup==='function')extraCleanup();generation++;clearInterval(loop);loop=null;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;if(audio)audio.close().catch(()=>{});audio=null;mode=null;pending=null;$('#mic').textContent='Start microphone';$('#screen').textContent='Share a screen';$('#mic').classList.remove('live');$('#screen').classList.remove('live');$('#modeLabel').textContent='Manual control';$('#level').value=0;if(tell)notice('Live input stopped. Light holds its last setting.')}
function manual(p){stop(false);send(p)}
function rgb(hex){return {r:parseInt(hex.slice(1,3),16),g:parseInt(hex.slice(3,5),16),b:parseInt(hex.slice(5,7),16)}}
$('#power').onclick=()=>manual({state:!pilot.state});
$('#brightness').oninput=e=>$('#brightnessValue').textContent=e.target.value+'%';$('#brightness').onchange=e=>manual({state:true,dimming:+e.target.value});
$('#warmth').oninput=e=>$('#warmthValue').textContent=e.target.value+' K';$('#warmth').onchange=e=>manual({state:true,temp:+e.target.value});
$('#color').onchange=e=>manual({state:true,...rgb(e.target.value)});
document.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>manual({state:true,...rgb(b.dataset.color)}));document.querySelectorAll('[data-scene]').forEach(b=>b.onclick=()=>manual({state:true,sceneId:+b.dataset.scene}));
$('#screen').onclick=async()=>{if(mode==='screen'){stop();return}stop(false);const gen=generation;try{if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Screen capture is unavailable here. Open this app in Chrome or Safari.');const captured=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:5},audio:false});if(gen!==generation){captured.getTracks().forEach(t=>t.stop());return}stream=captured;const video=document.createElement('video');video.muted=true;video.srcObject=stream;await video.play();const canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;const ctx=canvas.getContext('2d',{willReadFrequently:true});mode='screen';$('#screen').textContent='Stop sharing';$('#screen').classList.add('live');$('#modeLabel').textContent='Following your screen';notice('Screen sync active. Choose content with color; sharing this app itself creates a feedback loop.');let previous=[128,128,128];loop=setInterval(()=>{if(busy||video.readyState<2)return;ctx.drawImage(video,0,0,32,18);const d=ctx.getImageData(0,0,32,18).data;const c=[0,0,0];for(let i=0;i<d.length;i+=4)for(let j=0;j<3;j++)c[j]+=d[i+j];previous=c.map((x,j)=>Math.round(previous[j]*.55+(x/576)*.45));send({state:true,r:previous[0],g:previous[1],b:previous[2],dimming:Math.max(10,Math.round(Math.max(...previous)/255*90))},true)},500);stream.getTracks().forEach(t=>t.onended=()=>stop())}catch(e){stop(false);notice(e.message,true)}};
function showTimer(deadline){$('#cancelTimer').hidden=!deadline;$('#timerStatus').textContent=deadline?'Off at '+new Date(deadline*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''}
async function setTimer(minutes){try{const r=await api('timer',{minutes});showTimer(r.deadline);notice(minutes?`Sleep timer set for ${minutes} minutes. Keep the server running.`:'Sleep timer cancelled.')}catch(e){notice(e.message,true)}}
$('#timer').onclick=()=>{stop(false);setTimer(+$('#minutes').value)};$('#cancelTimer').onclick=()=>setTimer(0);
function parseCommand(text){let s=text.toLowerCase().trim();const p={state:true};const match=s.match(/\b(\d{1,3})\s*%/);if(match){const n=+match[1];if(n<10||n>100)throw Error('Choose brightness from 10% to 100%, or use “off”.');p.dimming=n;s=s.replace(match[0],'').trim()}s=s.replace(/\b(turn|the|light|lights|set|to|please|brightness)\b/g,'').replace(/\s+/g,' ').trim();const colors={red:'#ff0000',blue:'#004cff',green:'#00ff44',pink:'#ff408f',purple:'#a040ff',orange:'#ff6200',yellow:'#ffd200',mint:'#a5eb9b'};const names={focus:15,relax:16,sunset:3,ocean:1,fireplace:5,party:4,night:14};if(s==='off')return {state:false};if(s==='on'||s==='')return p;if(colors[s])return {...p,...rgb(colors[s])};if(names[s])return {...p,sceneId:names[s]};if(['warm','warm white'].includes(s))return {...p,temp:2700};if(['cool','white','daylight'].includes(s))return {...p,temp:6500};if(/^#[0-9a-f]{6}$/.test(s))return {...p,...rgb(s)};throw Error('Try “blue 50%”, “warm”, “focus”, “#ff663d”, or “off”.')}
$('#commandForm').onsubmit=e=>{e.preventDefault();try{manual(parseCommand($('#command').value))}catch(e){notice(e.message,true)}};
document.addEventListener('keydown',e=>{if(e.key==='Escape'){stop();return}if(/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName)||e.metaKey||e.ctrlKey||e.altKey)return;if(e.code==='Space'){e.preventDefault();if('state'in pilot)manual({state:!pilot.state})}else if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();manual({state:true,dimming:Math.max(10,Math.min(100,(pilot.dimming||50)+(e.key==='ArrowUp'?10:-10)))})}else if(/^[1-6]$/.test(e.key))manual({state:true,sceneId:scenes[+e.key-1]})});
window.addEventListener('pagehide',()=>stop(false));refresh();setInterval(refresh,5000);

// Music DSP: frequency bands are normalized against a slowly decaying peak.
function bandEnergy(db, sampleRate, fftSize, low, high){
  const from=Math.max(1,Math.ceil(low*fftSize/sampleRate));
  const to=Math.min(db.length-1,Math.floor(high*fftSize/sampleRate));
  let energy=0;for(let i=from;i<=to;i++)energy+=10**(db[i]/10);
  return Math.sqrt(energy/Math.max(1,to-from+1));
}
function hsv(h,s=0.85,v=1){h=((h%360)+360)%360;const f=n=>{const k=(n+h/60)%6;return Math.round(255*v*(1-s*Math.max(0,Math.min(k,4-k,1))))};return {r:f(5),g:f(3),b:f(1)}}
const GENRES={
 analysis:{range:[65,180],threshold:1.35,refractory:260,decay:250,weights:[.5,.3,.2]},
 techno:{range:[110,160],threshold:1.5,refractory:280,decay:180,palette:[280,195,330,245],every:4,weights:[.7,.18,.12],hint:'Kick-led pulses, deep color, a new shade every four beats.'},
 house:{range:[105,140],threshold:1.35,refractory:310,decay:290,palette:[25,325,185,45],every:4,weights:[.55,.3,.15],hint:'Rolling bass, warmer colors, and a softer groove.'},
 pop:{range:[70,180],threshold:1.3,refractory:260,decay:350,palette:[330,40,190,275],every:2,weights:[.35,.45,.2],hint:'More vocal energy, bright choruses, and lively color.'},
 chill:{range:[60,130],threshold:1.6,refractory:400,decay:650,palette:[175,220,275,30],every:8,weights:[.3,.45,.25],hint:'Long fades and gentle changes through quieter passages.'}
};
class MusicTracker{
 constructor(){this.peaks=[.015,.008,.004];this.smooth=[0,0,0];this.average=.01;this.lastBeat=-1000;this.previousBass=0;this.fluxMean=0;this.fluxSpread=0;this.armed=true;this.pulse=0;this.hue=180;this.hits=0;this.time=null;this.intervals=[];this.noise=[.0005,.0005,.0005];this.longEnergy=.05;this.genre=null;this.bpm=null;this.confidence=0}
 step(raw,now,gain,motion,genre='techno'){
  const p=GENRES[genre]||GENRES.techno;
  if(this.genre!==genre){this.genre=genre;this.intervals=[];this.bpm=null;this.confidence=0;this.lastBeat=-1000;this.hits=0}
  const dt=this.time===null?16:Math.max(1,Math.min(100,now-this.time));this.time=now;
  const clean=raw.map((v,i)=>Math.max(0,v-this.noise[i]));
  const audible=clean.some((v,i)=>v*gain>Math.max(.00025,this.noise[i]*.4));
  const levels=clean.map((x,i)=>{this.peaks[i]=Math.max([.003,.002,.001][i],x,this.peaks[i]*Math.exp(-dt/7500));return audible?Math.min(1,x/this.peaks[i]*gain*.65):0});
  const bass=clean[0],onset=bass-this.previousBass;
  // Positive low-frequency change must stand above its recent variability.
  const flux=Math.max(0,onset)*16/dt;
  const floor=Math.max(.0004/gain,this.fluxMean+this.fluxSpread*1.2);
  if(bass<this.average*1.12||now-this.lastBeat>700)this.armed=true;
  const hit=this.armed&&audible&&bass*gain>.0015&&bass>this.average*p.threshold&&flux>floor&&now-this.lastBeat>p.refractory;
  const adapt=1-Math.exp(-dt/850);this.fluxSpread+=(Math.abs(flux-this.fluxMean)-this.fluxSpread)*adapt;this.fluxMean+=(flux-this.fluxMean)*adapt;
  if(hit)this.armed=false;
  const avgAlpha=1-Math.exp(-dt/500);this.average+=(bass-this.average)*avgAlpha;this.previousBass=bass;
  if(hit){
   const interval=now-this.lastBeat;
   if(this.lastBeat>=0&&interval>250&&interval<1600){let normalized=interval;while(60000/normalized<p.range[0])normalized/=2;while(60000/normalized>p.range[1])normalized*=2;if(60000/normalized>=p.range[0]){this.intervals.push(normalized);if(this.intervals.length>10)this.intervals.shift()}}
   this.lastBeat=now;this.pulse=1;this.hue=(this.hue+47)%360;this.hits++;
  }else this.pulse*=Math.exp(-dt/p.decay);
  if(this.intervals.length>=4){const ordered=[...this.intervals].sort((a,b)=>a-b),median=ordered[Math.floor(ordered.length/2)];this.confidence=this.intervals.filter(x=>Math.abs(x-median)/median<.12).length/this.intervals.length;this.bpm=this.confidence>=.65?Math.round(60000/median):null}
  if(now-this.lastBeat>2500){this.bpm=null;this.confidence=0;this.intervals=[]}
  this.smooth=levels.map((x,i)=>{const tau=x>this.smooth[i]?25+(1-motion)*100:100+(1-motion)*260;return this.smooth[i]+(x-this.smooth[i])*(1-Math.exp(-dt/tau))});
  const energy=this.smooth.reduce((sum,x,i)=>sum+x*p.weights[i],0);this.longEnergy+=(energy-this.longEnergy)*(1-Math.exp(-dt/6000));
  const feel=!audible?'Quiet':energy<.14?'Breakdown':energy>this.longEnergy*1.3&&energy>.35?'Lift':energy>.55?'High energy':'Groove';
  return {bands:this.smooth,hit,pulse:this.pulse,hue:this.hue,hits:this.hits,audible,bpm:this.bpm,confidence:this.confidence,feel,energy,dt};
 }
}
class BeatLatch{
 constructor(){this.at=-Infinity;this.strength=0}
 hit(now,strength=1){this.at=now;this.strength=strength}
 value(now){return now-this.at<=350?this.strength:0}
 clear(){this.strength=0}
}
// Lightweight causal phase tracker; original implementation, not BTrack/BeatNet.
class BeatPredictor{
 constructor(){this.phase=null;this.period=500;this.lastHit=-Infinity;this.lastSent=-Infinity;this.locked=false}
 update(data,now){
  this.locked=!!(data.audible&&data.bpm&&data.confidence>=.8);
  if(!this.locked){this.phase=null;return}
  const period=60000/data.bpm;
  if(data.hit){
   if(this.phase===null||Math.abs(period-this.period)/this.period>.12){this.phase=now;this.period=period}
   else{const expected=this.phase+Math.round((now-this.phase)/this.period)*this.period;const error=now-expected;if(Math.abs(error)>this.period*.22){this.phase=now;this.locked=false}else this.phase+=error*.3;this.period+=(period-this.period)*.15}
   this.lastHit=now;
  }
  if(now-this.lastHit>this.period*1.45){this.locked=false;this.phase=null}
 }
 due(now,lead){
  if(!this.locked||this.phase===null)return null;
  // Bound lookahead to part of one beat; never extrapolate many beats.
  lead=Math.min(Math.max(0,lead),this.period*.65);
  const n=Math.floor((now+lead-this.phase)/this.period);
  const target=this.phase+n*this.period;
  if(target<=this.lastHit+this.period*.5||Math.abs(target-this.lastSent)<this.period*.55)return null;
  const late=now-(target-lead);
  return late>=0&&late<=55?target:null;
 }
 follow(t,data,now){
  this.locked=!!(data.audible&&t.locked&&t.phase!==null);
  if(!this.locked){this.phase=null;return}
  this.phase=t.phase;this.period=t.period;
 }
 mark(target){this.lastSent=target}
 covered(now){return Math.abs(now-this.lastSent)<this.period*.35}
 untilNext(now,lead){if(!this.locked||this.phase===null)return Infinity;const n=Math.ceil((now+lead-this.phase)/this.period);return this.phase+n*this.period-lead-now}
}
class AutoProfile{
 constructor(){this.profile='house';this.candidate=null;this.since=0;this.lastSwitch=-Infinity;this.levels=[0,0,0];this.energy=0;this.started=null;this.reason='Listening for a stable pattern'}
 step(raw,data,now){
  if(this.started===null)this.started=now;
  if(!data.audible){this.candidate=null;this.reason='Quiet · holding profile';return this.profile}
  const alpha=1-Math.exp(-data.dt/2500),sum=raw.reduce((a,b)=>a+b,0)||1;
  this.levels=this.levels.map((x,i)=>x+(raw[i]/sum-x)*alpha);this.energy+=(data.energy-this.energy)*alpha;
  const [bass,mid,high]=this.levels,regular=data.bpm&&data.confidence>=.8;
  let next,reason;
  if(this.energy<.2&&(!data.bpm||data.bpm<110)){next='chill';reason='Low energy / relaxed pulse'}
  else if(regular&&data.bpm>=132&&bass>.48){next='techno';reason='Fast, regular, bass-heavy pulse'}
  else if(regular&&data.bpm>=108&&data.bpm<=132&&bass>.37){next='house';reason='Steady dance pulse and bass groove'}
  else if(mid>.32||high>.27){next='pop';reason='Broad mid/high energy'}
  else{this.candidate=null;this.reason='Mixed signal · holding profile';return this.profile}
  if(next!==this.candidate){this.candidate=next;this.since=now}
  if(now-this.started>=5000&&now-this.since>=4000&&now-this.lastSwitch>=10000){if(this.profile!==next){this.profile=next;this.lastSwitch=now}this.reason=reason}
  else this.reason=next===this.profile?reason:'Listening · possible '+next+'-like profile';
  return this.profile;
 }
}

// Tempo + phase from an onset envelope (autocorrelation + beat comb). Coasts through missed hits; original, BTrack-inspired.
class TempoTracker{
 constructor(){this.hop=20;this.n=500;this.env=new Float32Array(this.n);this.filled=0;this.peaks=[1e-4,1e-4,1e-4];this.prev=[0,0,0];this.end=null;this.acc=0;this.lastEval=0;this.quietSince=null;this.reset()}
 reset(){this.period=null;this.phase=null;this.conf=0;this.locked=false;this.bpm=null;this.agree=0;this.strikes=0;this.weak=0;this.challenger=null}
 push(raw,now,audible,noise=[0,0,0]){
  if(this.end===null){this.end=now;this.lastEval=now}
  let flux=0;
  if(audible)raw.forEach((v,i)=>{const x=Math.max(0,v-noise[i]);this.peaks[i]=Math.max(1e-4,x,this.peaks[i]*.9997);const r=x/this.peaks[i];flux+=[.6,.3,.1][i]*Math.max(0,r-this.prev[i]);this.prev[i]=r});
  else this.prev=[0,0,0];
  this.acc=Math.max(this.acc,flux);
  while(now-this.end>=this.hop){this.env.copyWithin(0,1);this.env[this.n-1]=this.acc;this.acc=0;this.end+=this.hop;this.filled=Math.min(this.n,this.filled+1)}
  if(audible)this.quietSince=null;else{this.quietSince??=now;if(now-this.quietSince>2000)this.reset()}
  if(now-this.lastEval>=250&&this.filled>=150){this.lastEval=now;this.evaluate()}
 }
 evaluate(){
  const M=this.filled,e=new Float32Array(M),base=this.n-M;let mean=0;
  for(let i=0;i<M;i++)mean+=this.env[base+i];mean/=M;
  for(let i=0;i<M;i++)e[i]=this.env[base+i]-mean;
  const acf=new Float32Array(201);let zero=0;for(let i=0;i<M;i++)zero+=e[i]*e[i];
  if(zero<1e-9){this.weak++;if(this.weak>12)this.reset();return}
  for(let l=17;l<=200;l++){let sum=0;for(let i=l;i<M;i++)sum+=e[i]*e[i-l];acf[l]=sum/(M-l)/(zero/M)}
  const score=new Float32Array(51);let best=0;
  for(let l=17;l<=50;l++){const bpm=60000/(l*this.hop),prior=Math.exp(-.5*(Math.log2(bpm/125)/.9)**2);score[l]=(acf[l]+.5*acf[2*l]+.25*acf[4*l])*prior;if(score[l]>score[best||17])best=l}
  if(!best)best=17;
  // Prefer the faster pulse: lights should hit every kick, not every second one.
  const mid=Math.round(best/2),half=[mid-1,mid,mid+1].reduce((a,b)=>acf[b]>acf[a]?b:a);const pool=l=>acf[l-1]+acf[l]+acf[l+1];if(half>=17&&pool(half)>.6*pool(best))best=half;
  let frac=best;if(best>17&&best<50){const a=score[best-1],b=score[best],c=score[best+1],d=a-2*b+c;if(d<0)frac=best+Math.max(-.5,Math.min(.5,.5*(a-c)/d))}
  const period=frac*this.hop,conf=Math.max(0,acf[best]);
  const ok=conf>=.3;
  if(!this.locked){
   if(ok&&this.challenger&&Math.abs(period-this.challenger)/this.challenger<.04){if(++this.agree>=2){this.locked=true;this.period=period;this.weak=0;this.strikes=0}}
   else{this.agree=ok?1:0}
   this.challenger=ok?period:null;
  }else if(ok&&Math.abs(period-this.period)/this.period<.04){this.strikes=0;this.weak=0}
  else if(ok){if(this.challenger&&Math.abs(period-this.challenger)/this.challenger<.04)this.strikes++;else this.strikes=1;this.challenger=period;if(this.strikes>=3){this.period=period;this.strikes=0;this.phase=null}}
  else if(++this.weak>=12)this.reset();
  this.conf=conf;
  if(!this.locked)return;
  // Beat comb: which offset from "now" makes a periodic pulse train hit the most onset energy.
  const sm=i=>.25*(this.env[i-1]??0)+.5*this.env[i]+.25*(this.env[i+1]??0);
  let bestPhase=0,bestScore=-1,bestPeriod=this.period;
  // Search period ±2% jointly with phase: coarse autocorrelation period drifts over 8 beats otherwise.
  for(const scale of [.98,.985,.99,.995,1,1.005,1.01,1.015,1.02]){
   const P=this.period*scale/this.hop;
   for(let phi=0;phi<Math.ceil(P);phi++){let total=0;for(let j=0;j<8;j++){const idx=this.n-2-phi-Math.round(j*P);if(idx<this.n-M+1)break;total+=sm(idx)}if(total>bestScore){bestScore=total;bestPhase=phi;bestPeriod=P*this.hop}}
  }
  this.period+=(bestPeriod-this.period)*.3;
  const lastBeat=this.end-(bestPhase+1)*this.hop;
  if(this.phase===null)this.phase=lastBeat;
  else{const err=((lastBeat-this.phase)%this.period+1.5*this.period)%this.period-this.period/2;this.phase+=err*.3}
  this.bpm=Math.round(60000/this.period);
 }
}
// End DSP.
let activeGenre='techno',activeTracker=null,calibration=null;
let frame=null, fileURL=null, songSource=null, songContext=null, songDelay=null, synthContext=null;
function extraCleanup(){
  stopSyncTest();
  cancelLater(frame);frame=null;$('#syncState').textContent='Waiting for music';$('#autoStatus').textContent='Listening for a stable pattern';activeTracker=null;calibration=null;$('#liveMic').textContent='Start live music';$('#micStatus').textContent='Microphone off';$('#tempo').textContent='Learning…';$('#feel').textContent='Waiting';
  $('#song').pause();
  document.querySelectorAll('[data-effect]').forEach(b=>b.classList.remove('live'));
  $('#fileSync').textContent='Start song sync';
  for(const id of ['bassMeter','midMeter','highMeter'])$('#'+id).value=0;
  $('#beatReadout').textContent='Waiting for music';
}
for(const [id,suffix] of [['gain','×'],['motion','%'],['ceiling','%'],['depth','%'],['floor','%'],['beatPunch','%']])$('#'+id).oninput=e=>$('#'+id+'Value').textContent=e.target.value+suffix;
$('#stopAll').onclick=()=>stop();
function runMusic(analyser,context,gen){
  const spectrum=new Float32Array(analyser.frequencyBinCount),tracker=new MusicTracker();const latch=new BeatLatch(),predictor=new BeatPredictor(),autoProfile=new AutoProfile(),tempo=new TempoTracker();let lastSend=0,lastPacket=null,lastDim=20,lastColor={r:80,g:100,b:160};
  activeTracker=tracker;
  function tick(){
    const now=performance.now();
    if(gen!==generation)return;
    analyser.getFloatFrequencyData(spectrum);
    const raw=[[40,250],[250,2000],[2000,10000]].map(([lo,hi])=>bandEnergy(spectrum,context.sampleRate,analyser.fftSize,lo,hi));
    const motion=+$('#motion').value/100;
    if(calibration){calibration.samples.push(raw);$('#micStatus').textContent='Calibrating… keep music paused';if(now>=calibration.end){tracker.noise=[0,1,2].map(i=>{const sorted=calibration.samples.map(r=>r[i]).sort((a,b)=>a-b);return Math.max(.0001,sorted[Math.floor(sorted.length*.9)]*1.3)});calibration=null;notice('Room noise calibrated. Play your music.')}frame=later(tick,20);return}
    const data=tracker.step(raw,now,+$('#gain').value,motion,$('#autoGenre').checked?'analysis':activeGenre);
    tempo.push(raw,now,data.audible,tracker.noise);if(tempo.locked){data.bpm=tempo.bpm;data.confidence=Math.max(data.confidence,.85)}
    if($('#autoGenre').checked){const inferred=autoProfile.step(raw,data,now);activeGenre=inferred;$('#autoStatus').textContent=inferred+'-like · '+autoProfile.reason;document.querySelectorAll('[data-genre]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.genre===inferred))}
    predictor.follow(tempo,data,now);
    const lead=Math.max(0,Math.min(450,linkDelay/2+analyser.fftSize/context.sampleRate*500+ +$('#syncTrim').value));
    const predictive=mode==='mic'&&$('#predictSync').checked&&predictor.locked;
    const predictedTarget=predictive?predictor.due(now,lead):null;
    $('#syncState').textContent=mode==='song'?'Playback delay · '+Math.round((songDelay?.delayTime.value||0)*1000)+' ms':predictive?'Predicting · '+Math.round(Math.min(lead,predictor.period*.65))+' ms lead':'Reactive · waiting for a steady beat';
    if(data.hit&&(!predictive||!predictor.covered(now)))latch.hit(now);
    const heldPulse=Math.max(latch.value(now),data.pulse);
    $('#tempo').textContent=data.bpm?data.bpm+' BPM · '+Math.round(data.confidence*100)+'% stable':'Learning…';$('#feel').textContent=data.feel;
    if(mode==='mic')$('#micStatus').textContent=data.audible?'Microphone live · '+activeGenre:'Microphone live · waiting for music';
    data.bands.forEach((v,i)=>$('#'+['bassMeter','midMeter','highMeter'][i]).value=v);
    const [bass,mid,high]=data.bands;$('#level').value=Math.max(...data.bands);
    $('#beatReadout').textContent=data.audible?`${data.hits} beats detected · ${now-tracker.lastBeat<180?'● HIT':'listening'}`:'Quiet · raise sensitivity or move closer';
    let color,energy;const style=$('#musicStyle').value;
    if(style==='genre'){const p=GENRES[activeGenre],base=p.palette[Math.floor(data.hits/Math.max(1,Math.round(p.every*+$('#colorPace').value)))%p.palette.length];color=hsv(base+high*18-mid*12,Math.min(1,.25+$('#depth').value/100*.7+data.energy*.05));energy=data.energy*(1-$('#beatPunch').value/100*.75)+heldPulse*($('#beatPunch').value/100*.75)}
    else if(style==='spectrum'){color={r:Math.round(35+220*bass),g:Math.round(30+225*mid),b:Math.round(50+205*high)};energy=bass*.5+mid*.3+high*.2}
    else if(style==='bass'){color=hsv(320+bass*70,.85);energy=bass*.75+heldPulse*.25}
    else if(style==='beat'){color=hsv(data.hue,.8);energy=.25+Math.max(bass,mid)*.35+heldPulse*.4}
    else{color=hsv(170+mid*100-high*60,.55);energy=(bass+mid+high)/3*.75}
    if(!data.audible)energy=0;
    const tau=style==='ambient'||activeGenre==='chill'?420:35+(1-motion)*140;const blend=1-Math.exp(-data.dt/tau);
    for(const k of ['r','g','b'])lastColor[k]+=(color[k]-lastColor[k])*blend;
    const floor=Math.min(+$('#floor').value,+$('#ceiling').value);const target=floor+(+$('#ceiling').value-floor)*Math.min(1,energy);
    lastDim+=(target-lastDim)*blend;
    // Send detected attacks as soon as the link permits, without a stale command queue.
    const interval=Math.max(120,Math.min(500,linkDelay*1.2));
    const attack=(predictedTarget!==null||latch.value(now)>0)&&data.audible;
    const punch=style==='genre'?+$('#beatPunch').value/100:style==='beat'?.8:style==='bass'?.6:0;
    const beatDim=attack?floor+(+$('#ceiling').value-floor)*Math.min(1,data.energy*(1-punch)+punch):lastDim;
    const packet={state:true,r:Math.round(lastColor.r),g:Math.round(lastColor.g),b:Math.round(lastColor.b),dimming:Math.min(+$('#ceiling').value,Math.max(10,Math.round(Math.max(lastDim,beatDim))))};
    const changed=!lastPacket||['r','g','b'].some(k=>Math.abs(packet[k]-lastPacket[k])>5)||Math.abs(packet.dimming-lastPacket.dimming)>2;
    const holding=predictive&&now<predictor.lastSent+80;
    const reserve=predictive&&predictor.untilNext(now,lead)<Math.max(interval,linkDelay);
    if(!busy&&now-lastSend>=interval&&(attack||(!reserve&&!holding&&(changed||now-lastSend>1500)))){
      lastSend=now;lastPacket=packet;send(packet,true);latch.clear();if(predictedTarget!==null)predictor.mark(predictedTarget);
    }
    frame=later(tick,20);
  }
  frame=later(tick,20);
}
function analyserFor(context,source){const filter=context.createBiquadFilter();filter.type='highpass';filter.frequency.value=35;filter.Q.value=.707;source.connect(filter);const a=context.createAnalyser();a.fftSize=2048;a.smoothingTimeConstant=.15;filter.connect(a);return a}
$('#mic').onclick=async()=>{
  if(mode==='mic'){stop();return}stop(false);const gen=generation;let captured=null,context=null;
  $('#mic').textContent='Waiting for permission…';
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Open Light Lab in Chrome or Safari to use microphone capture.');
    captured=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(gen!==generation){captured.getTracks().forEach(t=>t.stop());return}
    context=new AudioContext({latencyHint:'interactive'});await context.resume();
    if(gen!==generation){captured.getTracks().forEach(t=>t.stop());await context.close();return}
    stream=captured;audio=context;mode='mic';
    const a=analyserFor(context,context.createMediaStreamSource(captured));
    $('#liveMic').textContent='Stop live music';$('#mic').textContent='Stop microphone';$('#mic').classList.add('live');$('#modeLabel').textContent='Music · microphone';
    captured.getTracks().forEach(t=>t.onended=()=>{if(gen===generation)stop()});
    runMusic(a,context,gen);notice('Live music active. Choose Techno, House, or Pop. Calibrate with music paused if the room is noisy.');
  }catch(e){captured?.getTracks().forEach(t=>t.stop());if(context&&context!==audio)context.close().catch(()=>{});if(gen===generation){stop(false);notice(e.message,true)}}
};
$('#audioFile').onchange=()=>{
  stop(false);if(fileURL)URL.revokeObjectURL(fileURL);const file=$('#audioFile').files[0];
  if(!file){fileURL=null;$('#song').removeAttribute('src');return}
  fileURL=URL.createObjectURL(file);$('#song').src=fileURL;notice('Song loaded locally. Click Start song sync.');
};
$('#fileSync').onclick=async()=>{
  if(mode==='song'){stop();return}stop(false);const gen=generation;
  try{
    if(!fileURL)throw Error('Choose an audio file first.');
    if(!songContext){songContext=new AudioContext({latencyHint:'interactive'});songSource=songContext.createMediaElementSource($('#song'));songDelay=songContext.createDelay(1);songDelay.connect(songContext.destination)}
    await songContext.resume();if(gen!==generation)return;
    songSource.disconnect();songDelay.delayTime.value=Math.max(0,Math.min(.7,(linkDelay/2+2048/songContext.sampleRate*500+ +$('#syncTrim').value)/1000));songSource.connect(songDelay);
    const a=analyserFor(songContext,songSource);await $('#song').play();
    if(gen!==generation){$('#song').pause();return}
    mode='song';$('#fileSync').textContent='Stop song sync';$('#modeLabel').textContent='Music · direct audio';runMusic(a,songContext,gen);notice('Direct audio sync active. This follows the song without room noise.');
  }catch(e){if(gen===generation){stop(false);notice(e.message,true)}}
};
$('#song').onended=()=>{if(mode==='song')stop()};$('#song').onerror=()=>{if(mode==='song')stop(false);notice('This audio file could not be played. Try an MP3, WAV, or M4A file.',true)};
const effectNames={aurora:'Aurora drift',lava:'Lava lamp',breathe:'Breathe',rainbow:'Color journey'};
document.querySelectorAll('[data-effect]').forEach(button=>button.onclick=()=>{
  const effect=button.dataset.effect;if(mode===effect){stop();return}stop(false);mode=effect;button.classList.add('live');$('#modeLabel').textContent=effectNames[effect];notice(effectNames[effect]+' running. Escape or Stop all effects to stop.');let phase=0;const started=performance.now();
  const tick=()=>{phase+=+$('#journeySpeed').value*.2;let color,dim=+$('#ceiling').value;
    if(effect==='breathe'){const t=((performance.now()-started)/1000)%10;const amount=t<4?(1-Math.cos(Math.PI*t/4))/2:(1+Math.cos(Math.PI*(t-4)/6))/2;color=hsv(165,.45);dim=Math.round(15+(dim-15)*amount);$('#modeLabel').textContent=t<4?'Breathe in · 4 seconds':'Breathe out · 6 seconds'}
    else if(effect==='aurora')color=hsv(215+75*Math.sin(phase/35),.65);
    else if(effect==='lava')color=hsv(15+25*Math.sin(phase/22),.9);
    else color=hsv(phase,.8);
    if(!busy)send({state:true,...color,dimming:dim},true)
  };tick();loop=setInterval(tick,300);
});
function playPad(index){
  stop(false);const colors=['#fa765d','#edb85d','#cfde80','#7bd8ac','#6ecbd9','#929cdd','#d196cc'];send({state:true,...rgb(colors[index]),dimming:+$('#ceiling').value},true);
  const button=document.querySelector(`[data-note="${index}"]`);button.classList.add('pressed');setTimeout(()=>button.classList.remove('pressed'),220);notice('Color note '+['C','D','E','F','G','A','B'][index]);
  if($('#synthSound').checked){synthContext??=new AudioContext();synthContext.resume().catch(e=>notice(e.message,true));const osc=synthContext.createOscillator(),gain=synthContext.createGain(),now=synthContext.currentTime;osc.type='sine';osc.frequency.value=[261.63,293.66,329.63,349.23,392,440,493.88][index];gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(.12,now+.025);gain.gain.exponentialRampToValueAtTime(.001,now+.65);osc.connect(gain).connect(synthContext.destination);osc.start();osc.stop(now+.7)}
}
document.querySelectorAll('[data-note]').forEach(b=>b.onclick=()=>playPad(+b.dataset.note));
document.addEventListener('keydown',e=>{if(e.repeat||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.metaKey||e.ctrlKey||e.altKey)return;const i='asdfghj'.indexOf(e.key.toLowerCase());if(i>=0&&e.key.length===1){e.preventDefault();playPad(i)}});
$('#liveMic').onclick=()=>$('#mic').onclick();
$('#calibrate').onclick=()=>{if(mode!=='mic'||!activeTracker){notice('Start live music first, pause the music, then calibrate.',true);return}calibration={end:performance.now()+2200,samples:[]};notice('Measuring room noise for two seconds. Keep music paused.');};
document.querySelectorAll('[data-genre]').forEach(b=>b.onclick=()=>{$('#autoGenre').checked=false;activeGenre=b.dataset.genre;$('#autoStatus').textContent='Manual profile';$('#musicStyle').value='genre';$('#genreHint').textContent=b.firstChild.textContent+' tuning: '+GENRES[activeGenre].hint;document.querySelectorAll('[data-genre]').forEach(x=>x.setAttribute('aria-pressed',x===b));});
function hexOf(c){return '#'+[c.r,c.g,c.b].map(n=>n.toString(16).padStart(2,'0')).join('')}
function updatePicker(){const hue=+$('#hue').value,s=+$('#saturation').value/100,v=+$('#colorValue').value/100;const hex=hexOf(hsv(hue,s,v));$('#colorHex').textContent=hex.toUpperCase();$('#hexInput').value=hex;$('#color').value=hex;$('#colorField').style.setProperty('--hue',hue);$('#colorCursor').style.left=s*100+'%';$('#colorCursor').style.top=(1-v)*100+'%';$('#applyColor').style.setProperty('--selected',hex)}
function loadPicker(hex){const c=rgb(hex),r=c.r/255,g=c.g/255,b=c.b/255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;if(d)h=max===r?60*((g-b)/d%6):max===g?60*((b-r)/d+2):60*((r-g)/d+4);$('#hue').value=(h+360)%360;$('#saturation').value=max?d/max*100:0;$('#colorValue').value=max*100;updatePicker()}
for(const id of ['hue','saturation','colorValue'])$('#'+id).oninput=updatePicker;
$('#applyColor').onclick=()=>{const hex=$('#hexInput').value.trim();if(!/^#[\da-f]{6}$/i.test(hex)){notice('Enter a six-digit hex color, such as #ff663d.',true);return}loadPicker(hex);manual({state:true,...rgb(hex)})};
$('#hexInput').oninput=()=>{const hex=$('#hexInput').value.trim();if(/^#[\da-f]{6}$/i.test(hex))loadPicker(hex)};
$('#color').oninput=e=>loadPicker(e.target.value);$('#color').onchange=e=>{loadPicker(e.target.value);manual({state:true,...rgb(e.target.value)})};
document.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{loadPicker(b.dataset.color);manual({state:true,...rgb(b.dataset.color)})});
const field=$('#colorField');let dragging=false;
function pickAt(e){const bounds=field.getBoundingClientRect();$('#saturation').value=Math.max(0,Math.min(100,(e.clientX-bounds.left)/bounds.width*100));$('#colorValue').value=Math.max(0,Math.min(100,100-(e.clientY-bounds.top)/bounds.height*100));updatePicker()}
field.onpointerdown=e=>{dragging=true;field.setPointerCapture(e.pointerId);pickAt(e)};field.onpointermove=e=>{if(dragging)pickAt(e)};field.onpointerup=()=>dragging=false;field.onpointercancel=()=>dragging=false;updatePicker();

$('#colorPace').oninput=e=>$('#colorPaceValue').textContent=e.target.value+'×';
const musicPrefs=['gain','motion','ceiling','depth','floor','beatPunch','colorPace','musicStyle','syncTrim'];
function saveMusicPrefs(){try{localStorage.setItem('lightlab-music',JSON.stringify({auto:$('#autoGenre').checked,predict:$('#predictSync').checked,genre:activeGenre,values:Object.fromEntries(musicPrefs.map(id=>[id,$('#'+id).value]))}))}catch{}}
try{const saved=JSON.parse(localStorage.getItem('lightlab-music')||'null');if(saved){for(const id of musicPrefs){const el=$('#'+id),value=saved.values?.[id];if(value!==undefined){el.value=value;if(el.type==='range'&&!Number.isFinite(+value))el.value=el.defaultValue;el.dispatchEvent(new Event('input'))}}if(GENRES[saved.genre])document.querySelector('[data-genre="'+saved.genre+'"]').click();if([...$('#musicStyle').options].some(o=>o.value===saved.values?.musicStyle))$('#musicStyle').value=saved.values.musicStyle}}catch{}
for(const id of musicPrefs)$('#'+id).addEventListener('change',saveMusicPrefs);
document.querySelectorAll('[data-genre]').forEach(b=>b.addEventListener('click',saveMusicPrefs));

$('#syncTrim').oninput=e=>$('#syncTrimValue').textContent=e.target.value+' ms';
$('#autoGenre').onchange=()=>{$('#musicStyle').value='genre';$('#autoStatus').textContent=$('#autoGenre').checked?'Listening for a stable pattern':'Manual profile'};

try{const prefs=JSON.parse(localStorage.getItem('lightlab-music')||'null');$('#autoGenre').checked=prefs?.auto??true;$('#predictSync').checked=prefs?.predict??true;$('#autoGenre').onchange();$('#syncTrimValue').textContent=$('#syncTrim').value+' ms'}catch{}
$('#autoGenre').addEventListener('change',saveMusicPrefs);$('#predictSync').addEventListener('change',saveMusicPrefs);

// Sync test: audible click on the audio clock, light fired `lead` early. Tune trim until flash and click land together.
let syncTestTimer=null,syncTestContext=null;
function stopSyncTest(){clearTimeout(syncTestTimer);syncTestTimer=null;if(syncTestContext){syncTestContext.close().catch(()=>{});syncTestContext=null}const b=$('#syncTest');if(b)b.textContent='Sync test (click + flash)'}
$('#syncTest').onclick=async()=>{
  if(syncTestContext){stop();return}
  stop(false);const gen=generation,context=new AudioContext({latencyHint:'interactive'});
  try{await context.resume()}catch(e){notice('Audio blocked: '+e.message,true);return}
  syncTestContext=context;mode='synctest';$('#syncTest').textContent='Stop sync test';$('#modeLabel').textContent='Sync test';
  const period=.6;let next=context.currentTime+.5,flashed=null;
  const ts=()=>context.getOutputTimestamp(),perfAt=t=>{const o=ts();return o.performanceTime+(t-o.contextTime)*1000+(context.outputLatency||0)*1000};
  function tick(){
    if(gen!==generation||!syncTestContext)return;
    while(next<context.currentTime+.15){const o=context.createOscillator(),g=context.createGain();o.frequency.value=1000;g.gain.setValueAtTime(.4,next);g.gain.exponentialRampToValueAtTime(.001,next+.05);o.connect(g).connect(context.destination);o.start(next);o.stop(next+.06);next+=period}
    // ponytail: assumes the first un-flashed click is the earliest one scheduled; fine at 600 ms spacing.
    const click=next-period,lead=Math.max(0,linkDelay/2+ +$('#syncTrim').value),due=perfAt(click)-lead;
    if(flashed!==click&&performance.now()>=due){flashed=click;send({state:true,r:255,g:255,b:255,dimming:100},true);setTimeout(()=>{if(gen===generation)send({state:true,r:40,g:40,b:90,dimming:10},true)},150)}
    $('#syncState').textContent='Sync test · lead '+Math.round(lead)+' ms · [ earlier ] later';
    syncTestTimer=setTimeout(tick,5);
  }
  tick();notice('Sync test running. Light early/late vs click? Press ] to fire the light earlier, [ for later.');
};
// Nudge timing lead live: ] = fire earlier (+10 ms), [ = later (−10 ms).
document.addEventListener('keydown',e=>{
  if((e.key!==']'&&e.key!=='[')||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.metaKey||e.ctrlKey||e.altKey)return;
  const t=$('#syncTrim');t.value=Math.max(+t.min,Math.min(+t.max,+t.value+(e.key===']'?10:-10)));
  t.dispatchEvent(new Event('input'));saveMusicPrefs();
});
