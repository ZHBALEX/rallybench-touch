// What the tyres have done to the ground: a strip along the road, 12 m wide and 102.4 m long, that repeats along the stage and is written by src/render/outside_tracks.ts. For the ground shaders, which bind it as `trackTex` in their group 2.
/** p = metres to the right of the centre line, metres along the stage. x = share of the water that is pushed away (flows back within seconds), y = foam, z = scraped: rubber on tarmac, torn earth beside it, w = water that was pushed onto both borders. */
fn tyre_tracks(p: vec2f) -> vec4f {
  let far = p.y - F.carSD.x; let k = smoothstep(6.0, 4.5, far) * smoothstep(-90.0, -70.0, far) * step(abs(p.x), 5.9); if (k <= 0) { return vec4f(0); }
  return textureSampleLevel(trackTex, softRepeat, vec2f(p.x / 12 + .5, p.y / 102.4), 0) * k;
}
