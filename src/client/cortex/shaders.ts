/** The field behind closed eyes: warm, dark, lit from the middle. Also used as fog, so far things sink into it. */
const FIELD = /* glsl */ `
uniform vec2 uRes;
uniform vec2 uCentre;
vec3 field(vec2 frag) {
  vec2 p = (frag / uRes - uCentre) * vec2(uRes.x / uRes.y, 1.0);
  float d = length(p);
  vec3 c = mix(vec3(0.052, 0.0085, 0.0135), vec3(0.0125, 0.0030, 0.0055), smoothstep(0.0, 0.85, d));
  return mix(c, vec3(0.0058, 0.0017, 0.0033), smoothstep(0.6, 1.4, d));
}
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; }
float sq(float x) { return x * x; }
vec4 finish(vec3 c, float a) {
  c += grain(gl_FragCoord.xy) * 0.0012;
  return vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), a);
}
`;

export const fieldVert = /* glsl */ `void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }`;
export const fieldFrag = /* glsl */ `${FIELD} void main() { gl_FragColor = finish(field(gl_FragCoord.xy), 1.0); }`;

export const cortexVert = /* glsl */ `
attribute float aDepth;
attribute vec3 aColor;
attribute float aLit;
uniform vec3 uFocus;
varying vec3 vN; varying vec3 vV; varying vec3 vC;
varying float vDepth; varying float vLit; varying float vFocus; varying float vDist; varying vec3 vP;
void main() {
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalMatrix * normal; vV = -mv.xyz; vC = aColor;
  vDepth = aDepth; vLit = aLit; vFocus = distance(position, uFocus); vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

export const cortexFrag = /* glsl */ `
${FIELD}
uniform float uTime; uniform float uFocusAmt; uniform vec2 uFog; uniform float uGlass;
varying vec3 vN; varying vec3 vV; varying vec3 vC;
varying float vDepth; varying float vLit; varying float vFocus; varying float vDist; varying vec3 vP;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// One twinkling point per cell of a grid: synapses going off under the surface.
float sparks(vec3 p, float scale, float t) {
  vec3 q = p * scale; vec3 id = floor(q);
  float h = hash(id + 3.0);
  vec3 at = vec3(hash(id + 11.0), hash(id + 23.0), hash(id + 37.0)) * 0.6 + 0.2;
  float d = length(fract(q) - at);
  float on = pow(0.5 + 0.5 * sin(t * (0.7 + h * 1.9) + h * 40.0), 6.0);
  return smoothstep(0.17, 0.0, d) * on * step(0.55, h);
}
void main() {
  vec3 n = normalize(vN); vec3 v = normalize(vV);
  // Glass: only the outline of each fold stays, so the notes inside can be seen.
  float rim = pow(1.0 - abs(dot(n, v)), 2.4);
  vec4 shell = vec4(mix(vec3(0.62, 0.20, 0.18), vC, 0.5) * (0.35 + rim), 0.012 + rim * 0.2);
  shell.a = mix(1.0, shell.a, smoothstep(0.0, 1.0, uGlass));
  // Tissue is gone by 0.7. From there every fold behind another is drawn too, so none of them pays for it.
  if (uGlass >= 0.7) { gl_FragColor = finish(shell.rgb, shell.a); return; }
  // Vessels wander over the surface; a second, finer set hangs off them.
  float wander = noise(vP * 3.1) * 1.7;
  float trunk = 1.0 - smoothstep(0.0, 0.055, abs(noise(vP * 2.7 + wander) - 0.5));
  float twig = 1.0 - smoothstep(0.0, 0.075, abs(noise(vP * 7.5 + wander * 1.4) - 0.5));
  float vessel = max(trunk, twig * 0.55);
  float skin = noise(vP * 26.0);
  n = normalize(n + (skin - 0.5) * 0.16 + vessel * 0.10);
  float facing = max(dot(n, v), 0.0);
  float key = max(dot(n, normalize(vec3(-0.45, 0.8, 0.55))), 0.0);
  float ridge = 1.0 - smoothstep(0.30, 0.62, vDepth);
  float fold = smoothstep(0.44, 0.80, vDepth);
  float breath = 0.90 + 0.10 * sin(uTime * 0.9 + vDepth * 5.0 + vC.r * 7.0);

  vec3 tissue = mix(vec3(0.030, 0.005, 0.012), vec3(0.235, 0.058, 0.066), ridge);
  tissue = mix(tissue, vec3(0.120, 0.006, 0.016), vessel * 0.62 * ridge);
  vec3 c = tissue * (0.10 + 1.15 * key * key);
  c = mix(c, c * (0.45 + vC * 1.7), 0.2 + 0.4 * vLit);
  float wet = pow(max(dot(reflect(-normalize(vec3(-0.45, 0.8, 0.55)), n), v), 0.0), 46.0);
  c += vec3(1.0, 0.80, 0.70) * wet * 0.55 * (0.35 + 0.65 * ridge);

  // Memory is the light inside the folds.
  c += vC * fold * vLit * 2.1 * breath;
  c += vC * smoothstep(0.30, 0.62, vDepth) * vLit * 0.30;
  float s1 = sparks(vP, 9.0, uTime) + 0.7 * sparks(vP + 4.7, 15.0, uTime * 1.2);
  c += (vC + 0.35) * s1 * (0.25 + vLit) * 1.5;
  c += vC * vLit * vLit * 0.13 * (0.35 + 0.65 * key);
  c += mix(vec3(0.70, 0.20, 0.17), vC, 0.55) * pow(1.0 - facing, 2.6) * (0.35 + 0.95 * vLit);

  float ring = exp(-sq((vFocus - fract(uTime * 0.45) * 1.3) * 9.0)) * (1.0 - fract(uTime * 0.45));
  c += vC * uFocusAmt * (ring * 0.9 + exp(-vFocus * vFocus * 9.0) * 0.5);

  c = c / (1.0 + c * 0.32);
  c = mix(c, field(gl_FragCoord.xy), smoothstep(uFog.x, uFog.y, vDist));
  gl_FragColor = finish(mix(c, shell.rgb, smoothstep(0.0, 0.7, uGlass)), shell.a);
}`;

export const fibreVert = /* glsl */ `
attribute vec3 aTangent; attribute vec3 aShape; attribute vec3 aCell; attribute vec3 aColor;
uniform float uTime; uniform float uSway;
varying float vSide; varying float vU; varying vec3 vC; varying vec3 vCell; varying float vDist; varying float vThin;
void main() {
  vec3 p = position;
  float sway = min(aShape.z, 3.0) * uSway;
  p += sway * vec3(sin(uTime * 0.5 + p.y * 1.7 + aCell.z * 6.0), cos(uTime * 0.42 + p.x * 1.5), sin(uTime * 0.37 + p.z)) ;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec3 t = normalize((modelViewMatrix * vec4(aTangent + 1e-5, 0.0)).xyz);
  vec3 across = normalize(cross(t, normalize(mv.xyz)));
  // Never thinner than about a pixel: fade instead, so far strands do not shimmer.
  float px = -mv.z * 0.00075;
  float r = max(aShape.y, px);
  vThin = clamp(aShape.y / px, 0.15, 1.0);
  mv.xyz += across * aShape.x * r;
  vSide = aShape.x; vU = aShape.z; vC = aColor; vCell = aCell; vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

export const fibreFrag = /* glsl */ `
${FIELD}
uniform float uTime; uniform vec2 uFog; uniform float uFocusCell; uniform float uFocusAmt;
uniform float uFire; uniform float uFireAmt; uniform float uNear;
varying float vSide; varying float vU; varying vec3 vC; varying vec3 vCell; varying float vDist; varying float vThin;
void main() {
  float s = abs(vSide);
  float nz = sqrt(max(1.0 - s * s, 0.0));
  float mine = 1.0 - min(abs(vCell.x - uFocusCell), 1.0);
  float glow = vCell.y;
  // Electron-micrograph shading: soft body, bright edges.
  vec3 c = vC * (0.07 + 0.42 * nz * nz) * (0.25 + glow) + vC * pow(s, 3.0) * 0.6 * glow;
  c += vC * exp(-vU * 1.4) * 0.45 * glow;
  c *= mix(1.0, 0.45, smoothstep(0.6, 4.5, vU));
  float run = fract(uTime * 0.16 + vCell.z) * 5.0;
  c += (vC + 0.25) * exp(-sq((vU - run) * 5.0)) * glow * 1.1;
  float front = uFire * 5.5;
  c += (vC + 0.35) * exp(-sq((vU - front) * 1.7)) * uFireAmt * step(0.001, uFire) * (1.0 - uFire) * 2.6;
  c *= 1.0 + mine * uFocusAmt * 0.9;
  c = c / (1.0 + c * 0.25);
  float fog = max(smoothstep(uFog.x, uFog.y, vDist), 1.0 - vThin);
  float near = smoothstep(uNear * 0.25, uNear, vDist);
  c = mix(c, field(gl_FragCoord.xy), fog);
  float edge = 1.0 - smoothstep(0.82, 1.0, s);
  gl_FragColor = finish(c, edge * near);
}`;

export const somaVert = /* glsl */ `
attribute vec3 aCentre; attribute vec3 aCell; attribute vec3 aColor;
varying vec2 vP; varying vec3 vC; varying vec3 vCell; varying float vDist;
void main() {
  vec4 mv = modelViewMatrix * vec4(aCentre, 1.0);
  vDist = -mv.z; vP = position.xy * 3.4; vC = aColor; vCell = aCell;
  mv.xyz += vec3(position.xy * 3.4, 0.9) * aCell.z;
  gl_Position = projectionMatrix * mv;
}`;

export const somaFrag = /* glsl */ `
${FIELD}
uniform float uTime; uniform vec2 uFog; uniform float uFocusCell; uniform float uFocusAmt;
uniform float uFire; uniform float uFireAmt; uniform float uNear;
varying vec2 vP; varying vec3 vC; varying vec3 vCell; varying float vDist;
void main() {
  float a = atan(vP.y, vP.x);
  float wob = 0.62 + 0.045 * sin(a * 3.0 + vCell.x) + 0.03 * sin(a * 5.0 - vCell.x * 2.0);
  float d = length(vP) / wob;
  float nz = sqrt(max(1.0 - d * d, 0.0));
  vec3 n = vec3(vP / wob, nz);
  float key = max(dot(n, normalize(vec3(-0.45, 0.8, 0.55))), 0.0);
  float glow = vCell.y;
  float mine = 1.0 - min(abs(vCell.x - uFocusCell), 1.0);
  float nucleus = exp(-dot(vP - vec2(0.06, 0.05), vP - vec2(0.06, 0.05)) * 26.0);
  vec3 c = vC * (0.14 + 0.55 * key) * (0.4 + glow) + vC * pow(1.0 - nz, 2.0) * 0.7 * glow;
  c += (vC * 0.7 + 0.45) * nucleus * glow * (0.85 + 0.15 * sin(uTime * 1.6 + vCell.x * 3.0));
  c += vC * mine * uFocusAmt * 0.6 + (vC + 0.3) * uFireAmt * exp(-uFire * 7.0) * step(0.001, uFire);
  c = c / (1.0 + c * 0.25);
  c = mix(c, field(gl_FragCoord.xy), smoothstep(uFog.x, uFog.y, vDist));
  float body = 1.0 - smoothstep(0.94, 1.0, d);
  float fog = smoothstep(uFog.x, uFog.y, vDist);
  float r = length(vP);
  float fired = uFireAmt * exp(-uFire * 3.0) * step(0.001, uFire);
  float halo = (exp(-r * 2.1) * 0.95 + exp(-r * 0.9) * 0.22) * glow * (0.75 + 0.6 * mine * uFocusAmt + fired);
  halo *= (1.0 - fog) * smoothstep(3.4, 2.2, r);
  vec4 inside = finish(c, 1.0);
  vec3 light = pow(vC * 0.9 + 0.08, vec3(1.0 / 2.2));
  float alpha = mix(clamp(halo, 0.0, 1.0), 1.0, body);
  gl_FragColor = vec4(mix(light, inside.rgb, body), alpha * smoothstep(uNear * 0.25, uNear, vDist));
}`;

/** Notes: one point of light each. aInfo is size, phase and connections; aState is 0 dimmed, 1 at rest, 2 chosen. */
export const noteVert = /* glsl */ `
attribute vec3 aCentre; attribute vec3 aInfo; attribute vec3 aColor; attribute float aState;
uniform float uGlass;
varying vec2 vP; varying vec3 vC; varying vec3 vInfo; varying float vState; varying float vDist;
void main() {
  vec4 mv = modelViewMatrix * vec4(aCentre, 1.0);
  float r = max(aInfo.x * (1.0 + 0.55 * max(aState - 1.0, 0.0)), -mv.z * 0.0022) * (0.4 + 0.6 * uGlass);
  vP = position.xy * 4.0; vC = aColor; vInfo = aInfo; vState = aState; vDist = -mv.z;
  mv.xyz += vec3(vP * r, 0.0);
  gl_Position = projectionMatrix * mv;
}`;

export const noteFrag = /* glsl */ `
${FIELD}
uniform float uTime; uniform vec2 uFog; uniform float uGlass;
varying vec2 vP; varying vec3 vC; varying vec3 vInfo; varying float vState; varying float vDist;
void main() {
  float d = length(vP);
  float core = 1.0 - smoothstep(0.72, 1.0, d);
  float beat = 0.86 + 0.14 * sin(uTime * (0.6 + vInfo.y) + vInfo.y * 40.0);
  float lit = mix(0.16, 1.0, clamp(vState, 0.0, 1.0)) + 0.5 * max(vState - 1.0, 0.0);
  float halo = exp(-d * 1.5) * 0.55 * smoothstep(4.0, 2.4, d) * beat;
  vec3 c = mix(vC, vC * 0.55 + 0.5, core * exp(-d * d * 3.0) * 0.8);
  float fog = smoothstep(uFog.x, uFog.y, vDist);
  float a = max(core, halo) * lit * (1.0 - fog * 0.86) * uGlass;
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), clamp(a, 0.0, 1.0));
}`;

export const linkVert = /* glsl */ `
attribute vec3 aColor; attribute vec3 aLink;
varying vec3 vC; varying vec3 vLink; varying float vDist;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vC = aColor; vLink = aLink; vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

/** aLink is distance along the link, phase, and state. */
export const linkFrag = /* glsl */ `
${FIELD}
uniform float uTime; uniform vec2 uFog; uniform float uGlass;
varying vec3 vC; varying vec3 vLink; varying float vDist;
void main() {
  float run = fract(uTime * 0.07 + vLink.y) * 6.0 - 1.0;
  float pulse = exp(-sq((vLink.x - run) * 7.0));
  float fog = smoothstep(uFog.x, uFog.y, vDist);
  float a = (0.15 + pulse * 0.6) * vLink.z * (1.0 - fog * 0.8) * uGlass;
  gl_FragColor = vec4(pow(vC + pulse * 0.3, vec3(1.0 / 2.2)), a);
}`;
