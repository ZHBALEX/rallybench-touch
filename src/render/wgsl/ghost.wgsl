// The car of the best run: a car of cold, thin light that stands in the world. SHARED is put in front.
struct Ghost { car: mat4x4f, sd: vec2f, show: f32, tag: f32 }               // car: car space to world; sd: place on the stage, for the light; show: 0 .. 1; tag: alpha of the picture, tells the anti-aliasing what moves with the ghost (taa.wgsl)
struct Part { lo: vec4f, size: vec4f, m0: vec4f, m1: vec4f, m2: vec4f }     // box that the places of the vertices fill, rows of the matrix that turns the part in car space
@group(1) @binding(0) var<uniform> G: Ghost;
@group(1) @binding(1) var<storage, read> parts: array<Part>;
@group(2) @binding(0) var tBase: texture_2d<f32>;
@group(2) @binding(1) var tNrm: texture_2d<f32>;

const COLD = vec3f(.62, .84, 1.12);
struct GhostIn { @builtin(instance_index) id: u32, @location(0) pos: vec4f, @location(1) nrm: vec2f, @location(3) uv: vec2f }     // id: part, + 256 = pane
struct GhostOut { @builtin(position) @invariant pos: vec4f, @location(0) rel: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) light: vec3f, @location(4) @interpolate(flat) pane: f32 }

@vertex fn ghost_vertex(v: GhostIn) -> GhostOut {
  let N = parts[v.id & 255u]; let q = vec4f(N.lo.xyz + N.size.xyz * v.pos.xyz, 1); let p = vec3f(dot(N.m0, q), dot(N.m1, q), dot(N.m2, q)); let m = oct_decode(v.nrm); let R = mat3x3f(G.car[0].xyz, G.car[1].xyz, G.car[2].xyz);
  var o: GhostOut; o.rel = (G.car[3].xyz - V.cam) + R * p; o.pos = V.viewProj * vec4f(o.rel, 1); o.normal = R * vec3f(dot(N.m0.xyz, m), dot(N.m1.xyz, m), dot(N.m2.xyz, m)); o.uv = v.uv; let c = ambient_fetch(G.sd, max(p.z, 0)); o.light = mix(ambient_eval(c, normalize(o.normal)), ambient_eval(c, vec3f(0, 0, 1)), .5); o.pane = f32(v.id >> 8u); return o;
}
/** First only depth and tag, so that of all its surfaces the nearest one alone is seen: without that the far side and the wheels would shine through the doors. */
@fragment fn ghost_tag() -> @location(0) vec4f { return vec4f(0, 0, 0, G.tag); }
/** Lettering and stripes stay readable as grey, joints of the bodywork are darker, the edges shine. The root of the paint, because the tail is dark blue and is what one sees of it most of the time: without it the puddles behind
    would tear the outline apart. It is lit half by its place and half evenly, and never darker than three quarters of the air around it, so that it is a car of light against the low sun as well. It dissolves in front of the lens, so that nobody ever looks at it from inside. */
@fragment fn ghost_light(i: GhostOut) -> @location(0) vec4f {
  let edge = pow(1 - abs(dot(normalize(i.normal), normalize(i.rel))), 3.0); let paint = mix(sqrt(lum(textureSample(tBase, linearClamp, i.uv).rgb)), .1, i.pane);
  let air = fog_between(V.cam, V.cam + i.rel); let own = max(i.light, vec3f(lum(air.sky + air.sun * .4) * .75)); let gap = mix(mix(.45, 1.0, textureSample(tNrm, linearClamp, i.uv).b), 1.0, i.pane);
  return vec4f(own * COLD * ((.16 + .85 * paint) * gap + 1.5 * edge), G.show * smoothstep(1.5, 5.0, length(i.rel)) * mix(mix(.66, .32, i.pane), .88, edge));
}
