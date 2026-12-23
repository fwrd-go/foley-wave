'use strict';
const $=id=>document.getElementById(id);
const app=$('experience'),status=$('status'),play=$('play'),mixer=$('mixer');
const definitions=[
 {id:'stream',name:'Flowing stream',bed:true,level:60,active:true,mode:'loop'},
 {id:'rain',name:'Soft rain',bed:true,level:28,active:false,mode:'loop'},
 {id:'goose',name:'Canada goose',bed:false,level:18,active:false,mode:'trigger'},
 {id:'blackbird',name:'Red-winged blackbird',bed:false,level:22,active:false,mode:'loop'},
 {id:'sparrow',name:'Song sparrow',bed:false,level:20,active:false,mode:'loop'},
 {id:'chorus',name:'Birdsong field',bed:true,level:32,active:false,mode:'loop'},
 {id:'loon',name:'Common loon',bed:false,level:25,active:true,mode:'loop'},
 {id:'looncall',name:'Loon solo',bed:false,level:21,active:false,mode:'trigger'},
 {id:'ravenmaine',name:'Acadia raven',bed:false,level:16,active:false,mode:'trigger'},
 {id:'surf',name:'Gentle surf',bed:true,level:55,active:false,mode:'loop'},
 {id:'gull',name:'Herring gull',bed:false,level:18,active:false,mode:'trigger'},
 {id:'shorebirds',name:'Laughing gull · distant',bed:false,level:22,active:false,mode:'loop'},
 {id:'tropical',name:'Rainforest chorus',bed:true,level:52,active:false,mode:'loop'},
 {id:'piha',name:'Piha call',bed:false,level:14,active:false,mode:'trigger'},
 {id:'desertraven',name:'Canyon raven',bed:false,level:22,active:false,mode:'loop'},
 {id:'woodpecker',name:'Woodpecker tapping',bed:false,level:17,active:false,mode:'trigger'},
 {id:'forest_rain',name:'Forest rain',bed:true,level:55,active:false,mode:'loop'},
 {id:'iceberg',name:'Singing iceberg',bed:true,level:15,active:false,mode:'loop'}
];
const channels=new Map(definitions.map(d=>[d.id,{...d,echo:0,buffer:null,loading:null,loadFailed:false,voices:new Set(),timer:null,graph:null,nextFade:0}]));
let ctx,master,analyser,recordDest,running=false,starting=false,selected='loon',habitat='maine',phase='dawn',showAll=false;
let mediaRecorder=null,recordChunks=[],recordStarted=0,recordTicker=null,downloadUrl=null,creditsDownloadUrl=null,recordedSounds=new Set();
let locked=matchMedia('(prefers-reduced-motion: reduce)').matches,intensity=30;
const order=['tropical','desert','coast','earth','water','maine','forest','ice'];
const habitatDefaults={
 tropical:['tropical'],desert:['desertraven'],coast:['surf','shorebirds'],earth:['chorus','sparrow'],
 water:['stream','blackbird'],maine:['stream','loon'],forest:['forest_rain'],ice:['iceberg']
};
const habitatStates={};
const placeInfo={
 tropical:{label:'TROPICAL FOREST',scene:'Tropics.',short:'Tropics',image:'rainforest.jpg',birdIds:['piha','tropical'],sounds:['tropical','piha','rain','stream'],alt:'Sunlight and dense tropical leaves in El Yunque, Puerto Rico'},
 desert:{label:'SONORAN DESERT',scene:'Desert.',short:'Desert',image:'desert.jpg',birdIds:['desertraven','chorus'],sounds:['desertraven','chorus','woodpecker'],alt:'Open sky, saguaro cactus and distant Sonoran Desert mountains'},
 coast:{label:'COAST',scene:'Seacoast.',short:'Coast',image:'coast.jpg',birdIds:['gull','shorebirds'],sounds:['surf','gull','shorebirds','goose'],alt:'Rocky coastal shoreline and ocean'},
 earth:{label:'MEADOW',scene:'Meadow.',short:'Meadow',image:'meadow.jpg',birdIds:['sparrow','chorus'],sounds:['chorus','sparrow','rain','stream'],alt:'A tree and golden meadow under a wide morning sky'},
 water:{label:'WETLAND',scene:'Wetland.',short:'Wetland',image:'water.jpg',birdIds:['goose','blackbird'],sounds:['stream','rain','goose','blackbird','chorus'],alt:'Sunrise over a still lake at an Indiana wildlife refuge'},
 maine:{label:'MAINE LAKES',scene:'Maine lakes.',short:'Maine lakes',image:'maine.jpg',birdIds:['loon','looncall'],sounds:['stream','loon','looncall','ravenmaine','rain','blackbird'],alt:'Jordan Pond at sunset, Acadia National Park, Maine'},
 forest:{label:'REDWOOD FOREST',scene:'Redwoods.',short:'Redwoods',image:'redwoods.jpg',birdIds:['woodpecker','forest_rain'],sounds:['forest_rain','woodpecker','stream','rain','chorus'],alt:'Fog between towering California redwoods and lush forest plants'},
 ice:{label:'ICE REALM',scene:'Ice realm.',short:'Ice',image:'glacier.jpg',birdIds:['iceberg','stream'],sounds:['iceberg','stream','shorebirds'],alt:'Blue glacial ice in Pedersen Lagoon at Kenai Fjords, Alaska'}
};
let backdropToken=0,backdropFile='maine.jpg';
function sceneImage(){return habitat==='water'&&phase==='dusk'?'marsh.jpg':placeInfo[habitat].image}
function updateLandscape(){
 const file=sceneImage();const token=++backdropToken;if(file===backdropFile)return;const img=new Image();
 const next='assets/'+file;
 img.onload=()=>{
  if(token!==backdropToken)return;
  const fade=$('landscapeFade');fade.style.transition='none';fade.style.backgroundImage='url("assets/'+backdropFile+'")';fade.style.opacity='1';
  $('landscape').style.backgroundImage='url("'+next+'")';backdropFile=file;
  void fade.offsetWidth;
  fade.style.transition='opacity 1.15s ease';fade.style.opacity='0';
 };
 img.onerror=()=>message('Landscape image could not load.');img.src=next;
}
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
 let edge=fade?Math.min(c.nextFade|| (c.bed ? .65 : .12),dur/4):.025;c.nextFade=0;
 env.gain.setValueAtTime(0,now);env.gain.linearRampToValueAtTime(1,now+edge);
 env.gain.setValueAtTime(1,now+Math.max(edge,dur-edge));env.gain.linearRampToValueAtTime(0,now+dur);
 const v={node,env};c.voices.add(v);if(mediaRecorder&&mediaRecorder.state==='recording')recordedSounds.add(c.id);node.onended=()=>{c.voices.delete(v);try{node.disconnect();env.disconnect()}catch{};renderPoints()};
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
   const gap=c.bed?-.6:(c.id==='loon'||c.id==='desertraven'?14+Math.random()*18:7+Math.random()*13);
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
   play.textContent='Pause';message('Tap sounds in the landscape. Open Mix to shape them.');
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
   tile.hidden=!(showAll||placeInfo[habitat].sounds.includes(c.id)||c.active||c.id===selected);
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
   if(c.active!==active){c.active=active;if(active&&running){c.nextFade=1.25;loop(c)}else clearChannel(c,1.3)}
 }
 selected=placeInfo[next].sounds[0];app.dataset.habitat=next;
 $('habitatName').textContent=placeInfo[next].label;$('sceneName').textContent=placeInfo[next].scene;$('landscape').setAttribute('aria-label',placeInfo[next].alt);
 $('climateValue').textContent=placeInfo[next].short;$('climateDial').value=order.indexOf(next);$('climateDial').setAttribute('aria-valuetext',placeInfo[next].short);
 updateLandscape();render();
}
let dialTimer;
$('climateDial').addEventListener('input',e=>{
 const next=order[Number(e.target.value)];
 $('climateValue').textContent=placeInfo[next].short;$('climateDial').setAttribute('aria-valuetext',placeInfo[next].short);
 clearTimeout(dialTimer);dialTimer=setTimeout(()=>changeHabitat(next),150);
});
$('climateDial').addEventListener('change',e=>{clearTimeout(dialTimer);changeHabitat(order[Number(e.target.value)])});
document.querySelectorAll('.timebar button').forEach(b=>b.addEventListener('click',()=>{phase=b.dataset.phase;app.dataset.phase=phase;$('clock').textContent=phaseInfo[phase][0];$('phaseName').textContent=phaseInfo[phase][1];document.querySelectorAll('.timebar button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));updateLandscape()}));
$('localSounds').addEventListener('click',()=>{showAll=false;$('localSounds').setAttribute('aria-pressed','true');$('allSounds').setAttribute('aria-pressed','false');render()});
$('allSounds').addEventListener('click',()=>{showAll=true;$('localSounds').setAttribute('aria-pressed','false');$('allSounds').setAttribute('aria-pressed','true');render()});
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
   recordChunks=[];recordedSounds=new Set([...channels.values()].filter(c=>c.voices.size>0).map(c=>c.id));$('download').hidden=true;$('downloadCredits').hidden=true;if(creditsDownloadUrl){URL.revokeObjectURL(creditsDownloadUrl);creditsDownloadUrl=null}
   if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null}
   mediaRecorder.ondataavailable=e=>{if(e.data.size)recordChunks.push(e.data)};
   mediaRecorder.onerror=()=>{message('Recording failed. Try again.');resetRecordUI()};
   mediaRecorder.onstop=()=>{
     const type=mediaRecorder.mimeType||recordChunks[0]?.type||'audio/webm';
     const blob=new Blob(recordChunks,{type});recordChunks=[];
     if(blob.size){downloadUrl=URL.createObjectURL(blob);const dl=$('download');dl.href=downloadUrl;dl.download='BRD-'+new Date().toISOString().replace(/[:.]/g,'-')+(type.includes('mp4')?'.m4a':type.includes('ogg')?'.ogg':'.webm');dl.hidden=false;message('Recording ready. Tap Save audio in Mix.');writeRecordingCredits(new Set(recordedSounds))}
     resetRecordUI();
   };
   mediaRecorder.start(1000);recordStarted=Date.now();$('record').classList.add('recording');$('record').innerHTML='<span></span> Stop recording';$('recordTime').textContent='00:00';recordTicker=setInterval(()=>$('recordTime').textContent=formatTime(Date.now()-recordStarted),500);
 }catch(e){message('Unable to record: '+e.message);resetRecordUI()}
}
async function writeRecordingCredits(used){
 try{
   const res=await fetch('credits.json'),data=await res.json();
   const relevant=data.filter(x=>used.has(x.asset.split('/').pop().split('.')[0]));
   const lines=['BRD · Foley Wave — recording source credits','Field recordings used in this mix were level-normalized, filtered, trimmed, and mixed.',''];
   for(const x of relevant)lines.push(x.name+' — '+x.artist+' | '+x.license+' '+(x.licenseURL||'')+' | '+x.page);
   const text=lines.join('\n');
   creditsDownloadUrl=URL.createObjectURL(new Blob([text],{type:'text/plain'}));const a=$('downloadCredits');a.href=creditsDownloadUrl;a.download='BRD-recording-credits.txt';a.hidden=false;
 }catch(e){message('Recording ready. Source credits are available in Mix → Sources.')}
}
function resetRecordUI(){if(recordTicker)clearInterval(recordTicker);recordTicker=null;$('record').classList.remove('recording');$('record').innerHTML='<span></span> Record'}
$('record').addEventListener('click',record);
if(!window.MediaRecorder){$('record').disabled=true;$('record').title='Recording not supported by this browser'}
const credits=$('credits');
$('sources').addEventListener('click',async()=>{
 if(!$('creditList').children.length){
  try{const r=await fetch('credits.json');if(!r.ok)throw Error('Source credits did not load.');const data=await r.json();for(const x of data){const li=document.createElement('li'),a=document.createElement('a');a.href=x.page;a.target='_blank';a.rel='noopener';a.textContent=x.name;li.append(a,document.createTextNode(' — '+x.artist+' · '));if(x.licenseURL){const l=document.createElement('a');l.href=x.licenseURL;l.target='_blank';l.rel='noopener';l.textContent=x.license;li.append(l)}else li.append(document.createTextNode(x.license));$('creditList').append(li)}}catch(e){$('creditList').textContent='Credit details could not load. See credits.json in the BRD repository.'}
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
 const n=habitat==='ice'?0:habitat==='water'||habitat==='coast'||habitat==='maine'?5:habitat==='desert'?2:3;
 for(let i=0;i<n;i++){const f=fliers[i],m=locked?0:intensity/100;
   if(m>0){f.x+=(.018+.012*energy)*m*f.rate*dt;if(f.x>1.12)f.x=-.13;f.phase+=(1.3+energy)*m*dt}
   const yy=(f.y+((habitat==='earth'||habitat==='forest') ? .08 : 0))*h+Math.sin(f.phase)*4*m;
   bird(f.x*w,yy,f.size*Math.min(1.6,Math.max(.85,w/400)),Math.sin(f.phase)*.34,phase==='night'?'#0e171bc9':'#18211dd6');
 }
 requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
if(!audioSupported()){play.disabled=true;message('Your browser does not support Web Audio.');}
render();
