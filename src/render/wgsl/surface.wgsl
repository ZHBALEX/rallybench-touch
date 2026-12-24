/** What a material tells the lighting code. Materials only fill this struct, all light is added in light.wgsl. */
struct Surface {
  albedo: vec3f,      // linear base colour
  rough: f32,         // perceptual roughness (alpha = rough * rough)
  normal: vec3f,      // shading normal, world space, with all bump
  f0: f32,            // reflectance at normal incidence (Principled BSDF, IOR 1.45, specular level .5 = .034)
  geo: vec3f,         // smooth geometric normal, world space
  ao: f32,            // small-scale occlusion 0..1, multiplies the ambient light
  coatNormal: vec3f,  // normal of the water film
  coat: f32,          // water film on top: 0 = dry .. 1 = closed mirror (f0 = .02)
  emit: vec3f,        // emitted light
  coatRough: f32,     // roughness of the water film
  trans: f32,         // share of light that goes through (leaves)
  metal: f32,
}

fn surface_default() -> Surface {
  var s: Surface; s.albedo = vec3f(.5); s.rough = .6; s.normal = vec3f(0, 0, 1); s.f0 = .034; s.geo = vec3f(0, 0, 1); s.ao = 1; s.coatNormal = vec3f(0, 0, 1); s.coat = 0; s.emit = vec3f(0); s.coatRough = .05; s.trans = 0; s.metal = 0; return s;
}
