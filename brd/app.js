'use strict';
const $=id=>document.getElementById(id);
const app=$('experience'),status=$('status'),play=$('play'),mixer=$('mixer');
const definitions=[
 {id:'stream',name:'Gentle stream',file:'stream-soft.mp3',bed:true,level:60,active:false,mode:'loop'},
 {id:'rain',name:'Soft rain',bed:true,level:28,active:false,mode:'loop'},
 {id:'goose',name:'Canada goose',bed:false,level:18,active:false,mode:'trigger'},
 {id:'blackbird',name:'Red-winged blackbird',bed:false,level:22,active:false,mode:'loop'},
 {id:'sparrow',name:'Song sparrow',bed:false,level:20,active:false,mode:'loop'},
 {id:'chorus',name:'Birdsong field',bed:true,level:32,active:false,mode:'loop'},
 {id:'loon',name:'Common loon',bed:false,level:14,active:false,mode:'loop'},
 {id:'looncall',name:'Single loon call',bed:false,level:14,active:false,mode:'trigger'},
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
const placeInfo={
 tropical:{label:'TROPICAL FOREST',scene:'Tropics.',short:'Tropics',image:'rainforest.jpg',birdIds:['piha','tropical'],sounds:['tropical','piha','rain','stream'],alt:'Sunlight and dense tropical leaves in El Yunque, Puerto Rico'},
 desert:{label:'SONORAN DESERT',scene:'Desert.',short:'Desert',image:'desert.jpg',birdIds:['desertraven','chorus'],sounds:['stream','rain','desertraven','woodpecker'],alt:'Open sky, saguaro cactus and distant Sonoran Desert mountains'},
 coast:{label:'COAST',scene:'Seacoast.',short:'Coast',image:'coast.jpg',birdIds:['gull','shorebirds'],sounds:['surf','gull','shorebirds','goose'],alt:'Rocky coastal shoreline and ocean'},
 earth:{label:'MEADOW',scene:'Meadow.',short:'Meadow',image:'meadow.jpg',birdIds:['sparrow','chorus'],sounds:['chorus','sparrow','rain','stream'],alt:'A tree and golden meadow under a wide morning sky'},
 water:{label:'WETLAND',scene:'Wetland.',short:'Wetland',image:'water.jpg',birdIds:['goose','blackbird'],sounds:['stream','rain','goose','blackbird','chorus'],alt:'Sunrise over a still lake at an Indiana wildlife refuge'},
 maine:{label:'MAINE LAKES',scene:'Maine lakes.',short:'Maine lakes',image:'maine.jpg',birdIds:['loon','looncall'],sounds:['stream','forest_rain','rain','looncall','loon','ravenmaine'],alt:'Jordan Pond at sunset, Acadia National Park, Maine'},
 forest:{label:'REDWOOD FOREST',scene:'Redwoods.',short:'Redwoods',image:'redwoods.jpg',birdIds:['woodpecker','forest_rain'],sounds:['forest_rain','woodpecker','stream','rain','chorus'],alt:'Fog between towering California redwoods and lush forest plants'},
 ice:{label:'ICE REALM',scene:'Ice realm.',short:'Ice',image:'glacier.jpg',birdIds:['iceberg','stream'],sounds:['iceberg','stream','shorebirds'],alt:'Blue glacial ice in Pedersen Lagoon at Kenai Fjords, Alaska'}
};
const order=['tropical','desert','coast','earth','water','maine','forest','ice'];
const channels=new Map(definitions.map(d=>[d.id,{...d,active:false,echo:0,spacing:0,buffer:null,seamless:null,loading:null,loadFailed:false,voices:new Set(),timer:null,graph:null,epoch:0,pending:false}]));
let ctx,master,analyser,recordDest,running=false,starting=false,selected='stream',habitat='maine',phase='dawn',showAll=true;
let mediaRecorder=null,recordChunks=[],recordStarted=0,recordTicker=null,downloadUrl=null,creditsDownloadUrl=null,recordedSounds=new Set();
let locked=matchMedia('(prefers-reduced-motion: reduce)').matches,intensity=30,currentName='Still water',currentPreset='still';
const phases={dawn:'06:00',day:'12:00',dusk:'19:30',night:'23:00'};
const presets=[
 {id:'still',name:'Still water',hint:'Maine · gentle water, distant loon',habitat:'maine',phase:'dawn',layers:{stream:60,looncall:14}},
 {id:'rain',name:'Under the canopy',hint:'Redwoods · soft forest rain',habitat:'forest',phase:'day',layers:{forest_rain:60,woodpecker:10}},
 {id:'shore',name:'Coastal drift',hint:'Seacoast · surf, distant gull',habitat:'coast',phase:'dusk',layers:{surf:48,shorebirds:13}},
 {id:'tropics',name:'Tropical shade',hint:'Rainforest · soft birdsong',habitat:'tropical',phase:'day',layers:{tropical:45,rain:16}},
 {id:'desert',name:'Open sky',hint:'Desert · sparse canyon raven',habitat:'desert',phase:'dusk',layers:{desertraven:17}},
 {id:'meadow',name:'Golden hour',hint:'Meadow · distant field chorus',habitat:'earth',phase:'dusk',layers:{chorus:37,sparrow:12}},
 {id:'wetland',name:'Quiet marsh',hint:'Wetland · water, blackbird',habitat:'water',phase:'dawn',layers:{stream:52,blackbird:14}},
 {id:'ice',name:'Icefield',hint:'Ice · low, subtle resonance',habitat:'ice',phase:'night',layers:{iceberg:23}}
];
const storageKey='foley.brd.spine.v1';
const clamp=(x,fallback=0,min=0,max=100)=>Number.isFinite(Number(x))?Math.round(Math.max(min,Math.min(max,Number(x)))):fallback;
let saved=[],storageUsable=true,restored=false;
function message(msg){status.textContent=msg}
function audioSupported(){return Boolean(window.AudioContext||window.webkitAudioContext)}
function snapshot(){return {name:currentName,preset:currentPreset,habitat,phase,locked,intensity,channels:Object.fromEntries([...channels.values()].map(c=>[c.id,{active:c.active,level:c.level,echo:c.echo,spacing:c.spacing}]))}}
function validSnapshot(s){return s&&Object.hasOwn(placeInfo,s.habitat)&&Object.hasOwn(phases,s.phase)&&s.channels&&typeof s.channels==='object'}
function loadStorage(){
 try{const raw=localStorage.getItem(storageKey);if(!raw)return null;const parsed=JSON.parse(raw);
 saved=Array.isArray(parsed.saved)?parsed.saved.filter(x=>x&&typeof x.id==='string'&&typeof x.name==='string'&&validSnapshot(x.mix)).slice(0,40):[];
 return validSnapshot(parsed.last)?parsed.last:null;
 }catch{storageUsable=false;return null}
}
function persist(report=false){
 try{localStorage.setItem(storageKey,JSON.stringify({last:snapshot(),saved}));storageUsable=true;return true}
 catch{storageUsable=false;if(report)message('This browser could not save your mix.');return false}
}
function modified(){currentPreset=null;persist()}
function fromPreset(p){return {name:p.name,preset:p.id,habitat:p.habitat,phase:p.phase,locked,intensity,channels:Object.fromEntries(definitions.map(d=>[d.id,{active:Object.hasOwn(p.layers,d.id),level:p.layers[d.id]??d.level,echo:0,spacing:0}]))}}
function applySnapshot(s,persistChanges=true){
 if(!validSnapshot(s))return;
 currentName=String(s.name||'Your mix').slice(0,40);currentPreset=typeof s.preset==='string'?s.preset:null;
 phase=s.phase;habitat=s.habitat;intensity=clamp(s.intensity,30);locked=Boolean(s.locked)||matchMedia('(prefers-reduced-motion: reduce)').matches;
 for(const c of channels.values()){
  const v=s.channels[c.id]||{};const was=c.active;c.active=Boolean(v.active);c.level=clamp(v.level,c.level);c.echo=clamp(v.echo);c.spacing=clamp(v.spacing,0,0,2);setLevels(c);
  if(was&&!c.active)clearChannel(c,1.1);
  if(c.active&&running&&!was)loop(c,true);
 }
 selected=placeInfo[habitat].sounds[0];renderLandscape();render();
 if(persistChanges)persist();
}
let backdropToken=0,backdropFile='maine.jpg';
function updateLandscape(){
 const file=habitat==='water'&&phase==='dusk'?'marsh.jpg':placeInfo[habitat].image;
 const token=++backdropToken;if(file===backdropFile)return;
 const next='assets/'+file,img=new Image();
 img.onload=()=>{if(token!==backdropToken)return;
 const fade=$('landscapeFade');fade.style.transition='none';fade.style.backgroundImage='url("assets/'+backdropFile+'")';fade.style.opacity='1';
 $('landscape').style.backgroundImage='url("'+next+'")';backdropFile=file;void fade.offsetWidth;
 fade.style.transition='opacity 1.15s ease';fade.style.opacity='0'};
 img.onerror=()=>message('Landscape image could not load.');img.src=next;
}
function renderLandscape(){
 const info=placeInfo[habitat];app.dataset.habitat=habitat;app.dataset.phase=phase;
 $('habitatName').textContent=info.label;$('clock').textContent=phases[phase];$('landscape').setAttribute('aria-label',info.alt);
 $('climateValue').textContent=info.short;$('climateDial').value=order.indexOf(habitat);$('climateDial').setAttribute('aria-valuetext',info.short);
 document.querySelectorAll('.timebar button').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.phase===phase)));
 updateLandscape();
}
function initialize(){
 if(ctx)return;
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC)throw new Error('Audio is not supported in this browser.');
 ctx=new AC();master=ctx.createGain();master.gain.value=.9;
 const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-18;limiter.knee.value=18;limiter.ratio.value=5;limiter.attack.value=.025;limiter.release.value=.45;
 analyser=ctx.createAnalyser();analyser.fftSize=1024;analyser.smoothingTimeConstant=.88;
 master.connect(limiter);limiter.connect(analyser);analyser.connect(ctx.destination);
 if(ctx.createMediaStreamDestination){recordDest=ctx.createMediaStreamDestination();analyser.connect(recordDest)}
 for(const c of channels.values()){
  const level=ctx.createGain(),filter=ctx.createBiquadFilter(),dry=ctx.createGain(),delay=ctx.createDelay(1),feedback=ctx.createGain(),wet=ctx.createGain(),lowpass=ctx.createBiquadFilter();
  filter.type='lowpass';filter.frequency.value=c.id==='surf'?1400:c.id==='iceberg'?1100:c.bed?3600:3200;filter.Q.value=.45;
  lowpass.type='lowpass';lowpass.frequency.value=2200;delay.delayTime.value=.48;dry.gain.value=1;feedback.gain.value=.18;wet.gain.value=0;
  level.connect(filter);filter.connect(dry);dry.connect(master);filter.connect(delay);delay.connect(lowpass);lowpass.connect(wet);wet.connect(master);lowpass.connect(feedback);feedback.connect(delay);
  c.graph={level,wet,feedback};setLevels(c);
 }
 ctx.addEventListener('statechange',()=>{if(running&&ctx.state==='interrupted')message('Audio interrupted. Tap Pause, then Resume.');});
}
function setLevels(c){
 if(!c.graph)return;
 c.graph.level.gain.setTargetAtTime(c.level/100,ctx.currentTime,.12);
 c.graph.wet.gain.setTargetAtTime(c.echo/100*.36,ctx.currentTime,.12);
 c.graph.feedback.gain.setTargetAtTime(.14+c.echo/100*.25,ctx.currentTime,.12);
}
// One sample-accurate circular buffer per ambience layer. Tail and head merge over
// several seconds, so no timer can introduce a gap at the end of a recording.
function makeSeamless(b){
 const fade=Math.min(Math.round(b.sampleRate*2.5),Math.floor(b.length/4)),n=b.length-fade;
 const out=ctx.createBuffer(b.numberOfChannels,n,b.sampleRate);
 for(let i=0;i<b.numberOfChannels;i++){
  const src=b.getChannelData(i),dst=out.getChannelData(i);
  for(let j=0;j<fade;j++){
   const u=j/(fade-1||1),a=.5-.5*Math.cos(Math.PI*u);
   dst[j]=src[n+j]*(1-a)+src[j]*a;
  }
  dst.set(src.subarray(fade,n),fade);
 }
 return out;
}
async function ensureBuffer(c){
 if(c.buffer)return c.buffer;if(c.loading)return c.loading;
 c.loading=(async()=>{const r=await fetch('assets/'+(c.file||c.id+'.mp3'),{cache:'force-cache'});
 if(!r.ok)throw Error(c.name+' could not load (HTTP '+r.status+').');
 const b=await ctx.decodeAudioData(await r.arrayBuffer());
 if(!b||b.duration<.1)throw Error('Invalid audio: '+c.name);
 c.buffer=b;if(c.bed)c.seamless=makeSeamless(b);c.loadFailed=false;return b})();
 try{return await c.loading}catch(e){c.loadFailed=true;throw e}finally{c.loading=null}
}
function voice(c){
 if(!running||!c.active||!c.buffer)return;
 const node=ctx.createBufferSource(),env=ctx.createGain(),now=ctx.currentTime+.025;
 node.buffer=c.bed?c.seamless:c.buffer;node.loop=c.bed;node.connect(env);env.connect(c.graph.level);
 const dur=node.buffer.duration,edge=c.bed?1.8:Math.min(.7,dur/4);
 env.gain.setValueAtTime(0,now);env.gain.linearRampToValueAtTime(1,now+edge);
 if(!c.bed){env.gain.setValueAtTime(1,now+Math.max(edge,dur-edge));env.gain.linearRampToValueAtTime(0,now+dur)}
 const v={node,env};c.voices.add(v);
 if(mediaRecorder&&mediaRecorder.state==='recording')recordedSounds.add(c.id);
 node.onended=()=>{c.voices.delete(v);try{node.disconnect();env.disconnect()}catch{}};
 node.start(now);return dur;
}
function clearChannel(c,fade=.8){
 c.epoch++;c.pending=false;
 if(c.timer!==null){clearTimeout(c.timer);c.timer=null}if(!ctx)return;
 const t=ctx.currentTime;
 for(const v of c.voices){try{v.env.gain.cancelScheduledValues(t);v.env.gain.setTargetAtTime(0,t,Math.max(.03,fade/4));v.node.stop(t+fade)}catch{}}
}
function birdGap(c){const ranges=[[32,60],[19,36],[8,18]],r=ranges[c.spacing];return r[0]+Math.random()*(r[1]-r[0])}
async function loop(c,initial=false){
 if(!running||!c.active||c.pending||c.timer!==null)return;
 const epoch=c.epoch;c.pending=true;
 try{await ensureBuffer(c);if(epoch!==c.epoch)return;c.pending=false;
 if(!running||!c.active)return;
 if(initial&&!c.bed){c.timer=setTimeout(()=>{c.timer=null;loop(c)},(5+Math.random()*12)*1000);return}
 const duration=voice(c);if(duration&&!c.bed)c.timer=setTimeout(()=>{c.timer=null;loop(c)},(duration+birdGap(c))*1000);
 }catch(e){if(epoch!==c.epoch)return;c.pending=false;c.active=false;c.loadFailed=true;message(e.message);persist();render()}
}
async function start(){
 if(running)return true;if(starting)return false;
 starting=true;play.textContent='Loading…';play.disabled=true;message('Loading your soundscape…');
 try{initialize();await ctx.resume();running=true;app.dataset.playing='true';
 const active=[...channels.values()].filter(x=>x.active);
 const results=await Promise.allSettled(active.map(c=>ensureBuffer(c)));
 const failures=[];for(let i=0;i<active.length;i++)if(results[i].status==='rejected'){active[i].active=false;failures.push(active[i].name)}
 if(active.length&&failures.length===active.length)throw Error('Sound files could not load. Turn on a layer and retry.');
 for(const c of channels.values())if(c.active)loop(c,true);
 play.textContent='Pause';message(failures.length?'Could not load: '+failures.join(', '):'Your layers will keep looping.');return true;
 }catch(e){running=false;app.dataset.playing='false';message(e.message||'Unable to start audio.');play.textContent='Start audio';return false}
 finally{starting=false;play.disabled=false;render()}
}
function pause(){running=false;app.dataset.playing='false';for(const c of channels.values())clearChannel(c);play.textContent='Resume';message('Paused. Your mix is saved.')}
play.addEventListener('click',()=>running?pause():start());
function toggle(id){const c=channels.get(id);selected=id;c.active=!c.active;if(c.active&&running&&!starting)loop(c,true);else if(!c.active)clearChannel(c);modified();render()}
function setVolume(c,value){c.level=clamp(value,c.level);setLevels(c);modified();syncChannel(c)}
function syncChannel(c){
 const tile=$('soundList').querySelector('[data-id="'+c.id+'"]');if(tile){tile.querySelector('small').textContent=c.loadFailed?'Retry available':(c.active?'On':'Off')+' · '+c.level+'%'}
 for(const el of document.querySelectorAll('.spine-layer[data-id="'+c.id+'"]')){el.querySelector('input').value=c.level;el.querySelector('output').textContent=c.level+'%'}
 if(c.id===selected){$('volume').value=c.level;$('volumeValue').textContent=c.level+'%'}
}
function createSpineLayer(c){
 const el=document.createElement('div');el.className='spine-layer';el.dataset.id=c.id;
 const button=document.createElement('button');button.type='button';
 const label=document.createElement('span');label.textContent=c.name;
 const dot=document.createElement('i');dot.className='dot';dot.setAttribute('aria-hidden','true');
 button.append(label,dot);button.addEventListener('click',()=>toggle(c.id));
 const controls=document.createElement('div');controls.className='mini-level';
 const slider=document.createElement('input');slider.type='range';slider.min=0;slider.max=100;slider.value=c.level;slider.setAttribute('aria-label',c.name+' volume');
 const value=document.createElement('output');value.textContent=c.level+'%';
 slider.addEventListener('input',e=>setVolume(c,e.target.value));
 controls.append(slider,value);el.append(button,controls);return el;
}
function renderSpine(){
 const ids=[...new Set([...placeInfo[habitat].sounds,...[...channels.values()].filter(c=>c.active).map(c=>c.id)])];
 for(const [side,bed] of [[$('bedSide'),true],[$('birdSide'),false]]){
  const wanted=ids.filter(id=>channels.get(id).bed===bed);
  // Do not replace focused sliders during interaction.
  if(side.dataset.ids!==wanted.join(',')){side.replaceChildren();side.dataset.ids=wanted.join(',');for(const id of wanted)side.append(createSpineLayer(channels.get(id)));
   if(!wanted.length){const el=document.createElement('div');el.className='spine-placeholder';el.textContent=bed?'Add a soft layer from the library.':'Add a bird from the library.';side.append(el)}}
  for(const id of wanted){const c=channels.get(id),el=side.querySelector('[data-id="'+id+'"]');el.classList.toggle('active',c.active);const b=el.querySelector('button');b.setAttribute('aria-pressed',String(c.active));b.setAttribute('aria-label',c.name+(c.active?' — turn off':' — loop'));syncChannel(c)}
 }
}
function render(){
 $('mixName').textContent=currentName;$('activeCount').textContent=[...channels.values()].filter(c=>c.active).length;
 renderSpine();
 for(const c of channels.values()){
 const tile=$('soundList').querySelector('[data-id="'+c.id+'"]');if(!tile)continue;
 tile.hidden=!(showAll||placeInfo[habitat].sounds.includes(c.id)||c.active||c.id===selected);
 tile.classList.toggle('selected',c.id===selected);
 const b=tile.querySelector('.toggle');b.textContent=c.active?'ON':'OFF';b.setAttribute('aria-pressed',String(c.active));b.setAttribute('aria-label',(c.active?'Turn off ':'Loop ')+c.name);syncChannel(c)}
 const c=channels.get(selected);$('selectedName').textContent=c.name;$('volume').value=c.level;$('volumeValue').textContent=c.level+'%';$('echo').value=c.echo;$('echoValue').textContent=c.echo+'%';
 $('spacingControl').hidden=c.bed;$('spacing').value=c.spacing;$('spacingValue').textContent=['Sparse','Occasional','Often'][c.spacing];
 $('motionIntensity').value=intensity;$('motionValue').textContent=intensity+'%';$('motionLock').setAttribute('aria-pressed',String(locked));$('motionLock').textContent=locked?'Unlock flight':'Lock flight';
}
for(const c of channels.values()){
 const tile=document.createElement('div');tile.className='sound-tile';tile.dataset.id=c.id;
 const sel=document.createElement('button');sel.className='select';sel.type='button';sel.textContent=c.name;
 const small=document.createElement('small');sel.append(small);sel.addEventListener('click',()=>{selected=c.id;render();$('detail').scrollIntoView({block:'nearest',behavior:'smooth'})});
 const button=document.createElement('button');button.className='toggle';button.type='button';button.addEventListener('click',()=>toggle(c.id));
 tile.append(sel,button);$('soundList').append(tile);
}
$('volume').addEventListener('input',e=>setVolume(channels.get(selected),e.target.value));
$('echo').addEventListener('input',e=>{const c=channels.get(selected);c.echo=clamp(e.target.value);setLevels(c);$('echoValue').textContent=c.echo+'%';modified()});
$('spacing').addEventListener('input',e=>{const c=channels.get(selected);c.spacing=clamp(e.target.value,0,0,2);$('spacingValue').textContent=['Sparse','Occasional','Often'][c.spacing];modified()});
function changeHabitat(next){if(habitat===next)return;habitat=next;renderLandscape();render();modified();message('Landscape changed. Your sound mix stays the same.')}
let dialTimer;
$('climateDial').addEventListener('input',e=>{const next=order[Number(e.target.value)];$('climateValue').textContent=placeInfo[next].short;$('climateDial').setAttribute('aria-valuetext',placeInfo[next].short);clearTimeout(dialTimer);dialTimer=setTimeout(()=>changeHabitat(next),130)});
$('climateDial').addEventListener('change',e=>{clearTimeout(dialTimer);changeHabitat(order[Number(e.target.value)])});
document.querySelectorAll('.timebar button').forEach(b=>b.addEventListener('click',()=>{phase=b.dataset.phase;renderLandscape();modified()}));
$('localSounds').addEventListener('click',()=>{showAll=false;$('localSounds').setAttribute('aria-pressed','true');$('allSounds').setAttribute('aria-pressed','false');render()});
$('allSounds').addEventListener('click',()=>{showAll=true;$('localSounds').setAttribute('aria-pressed','false');$('allSounds').setAttribute('aria-pressed','true');render()});
function openMix(){mixer.hidden=false;$('mix').setAttribute('aria-expanded','true');$('closeMixer').focus()}
function closeMix(){mixer.hidden=true;$('mix').setAttribute('aria-expanded','false');$('mix').focus()}
$('mix').addEventListener('click',openMix);$('closeMixer').addEventListener('click',closeMix);
mixer.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('credits').open)closeMix()});
$('motionIntensity').addEventListener('input',e=>{intensity=clamp(e.target.value);$('motionValue').textContent=intensity+'%';modified()});
$('motionLock').addEventListener('click',()=>{locked=!locked;modified();render()});
function renderPresets(){
 $('builtInPresets').replaceChildren();$('savedPresets').replaceChildren();
 for(const p of presets){const b=document.createElement('button');b.className='preset-choice';b.textContent=p.name;const s=document.createElement('small');s.textContent=p.hint;b.append(s);b.setAttribute('aria-pressed',String(currentPreset===p.id));b.onclick=()=>{applySnapshot(fromPreset(p));$('presetDialog').close();message(p.name+' is ready. '+(running?'Your layers are looping.':'Start audio when ready.'))};$('builtInPresets').append(b)}
 if(!saved.length){const p=document.createElement('p');p.className='library-note';p.textContent='Save a mix and it will appear here.';$('savedPresets').append(p)}
 for(const p of saved){
  const row=document.createElement('div');row.className='saved-row';
  const b=document.createElement('button');b.className='preset-choice';b.textContent=p.name;b.setAttribute('aria-pressed',String(currentPreset===p.id));b.onclick=()=>{applySnapshot({...p.mix,preset:p.id,name:p.name});$('presetDialog').close();message('Restored '+p.name+'.')};
  const remove=document.createElement('button');remove.className='remove';remove.textContent='Delete';remove.setAttribute('aria-label','Delete saved mix '+p.name);remove.onclick=()=>{if(confirm('Delete "'+p.name+'" from this device?')){const before=saved;saved=saved.filter(x=>x.id!==p.id);if(!persist(true))saved=before;renderPresets()}};
  row.append(b,remove);$('savedPresets').append(row);
 }
}
$('presets').addEventListener('click',()=>{renderPresets();$('presetDialog').showModal()});
$('closePresets').addEventListener('click',()=>$('presetDialog').close());
$('saveMix').addEventListener('click',()=>{$('mixLabel').value='';$('saveFeedback').textContent='';$('saveDialog').showModal();$('mixLabel').focus()});
$('closeSave').addEventListener('click',()=>$('saveDialog').close());
$('saveForm').addEventListener('submit',e=>{
 e.preventDefault();const name=$('mixLabel').value.trim();if(!name)return;
 if(saved.some(x=>x.name.toLowerCase()===name.toLowerCase())){$('saveFeedback').textContent='That name already exists. Choose a new name.';return}
 if(saved.length>=40){$('saveFeedback').textContent='Delete a saved mix before saving another.';return}
 const id='user-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),oldName=currentName,oldPreset=currentPreset;
 currentName=name;currentPreset=id;const entry={id,name,mix:snapshot()};saved.push(entry);
 if(!persist()){saved.pop();currentName=oldName;currentPreset=oldPreset;$('saveFeedback').textContent='Your browser blocked local storage. This mix could not be saved.';return}
 $('saveDialog').close();render();message('Saved on this device.');
});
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
   const relevant=data.filter(x=>used.has(x.asset.split('/').pop().split('.')[0]) || (used.has('stream') && x.asset==='assets/stream-soft.mp3'));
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
const previous=loadStorage();
applySnapshot(previous||fromPreset(presets[0]),false);
if(previous)message('Your last mix is ready. Tap Start audio.');
else if(!storageUsable)message('Local presets are unavailable in this browser.');
