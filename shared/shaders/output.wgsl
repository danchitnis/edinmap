// Scene light is linear. Scale all three channels by the same factor so
// saturated lamps keep their hue. The shoulder joins midtones at unit slope.
fn toneMap(light:vec3f, headroom:f32)->vec3f {
 let c=max(light,vec3f(0.));
 let peak=max(c.x,max(c.y,c.z));
 let excess=max(0.,peak-.66);
 let span=max(1.,headroom)-.66;
 return c*(1.-excess*excess/((span+excess)*max(.001,peak)));
}

// The city's authored colours use a square-law transfer. Keep the same
// midtones when moving that transfer from materials to the final output.
fn authoredLight(rgb:vec3f)->vec3f {
 let c=max(rgb,vec3f(0.));
 return c*c;
}
fn srgbLinear(c:vec3f)->vec3f {
 return select(pow((c+.055)/1.055,vec3f(2.4)),c/12.92,c<=vec3f(.04045));
}
