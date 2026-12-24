// First half of the wet glass: the light that comes through the water, one ray per pixel, drawn into a picture of its own. glass_shade() softens it and lays it over the pane.
// Behind glass.wgsl (and surface.ts); the pane is made here from the maps of surface.ts, no mesh is needed.
struct DropsIn { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) dir: vec3f }
struct DropsOut { @location(0) light: vec4f /* premultiplied; a = share of the pixel that is water */, @location(1) sun: vec4f /* r: sunlight in the drops, to be multiplied with its colour and with what reaches the pane */ }
const DROPS_GRID = vec2u(48u, 24u);
@vertex fn drops_vertex(@builtin(vertex_index) i: u32) -> DropsIn {
  let c = i / 6u; let k = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[i % 6u]; let uv = vec2f(vec2u(c % DROPS_GRID.x, c / DROPS_GRID.x) + k) / vec2f(DROPS_GRID);
  let v = ws_pos(ws_plane(uv)) - GU.pos.xyz; let z = dot(v, GU.forward); var o: DropsIn; o.pos = vec4f(dot(v, GU.right) / GU.tanX, dot(v, GU.up) / GU.tanY, z * 0.5, z); o.uv = uv; o.dir = v; return o;
}
@fragment fn drops_fragment(i: DropsIn) -> DropsOut {
  let m = ws_plane(i.uv); let dx = dpdx(m); let dy = dpdy(m); let t = gw_uv(m); if (textureSampleLevel(waterTex, glassSmp, t, 3.0).w < 0.00001) { discard; }
  let cell = sqrt(abs(dx.x * dy.y - dx.y * dy.x)); let q = textureSampleLevel(waterTex, glassSmp, t, max(log2(cell * GU.size.w * 0.75), 0.0)); let w = smoothstep(0.0015, 0.006, abs(q.x) + abs(q.y)); if (w <= 0.0) { discard; }
  let N = ws_n(m); let d = normalize(i.dir); let c = max(dot(d, N), 0.05); let dt = (d - N * c) / GLASS_N; let r = gw_ray(GU.pos.xyz + i.dir, dt + N * sqrt(1.0 - dot(dt, dt)), N, ws_ex(m), ws_ey(m), q.xy, q.z * cell);
  var o: DropsOut; o.light = vec4f(r.rgb * w, w); o.sun = vec4f(r.a * w, 0.0, 0.0, 0.0); return o;
}
