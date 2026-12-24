// WebGL version of Trollvei 84's air rain and outside film look.
// Adapted from src/fx/rain.wgsl, src/render/post/{picture,common}.wgsl
// and looks.ts by @matthewabides (2026, MIT, see repository LICENSE).
// World units are metres, +Y up. All lighting before the print is linear.
import { filmTable } from './sky-grade.mjs';

// The contact projection and tyre spray use the same axle dimensions.
const chassis = new WeakMap();

function weatherParticles(T, scene, compact) {
  // The drops stay fixed to the world as the camera moves. Two nested
  // volumes give a few near, wide streaks and a fine curtain farther away.
  // Carry out the long-distance wrapping in double precision on the CPU.
  const count = compact ? 1540 : 2520;
  const seeds = new Float32Array(count * 4);
  let state = 8521;
  const random = () => ((state = Math.imul(1664525, state) + 1013904223 >>> 0) / 4294967296);
  for (let i = 0; i < count; i++) {
    const normal = Math.sqrt(-2 * Math.log(Math.max(.001, random()))) * Math.cos(6.283 * random());
    seeds.set([random(), random(), random(), .00058 * Math.exp(.38 * normal)], i * 4);
  }
  const quad = new T.PlaneGeometry(2, 2);
  const geom = new T.InstancedBufferGeometry();
  geom.index = quad.index;
  geom.setAttribute('position', quad.attributes.position);
  geom.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
  geom.instanceCount = count;
  const u = {
    wideOffset: { value: new T.Vector3() }, nearOffset: { value: new T.Vector3() },
    velocity: { value: new T.Vector3() }, ahead: { value: new T.Vector3() },
    vehicle: { value: new T.Vector3() }, inverseCar: { value: new T.Matrix3() },
    halfView: { value: new T.Vector2() }, strength: { value: 1 }, clock: { value: 0 }
  };
  const glass = { depthWrite: false, transparent: true, toneMapped: false, fog: false };
  const dropMaterial = new T.ShaderMaterial({
    ...glass, uniforms: u,
    vertexShader: `
      attribute vec4 seed;
      uniform float clock, strength;
      uniform vec2 halfView;
      uniform vec3 wideOffset, nearOffset, velocity, ahead, vehicle;
      uniform mat3 inverseCar;
      varying vec2 local;
      varying float opacity;
      void main() {
        bool closeUp = (gl_InstanceID & 3) != 0;
        vec3 box = vec3(17., 9., 17.) * (closeUp ? .42 : 1.);
        vec3 offset = closeUp ? nearOffset : wideOffset;
        vec3 wind = vec3(.65 + seed.y * .44, 10.3 * exp(-1200. * seed.w) - 9.65, seed.x * .35);
        vec3 centre = ahead * box.x * .32;
        vec3 wrap = fract(seed.xyz + (wind * clock - centre) / box - offset) - .5;
        vec3 rel = wrap * box + centre;
        vec3 p = mat3(viewMatrix) * rel;
        vec3 car = inverseCar * (rel - vehicle);
        local = position.xy;
        opacity = 0.;
        gl_Position = vec4(0., 0., 2., 1.);
        if (p.z > -.36 || (abs(car.x) < .95 && abs(car.z) < 2.15 && car.y < 1.5)) return;

        // Project both ends of a short exposure. The streak leans into
        // the turn and fans out in proportion to actual camera speed.
        vec3 dv = mat3(viewMatrix) * (wind - velocity) * .0049;
        vec4 a = projectionMatrix * vec4(p, 1.);
        vec4 b = projectionMatrix * vec4(p - dv, 1.);
        vec2 delta = (a.xy / a.w - b.xy / max(.18,b.w)) * halfView;
        float len = length(delta);
        vec2 axis = len > .001 ? delta / len : vec2(0., 1.);
        float size = seed.w * halfView.y * projectionMatrix[1][1] / a.w;
        float width = max(size, .46) + .37;
        vec2 shift = axis * (.5 * len * (local.y - 1.) + width * local.y)
                   + vec2(axis.y,-axis.x) * local.x * width;
        a.xy += shift * (a.w / halfView);
        gl_Position = a;
        float cover = 2. * size * (2. * size + 1.) / ((len + 2.*width) * 2.*width);
        float fade = (1. - smoothstep(.37,.5,max(abs(wrap.x),abs(wrap.z)))) * smoothstep(.36,1.,-p.z);
        opacity = strength * fade * min(.28, .037 + 5.6 * cover);
      }`,
    fragmentShader: `
      varying vec2 local;
      varying float opacity;
      void main() {
        float a = opacity * (1. - abs(local.x)) * (1. - smoothstep(.57,1.,abs(local.y)));
        gl_FragColor = vec4(.57,.67,.76,a);
      }`
  });
  const drops = new T.Mesh(geom, dropMaterial);
  drops.renderOrder = 22;
  drops.name = 'Skyline · rain';
  drops.frustumCulled = false;

  // Emit from the rear contact patches, retaining a short history so the
  // wake stays on the bend instead of pivoting with the car. Only new
  // particles upload a new birth position, expansion and falling happen
  // in the vertex shader. One draw combines mist and the larger droplets.
  const pairs = compact ? 28 : 52;
  const origins = new Float32Array(pairs * 8);
  const birth = new T.InstancedBufferAttribute(origins, 4).setUsage(T.DynamicDrawUsage);
  const spray = new T.InstancedBufferGeometry();
  // One soft mass with small, bright droplets rising above it.
  const sprayAtlas = [], sprayNoise = [], indices = [];
  for (let i=0; i <= (compact ? 14 : 22); i++) {
    const x = random()-.5, z = random()-.5, y = random();
    for (let j=0; j<4; j++) {
      sprayAtlas.push(quad.attributes.position.getX(j),quad.attributes.position.getY(j),i);
      sprayNoise.push(x,y,z);
    }
    for (const id of quad.index.array) indices.push(i*4+id);
  }
  spray.setIndex(indices);
  spray.setAttribute('position', new T.Float32BufferAttribute(sprayAtlas,3));
  spray.setAttribute('kick', new T.Float32BufferAttribute(sprayNoise,3));
  spray.setAttribute('origin', birth);
  spray.setAttribute('noise', new T.InstancedBufferAttribute(seeds.slice(0, pairs * 8), 4));
  spray.instanceCount = pairs * 2;
  const sprayMaterial = new T.ShaderMaterial({
    ...glass, uniforms: u,
    vertexShader: `
      attribute vec4 origin, noise;
      attribute vec3 kick;
      uniform float clock, strength;
      varying vec2 local;
      varying float density;
      void main() {
        local = position.xy;
        gl_Position = vec4(0.,0.,2.,1.);
        density = 0.;
        float time = clock - origin.w;
        float age = time / (.23 + .21 * noise.y);
        if (age < 0. || age >= 1.) return;
        float spread = .24 + age * (.53 + noise.x * .49);
        vec3 puff = origin.xyz - cameraPosition;
        puff.xz += (noise.xz - .5) * age * 1.74;
        puff.y += age * (.57 + .76 * noise.z - .19 * age);
        vec3 eye = mat3(viewMatrix) * puff;
        if(position.z < .5) {
          eye.xy += local * spread * vec2(1.,.87);
          density = (.052 + .072 * noise.y);
        } else {
          vec3 scatter = vec3(kick.x,kick.y-.45,kick.z);
          scatter.xz *= vec2(1. - 2. * step(.5,noise.z), 1. - 2. * step(.5,noise.x));
          eye += mat3(viewMatrix) * scatter * (.24 + 2.8 * age);
          vec2 screenDir = eye.xy + vec2(.01,.01);
          vec2 dir = screenDir / max(.01,length(screenDir));
          float width = max(.007,.0015 * abs(eye.z));
          eye.xy += width * (dir * local.y * (1.4 + .85*age) + vec2(dir.y,-dir.x)*local.x);
          density = .69;
        }
        density *= strength * (1. - age) * smoothstep(.48,1.7,-eye.z);
        gl_Position = projectionMatrix * vec4(eye,1.);
      }`,
    fragmentShader: `
      varying vec2 local;
      varying float density;
      void main() {
        float a = max(0., 1. - dot(local,local));
        gl_FragColor = vec4(.55,.61,.64, density * a * a);
      }`
  });
  const wake = new T.Mesh(spray, sprayMaterial);
  wake.renderOrder = 21;
  wake.name = 'Skyline · tyre mist';
  wake.frustumCulled = false;
  scene.add(wake, drops);
  const oldEye = new T.Vector3(), prev = new T.Vector3(), at = new T.Vector3();
  const vel = new T.Vector3(), axle = new T.Vector3(), back = new T.Vector3();
  const inverse = new T.Matrix4(), quat = new T.Quaternion();
  let rainActive = false, pair = 0, residue = 0, last = -1;
  const wrapped = (v, f) => v.set(oldEye.x / (17*f) % 1, oldEye.y / (9*f) % 1, oldEye.z / (17*f) % 1);
  function update(camera, car, speed, dt, intensity, size) {
    const active = intensity > .01;
    drops.visible = active;
    wake.visible = false;
    if (!active) { rainActive = false; return; }
    car.getWorldPosition(at);
    car.getWorldQuaternion(quat);
    const traveled = prev.distanceTo(at);
    const cut = !rainActive || traveled > Math.max(6,dt * 85) || dt > .18;
    rainActive = true;
    if (cut) {
      prev.copy(at);
      residue = 0;
      u.velocity.value.set(0,0,0);
      last = -1;
      origins.fill(-1);
    } else if (dt > .00001) {
      vel.subVectors(camera.position,oldEye).multiplyScalar(1/dt);
      if (vel.lengthSq() > 10000) vel.set(0,0,0);
      u.velocity.value.lerp(vel,1-Math.exp(-19*dt));
    }
    oldEye.copy(camera.position);
    wrapped(u.wideOffset.value,1);
    wrapped(u.nearOffset.value,.42);
    u.inverseCar.value.setFromMatrix4(inverse.makeRotationFromQuaternion(quat)).transpose();
    u.vehicle.value.subVectors(at,camera.position);
    u.halfView.value.copy(size).multiplyScalar(.5);
    camera.getWorldDirection(u.ahead.value);
    u.strength.value = intensity;
    u.clock.value += dt;

    if (dt > 0 && !cut && Math.abs(speed) > 2 && traveled > .001) {
      const rate = Math.min(pairs / .44, (Math.abs(speed) - 2) * 2.9);
      const life = dt * rate + residue, n = Math.floor(life);
      const profile = chassis.get(car);
      const track = (speed > 0 ? profile?.rearHalfTrack : null) ?? profile?.halfTrack ?? .73;
      const wheel = Math.sign(speed) * (.5 * (profile?.wheelbase ?? 2.52) + .19);
      back.set(0,.078,wheel).applyQuaternion(quat);
      axle.set(track,0,0).applyQuaternion(quat);
      for (let j = 0; j < n; j++) {
        const f = Math.min(1, (1 - residue + j) / (dt * rate));
        const time = u.clock.value - dt * (1 - f);
        for (let side = 0; side < 2; side++) {
          const sign = side ? 1 : -1;
          birth.setXYZW(pair * 2 + side,
            prev.x+(at.x-prev.x)*f + back.x+sign*axle.x,
            prev.y+(at.y-prev.y)*f + back.y+sign*axle.y,
            prev.z+(at.z-prev.z)*f + back.z+sign*axle.z, time);
        }
        pair = (pair + 1) % pairs;
        last = time;
      }
      if (n) birth.needsUpdate = true;
      residue = life - n;
    }
    prev.copy(at);
    wake.visible = u.clock.value - last < .44;
  }
  return {
    update,
    dispose() {
      scene.remove(drops,wake);
      geom.dispose(); spray.dispose();
      dropMaterial.dispose(); sprayMaterial.dispose();
    }
  };
}

const screenVertex = `
  varying vec2 st;
  varying vec3 ray;
  uniform mat4 inverseLens;
  void main() {
    st = position.xy * .5 + .5;
    vec3 v = (inverseLens * vec4(position.xy, 0., 1.)).xyz;
    ray = v / -v.z;
    gl_Position = vec4(position.xy,0.,1.);
  }`;
const sceneInput = `
  varying vec2 st;
  varying vec3 ray;
  uniform vec2 pixel, planes;
  uniform sampler2D frame, zBuffer;
  float metres(vec2 uv) {
    float d = texture2D(zBuffer,uv).r;
    return planes.x * planes.y / (planes.y - (planes.y - planes.x) * d);
  }
  float grain(vec2 p) {
    return fract(52.982 * fract(dot(p,vec2(.06711056,.00583715))));
  }`;

// One very small buffer stores both the light leaking into adjacent
// pixels and sun visibility in a column of mist. Sample the live shadow
// map rather than rendering a second set of trees for the shafts.
const scatter = sceneInput + `
  #include <packing>
  uniform mat4 eyeToLight;
  uniform sampler2D canopy;
  uniform float shadows;
  void main() {
    float distance = min(32.,metres(st));
    float amount = 0.;
    if (shadows > .5) {
      vec3 stepS = mat3(eyeToLight) * ray * (distance / float(STEPS));
      vec3 sampleAt = eyeToLight[3].xyz + stepS * grain(gl_FragCoord.xy);
      for (int i=0; i<STEPS; i++) {
        float sun = step(sampleAt.z, unpackRGBAToDepth(texture2D(canopy,sampleAt.xy)));
        float edge = max(abs(sampleAt.x-.5), abs(sampleAt.y-.5));
        amount += mix(sun,.45,smoothstep(.41,.5,edge));
        sampleAt += stepS;
      }
      amount /= float(STEPS);
    } else amount = .45;
    vec2 dx = pixel * vec2(1.75, .85), dy = pixel * vec2(-.85, 1.75);
    vec3 light = .25 * (texture2D(frame,st+dx).rgb + texture2D(frame,st-dx).rgb
                      + texture2D(frame,st+dy).rgb + texture2D(frame,st-dy).rgb);
    // Gamma compression leaves room for speculars and retains shadow tones.
    gl_FragColor = vec4(sqrt(max(light,vec3(0.))) * .5, amount);
  }`;

const print = sceneInput + `
  uniform sampler2D scattering;
  uniform highp sampler3D density;
  uniform vec3 sunAxis, lightColour;
  uniform float gain, rain, shelter, shutter, phase;
  uniform vec2 frameShape;
  const vec3 LUMA = vec3(.2126,.7152,.0722);
  vec3 develop(vec3 incident, float stops) {
    // Trollvei 84 OUTSIDE white balance (+.06), film sensitivities,
    // contrast 1.60, saturation 1.12, with its log-domain colour table.
    vec3 balanced = mat3(1.00363,-.00092,-.00018,
                         .00925,.99727,-.00125,
                         -.00082,.00135,.98868) * incident;
    vec3 layers = mat3(.88,.036,.034,.085,.905,.076,.035,.059,.89) * balanced;
    vec3 e = log2(max(vec3(1.e-6),layers)) + 2.473931188 + stops;
    float mean = dot(e,vec3(.3,.52,.18));
    vec3 z = 1.21 * (e + .3062 * clamp((5. - mean)/3.5,0.,1.) * (e - mean));
    vec3 high = step(vec3(0.),z);
    vec3 bend = z * mix(vec3(.25),vec3(1./3.5),high);
    vec3 t = .53968254 + mix(vec3(.56127831),vec3(.49390038),high) * bend * inversesqrt(1. + bend * bend);
    return texture(density, (t*21. + .5)/22.).rgb;
  }
  void main() {
    vec3 paint = max(vec3(0.),texture2D(frame,st).rgb);
    vec4 air = texture2D(scattering,st);
    float depth = metres(st);
    vec2 radial = st * 2. - 1.;
    float r = dot(radial * radial,frameShape);
    // Keep the car and the next corner sharp. Near verges only have
    // enough shutter travel to warrant an extra pair of samples at speed.
    float blur = shutter * smoothstep(.23,.82,r) * (1. - smoothstep(18.,65.,depth));
    if (blur > .018) {
      vec2 travel = radial * (.008*blur);
      paint = .52*paint + .24*(texture2D(frame,st-travel).rgb + texture2D(frame,st+travel).rgb);
    }
    float cosine = max(0.,dot(normalize(ray),sunAxis));
    float halo = cosine*cosine;
    halo *= halo; halo *= halo;
    float forward = halo * halo * halo;
    float sun = air.a * air.a;
    float volume = smoothstep(6.,36.,depth) * (1.-shelter);
    float ground = 1.-smoothstep(155.,260.,depth);
    float distanceFog = volume * (.018 + .053*rain) * ground;
    vec3 haze = mix(vec3(.30,.41,.52),vec3(.32,.33,.35),rain);
    paint = mix(paint,haze,distanceFog * (.54 + sun));
    float shaft = (.022 + .064*halo + .28*forward) * (1.-.65*rain);
    paint += lightColour * volume * shaft * (sun+.13) * ground;

    // Scatter the brightest highlights, with a slightly warm return
    // from the emulsion. A little of the air buffer also softens aliasing.
    vec3 surround = air.rgb * air.rgb * 4.;
    float l = dot(paint,LUMA);
    vec3 glow = max(surround - .40,vec3(0.));
    // Reuse the scatter pass to soften the subpixel tree and grass edges.
    // Keep the instrument, body and foreground markings in focus.
    float slope = smoothstep(.08,.38,abs(radial.x)) * smoothstep(3.,14.,depth);
    float soft = .036 + .067*slope + .043*smoothstep(17.,46.,depth);
    paint = mix(paint,surround,soft) + vec3(.035,.023,.017) * glow;
    paint *= mix(vec3(.987,1.012,1.049),vec3(1.04,1.01,.951),smoothstep(.07,.58,l));
    paint = mix(vec3(dot(paint,LUMA)),paint,.86 - .085*rain);
    // Rain haze returns light between the car and the camera.
    float wash = rain * (1. - shelter) * smoothstep(1.,8.,depth) * (1.-smoothstep(15.,37.,depth));
    paint += vec3(.007,.007,.008) * wash;
    paint *= gain;

    // Film's quick shadow dodge, vignette in stops and grain at 30 Hz.
    float level = log2(max(1.e-6,dot(paint,LUMA))) + 2.473931188;
    float q = -1.8 - level;
    float open = .09 * (sqrt(q*q + 1.) + q);
    float stops = 2.34 * open / (open + 1.8) - .32 * r * (1.25 - .25*r);
    float noise = grain(gl_FragCoord.xy + phase * vec2(3.,5.)) - .5;
    vec3 rgb = develop(paint,stops + noise*.043);
    gl_FragColor = vec4(rgb + noise/255.,1.);
  }`;

// Balance the ridge planting in vertex colour. Let the maple reds roll
// towards copper and the grass towards straw in filtered light, without
// changing road markings, tail lights, or the paint of the car.
function autumnCanopy(scene) {
  const mat = scene.getObjectByName('Shenandoah · ridge woods')?.children[0]?.material;
  if (!mat || !mat.vertexColors || !mat.map) return;
  const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  const name = key.call(mat) + '-skyline-autumn';
  mat.customProgramCacheKey = () => name;
  mat.onBeforeCompile = function(shader,renderer) {
    compile.call(this,shader,renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', `
      #include <fog_vertex>
      if (uv.x >= .25 || uv.y >= .5) {
        float amber = max(0.,vColor.r-vColor.g);
        float grass = max(0.,vColor.g-vColor.r);
        vColor.rgb += vec3(.39*grass-.075*amber,.13*amber,.014*amber);
        vColor.rgb *= vec3(1.08,1.019,.974);
      }
    `);
  };
  mat.needsUpdate = true;
  return () => {
    mat.onBeforeCompile = compile;
    mat.customProgramCacheKey = key;
    mat.needsUpdate = true;
  };
}

// Every Park Explore car already has a five-patch contact mesh. At the
// default offset it is only 4 mm above the road skin; pitching, heave
// and changes of grade can bury it. Project the existing mesh back onto
// the road with five probes, retaining the actual wheel spacing, damage
// offsets and feathering. No new draw, texture or depth prepass.
export function createShade(T, scene) {
  const heights = new Float64Array(5);
  let last, contact;
  function updateShade(car, terrain, profile) {
    if (last !== car) {
      last = car;
      chassis.set(car,profile);
      contact = car.getObjectByName('contact');
      if (contact && !contact.geometry.userData.skylineContact) {
        // Slightly broader penumbra under the bumpers. Leave the other
        // four patches registered exactly to their individual tyres.
        const geometry = contact.geometry;
        const {position,color} = geometry.attributes;
        const patch = position.count / 5;
        for (let i=0; i<patch; i++) {
          position.setZ(i, position.getZ(i) * 1.135);
          color.setW(i, Math.min(1,color.getW(i) * 1.26));
        }
        position.setUsage(T.DynamicDrawUsage);
        color.needsUpdate = true;
        geometry.userData.skylineContact = true;
        geometry.computeBoundingSphere();
      }
    }
    if (!contact || !car.visible || !scene.visible) return;
    contact.updateWorldMatrix(true,false);
    const m = contact.matrixWorld.elements;
    if (m[5] < .4) { contact.visible = false; return; }
    const halfTrack = .5 * (profile.halfTrack + (profile.rearHalfTrack ?? profile.halfTrack));
    const axle = .5 * profile.wheelbase;
    for (let k=0; k<5; k++) {
      const x = k === 4 ? 0 : (k%2 ? halfTrack : -halfTrack);
      const z = k === 4 ? 0 : (k<2 ? -axle : axle);
      const ex = m[0]*x + m[8]*z + m[12], s = -m[2]*x - m[10]*z - m[14];
      const floor = terrain(ex,s);
      heights[k] = (floor.y + (floor.surface === 'road' ? .033 : .047) -
                    m[13] - m[1]*x - m[9]*z) / m[5];
    }
    const gap = Math.max(0,-heights[4]);
    contact.visible = gap < 1.7;
    if (!contact.visible) return;
    contact.material.opacity = .98 * Math.exp(-1.65*gap);
    const [a,b,c,d,centre] = heights;
    const v = contact.geometry.attributes.position;
    const cross = (b-a+d-c)*.25, grade = (c-a+d-b)*.25;
    const twist = (a-b-c+d)*.25, curve = .25*(a+b+c+d)-centre;
    for (let i=0; i<v.count; i++) {
      const u = v.getX(i)/halfTrack, w = v.getZ(i)/axle;
      const y = centre + u*cross + w*grade + u*w*twist + Math.min(2.7,w*w)*curve;
      v.setY(i,y);
    }
    v.needsUpdate = true;
  }
  return updateShade;
}

// shenWorld owns the measured sky, layered Blue Ridge skyline and shadow
// camera. Keep its sky direction, environment alignment and tunnel shade.
// Adjust the key/fill ratio so a wet autumn stand still has side lighting.
const looks = {
  rain:  { sun:0xffefd0, sky:0xdadff1, soil:0xae9875, key:1.20, fill:1.61, env:.56, gain:1.32, mist:0x959b9f },
  day:   { sun:0xffedca, sky:0xc6dffe, soil:0xa9957b, key:3.64, fill:1.35, env:.45, gain:1.03, mist:0x93a7be },
  dusk:  { sun:0xffb06e, sky:0xb9ceff, soil:0xb28573, key:3.90, fill:1.30, env:.44, gain:1.20, mist:0x947f88 },
  dawn:  { sun:0xffca8f, sky:0xc1d8ff, soil:0xb08a75, key:4.13, fill:1.39, env:.41, gain:1.17, mist:0xb3a49d },
  storm: { sun:0xffd59f, sky:0xbad5fa, soil:0x91725c, key:3.50, fill:1.28, env:.45, gain:1.20, mist:0xb19a80 }
};

export function createAtmosphere(T, scene, renderer, { compact = false, light, weather = 'rain' } = {}) {
  const particles = weatherParticles(T, scene, compact);
  const restoreCanopy = autumnCanopy(scene);
  const hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const target = new T.WebGLRenderTarget(1, 1, {
    type: hdr ? T.HalfFloatType : T.UnsignedByteType,
    colorSpace: hdr ? T.NoColorSpace : T.SRGBColorSpace,
    depthTexture: new T.DepthTexture(1,1,T.UnsignedIntType),
    samples: compact || !hdr ? 0 : Math.min(2,renderer.capabilities.maxSamples)
  });
  const air = new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const size = new T.Vector2(), axis = new T.Vector3();
  const u = {
    inverseLens: { value:new T.Matrix4() }, eyeToLight: { value:new T.Matrix4() },
    planes: { value:new T.Vector2() }, pixel: { value:new T.Vector2() },
    frameShape: { value:new T.Vector2() }, sunAxis: { value:new T.Vector3() },
    lightColour: { value:new T.Color() }, phase: { value:0 },
    gain: { value:1 }, rain: { value:0 }, shutter: { value:0 },
    shelter: { value:0 }, shadows: { value:0 }, canopy: { value:null },
    frame: { value:target.texture }, zBuffer: { value:target.depthTexture },
    scattering: { value:air.texture }, density: { value:filmTable(T) }
  };
  const shader = { vertexShader:screenVertex, uniforms:u, toneMapped:false, depthTest:false, depthWrite:false };
  const mist = new T.ShaderMaterial({...shader, fragmentShader:scatter, defines:{ STEPS:compact ? 5 : 10 }});
  const film = new T.ShaderMaterial({...shader, fragmentShader:print});
  const screen = new T.Mesh(new T.PlaneGeometry(2,2),film);
  screen.frustumCulled = false;
  const eye = new T.Camera();
  let sun, sky, look, mode, time = 0, gain = 1;

  function setWeather(preset) {
    const key = Object.hasOwn(looks,preset) ? preset : 'day';
    if (mode === key && (!light || light.preset === key)) return;
    light?.setLight(key);
    mode = key;
    look = looks[key];
    gain = look.gain;
    u.rain.value = Number(key === 'rain');
    sun = scene.children.find(o => o.isDirectionalLight && o.castShadow);
    sky = scene.children.find(o => o.isHemisphereLight);
    if (sun) sun.color.setHex(look.sun);
    if (sky) {
      sky.color.setHex(look.sky);
      sky.groundColor.setHex(look.soil);
    }
    if (scene.fog) scene.fog.color.setHex(look.mist);
    scene.environmentIntensity = look.env;
    u.lightColour.value.setHex(look.sun);
  }
  setWeather(weather);

  // Call after shenWorld lighting.update, before any reflection pass.
  // car is the vehicle's ground anchor (local -Z forward), speed in m/s.
  function update(camera, car, speed, dt) {
    dt = Math.max(0,Math.min(.25,dt));
    time += dt;
    const cover = light?.shelter ?? 0;
    if (sun) sun.intensity = look.key * (1 - .91 * cover);
    if (sky) sky.intensity = look.fill * (1 - .74 * cover);
    if (sun) axis.subVectors(sun.position,sun.target.position).normalize();
    else axis.set(.38,.46,.8).normalize();
    camera.updateMatrixWorld();
    u.sunAxis.value.copy(axis).transformDirection(camera.matrixWorldInverse);
    const againstSun = Math.max(0,-u.sunAxis.value.z);
    const targetGain = look.gain * (1 + .45*cover - .135 * againstSun**6 * (1-.60*u.rain.value));
    gain += (targetGain - gain) * (1 - Math.exp(-dt * (gain > targetGain ? 3.1 : 1.43)));
    u.gain.value = gain;
    u.phase.value = Math.floor(time*30) % 251;
    u.shutter.value = T.MathUtils.smoothstep(Math.abs(speed),12,45);
    u.shelter.value = cover;
    renderer.getDrawingBufferSize(size);
    particles.update(camera,car,speed,dt,u.rain.value * (1 - cover),size);
  }

  function render(camera) {
    renderer.getDrawingBufferSize(size);
    const width = size.x, height = size.y;
    if (!width || !height) return;
    const divisor = compact ? 6 : 4;
    target.setSize(width,height);
    air.setSize(Math.ceil(width/divisor),Math.ceil(height/divisor));
    u.inverseLens.value.copy(camera.projectionMatrixInverse);
    u.planes.value.set(camera.near,camera.far);
    u.pixel.value.set(1/width,1/height);
    u.frameShape.value.set(width*width,height*height).multiplyScalar(1/(width*width + height*height));
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      const shadow = renderer.shadowMap.enabled && sun?.shadow.map;
      u.shadows.value = Number(Boolean(shadow));
      u.canopy.value = shadow ? shadow.texture : null;
      if (shadow) u.eyeToLight.value.multiplyMatrices(sun.shadow.matrix,camera.matrixWorld);
      screen.material = mist;
      renderer.setRenderTarget(air);
      renderer.render(screen,eye);
    } finally {
      renderer.setRenderTarget(previous);
      screen.material = film;
    }
    renderer.render(screen,eye);
  }
  function dispose() {
    restoreCanopy?.();
    particles.dispose();
    mist.dispose(); film.dispose(); screen.geometry.dispose();
    air.dispose(); target.dispose(); u.density.value.dispose();
  }
  return { setWeather, update, render, dispose, target };
}
