import * as THREE from '../vendor/three.module.js?v=portfolio-20261130';

// Original procedural scene. No third-party scene models or imagery.
const holder = document.querySelector('#world');
const loading = document.querySelector('#loading');
const motionButton = document.querySelector('#motion');
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
let evening = false, lang = 'en';
const translations = () => {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.body.classList.toggle('zh', lang === 'zh');
  document.querySelectorAll('[data-en]').forEach(el => el.textContent = el.dataset[lang].replaceAll('\\n','\n'));
  document.querySelector('#language').textContent = lang === 'en' ? '中文' : 'EN';
  document.querySelector('#language').setAttribute('aria-label',lang === 'en' ? 'Switch to Chinese' : '切换为英文');
  document.querySelector('#light-label').textContent = evening ? (lang === 'en' ? 'Evening' : '傍晚') : (lang === 'en' ? 'Morning' : '清晨');
  document.querySelector('#scene-state').textContent = paused ? (lang === 'en' ? 'STILL SCENE' : '静止场景') : (lang === 'en' ? 'LIVE SCENE' : '实时场景');
  motionButton.textContent = paused ? '▷' : 'Ⅱ';
  motionButton.setAttribute('aria-label',paused ? 'Play animation' : 'Pause animation');
  motionButton.setAttribute('aria-pressed',String(paused));
};
document.querySelector('#language').addEventListener('click',()=>{lang=lang==='en'?'zh':'en';translations();});
motionButton.addEventListener('click',()=>{paused=!paused;translations();});
translations();

let renderer;
try {
  renderer = new THREE.WebGLRenderer({antialias: true, alpha: false, powerPreference:'high-performance'});
} catch {
  loading.textContent = 'A quiet place. Your browser is showing the still version.';
  document.querySelector('.scene-controls').hidden=true;
}
if (renderer) init();

function init(){
  let seed=1826;
  const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  const range=(a,b)=>a+(b-a)*random();
  const scene=new THREE.Scene();
  scene.background=new THREE.Color('#a6bca5');
  scene.fog=new THREE.FogExp2('#a6bca5',.024);
  const camera=new THREE.PerspectiveCamera(45,1,.1,180);
  const baseCamera=new THREE.Vector3(7,5.2,15);
  camera.position.copy(baseCamera);
  camera.lookAt(0,.25,-8);
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.22;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  holder.appendChild(renderer.domElement);
  const hemi=new THREE.HemisphereLight('#e4eed5','#354c30',2.6);scene.add(hemi);
  const sun=new THREE.DirectionalLight('#fff0be',4.2);sun.position.set(-12,24,-6);sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-24;sun.shadow.camera.right=24;sun.shadow.camera.top=30;sun.shadow.camera.bottom=-24;sun.shadow.normalBias=.035;sun.shadow.bias=-.0002;scene.add(sun);sun.target.position.set(0,0,-9);scene.add(sun.target);
  const center=z=>Math.sin(z*.115)*1.65+Math.sin(z*.043)*1.1;
  const width=z=>3.2+Math.sin(z*.17)*.4;
  const terrainY=(x,z)=>.35+Math.max(0,Math.abs(x-center(z))-width(z))*.15+Math.sin(x*.28+z*.16)*.18;
  const earthMat=new THREE.MeshStandardMaterial({color:'#627b40',roughness:1});
  // Separate river banks leave the water channel physically open.
  for(const side of [-1,1]){
    const positions=[],indices=[];const nx=32,nz=100;
    for(let j=0;j<=nz;j++){
      let z=22-j;
      for(let i=0;i<=nx;i++){
        const edge=width(z)+.13;
        const x=center(z)+side*(edge+i*.82);
        positions.push(x,terrainY(x,z)+(i>1?Math.sin(i*.8+j*.6)*.11:0),z);
      }
    }
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;
      if(side===1)indices.push(a,b,c,b,d,c);else indices.push(a,c,b,b,c,d);
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();
    const m=new THREE.Mesh(geo,earthMat);m.receiveShadow=true;scene.add(m);
  }
  const waterVertices=[],waterIndices=[];
  for(let j=0;j<=180;j++){
    const z=22-j*.55;
    for(let i=0;i<=40;i++){const q=i/40;waterVertices.push(center(z)+(q-.5)*(width(z)+.5)*2,0,z);}
  }
  for(let j=0;j<180;j++)for(let i=0;i<40;i++){const a=j*41+i,b=a+1,c=a+41;waterIndices.push(a,b,c,b,c+1,c);}
  const waterGeo=new THREE.BufferGeometry();waterGeo.setAttribute('position',new THREE.Float32BufferAttribute(waterVertices,3));waterGeo.setIndex(waterIndices);waterGeo.computeVertexNormals();
  const waterUniforms={time:{value:0},warmth:{value:0},eye:{value:camera.position.clone()}};
  const waterMat=new THREE.ShaderMaterial({uniforms:waterUniforms,side:THREE.DoubleSide,
    vertexShader:`uniform float time; varying vec3 vWorld; void main(){vec3 p=position; p.y+=sin(p.z*2.4+time*1.7+p.x*2.5)*.032+sin(p.x*4.2-p.z*1.4+time)*.018; vWorld=(modelMatrix*vec4(p,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`,
    fragmentShader:`precision highp float; uniform float time;uniform float warmth;uniform vec3 eye;varying vec3 vWorld;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
      float waves(vec2 p){float a=sin(p.x*3.7+p.y*2.2+sin(p.y*1.6+time*.55)*1.2+time*.8);float b=sin(p.x*2.3-p.y*3.8+sin(p.x*2.+time*.3)+time*1.2);return a*b;}
      void main(){vec2 p=vWorld.xz;vec2 flow=p+vec2(0.,-time*.75);float n=noise(flow*.7);float w=waves(flow);float c=sin(p.y*.115)*1.65+sin(p.y*.043)*1.1;float edge=abs(p.x-c)/(3.2+sin(p.y*.17)*.4);vec3 deep=vec3(.09,.32,.29);vec3 shallow=vec3(.35,.52,.35);vec3 col=mix(deep,shallow,smoothstep(.25,1.,edge));col+=n*.075;float lines=pow(max(0.,1.-abs(w)),25.);float lines2=pow(max(0.,1.-abs(waves(flow*1.55+2.))),32.);col+=vec3(.25,.34,.20)*(lines*.4+lines2*.2);vec2 d=vec2(.04,0.);vec3 norm=normalize(vec3((waves(flow+d)-w)*.22,1.,(waves(flow+d.yx)-w)*.22));vec3 view=normalize(eye-vWorld);vec3 halfv=normalize(view+normalize(vec3(-.5,1.,-.1)));float spec=pow(max(dot(norm,halfv),0.),110.);col+=vec3(.93,.96,.7)*spec*.75;float ribbon=pow(max(0.,sin(flow.y*9.+sin(flow.x*11.)*.35+noise(flow*1.8)*2.)),28.);col+=ribbon*vec3(.22,.28,.19)*.22;col=mix(col,col*vec3(1.05,.77,.66),warmth*.5);float fog=1.-exp(-length(eye-vWorld)*.018);col=mix(col,vec3(.52,.66,.53),fog*.6);gl_FragColor=vec4(col,1.);}`});
  scene.add(new THREE.Mesh(waterGeo,waterMat));
  // Sand and pebbles visible around the shallow edges.
  const stoneGeo=new THREE.IcosahedronGeometry(1,2);
  const stonePositions=stoneGeo.attributes.position;
  for(let i=0;i<stonePositions.count;i++){const f=.89+random()*.18;stonePositions.setXYZ(i,stonePositions.getX(i)*f,stonePositions.getY(i)*f,stonePositions.getZ(i)*f);}stoneGeo.computeVertexNormals();
  const stoneMat=new THREE.MeshStandardMaterial({color:'#b1b6a0',roughness:.85});
  const stones=new THREE.InstancedMesh(stoneGeo,stoneMat,240);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  for(let i=0;i<240;i++){
    const z=range(-65,22),side=random()<.5?-1:1;
    const x=center(z)+side*(width(z)+range(-.8,2.1));const s=range(.16,.9);
    dummy.position.set(x,terrainY(x,z)*.45+range(-.12,.04),z);dummy.scale.set(s*range(1,1.9),s*range(.55,.9),s*range(.8,1.6));dummy.rotation.set(range(-.3,.3),range(0,6.28),range(-.15,.15));dummy.updateMatrix();stones.setMatrixAt(i,dummy.matrix);stones.setColorAt(i,color.setHSL(range(.12,.18),range(.05,.16),range(.43,.68)));
  }
  stones.castShadow=true;stones.receiveShadow=true;scene.add(stones);
  // Fern-like grass blades, grouped naturally along both banks.
  const bladeGeo=new THREE.BufferGeometry();bladeGeo.setAttribute('position',new THREE.Float32BufferAttribute([-.045,0,0,.045,0,0,.03,.5,.04,.03,.5,.04,.045,0,0,.1,.8,.12],3));bladeGeo.computeVertexNormals();
  const grassMat=new THREE.MeshStandardMaterial({color:'#9ab85b',side:THREE.DoubleSide,roughness:1});
  const grass=new THREE.InstancedMesh(bladeGeo,grassMat,6500);
  for(let i=0;i<6500;i++){
    const z=range(-70,23),side=random()<.5?-1:1;const x=center(z)+side*(width(z)+range(.1,12));
    dummy.position.set(x,terrainY(x,z)-.02,z);const s=range(.35,1.4);dummy.scale.set(s,s,s);dummy.rotation.set(range(-.15,.15),range(0,6.28),range(-.2,.2));dummy.updateMatrix();grass.setMatrixAt(i,dummy.matrix);grass.setColorAt(i,color.setHSL(range(.18,.28),range(.3,.55),range(.25,.5)));
  }
  grass.receiveShadow=true;scene.add(grass);
  const barkMat=new THREE.MeshStandardMaterial({color:'#70694a',roughness:1});
  const trunkGeo=new THREE.CylinderGeometry(.12,.24,1,7);
  const canopyGeo=new THREE.IcosahedronGeometry(1,1);
  const canopyMat=new THREE.MeshStandardMaterial({color:'#779556',roughness:1,flatShading:true});
  const canopies=new THREE.InstancedMesh(canopyGeo,canopyMat,430);
  let ci=0;
  for(let i=0;i<70;i++){
    const z=range(-85,13),side=i%2===0?-1:1;const x=center(z)+side*range(7,24);const h=range(7,15);
    const trunk=new THREE.Mesh(trunkGeo,barkMat);trunk.position.set(x,terrainY(x,z)+h*.5,z);trunk.scale.set(range(.8,1.6),h,1);trunk.rotation.z=range(-.05,.05);trunk.castShadow=true;scene.add(trunk);
    for(let j=0;j<6;j++){
      dummy.position.set(x+range(-2.2,2.2),h+range(-1.6,2.5),z+range(-2,2));dummy.scale.set(range(1.7,3.3),range(1.3,2.5),range(1.8,3.1));dummy.rotation.set(random(),random()*6,random());dummy.updateMatrix();canopies.setMatrixAt(ci,dummy.matrix);canopies.setColorAt(ci,color.setHSL(range(.18,.28),range(.18,.4),range(.25,.45)));ci++;
    }
  }
  canopies.count=ci;canopies.castShadow=true;canopies.receiveShadow=true;scene.add(canopies);
  // Fallen branch across one bank, with mossy stones in the foreground.
  const log=new THREE.Mesh(new THREE.CylinderGeometry(.22,.3,7,10),barkMat);log.position.set(7.3,.85,-9);log.rotation.set(.12,0,1.35);log.castShadow=true;scene.add(log);
  const motesGeo=new THREE.BufferGeometry(),motesPos=[];
  for(let i=0;i<80;i++)motesPos.push(range(-14,14),range(1,9),range(-30,12));
  motesGeo.setAttribute('position',new THREE.Float32BufferAttribute(motesPos,3));
  const motes=new THREE.Points(motesGeo,new THREE.PointsMaterial({color:'#e8e5b1',size:.035,transparent:true,opacity:.65}));scene.add(motes);
  const pointer={x:0,y:0};
  holder.parentElement.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;pointer.x=(e.clientX/innerWidth-.5)*2;pointer.y=(e.clientY/holder.clientHeight-.5)*2;});
  holder.parentElement.addEventListener('pointerleave',()=>{pointer.x=pointer.y=0;});
  const resize=()=>{const w=holder.clientWidth,h=holder.clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.fov=w<600?53:45;camera.updateProjectionMatrix();};
  new ResizeObserver(resize).observe(holder);resize();
  let onscreen=true;new IntersectionObserver(e=>onscreen=e[0].isIntersecting,{threshold:0}).observe(holder);
  document.querySelector('#lighting').addEventListener('click',()=>{
    evening=!evening;scene.background.set(evening?'#a49e7b':'#a6bca5');scene.fog.color.copy(scene.background);sun.color.set(evening?'#ffbd70':'#fff0be');sun.intensity=evening?3:4.2;hemi.intensity=evening?1.8:2.6;waterUniforms.warmth.value=evening?1:0;renderer.toneMappingExposure=evening?1.08:1.22;document.querySelector('#lighting').setAttribute('aria-label',evening?'Switch to morning lighting':'Switch to evening lighting');translations();
  });
  let last=performance.now(),elapsed=0;
  function render(now){
    requestAnimationFrame(render);const dt=Math.min((now-last)/1000,.05);last=now;
    if(!onscreen||document.hidden)return;
    if(!paused){elapsed+=dt;waterUniforms.time.value=elapsed;motes.rotation.y=Math.sin(elapsed*.08)*.03;camera.position.x+=(baseCamera.x+pointer.x*.65-camera.position.x)*.025;camera.position.y+=(baseCamera.y-pointer.y*.35-camera.position.y)*.025;camera.lookAt(0,.25,-8);}
    waterUniforms.eye.value.copy(camera.position);renderer.render(scene,camera);
  }
  renderer.render(scene,camera);loading.hidden=true;requestAnimationFrame(render);
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();loading.hidden=false;loading.textContent='Scene paused. Refresh to return to the creek.';loading.style.opacity=1;});
}
