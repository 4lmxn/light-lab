// Movie mode: classifies what the microphone hears from a film (dialogue, score/BGM, tension,
// action, dread, silence, impacts) with transparent signal heuristics. Not a trained model.
// Depends on bandEnergy() and hsv() from app.js.
const clamp01=x=>Math.max(0,Math.min(1,x));

function movieFeatures(db,sampleRate,fftSize){
  const band=(lo,hi)=>bandEnergy(db,sampleRate,fftSize,lo,hi);
  const from=Math.max(1,Math.ceil(200*fftSize/sampleRate)),to=Math.min(db.length-1,Math.floor(8000*fftSize/sampleRate));
  let logSum=0,sum=0,weighted=0,count=0;
  for(let i=from;i<=to;i++){const p=10**(db[i]/10)+1e-12;logSum+=Math.log(p);sum+=p;weighted+=p*i;count++}
  // Flatness ~1 = noise (explosions, rain), ~0 = tonal (strings, pads, a held note).
  const flatness=count?Math.exp(logSum/count)/(sum/count):0;
  const centroid=sum?weighted/sum*sampleRate/fftSize:0;
  return {sub:band(30,120),bass:band(120,300),voice:band(300,3400),air:band(3400,10000),flatness,centroid};
}

class MovieScene{
  constructor(){this.reset()}
  reset(){
    Object.assign(this,{t:null,start:null,floor:0,ceil:0,fast:0,mid:0,slow:0,voiceHist:[],voicePeak:1e-6,midHist:[],lastMidPush:0,
      onsets:[],lastOnset:-1e4,lastBoom:-1e4,lastCrack:-1e4,scene:'calm',candidate:'calm',candidateSince:0,risePeak:0,dbMid:null,dbFast:null,dbQuick:null,vShare:0,lowShare:0,flat:.5,centroid:.5,speech:0,pulse:0});
  }
  step(f,now,sens=1){
    const dt=this.t===null?40:Math.max(1,Math.min(200,now-this.t));this.t=now;
    const a=tau=>1-Math.exp(-dt/tau);
    const total=f.sub+f.bass+f.voice+f.air,db=20*Math.log10(total+1e-9);
    if(this.start===null){this.start=now;this.floor=db;this.ceil=db+12}
    // Self-calibrating loudness range: floor follows the quietest recent level, ceiling the loudest.
    this.floor=db<this.floor?db:Math.min(this.floor+.05*dt/1000,this.ceil-12);
    this.ceil=db>this.ceil?db:Math.max(this.ceil-2*dt/1000,this.floor+12);
    const level=clamp01((db-this.floor)/(this.ceil-this.floor));
    this.fast+=(level-this.fast)*a(100);
    
    this.mid+=(level-this.mid)*a(1500);this.slow+=(level-this.slow)*a(8000);
    const warmed=now-this.start>4000;
    // Onsets (hits, gunfire, drum stabs) over the last 4 s, measured in dB so they do not depend on the loudness range.
    if(this.dbFast===null)this.dbFast=this.dbQuick=db;
    this.dbFast+=(db-this.dbFast)*a(60);const rise=this.dbFast-this.dbQuick;this.dbQuick+=(this.dbFast-this.dbQuick)*a(350);
    this.risePeak=Math.max(rise,this.risePeak*Math.exp(-dt/250));
    if(rise>2.5/sens&&now-this.lastOnset>160){this.lastOnset=now;this.onsets.push(now);this.pulse=1}
    this.onsets=this.onsets.filter(t=>now-t<4000);this.pulse*=Math.exp(-dt/220);
    // Speech has syllabic gaps: a spiky voice-band envelope. Sustained music does not.
    this.voiceHist.push({t:now,v:f.voice});this.voiceHist=this.voiceHist.filter(e=>now-e.t<1500);
    this.voicePeak=Math.max(f.voice,this.voicePeak*Math.exp(-dt/6000));
    this.speech+=(f.voice/this.voicePeak-this.speech)*a(80);
    let cv=0;if(this.voiceHist.length>=10){const m=this.voiceHist.reduce((s,e)=>s+e.v,0)/this.voiceHist.length;
      cv=m?Math.sqrt(this.voiceHist.reduce((s,e)=>s+(e.v-m)**2,0)/this.voiceHist.length)/m:0}
    const voiceShare=f.voice/total,low=(f.sub+f.bass)/total,airShare=f.air/total;
    // Labels use ~0.6 s averages so gaps between syllables or hits do not flip them frame to frame.
    this.vShare+=(voiceShare-this.vShare)*a(600);this.lowShare+=(low-this.lowShare)*a(600);this.flat+=(f.flatness-this.flat)*a(600);
    const c01=clamp01(Math.log2(Math.max(f.centroid,1)/200)/Math.log2(20));this.centroid+=(c01-this.centroid)*a(1500);
    // Sustained loudness climb over ~6 s = tension build. Measured in dB: the 0-1 level re-normalizes as it rises.
    this.dbMid=this.dbMid===null?db:this.dbMid+(db-this.dbMid)*a(1500);
    if(now-this.lastMidPush>=500){this.lastMidPush=now;this.midHist.push(this.dbMid);if(this.midHist.length>12)this.midHist.shift()}
    let slope=0;if(this.midHist.length>=12){const avg=x=>x.reduce((s,v)=>s+v,0)/x.length;slope=avg(this.midHist.slice(-3))-avg(this.midHist.slice(0,3))}
    const tension=clamp01(slope/12);
    // One-shot flashes: a bass-heavy jump over the recent level is an impact; a bright noisy jump is a crack.
    let flash=null;
    if(warmed){
      if(now-this.lastBoom>1500&&this.dbFast-this.dbMid>10/sens&&this.risePeak>5/sens&&low>.4){flash='boom';this.lastBoom=now}
      else if(now-this.lastCrack>500&&this.risePeak>6/sens&&airShare>.3&&f.flatness>.25&&this.dbFast-this.dbMid>6/sens){flash='crack';this.lastCrack=now}
    }
    const dialogue=this.vShare>.4&&cv>.4;
    let label='calm';
    if(warmed){
      if(this.mid<.07)label='hush';
      else if(this.mid>.55&&this.onsets.length>=5&&!dialogue)label='action';
      else if(slope>4&&!dialogue)label='tension';
      else if(dialogue)label='dialogue';
      else if(this.lowShare>.55&&this.mid<.5&&this.flat<.4)label='dread';
      else if(this.flat<.3&&cv<.4)label='score';
    }
    // A scene must win for a moment before it takes over, so the light does not flicker between labels.
    let changed=false;
    if(label===this.scene)this.candidate=label;
    else if(label!==this.candidate){this.candidate=label;this.candidateSince=now}
    else if(now-this.candidateSince>=(label==='action'||label==='hush'?600:1200)){this.scene=label;changed=true}
    return {scene:this.scene,changed,flash,warmed,level:this.fast,mid:this.mid,tension,speech:this.speech,centroid:this.centroid,pulse:this.pulse,cv,db};
  }
}

const lerpHue=(a,b,t)=>a+(((b-a+540)%360)-180)*t;
// Each scene: [hue, hue2, saturation, brightness 0-1]. hue2 is reached as the scene's driver rises:
// score -> brightness of the sound, tension -> build amount, action -> alternates per hit.
const MOVIE_STYLES={
  cinema:{calm:[30,30,.5,.25],hush:[28,28,.55,0],dialogue:[28,28,.6,.35],score:[25,190,.65,.5],tension:[200,5,.8,.45],dread:[225,225,.85,.12],action:[18,190,.9,.85],boom:[30,.2],crack:[200,.1]},
  horror:{calm:[100,100,.35,.15],hush:[0,0,.8,0],dialogue:[30,30,.35,.2],score:[120,280,.5,.3],tension:[100,0,.85,.4],dread:[150,150,.7,.1],action:[0,15,1,.9],boom:[0,.1],crack:[90,.05]},
  neon:{calm:[260,260,.7,.3],hush:[265,265,.8,0],dialogue:[300,300,.65,.35],score:[185,285,.8,.55],tension:[270,330,.9,.5],dread:[235,235,.9,.15],action:[185,320,1,.9],boom:[190,.15],crack:[300,.1]},
  romance:{calm:[20,20,.5,.3],hush:[15,15,.6,0],dialogue:[10,10,.5,.35],score:[345,35,.6,.5],tension:[340,320,.8,.45],dread:[300,300,.6,.12],action:[25,350,.8,.8],boom:[35,.2],crack:[20,.1]}
};
function movieTarget(style,st,alt){
  const [h,h2,s,v]=MOVIE_STYLES[style][st.scene];
  const driver={score:st.centroid,tension:st.tension,action:alt}[st.scene]||0;
  const bright=st.scene==='dialogue'?v*(.7+.3*st.speech):st.scene==='action'?v*(.55+.45*st.pulse):st.scene==='score'||st.scene==='tension'?v*(.6+.4*st.mid):v;
  return {hue:lerpHue(h,h2,driver),sat:s,bright};
}
// End movie DSP.

if(typeof document!=='undefined'){
const SCENE_LABELS={calm:'Ambient',hush:'Hush',dialogue:'Dialogue',score:'Score / BGM',tension:'Tension build',dread:'Dread',action:'Action'};
const baseCleanup=extraCleanup;
extraCleanup=function(){baseCleanup();$('#movieStart').textContent='Start movie mode';$('#movieStart').classList.remove('live');$('#movieScene').textContent='Off';$('#movieFlash').textContent='';$('#movieMeter').value=0}
$('#movieSens').oninput=e=>$('#movieSensValue').textContent=(+e.target.value).toFixed(1)+'×';

function runMovie(analyser,context,gen){
  const spectrum=new Float32Array(analyser.frequencyBinCount),scene=new MovieScene(),started=performance.now();
  let lastSend=0,lastPacket=null,flashKind=null,flashAt=-1e4,alt=0,altTarget=0;
  const cur={hue:30,sat:.5,bright:.2};
  function tick(){
    if(gen!==generation)return;
    const now=performance.now(),style=$('#movieStyle').value;
    analyser.getFloatFrequencyData(spectrum);
    const st=scene.step(movieFeatures(spectrum,context.sampleRate,analyser.fftSize),now,+$('#movieSens').value);
    if(st.pulse>.95)altTarget=1-altTarget;
    alt+=(altTarget-alt)*.4;
    if(st.flash){flashKind=st.flash;flashAt=now}
    if(st.changed){const s=Math.floor((now-started)/1000),li=document.createElement('li');li.textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}  ${SCENE_LABELS[st.scene]}`;const log=$('#movieLog');log.prepend(li);while(log.children.length>6)log.lastChild.remove()}
    $('#movieScene').textContent=st.warmed?SCENE_LABELS[st.scene]:'Learning the room…';
    $('#movieMeter').value=st.level;$('#movieFlash').textContent=now-flashAt<900?(flashKind==='boom'?'● IMPACT':'● CRACK'):'';
    const target=movieTarget(style,st,alt);
    // Calm scenes glide; action snaps.
    const tau={action:90,tension:500,score:600}[st.scene]||900,k=1-Math.exp(-40/tau);
    cur.hue=lerpHue(cur.hue,target.hue,k);cur.sat+=(target.sat-cur.sat)*k;cur.bright+=(target.bright-cur.bright)*k;
    let {hue,sat,bright}=cur;
    // Flash decays from the flash color back into the scene.
    const f=MOVIE_STYLES[style][flashKind||'boom'],amount=Math.exp(-(now-flashAt)/(flashKind==='crack'?150:600));
    const flashing=amount>.05;
    if(flashing){hue=lerpHue(hue,f[0],amount);sat+=(f[1]-sat)*amount;bright+=(1-bright)*amount}
    const ceiling=+$('#ceiling').value,floor=Math.min(+$('#floor').value,ceiling);
    const color=hsv(hue,sat);
    const packet={state:true,...color,dimming:Math.max(10,Math.min(ceiling,Math.round(floor+(ceiling-floor)*bright)))};
    const changed=!lastPacket||['r','g','b'].some(c=>Math.abs(packet[c]-lastPacket[c])>5)||Math.abs(packet.dimming-lastPacket.dimming)>2;
    const interval=Math.max(120,Math.min(500,linkDelay*1.2));
    const fresh=st.flash&&st.warmed;
    if(fresh||(!busy&&now-lastSend>=interval&&(changed||now-lastSend>1500))){lastSend=now;lastPacket=packet;send(packet,true)}
    frame=later(tick,40);
  }
  frame=later(tick,40);
}

$('#movieStart').onclick=async()=>{
  if(mode==='movie'){stop();return}stop(false);const gen=generation;let captured=null,context=null;
  $('#movieStart').textContent='Waiting for permission…';
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Open Light Lab in Chrome or Safari to use microphone capture.');
    captured=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(gen!==generation){captured.getTracks().forEach(t=>t.stop());return}
    context=new AudioContext({latencyHint:'interactive'});await context.resume();
    if(gen!==generation){captured.getTracks().forEach(t=>t.stop());await context.close();return}
    stream=captured;audio=context;mode='movie';
    $('#movieStart').textContent='Stop movie mode';$('#movieStart').classList.add('live');$('#modeLabel').textContent='Movie · microphone';
    captured.getTracks().forEach(t=>t.onended=()=>{if(gen===generation)stop()});
    runMovie(analyserFor(context,context.createMediaStreamSource(captured)),context,gen);
    notice('Movie mode on. Give it ~4 seconds to learn the room, then press play. You can switch tabs; it keeps running.');
  }catch(e){captured?.getTracks().forEach(t=>t.stop());if(context&&context!==audio)context.close().catch(()=>{});if(gen===generation){stop(false);notice(e.message,true)}}
};
}
