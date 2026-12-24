import { T, park, shenWorld, garage, createTourCar } from './park.mjs';
import { SkylineDrive } from './physics.mjs';
import { createSkylineRoad } from './road.mjs?woods=2';
import { createForest } from './forest.mjs';
import { createFloor } from './floor.mjs';
import { createVerge } from './verge.mjs';
import { createOutcrops } from './outcrops.mjs';
import { createAtmosphere, createShade } from './atmosphere.mjs?woods=2';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const original = params.get('original') === '1';
const touch = navigator.maxTouchPoints > 0 || params.get('touch') === '1';
const mobile = touch || innerWidth < 700;
const chinese = navigator.language.startsWith('zh');
const word = (en,zh) => chinese ? zh : en;
const clamp = T.MathUtils.clamp;
const weatherList = {
  rain: [word('Rain','雨天'), 'M6 14a4 4 0 1 1 .4-8A6 6 0 0 1 18 8a3 3 0 0 1 0 6H6M8 17l-1 3m6-3-1 3m6-3-1 3'],
  day: [word('Clear','晴天'), 'M12 7a5 5 0 1 0 .01 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1'],
  dusk: [word('Sunset','日落'), 'M2 17h20M5 20h14M6 14a6 6 0 0 1 12 0M12 3v2M3 7l2 2M21 7l-2 2'],
  dawn: [word('Dawn','黎明'), 'M2 17h20M6 14a6 6 0 0 1 12 0M12 2v4m-3-1 3-3 3 3M5 20h14']
};
let weather = Object.hasOwn(weatherList,params.get('weather')) ? params.get('weather') : 'rain';
let vehicle = Object.hasOwn(garage,params.get('car')) ? params.get('car') : 'quattro';
const canvas = $('view');
document.body.classList.toggle('touch',touch);
const renderer = new T.WebGLRenderer({ canvas,antialias:original,powerPreference:'high-performance' });
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(48,1,.12,1800);
const region = shenWorld(T,scene,park), line = region.tracks.car;
const car = new SkylineDrive(region.terrain);
const shade = createShade(T,scene);
const atmosphere = original ? null : createAtmosphere(T,scene,renderer,{compact:mobile,light:region.lighting,weather});
const enhanced=!original&&params.get('forest')!=='0';
const canopy=enhanced?createForest(T,scene,mobile).catch(e=>{console.warn('Forest fallback',e);return null}):null;
const verge=enhanced?createVerge(T,scene,region,mobile):null;
const rock=enhanced?createOutcrops(T,scene,region,mobile):null;
const floor=enhanced?createFloor(T,scene,region,mobile):null;
async function startForest(){
  // The optional atlas should never hold the driving controls indefinitely.
  let timer;
  const stop=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),4500)});
  const live=await Promise.race([canopy,stop]);
  clearTimeout(timer);
  if(!live)canopy?.then(late=>late?.dispose());
  return live;
}
const forest=await startForest();
const road = original ? null : createSkylineRoad(T,{scene,renderer,tracks:region.tracks,mobile,forest});
const run = {time:0,route:{kind:'car',vehicle},airborne:false,altitude:0};
const asphalt = scene.getObjectByName('Skyline Drive');
const places = [[41391,word('North ridge','北段山脊')],[41929,word('Woodland climb','森林上坡')],[51685,word('Marys Rock Tunnel','玛丽岩隧道')],
  ...park.whole.places.map(p=>[Math.min(p.d,line.length-100),p.name[chinese?0:1]])].sort((a,b)=>a[0]-b[0]);
let station=clamp(Number(params.get('at'))||41929,5,line.length-4),start=station;
let frame=0,last=0,look=0,tilt=0,scale=1,turn=0,mode=0,actor,cut=true;
let followYaw=0,followPitch=0;
const target=new T.Vector3(),aim=new T.Vector3();
const keys=new Set(), fingers=new Map();
const held=(key,...codes)=>Number(fingers.has(key)||codes.some(k=>keys.has(k)));
const controls={};
const menu=$('menu'), main=document.querySelector('main');
const backdrop=()=>menu.open||document.hidden;
const devices=Object.keys(garage);
function select(id,label,options){
  const row=document.createElement('label'),s=document.createElement('select');
  s.id=id;
  for(const [k,v] of options)s.add(new Option(v,k));
  row.append(label,s);
  $('fields').append(row);
}
select('at',word('Section','路段'),places.map(([d,n])=>[d,n+' · '+(d/1000).toFixed(1)+' km']));
select('car',word('Body','车身'),devices.map(k=>[k,garage[k].name[chinese?0:1]]));
select('light',word('Weather','天气'),Object.entries(weatherList).map(([k,[n]])=>[k,n]));
select('cam',word('Camera','视角'),[word('Chase','跟车'),word('Wide','远景'),word('Bumper','车头')].map((s,i)=>[i,s]));
$('hint').textContent=word('All bodies use the same rally drivetrain. ','所有车身共用拉力车动力系统。')+
  (touch?word('Slide to steer. Hold the brake to reverse.','滑动转向，长按刹车倒车。'):word('WASD / arrows · Space handbrake · R reset · C view · T weather','WASD 或方向键驾驶，空格手刹，R 回正，C 视角，T 天气。'));
$('tip').textContent=word('↑  Accelerate    ·    ←  →  Steer    ·    ↓  Brake    ·    Esc  Options','↑ 加速　← → 转向　↓ 刹车　Esc 选项');
if(chinese){
  $('recover').textContent='回到公路'; $('resume').textContent='驾驶 →';
  $('compare').textContent='画面对比'; $('credits').textContent='来源';
  $('loading').textContent='正在准备仙纳度山路…';
}
function changeCar(key){
  if(actor){scene.remove(actor.root);actor.dispose()}
  run.route.vehicle=vehicle=key;
  actor=createTourCar(T,key);
  scene.add(actor.root);
  cut=true;
}
function lighting(next){
  weather=next;
  if(atmosphere)atmosphere.setWeather(next); else region.lighting.setLight(next);
  run.downpour=next==='rain';
  asphalt.userData.rain.value=Number(run.downpour);
  const [name,path]=weatherList[next];
  $('weather').innerHTML='<svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>'+name;
  cut=true;
}
function reset(d,velocity=0){
  station=clamp(+d,5,line.length-4);
  const p=line.pose(station,1.58);
  car.reset(p.x,-p.z,p.yaw,velocity);
  cut=true; look=tilt=0;
}
function release(){
  keys.clear();fingers.clear();turn=0;orbit=null;
  for(const b of document.querySelectorAll('.down'))b.classList.remove('down');
  $('steer').style.removeProperty('--slide');
}
function openMenu(focus){
  if(menu.open)return;
  release();
  const list=$('at');
  if(list.firstChild.value==='here')list.firstChild.remove();
  list.add(new Option(word('Here','当前位置')+' · '+(station/1000).toFixed(1)+' km','here'),0);
  list.value='here';$('car').value=vehicle;$('light').value=weather;$('cam').value=mode;
  menu.returnValue='';menu.showModal();
  if(focus)$(focus).focus();
}
menu.addEventListener('close',()=>{
  if(menu.returnValue==='recover')reset(station);
  if(menu.returnValue==='drive'){
    if(vehicle!==$('car').value)changeCar($('car').value);
    if(weather!==$('light').value)lighting($('light').value);
    if(mode!==+$('cam').value){mode=+$('cam').value;cut=true;look=tilt=0}
    if($('at').value!=='here')reset(start=+$('at').value);
  }
  last=0;
});
$('route').onclick=()=>openMenu('at');
$('pause').onclick=()=>openMenu();
$('weather').onclick=()=>{const w=Object.keys(weatherList);lighting(w[(w.indexOf(weather)+1)%w.length])};
$('camera').onclick=()=>{mode=(mode+1)%3;look=tilt=0;cut=true};
addEventListener('keydown',e=>{
  if(backdrop()||e.altKey||e.ctrlKey||e.metaKey)return;
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  keys.add(e.code);
  if(e.repeat)return;
  if(e.code==='KeyR')reset(station);
  if(e.code==='KeyC')$('camera').click();
  if(e.code==='KeyT')$('weather').click();
  if(e.code==='Escape'||e.code==='KeyP')openMenu();
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',release);
document.addEventListener('visibilitychange',()=>{release();last=0});
for(const id of ['steer','brake','hand','gas']){
  const b=$(id),slide=e=>{
    if(id!=='steer'||fingers.get(id)!==e.pointerId)return;
    const r=b.getBoundingClientRect(),half=(r.width-58)/2;
    turn=clamp((e.clientX-r.left-r.width/2)/half,-1,1);
    b.style.setProperty('--slide',turn*half+'px');
  };
  b.onpointerdown=e=>{
    e.preventDefault();b.setPointerCapture(e.pointerId);fingers.set(id,e.pointerId);
    if(id!=='steer')b.classList.add('down');
    slide(e);
  };
  b.onpointermove=slide;
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{
    if(fingers.get(id)!==e.pointerId)return;
    fingers.delete(id);b.classList.remove('down');
    if(id==='steer'){turn=0;b.style.removeProperty('--slide')}
  };
}
let orbit=null;
canvas.onpointerdown=e=>{
  if(mode===2||orbit)return;
  canvas.setPointerCapture(e.pointerId);
  orbit={id:e.pointerId,x:e.clientX,y:e.clientY,look,tilt};
};
canvas.onpointermove=e=>{
  if(orbit?.id!==e.pointerId)return;
  look=orbit.look-(e.clientX-orbit.x)*.009;
  tilt=clamp(orbit.tilt+(e.clientY-orbit.y)*.014,-1.2,5);
};
canvas.onlostpointercapture=()=>{orbit=null};
function resize(){
  const w=innerWidth,h=innerHeight;
  camera.aspect=w/h;
  const pixels=mobile?(Math.min(w,h)<600?770000:1120000):2260000;
  const ratio=Math.min(devicePixelRatio||1,1.8,Math.sqrt(pixels/(w*h)))*scale;
  renderer.setSize(Math.round(w*ratio),Math.round(h*ratio),false);
  camera.updateProjectionMatrix();
}
addEventListener('resize',resize);
function view(dt){
  const c=car, wide=mode===1,seat=mode===2;
  const speed=Math.min(c.speed/42,1);
  const far=(wide?11.5:7.9)+speed*.74+Math.max(0,1.45-camera.aspect)*2.4;
  if(!orbit&&c.speed>1.4){look*=Math.exp(-dt*3.5);tilt*=Math.exp(-dt*3.5)}
  const diff=c.heading-followYaw;
  followYaw=cut||seat?c.heading:followYaw+Math.atan2(Math.sin(diff),Math.cos(diff))*(1-Math.exp(-dt*9));
  followPitch=cut?c.pitch:followPitch+(c.pitch-followPitch)*(1-Math.exp(-dt*7));
  const bearing=followYaw+look;
  const dx=-Math.sin(bearing),dz=-Math.cos(bearing);
  const anchor=actor.root.position;
  target.copy(anchor);
  target.y+=.78;
  const roof=garage[vehicle].roof;
  const h=seat?1.15:(wide?4.4:2.72)+tilt+(roof-1.5)*.55;
  const distance=seat?-2.1:far;
  camera.position.set(c.x-dx*distance,c.y+h-followPitch*distance,-c.s-dz*distance);
  if(!seat)camera.position.y=Math.max(camera.position.y,region.terrain(camera.position.x,-camera.position.z).y+.56);
  const ahead=seat?17:5.3;
  aim.set(c.x+dx*ahead,c.y+(seat?.58:1.01)+ahead*followPitch,-c.s+dz*ahead);
  camera.lookAt(aim);
  camera.fov=(seat?65:wide?51:47)+speed*8+Math.max(0,1.08-camera.aspect)*12;
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  actor.root.visible=!seat;
}
function instruments(){
  $('speed').value=Math.round(car.speed*3.6);
  $('gear').textContent=car.gear<0?'R':car.gear||'N';
  $('rpm').style.setProperty('--rev',clamp(car.rpm/80,0,100)+'%');
  if(car.speed>1)$('tip').style.opacity=0;
  if(frame%5&&!cut)return;
  $('station').textContent=(station/1000).toFixed(1)+' km';
  $('height').textContent=Math.round(car.y)+' m';
  const s=Math.sin(car.heading),c=Math.cos(car.heading);
  let path='';
  for(let i=-40;i<=190;i+=5){
    const p=line.pose(clamp(station+i,0,line.length));
    const x=p.x-car.x,z=p.z+car.s;
    path+=(path?'L':'M')+(67+(x*c-z*s)*.48).toFixed(1)+' '+(92+(x*s+z*c)*.48).toFixed(1);
  }
  $('track').setAttribute('d',path);$('ahead').setAttribute('d',path);
}
function draw(dt){
  controls.throttle=held('gas','KeyW','ArrowUp');
  controls.brake=held('brake','KeyS','ArrowDown');
  controls.handbrake=held('hand','Space');
  controls.analog=fingers.has('steer');
  controls.steer=controls.analog?turn:held('right','KeyD','ArrowRight')-held('left','KeyA','ArrowLeft');
  const x=car.x,s=car.s,yaw=car.heading;
  car.update(dt,controls,Number(run.downpour));
  // Sweep the leading bumper against the existing Park obstacle index.
  // A stop leaves reverse available, even with the throttle still down.
  const length=Math.hypot(car.x-x,car.s-s);
  if(length>.0001){
    const lead=car.velocity<0?-garage[vehicle].tail:garage[vehicle].overhang;
    const dx=-Math.sin(yaw)*lead,ds=Math.cos(yaw)*lead;
    const steps=Math.ceil(length/.4);
    for(let k=1;k<=steps;k++){
      const u=k/steps;
      if(region.terrain.blockedAt(x+dx+(car.x-x)*u,s+ds+(car.s-s)*u)){
        car.reset(x,s,yaw);break;
      }
    }
  }
  const p=line.nearest(car.x,car.s);
  if(p)station=p.d;
  if(!p||Math.abs(p.offset)>22||!Number.isFinite(car.y)||p.d>=line.length-.5||p.d<.5)reset(station);
  const ground=region.terrain(car.x,car.s);
  Object.assign(run,{x:car.x,s:car.s,heading:car.heading,pitch:car.pitch,bank:car.roll,
    time:run.time+dt,velocity:car.velocity,speed:car.speed,steer:car.steer,ax:car.ax,ay:car.ay,
    surface:ground.surface,reverse:car.velocity<0,braking:!!controls.brake,dt,wet:run.downpour,light:weather,
    brake:!!controls.brake,power:controls.throttle});
  actor.root.position.set(car.x,car.y,-car.s);
  actor.root.rotation.set(car.pitch,car.heading,car.roll,'YXZ');
  actor.update({...run,speed:car.velocity,park,depth:0,tyres:car.tyres});
  car.applySuspension(actor);
  view(dt);
  region.stream(camera,target,false,run);
  region.lighting.update(camera,target,'chase',1,run.time,actor.root.position);
  shade(actor.root,region.terrain,garage[vehicle]);
  atmosphere?.update(camera,actor.root,car.velocity,dt);
  forest?.update(run,camera);
  verge?.update(run,camera);
  rock?.update(run,camera);
  road?.update(camera,run);
  floor?.update(run,camera);
  if(atmosphere)atmosphere.render(camera);else renderer.render(scene,camera);
  instruments();cut=false;frame++;
}
let intervals=0,total=0;
function tick(now){
  if(!backdrop()){
    const elapsed=last?now-last:16.67;
    last=now;
    draw(Math.min(.08,elapsed/1000));
    if(frame>30&&elapsed<160&&params.get('hud')!=='0'){
      total+=elapsed;
      if(++intervals>=90){
        const mean=total/intervals;
        const value=clamp(scale+(mean>25?-.10:mean<18?.04:0),.68,1);
        if(Math.abs(scale-value)>.005){scale=value;resize()}
        total=intervals=0;
      }
    }
  }
  requestAnimationFrame(tick);
}
resize();changeCar(vehicle);lighting(weather);reset(start);
look=clamp(Number(params.get('orbit'))||0,-3.14,3.14);
draw(0);
$('boot').hidden=true;
main.hidden=params.get('hud')==='0';
window.__skyline={car,renderer,scene,region,get frame(){return frame},get station(){return station},
  get scale(){return scale},get weather(){return weather},get vehicle(){return vehicle},reset,lighting};
requestAnimationFrame(tick);
