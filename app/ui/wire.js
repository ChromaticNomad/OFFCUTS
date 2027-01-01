/* Wire body: one folded form of fine white lines. It drifts in the quiet parts, and at the drop it stretches, tears and shows a few red threads.
   Each sound has one job, and every sound travels through the form instead of hitting all of it at once:
     kick   a push that runs around the body and moves the whole form further along its path. It never springs back to where it was
     snare  tears: strips of the body are pulled sideways, threads come apart and the ribbon rolls over a little further
     bass   how far the body swells and reaches out
     hats   small glints on single threads and in the dust
   How full the song is (heat) decides how much of this is allowed, so a quiet part stays calm even when it has drums.
   wire(gl) builds everything on the visualizers' canvas and returns draw(), called once a frame with what ears.js heard. */
window.wire = gl => {
if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float pictures');
// LINES threads with POINTS points each. PAST: moments of sound kept, 60 a second.
const LINES = 300, POINTS = 701, PAST = 256, DUST = 3600;

/* ---------- Listening ---------- */
const S = { kick: 0, snare: 0, hat: 0, low: 0, heat: 0, flow: 0, slip: 0, t: 0 }, past = new Float32Array(PAST * 4), pre = { kick: 0, snare: 0 };
let lowTop = -30, allTop = -20, usual = 0, warm = 0, lowPre = 0, run = 0, runS = 0, carry = 0;
const QUIET = -75, dB = v => Math.max(QUIET, 20 * Math.log10(v + 1e-9));
function hear(L, R, rate, dt, on, drums, sens) {
  const q = tau => 1 - Math.exp(-dt / tau), ease = (k, v, up, down) => { S[k] += (v - S[k]) * q(v > S[k] ? up : down); };
  if (![...Object.values(S), ...Object.values(pre), lowTop, allTop, usual, warm, lowPre, run, runS, carry].every(Number.isFinite)) { for (const k in S) S[k] = 0; pre.kick = pre.snare = usual = warm = lowPre = run = runS = carry = 0; lowTop = -30; allTop = -20; past.fill(0); }
  // Loudness of the bass (below about 110 Hz) and of everything, from the newest 2048 samples.
  let a = 0, b = 0, low = 0, all = 0; const c = 1 - Math.exp(-2 * Math.PI * 110 / rate);
  if (on) for (let i = 0; i < L.length; i++) { const v = (L[i] + R[i]) * .5; a += (v - a) * c; b += (a - b) * c; if (i > 500) { low += b * b; all += v * v; } }
  low = dB(Math.sqrt(low / 1548)); all = dB(Math.sqrt(all / 1548));
  // Both are compared with the song's own loudest moments, which are forgotten over about a minute.
  lowTop = Math.max(low, -45, lowTop - dt * .12); allTop = Math.max(all, -45, allTop - dt * .12);
  const lowIs = Math.min(1, Math.max(0, (low - lowTop + 21) / 18)), allIs = Math.min(1, Math.max(0, (all - allTop + 17) / 12));
  // heat: how full the music is. A change from quiet to full counts extra for some seconds, so a drop is bigger than what follows it.
  warm += (Math.sqrt(lowIs * allIs) - warm) * q(warm < lowIs * allIs ? .16 : .55); usual += (warm - usual) * q(7);
  const target = Math.min(1, Math.max(0, warm * .74 + Math.max(0, warm - usual) * .5)); ease('heat', target, .14, .9);
  lowPre += (lowIs - lowPre) * q(lowIs > lowPre ? .05 : .2); S.low += (lowPre - S.low) * q(.05);
  // Drums rise within a few frames and settle slowly. Two soft steps one after the other, so nothing starts or stops with a jerk and nothing overshoots.
  const allow = (.4 + .6 * S.heat) * Math.min(1.5, sens), step = (k, v, up, down) => { pre[k] += (v - pre[k]) * q(v > pre[k] ? up : down); S[k] += (pre[k] - S[k]) * q(.016); };
  step('kick', drums.kick * allow, .010, .2); step('snare', drums.snare * allow, .006, .1); ease('hat', drums.hat * (.4 + .6 * S.heat), .008, .07);
  // Each kick hands the form some speed, and the speed runs out by itself. This is what carries it forward.
  const go = drums.kick * allow * 2.7, slide = drums.snare * allow * 2.5; run += (go - run) * q(run < go ? .03 : .13); runS += (slide - runS) * q(runS < slide ? .018 : .085);
  S.flow += dt * (.11 + .05 * S.heat + .06 * S.low + run); S.slip += dt * (.02 + runS); S.t += dt;
  carry += dt * 60; while (carry >= 1) { carry--; past.copyWithin(4, 0, PAST * 4 - 4); past.set([S.kick, S.snare, S.low, S.hat], 0); }
}

/* ---------- Drawing ---------- */
const H0 = `#version 300 es
precision highp float;precision highp sampler2D;
`, QUAD = H0 + `void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}`;
const HASH = `float hash(float n){return fract(sin(n*12.9898)*43758.5453);}
float hash2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
`;
// The sound s seconds ago: kick, snare, bass, hats.
const AGO = `uniform sampler2D past;uniform float part;
vec4 ago(float s){float x=clamp(s*60.+part,0.,254.),i=floor(x);return mix(texelFetch(past,ivec2(i,0),0),texelFetch(past,ivec2(i+1.,0),0),x-i);}
`;
// Turns the form and looks at it. Gives the place on screen, and how near it is.
const LOOK = `uniform vec2 res;uniform vec3 eye;uniform sampler2D mid;
vec3 see(vec3 p){float a=eye.x,e=eye.y;float x=p.x*cos(a)-p.z*sin(a),z=p.x*sin(a)+p.z*cos(a),y=p.y*cos(e)-z*sin(e);z=p.y*sin(e)+z*cos(e);
 float k=1.2556*eye.z/max(5.2+z,.6);return vec3(x*k,-y*k,z);}
vec3 look(vec3 p){vec3 v=see(p);v.xy-=texelFetch(mid,ivec2(0),0).xy;return v;}
`;
const SRC = {
  // Works out where every point of every thread is, once per frame, into a picture: one row per thread.
  shape: [QUAD, H0 + HASH + AGO + `uniform float flow,slip,heat,low;out vec4 o;
float n3(vec3 p){return sin(p.x*1.7+sin(p.y*1.3+p.z))*.5+sin(p.y*2.1+sin(p.z*1.7+p.x*.8)*1.3)*.32+sin(p.z*2.6+p.x*1.9+sin(p.y*2.2))*.2;}
void main(){float i=floor(gl_FragCoord.y),j=floor(gl_FragCoord.x),u=i/${LINES}.*6.2831853,v=j/${POINTS - 1}.*6.2831853;
 // Sound enters at one place on the ring, runs down both sides and meets at the back. The place wanders.
 float way=.5-.5*cos(v-flow*.31-2.2);vec4 e=ago(way*.24);float kick=e.x*(1.-.45*way),bass=ago(way*.9).z;
 // A folded, twisted ribbon bent into a ring.
 float tw=v*1.5+.6*sin(v*2.+flow*.23)+flow*.26+slip*.3,A=1.+.32*sin(v*3.+.5-flow*.19),b=(.62+.3*sin(v*2.+1.+flow*.27))*(1.+.34*kick+.16*bass),ru=.12+.62*pow(abs(cos(u)),1.4);
 vec3 p=vec3((A+ru*b*cos(u+tw)*1.05)*cos(v)*1.45,(A*.82+ru*b*cos(u+tw))*sin(v),ru*1.35*sin(u+tw)+.35*sin(v*2.));
 float d=n3(p*1.5+vec3(0.,0.,flow*.21));p.x+=d*.26;p.y+=n3(vec3(p.y*1.4+3.,p.z+flow*.17,p.x))*.26;p.z+=d*.3;
 // Long bass notes roll through as a slow wave.
 p+=vec3(cos(v),sin(v),.6)*bass*.075*sin(v*4.-flow*2.1+u);p*=1.+.10*kick;
 // Fullness stretches parts of it outwards. The kick and the bass carry that reach around.
 float s=n3(vec3(p.x*3.3+flow*.16,p.y*3.3+4.-flow*.12,p.z*2.5+flow*.14)),k=pow(max(0.,s-.12),1.2)*2.1*heat*(.20+.30*bass+.5*kick);p*=vec3(1.+k*.8,1.+k*.8,1.+k);
 // Tears. The snare runs the other way, and pulls strips sideways by different amounts. The strips themselves climb a little with every snare.
 float snare=ago((1.-way)*.16).y,tear=heat*(.05+1.55*snare);
 float seam=smoothstep(0.,.3,sin(v*.5)),torn=max(0.,n3(vec3(i*.021,2.+slip*.5,7.)));
 float y=(p.y+3.)*7.5-slip*1.3,n=floor(y),f=mix(hash(n*.731+.3),hash(n*.731+1.031),smoothstep(.30,.70,fract(y)));
 p.x+=(max(0.,f-.6)*1.25-max(0.,.32-f)*.95)*(.35+.9*torn)*tear;
 p+=(vec3(hash(i+.5),hash(i+7.5),hash(i+19.5))-.5)*vec3(.34,.10,.2)*torn*tear*seam;
 // In quiet parts too, a snare sends a fine shiver along the threads.
 p+=vec3(cos(v),sin(v),.5)*snare*.05*sin(v*23.+u*2.-slip*5.);
 float cut=smoothstep(0.,.06,sin(j*.37+i*7.1)-(1.04-.16*min(1.,tear)));
 o=vec4(p,1.-cut);}`],
  threads: [H0 + HASH + AGO + LOOK + `uniform sampler2D shape;uniform float heat,flow,t;out float side;flat out float wide;out vec3 tint;
void main(){int i=gl_InstanceID,j=gl_VertexID>>1;vec4 P=texelFetch(shape,ivec2(j,i),0);vec3 a=look(P.xyz),b=look(texelFetch(shape,ivec2(min(j+1,${POINTS - 1}),i),0).xyz),c=look(texelFetch(shape,ivec2(max(j-1,0),i),0).xyz);
 vec2 along=b.xy-c.xy;float len=length(along);along=len>1e-6?along/len:vec2(1,0);
 float near=clamp(.5-a.z*.36,0.,1.),v=float(j)/${POINTS - 1}.*6.2831853,way=.5-.5*cos(v-flow*.31-2.2);vec4 e=ago(way*.24);
 float px=max(.5,eye.z*res.y/1250.),red=i%75==20?smoothstep(.22,.7,heat):0.,w=(.55+near*.5)*px*(1.+.5*red),light=(.044+.47*pow(near,2.2))*P.w*min(1.,eye.z*res.y/625.);wide=w;side=(float(gl_VertexID&1)*2.-1.)*(w*.5+1.3);
 // Hats: short glints that sit on single threads and slide along them.
 float id=float(i),g=pow(.5+.5*sin(v*9.-t*(1.+hash(id))+hash(id+3.)*60.),60.)*step(.55,hash(id+11.));
 light*=1.+.28*e.x+g*(1.2+9.*ago(.02+way*.1).w);
 // Four threads are red. They only show when the song is full.
 tint=mix(vec3(.886,.91,.933)*light,vec3(1.,.13,.08)*light*3.2,red);
 // A segment that runs past the eye is left out.
 if(a.z<-4.3||P.w<.01)tint=vec3(0);
 gl_Position=vec4((a.xy*2.+vec2(-along.y,along.x)*side*2./res.y*1.)*vec2(res.y/res.x,1.),0.,1.);}`,
  H0 + `in float side;flat in float wide;in vec3 tint;out vec4 o;void main(){float s=.2+wide*wide/12.;o=vec4(tint*wide*.399/sqrt(s)*exp(-side*side/(2.*s)),1.);}`],
  // Loose fibres that come off when the song is full and drift outwards.
  dust: [H0 + HASH + AGO + LOOK + `uniform float flow,heat;out float a;void main(){float n=float(gl_VertexID),r=fract(hash(n)+flow*.035*(.4+hash(n+9.))),th=hash(n+2.)*6.2831853,z=hash(n+4.)*2.-1.;
 vec3 p=vec3(cos(th)*sqrt(1.-z*z)*1.5,sin(th)*sqrt(1.-z*z),z)*(.6+r*3.2);vec3 c=look(p);a=heat*heat*.55*hash(n+6.)*sin(r*3.14159)*(1.+2.5*ago(hash(n+8.)*.15).w*step(.8,hash(n+12.)));if(c.z<-4.)a=0.;
 gl_Position=vec4(c.xy*2.*vec2(res.y/res.x,1.),0,1);gl_PointSize=(1.+hash(n+5.))*max(1.,eye.z*res.y/750.);}`, H0 + `in float a;out vec4 o;void main(){o=vec4(vec3(.9,.92,.94)*a,1.);}`],
  // The middle of the form, so it can be kept in view. Parts that reach far out count less.
  middle: [QUAD, H0 + LOOK + `uniform sampler2D shape;out vec4 o;void main(){vec4 s=vec4(0);for(int i=0;i<12;i++)for(int j=0;j<35;j++){vec3 p=texelFetch(shape,ivec2(j*20,i*25),0).xyz;vec3 q=see(p);float w=min(1.,1.2/dot(p,p))/pow(max(5.2+q.z,1.),2.);s+=vec4(q.xy*w,0.,w);}o=vec4(s.xy/s.w,0.,1.);}`],
  blur: [QUAD, H0 + `uniform sampler2D pic;uniform vec2 dir;out vec4 o;void main(){vec2 s=vec2(textureSize(pic,0)),q=gl_FragCoord.xy/s;vec4 c=vec4(0);float w=0.;for(float i=-8.;i<=8.;i++){float k=exp(-i*i/20.);c+=min(texture(pic,q+dir*i/s),4.)*k;w+=k;}o=c/w;}`],
  finish: [QUAD, H0 + HASH + `uniform sampler2D pic,glow;uniform vec2 res;uniform float t,grain;out vec4 o;void main(){vec2 q=gl_FragCoord.xy/res;vec3 c=texture(pic,q).rgb+texture(glow,q).rgb*.42;
 c=1.-exp(-c*1.22);o=vec4(c+vec3(.008,.008,.012)+(hash2(gl_FragCoord.xy+fract(t)*61.)-.5)*grain,1.);}`],
};
const P = {}; for (const [k, src] of Object.entries(SRC)) { const p = gl.createProgram(); src.forEach((s, i) => { const h = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(k + ': ' + gl.getShaderInfoLog(h)); gl.attachShader(p, h); gl.deleteShader(h); }); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(k + ': ' + gl.getProgramInfoLog(p)); P[k] = { p, u: {} }; }
// A picture on the graphics card that can be drawn into.
function pic(w, h, f, filter) { const x = gl.createTexture(), fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, f, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0); return { x, fb, w, h }; }
const drop = b => { if (b) { gl.deleteFramebuffer(b.fb); gl.deleteTexture(b.x); } };
const shape = pic(POINTS, LINES, gl.RGBA32F, gl.NEAREST), mid = pic(1, 1, gl.RGBA32F, gl.NEAREST), heard = pic(PAST, 1, gl.RGBA32F, gl.NEAREST), none = gl.createVertexArray(), before = gl.getParameter(gl.VERTEX_ARRAY_BINDING); let big, half, small = [], W = 0, H = 0;
function use(k, to, vals) { const { p, u } = P[k]; gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null); gl.viewport(0, 0, to ? to.w : W, to ? to.h : H); let unit = 0;
  for (const [n, v] of Object.entries(vals)) { const at = u[n] ??= gl.getUniformLocation(p, n); if (typeof v === 'number') gl.uniform1f(at, v); else if (v.x) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.x); gl.uniform1i(at, unit++); } else gl[`uniform${v.length}fv`](at, v); } }
const cover = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
// One frame. calm is below 1 when Windows is set to show fewer animations.
function draw({ dt, L, R, on, rate, sens = 1, calm = 1, w, h, drums, only, grain = .018 }) {
  dt = Math.max(.001, Math.min(.05, dt)); hear(L, R, rate, dt * 1, on, drums, sens * calm);
  if (w !== W || h !== H) { [big, half, ...small].forEach(drop); W = w; H = h; big = pic(w, h, gl.RGBA16F, gl.LINEAR); half = pic(w + 1 >> 1, h + 1 >> 1, gl.RGBA16F, gl.LINEAR); small = [0, 1].map(() => pic(Math.ceil(w / 4), Math.ceil(h / 4), gl.RGBA16F, gl.LINEAR)); }
  gl.bindVertexArray(none); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, heard.x); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PAST, 1, gl.RGBA, gl.FLOAT, past);
  const heat = S.heat * (calm < 1 ? .5 : 1), flow = S.flow * calm, now = { past: heard, part: carry, flow, slip: S.slip * calm, heat, low: S.low };
  use('shape', shape, now); cover(); if (only) return shape;
  // The eye drifts around the form. It is a little closer when the song is full. Tall windows see all of it too.
  const eye = [.55 + .55 * Math.sin(flow * .21) + flow * .05, .35 + .16 * Math.sin(flow * .17), Math.min(H, W / 1.3) / H * .83], view = { mid, res: [W, H], eye: [eye[0], eye[1], eye[2] * (1 + .1 * heat)] };
  use('middle', mid, { shape, eye: view.eye }); cover();
  gl.bindFramebuffer(gl.FRAMEBUFFER, big.fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  use('threads', big, { ...now, ...view, shape, t: S.t * calm }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, POINTS * 2, LINES);
  use('dust', big, { ...now, ...view }); gl.drawArrays(gl.POINTS, 0, DUST); gl.disable(gl.BLEND);
  for (const [a, b] of [[big, half], [half, small[0]]]) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.fb); gl.blitFramebuffer(0, 0, a.w, a.h, 0, 0, b.w, b.h, gl.COLOR_BUFFER_BIT, gl.LINEAR); }
  const r = H / 900; use('blur', small[1], { pic: small[0], dir: [r * .8, 0] }); cover(); use('blur', small[0], { pic: small[1], dir: [0, r * .8] }); cover();
  use('finish', null, { pic: big, glow: small[0], res: [W, H], t: S.t % 97, grain }); cover(); gl.activeTexture(gl.TEXTURE0);
  // Leave things the way the other visualizers expect them.
  gl.bindVertexArray(before);
}
return { draw, hear, S, free() { [big, half, ...small, shape, heard, mid].forEach(drop); big = half = null; small = []; W = H = 0; for (const { p } of Object.values(P)) gl.deleteProgram(p); gl.deleteVertexArray(none); } };
};
