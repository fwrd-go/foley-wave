'use strict';
const $=id=>document.getElementById(id);
const app=$('experience'),status=$('status'),play=$('play'),mixer=$('mixer');
const definitions=[
 {id:'stream',name:'Flowing stream',bed:true,level:60,active:true,mode:'loop'},
 {id:'rain',name:'Soft rain',bed:true,level:28,active:false,mode:'loop'},
 {id:'goose',name:'Canada goose',bed:false,level:22,active:false,mode:'trigger'},
 {id:'blackbird',name:'Red-winged blackbird',bed:false,level:24,active:true,mode:'loop'},
 {id:'sparrow',name:'Song sparrow',bed:false,level:20,active:false,mode:'loop'},
 {id:'chorus',name:'Birdsong field',bed:true,level:32,active:false,mode:'loop'}
];
const channels=new Map(definitions.map(d=>[d.id,{...d,echo:0,buffer:null,loading:null,loadFailed:false,voices:new Set(),timer:null,graph:null}]));
let ctx,master,analyser,recordDest,running=false,starting=false,selected='stream',habitat='water',phase='dawn';
let mediaRecorder=null,recordChunks=[],recordStarted=0,recordTicker=null,downloadUrl=null;
let locked=matchMedia('(prefers-reduced-motion: reduce)').matches,intensity=30;
const habitatDefaults={water:['stream','blackbird'],earth:['chorus','sparrow']};
const habitatStates={};
const placeInfo={water:{label:'WETLAND',scene:'Water to sky.',birdIds:['goose','blackbird'],alt:'Sunrise over a still lake at an Indiana wildlife refuge'},earth:{label:'MEADOW',scene:'Earth to sky.',birdIds:['sparrow','chorus'],alt:'A tree and golden meadow under a wide morning sky'}};
const phaseInfo={dawn:['06:00','DAWN CHORUS'],day:['12:00','MIDDAY'],dusk:['19:30','EVENING CHORUS'],night:['23:00','NIGHTFALL']};
function message(msg){status.textContent=msg}
function audioSupported(){return Boolean(window.AudioContext||window.webkitAudioContext)}
function initialize(){
 if(ctx)return;
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC)throw new Error('Audio is not supported in this browser.');
 ctx=new AC();
 master=ctx.createGain();master.gain.value=.8;
 const limiter=ctx.createDynamicsCompressor();
 limiter.threshold.value=-10;limiter.knee.value=16;limiter.ratio.value=6;limiter.attack.value=.006;limiter.release.value=.22;
 analyser=ctx.createAnalyser();analyser.fftSize=1024;analyser.smoothingTimeConstant=.85;
 master.connect(limiter);limiter.connect(analyser);analyser.connect(ctx.destination);
 if(ctx.createMediaStreamDestination){recordDest=ctx.createMediaStreamDestination();analyser.connect(recordDest)}
 for(const c of channels.values()){
   const level=ctx.createGain(),dry=ctx.createGain(),delay=ctx.createDelay(1),feedback=ctx.createGain(),wet=ctx.createGain(),lowpass=ctx.createBiquadFilter();
   lowpass.type='lowpass';lowpass.frequency.value=3200;delay.delayTime.value=.36;dry.gain.value=1;feedback.gain.value=.24;wet.gain.value=0;
   level.connect(dry);dry.connect(master);level.connect(delay);delay.connect(lowpass);lowpass.connect(wet);wet.connect(master);lowpass.connect(feedback);feedback.connect(delay);
   c.graph={level,wet,feedback};setLevels(c);
 }
 ctx.addEventListener('statechange',()=>{if(running&&ctx.state==='interrupted')message('Audio interrupted. Tap Pause, then Resume.');});
}
function setLevels(c){
 if(!c.graph)return;
 c.graph.level.gain.setTargetAtTime(c.level/100,ctx.currentTime,.06);
 c.graph.wet.gain.setTargetAtTime(c.echo/100*.55,ctx.currentTime,.08);
 c.graph.feedback.gain.setTargetAtTime(.18+c.echo/100*.32,ctx.currentTime,.08);
}
async function ensureBuffer(c){
 if(c.buffer)return c.buffer;
 if(c.loading)return c.loading;
 c.loading=(async()=>{
   const r=await fetch('assets/'+c.id+'.mp3',{cache:'force-cache'});
   if(!r.ok)throw new Error(c.name+' could not load (HTTP '+r.status+').');
   const data=await r.arrayBuffer();
   const value=await ctx.decodeAudioData(data);
   if(!value||!value.duration||value.duration<.1)throw new Error('Invalid audio: '+c.name);
   c.buffer=value;c.loadFailed=false;return value;
 })();
 try{return await c.loading}catch(e){c.loadFailed=true;throw e}finally{c.loading=null}
}
function voice(c,fade=true){
 if(!running||!c.buffer)return;
 const node=ctx.createBufferSource(),env=ctx.createGain(),now=ctx.currentTime+.015,dur=c.buffer.duration;
 node.buffer=c.buffer;node.connect(env);env.connect(c.graph.level);
 let edge=fade?Math.min(c.bed?.50:.08,dur/4):.025;
 env.gain.setValueAtTime(0,now);env.gain.linearRampToValueAtTime(1,now+edge);
 env.gain.setValueAtTime(1,now+Math.max(edge,dur-edge));env.gain.linearRampToValueAtTime(0,now+dur);
 const v={node,env};c.voices.add(v);node.onended=()=>{c.voices.delete(v);try{node.disconnect();env.disconnect()}catch{};renderPoints()};
 node.start(now);renderPoints();return dur;
}
function clearChannel(c,fade=.12){
 if(c.timer!==null){clearTimeout(c.timer);c.timer=null}
 if(!ctx)return;
 const t=ctx.currentTime;
 for(const v of c.voices){try{v.env.gain.cancelScheduledValues(t);v.env.gain.setTargetAtTime(0,t,fade/3);v.node.stop(t+fade)}catch{}}
}
async function loop(c){
 if(!running||!c.active||c.mode!=='loop')return;
 if(c.timer!==null)return;
 try{
   await ensureBuffer(c);
   if(!running||!c.active||c.mode!=='loop'||c.timer!==null)return;
   const dur=voice(c);
   if(!dur)return;
   const gap=c.bed?-.48:3+Math.random()*8;
   c.timer=setTimeout(()=>{c.timer=null;loop(c)},Math.max(250,(dur+gap)*1000));
 }catch(e){c.active=false;c.loadFailed=true;message(e.message);render()}
}
async function start(){
 if(running)return true;
 if(starting)return false;
 starting=true;play.textContent='Loading…';play.disabled=true;message('Loading field recordings…');
 try{
   initialize();await ctx.resume();running=true;
   const available=await Promise.allSettled([...channels.values()].filter(c=>c.active).map(c=>ensureBuffer(c)));
   if(!available.some(a=>a.status==='fulfilled')&&[...channels.values()].some(c=>c.active))throw new Error('Sound files could not be loaded. Please try again.');
   for(const c of channels.values())if(c.active&&c.mode==='loop')loop(c);
   play.textContent='Pause';message('Tap birds to add calls. Open Mix to shape each sound.');
   return true;
 }catch(e){running=false;message(e.message||'Unable to start audio.');play.textContent='Start audio';return false}
 finally{starting=false;play.disabled=false;render()}
}
function pause(){
 running=false;for(const c of channels.values())clearChannel(c);
 play.textContent='Resume';message('Paused. Resume when you’re ready.');renderPoints();
}
play.addEventListener('click',()=>{if(running)pause();else start()});
async function trigger(id){
 const c=channels.get(id);
 if(!running&&!(await start()))return;
 try{await ensureBuffer(c);if(running){voice(c);flash(id);message(c.name+' playing');render()}}
 catch(e){message(e.message);render()}
}
async function toggle(id){
 const c=channels.get(id);selected=id;
 if(c.mode==='trigger'){render();await trigger(id);return}
 c.active=!c.active;
 if(c.active){
   if(!running){await start()}else loop(c);
 }else clearChannel(c);
 render();
}
function flash(id){for(const p of [$('birdOne'),$('birdTwo')])if(p.dataset.sound===id){p.classList.remove('burst');void p.offsetWidth;p.classList.add('burst')}}
function renderPoints(){
 const info=placeInfo[habitat];
 [$('birdOne'),$('birdTwo')].forEach((p,i)=>{
   const c=channels.get(info.birdIds[i]);p.dataset.sound=c.id;p.querySelector('.point-name').textContent=c.name;
   p.setAttribute('aria-pressed',String(c.active&&c.mode==='loop'));p.classList.toggle('playing',c.voices.size>0&&running);
   p.setAttribute('aria-label',c.name+(c.mode==='trigger'?' — play once':c.active?' — turn loop off':' — turn loop on'));
 });
}
[$('birdOne'),$('birdTwo')].forEach(p=>p.addEventListener('click',async()=>{const id=p.dataset.sound;flash(id);await toggle(id)}));
function render(){
 renderPoints();$('activeCount').textContent=[...channels.values()].filter(c=>c.active&&c.mode==='loop').length;
 for(const c of channels.values()){
   const tile=$('soundList').querySelector('[data-id="'+c.id+'"]');if(!tile)continue;
   tile.classList.toggle('selected',c.id===selected);
   const b=tile.querySelector('.toggle');b.textContent=c.mode==='trigger'?'▶':c.active?'●':'○';
   b.setAttribute('aria-pressed',String(c.active&&c.mode==='loop'));b.setAttribute('aria-label',c.mode==='trigger'?'Play '+c.name:(c.active?'Stop ':'Start ')+c.name+' loop');
   tile.querySelector('small').textContent=c.loadFailed?'Load failed · retry':c.mode==='trigger'?'Trigger':'Loop · '+c.level+'%';
 }
 const c=channels.get(selected);$('selectedName').textContent=c.name;
 $('volume').value=c.level;$('volumeValue').textContent=c.level+'%';$('echo').value=c.echo;$('echoValue').textContent=c.echo+'%';
 $('loopMode').setAttribute('aria-pressed',String(c.mode==='loop'));$('triggerMode').setAttribute('aria-pressed',String(c.mode==='trigger'));
 $('motionIntensity').value=intensity;$('motionValue').textContent=intensity+'%';$('motionLock').setAttribute('aria-pressed',String(locked));$('motionLock').textContent=locked?'Unlock flight':'Lock flight';
}
for(const c of channels.values()){
 const tile=document.createElement('div');tile.className='sound-tile';tile.dataset.id=c.id;
 const select=document.createElement('button');select.className='select';select.type='button';select.textContent=c.name;
 const small=document.createElement('small');select.append(small);select.addEventListener('click',()=>{selected=c.id;render()});
 const button=document.createElement('button');button.className='toggle';button.type='button';button.addEventListener('click',()=>toggle(c.id));
 tile.append(select,button);$('soundList').append(tile);
}
$('volume').addEventListener('input',e=>{const c=channels.get(selected);c.level=Number(e.target.value);setLevels(c);$('volumeValue').textContent=c.level+'%';$('soundList').querySelector('[data-id="'+c.id+'"] small').textContent=c.mode==='trigger'?'Trigger':'Loop · '+c.level+'%'});
$('echo').addEventListener('input',e=>{const c=channels.get(selected);c.echo=Number(e.target.value);setLevels(c);$('echoValue').textContent=c.echo+'%'});
$('loopMode').addEventListener('click',()=>{const c=channels.get(selected);if(c.mode==='loop')return;c.mode='loop';c.active=true;clearChannel(c);if(running)loop(c);render()});
$('triggerMode').addEventListener('click',()=>{const c=channels.get(selected);c.mode='trigger';c.active=false;clearChannel(c);render()});
$('trigger').addEventListener('click',()=>trigger(selected));
function changeHabitat(next){
 if(habitat===next)return;
 habitatStates[habitat]=[...channels.values()].filter(c=>c.active).map(c=>c.id);
 habitat=next;const wanted=habitatStates[next]||habitatDefaults[next];
 for(const c of channels.values()){
   const active=wanted.includes(c.id)&&c.mode==='loop';
   if(c.active!==active){c.active=active;if(active&&running)loop(c);else clearChannel(c)}
 }
 app.dataset.habitat=next;$('habitatName').textContent=placeInfo[next].label;$('sceneName').textContent=placeInfo[next].scene;$('landscape').setAttribute('aria-label',placeInfo[next].alt);
 document.querySelectorAll('.habitats button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.habitat===next)));
 render();
}
document.querySelectorAll('.habitats button').forEach(b=>b.addEventListener('click',()=>changeHabitat(b.dataset.habitat)));
document.querySelectorAll('.timebar button').forEach(b=>b.addEventListener('click',()=>{phase=b.dataset.phase;app.dataset.phase=phase;$('clock').textContent=phaseInfo[phase][0];$('phaseName').textContent=phaseInfo[phase][1];document.querySelectorAll('.timebar button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))}));
function openMix(){mixer.hidden=false;$('mix').setAttribute('aria-expanded','true');$('closeMixer').focus()}
function closeMix(){mixer.hidden=true;$('mix').setAttribute('aria-expanded','false');$('mix').focus()}
$('mix').addEventListener('click',openMix);$('closeMixer').addEventListener('click',closeMix);
mixer.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('credits').open)closeMix()});
$('motionIntensity').addEventListener('input',e=>{intensity=Number(e.target.value);$('motionValue').textContent=intensity+'%'});
$('motionLock').addEventListener('click',()=>{locked=!locked;render()});
function formatTime(ms){const sec=Math.floor(ms/1000);return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')}
async function record(){
 if(mediaRecorder&&mediaRecorder.state==='recording'){mediaRecorder.stop();return}
 if(!window.MediaRecorder){message('Recording is not supported in this browser.');return}
 if(!running&&!(await start()))return;
 if(!recordDest){message('Recording is unavailable in this browser.');return}
 try{
   const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
   mediaRecorder=new MediaRecorder(recordDest.stream,mime?{mimeType:mime}:{});
   recordChunks=[];$('download').hidden=true;
   if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null}
   mediaRecorder.ondataavailable=e=>{if(e.data.size)recordChunks.push(e.data)};
   mediaRecorder.onerror=()=>{message('Recording failed. Try again.');resetRecordUI()};
   mediaRecorder.onstop=()=>{
     const type=mediaRecorder.mimeType||recordChunks[0]?.type||'audio/webm';
     const blob=new Blob(recordChunks,{type});recordChunks=[];
     if(blob.size){downloadUrl=URL.createObjectURL(blob);const dl=$('download');dl.href=downloadUrl;dl.download='BRD-'+new Date().toISOString().replace(/[:.]/g,'-')+(type.includes('mp4')?'.m4a':type.includes('ogg')?'.ogg':'.webm');dl.hidden=false;message('Recording ready. Tap Save audio in Mix.')}
     resetRecordUI();
   };
   mediaRecorder.start(1000);recordStarted=Date.now();$('record').classList.add('recording');$('record').innerHTML='<span></span> Stop recording';$('recordTime').textContent='00:00';recordTicker=setInterval(()=>$('recordTime').textContent=formatTime(Date.now()-recordStarted),500);
 }catch(e){message('Unable to record: '+e.message);resetRecordUI()}
}
function resetRecordUI(){if(recordTicker)clearInterval(recordTicker);recordTicker=null;$('record').classList.remove('recording');$('record').innerHTML='<span></span> Record'}
$('record').addEventListener('click',record);
if(!window.MediaRecorder){$('record').disabled=true;$('record').title='Recording not supported by this browser'}
const credits=$('credits');
$('sources').addEventListener('click',async()=>{
 if(!$('creditList').children.length){
  try{const r=await fetch('credits.json');if(!r.ok)throw Error('Source credits did not load.');const data=await r.json();for(const x of data){const li=document.createElement('li'),a=document.createElement('a');a.href=x.page;a.target='_blank';a.rel='noopener';a.textContent=x.name;li.append(a,document.createTextNode(' — '+x.artist+' · '+x.license));$('creditList').append(li)}}catch(e){$('creditList').textContent='Credit details could not load. See credits.json in the BRD repository.'}
 }
 credits.showModal();
});
$('closeCredits').addEventListener('click',()=>credits.close());
/* Small, original bird silhouettes drift across the sky; sound energy gently affects their flight. */
const canvas=$('sky'),paint=canvas.getContext('2d');let w=1,h=1,last=0,energy=0;
const fliers=Array.from({length:7},(_,i)=>({x:.18+i*.089,y:.225+Math.sin(i*1.45)*.018,size:5+i%3*1.2,rate:.8+(i%3)*.13,phase:i*.4}));
let audioData=new Uint8Array(1024);
function resize(){const dpr=Math.min(devicePixelRatio||1,2);w=app.clientWidth;h=app.clientHeight;canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));paint.setTransform(dpr,0,0,dpr,0,0)}
window.addEventListener('resize',resize);resize();
function bird(x,y,s,flap,color){paint.save();paint.translate(x,y);paint.scale(s,s);paint.fillStyle=color;paint.beginPath();paint.moveTo(-.08,.05);paint.quadraticCurveTo(-.52,-.22-flap,-1.17,-.16-flap*.87);paint.quadraticCurveTo(-.78,.16,-.22,.21);paint.lineTo(-.04,.13);paint.lineTo(.11,.13);paint.lineTo(.25,.20);paint.quadraticCurveTo(.83,.12,1.23,-.16-flap*.87);paint.quadraticCurveTo(.56,-.22-flap,.12,.05);paint.quadraticCurveTo(.02,-.09,-.08,.05);paint.fill();paint.restore()}
function draw(now){
 const dt=Math.min(.05,(now-(last||now))/1000);last=now;
 if(running&&analyser){analyser.getByteTimeDomainData(audioData);let sum=0;for(let i=0;i<audioData.length;i++){const v=(audioData[i]-128)/128;sum+=v*v}energy+=(Math.min(1,Math.sqrt(sum/audioData.length)*5)-energy)*.035}else energy*=.96;
 paint.clearRect(0,0,w,h);
 const n=habitat==='water'?7:4;
 for(let i=0;i<n;i++){const f=fliers[i],m=locked?0:intensity/100;
   if(m>0){f.x+=(.018+.012*energy)*m*f.rate*dt;if(f.x>1.12)f.x=-.13;f.phase+=(1.3+energy)*m*dt}
   const yy=(f.y+(habitat==='earth'?.08:0))*h+Math.sin(f.phase)*4*m;
   bird(f.x*w,yy,f.size*Math.min(1.6,Math.max(.85,w/400)),Math.sin(f.phase)*.34,phase==='night'?'#0e171bc9':'#18211dd6');
 }
 requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
if(!audioSupported()){play.disabled=true;message('Your browser does not support Web Audio.');}
render();
