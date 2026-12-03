const fs=require('node:fs');const vm=require('node:vm');const assert=require('node:assert/strict');
const app=fs.readFileSync('static/app.js','utf8'),movie=fs.readFileSync('static/movie.js','utf8');
const ctx={};vm.createContext(ctx);
vm.runInContext(app.slice(app.indexOf('function bandEnergy'),app.indexOf('// End DSP.'))+movie.slice(0,movie.indexOf('// End movie DSP.'))+';globalThis.MovieScene=MovieScene;globalThis.movieFeatures=movieFeatures;globalThis.movieTarget=movieTarget;globalThis.MOVIE_STYLES=MOVIE_STYLES;',ctx);

// Feature builder: [sub,bass,voice,air] amplitudes + flatness.
const F=(sub,bass,voice,air,flatness=.2,centroid=1000)=>({sub,bass,voice,air,flatness,centroid});
const quiet=F(.0003,.0003,.0004,.0003,.8,2000);
// Run `seconds` of frames from a generator g(t_ms_in_segment); returns {scene, flashes, last}.
function run(s,t0,seconds,g){const flashes=[];let last;for(let t=0;t<seconds*1000;t+=40){last=s.step(g(t),t0+t);if(last.flash)flashes.push({kind:last.flash,at:t})}return {last,flashes,end:t0+seconds*1000}}
const fresh=()=>{const s=new ctx.MovieScene();return {s,r:run(s,0,6,()=>quiet)}};

// Silence -> hush
{const {s,r}=fresh();const x=run(s,r.end,5,()=>quiet);assert.equal(x.last.scene,'hush');assert.equal(x.flashes.length,0)}
// Speech: voice-band bursts at ~4 Hz
{const {s,r}=fresh();const x=run(s,r.end,10,t=>(t%250<125)?F(.001,.002,.02,.004,.3):F(.0003,.0003,.0006,.0003,.6));assert.equal(x.last.scene,'dialogue')}
// Score/BGM: steady tonal pad, low-heavy-balanced, no syllabic gaps
{const {s,r}=fresh();const x=run(s,r.end,18,t=>{const g=10**((Math.min(1,t/6000)-1)*40/20);return F(.006*g+.0003,.008*g+.0003,.012*g+.0004,.002*g+.0003,.08,600)});assert.equal(x.last.scene,'score');assert.equal(x.flashes.length,0)}
// Dread: after something loud, a quiet low drone
{const {s,r}=fresh();const a=run(s,r.end,2,()=>F(.05,.06,.05,.03,.4));const x=run(s,a.end,9,()=>F(.0018,.0018,.0003,.0001,.1,250));assert.equal(x.last.scene,'dread',x.last.scene)}
// Tension: level climbs ~25 dB over 12 s
{const {s,r}=fresh();const x=run(s,r.end,13,t=>{const a=.002*10**(25*t/13000/20)*10;return F(a*.2,a*.3,a*.4,a*.1,.15,700)});assert.equal(x.last.scene,'tension',x.last.scene)}
// Action: loud bed with kick/gun hits every 300 ms
{const {s,r}=fresh();const x=run(s,r.end,10,t=>(t%300<60)?F(.05,.06,.05,.03,.4):F(.02,.025,.025,.012,.4));assert.equal(x.last.scene,'action',x.last.scene)}
// Impact: quiet dialogue-level bed then a bass-heavy slam -> exactly one boom, fast
{const {s,r}=fresh();const a=run(s,r.end,5,()=>F(.001,.002,.006,.002,.3));const x=run(s,a.end,3,t=>t<400?F(.15,.15,.03,.01,.5):F(.001,.002,.006,.002,.3));
 const booms=x.flashes.filter(f=>f.kind==='boom');assert.equal(booms.length,1);assert(booms[0].at<=200,`boom late: ${booms[0].at}`)}
// Crack: bright noisy transient with little bass
{const {s,r}=fresh();const a=run(s,r.end,5,()=>F(.001,.002,.006,.002,.3));const x=run(s,a.end,2,t=>t<120?F(.003,.004,.05,.12,.6,5000):F(.001,.002,.006,.002,.3));assert(x.flashes.some(f=>f.kind==='crack'),JSON.stringify(x.flashes))}
// Warm-up never flashes; loudness steady at mic start does not boom
{const s=new ctx.MovieScene();const x=run(s,0,3.9,t=>t<400?F(.15,.15,.03,.01,.5):quiet);assert.equal(x.flashes.length,0)}
// Features from a real-shaped spectrum: a tone is tonal (low flatness), noise is flat
{const n=1024,sr=48000,fft=2048,tone=new Float32Array(n).fill(-120),noise=new Float32Array(n).fill(-60);tone[Math.round(440*fft/sr)]=-20;
 assert(ctx.movieFeatures(tone,sr,fft).flatness<.1);assert(ctx.movieFeatures(noise,sr,fft).flatness>.95);assert(ctx.movieFeatures(tone,sr,fft).voice>ctx.movieFeatures(tone,sr,fft).air)}
// Color tables: every style defines every scene, hues interpolate by shortest arc, RGB in range
for(const [name,st] of Object.entries(ctx.MOVIE_STYLES))for(const sc of ['calm','hush','dialogue','score','tension','dread','action']){
 assert(st[sc],`${name}.${sc}`);for(const alt of [0,1]){const t=ctx.movieTarget(name,{scene:sc,centroid:.5,tension:.7,speech:.5,pulse:.5,mid:.5},alt);assert(t.bright>=0&&t.bright<=1);for(const v of Object.values(ctx.hsv(t.hue,t.sat)))assert(v>=0&&v<=255)}}
for(const st of Object.values(ctx.MOVIE_STYLES))assert(st.boom.length===2&&st.crack.length===2);
console.log('PASS: movie scenes (hush, dialogue, score, dread, tension, action), boom/crack flashes, warm-up, features, color tables');
