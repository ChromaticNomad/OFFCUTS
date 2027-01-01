/* Sail, Burn, Reactor, Plume, Shatter, Orbit, Strand and Magnet. In these the song does the drawing or the pushing: its wave is
   the shape, or its hits move real liquid or loose dust, which then behaves by itself. viz.js decides when to draw and passes in the sound. */
// pulse(gl) builds everything on the visualizers' canvas and returns one function to call each frame.
window.pulse = gl => {
if(!gl.getExtension('EXT_color_buffer_float')&&!gl.getExtension('EXT_color_buffer_half_float'))throw new Error('no float pictures');
/* ---------- Listening ----------
   S.wave is the piece of the song playing right now, lined up with the last one so its shape holds still on screen.
   S.band is how loud each of 64 pitches is, low to high. S.hit is how hard each pitch just started. Both rise within one frame. */
const NB=64,FN=2048,S={wave:new Float32Array(512),band:new Float32Array(NB),slow:new Float32Array(NB),hit:new Float32Array(NB),lo:0,mi:0,hi:0,kick:0,snap:0,tick:0,loud:0,glow:0,litAt:-9,t:0,rate:48000};
const inp=[new Float32Array(FN),new Float32Array(FN)],re=new Float32Array(FN),im=new Float32Array(FN),win=Float32Array.from({length:FN},(_,i)=>{const x=i/FN;return x<.72?.5-.5*Math.cos(Math.PI*x/.72):.5+.5*Math.cos(Math.PI*(x-.72)/.28)});
const cs=Float32Array.from({length:FN/2},(_,i)=>Math.cos(2*Math.PI*i/FN)),sn=Float32Array.from({length:FN/2},(_,i)=>-Math.sin(2*Math.PI*i/FN));
// Splits the sound into frequencies. The window leans towards the newest sound, so hits show up sooner.
function fft(){for(let i=1,j=0;i<FN;i++){let b=FN>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){let x=re[i];re[i]=re[j];re[j]=x;x=im[i];im[i]=im[j];im[j]=x}}
  for(let L=2;L<=FN;L<<=1){const h=L>>1,st=FN/L;for(let i=0;i<FN;i+=L)for(let j=0;j<h;j++){const c=cs[j*st],s=sn[j*st],p=i+j,q=p+h,a=re[q]*c-im[q]*s,b=re[q]*s+im[q]*c;re[q]=re[p]-a;im[q]=im[p]-b;re[p]+=a;im[p]+=b}}}
let peakDb=-30,peakW=.2;const last=new Float32Array(64),mixd=new Float32Array(FN);
/* sens is the sensitivity from the right-click menu, 1 being normal. Turned up, quieter hits count and every hit lands harder.
   Turned down, only the big ones get through. It changes how the song is heard, so each visualizer keeps its own way of moving. */
function hear(dt,on,sens,drums){
  S.t+=dt;const q=tau=>1-Math.exp(-dt/tau),[L,R]=inp;let pk=0;const lift=Math.sqrt(sens);
  for(let i=0;i<FN;i++){const m=on?(L[i]+R[i])*.5:0;mixd[i]=m;re[i]=m*win[i];im[i]=0;if(m>pk)pk=m;else if(-m>pk)pk=-m}
  fft();const hz=S.rate/FN;let top=-90;const db=hear.db||=new Float32Array(NB);
  for(let i=0;i<NB;i++){const a=Math.max(1.5,32*420**(i/NB)/hz),z=Math.max(a+1,32*420**((i+1)/NB)/hz);let p=0;for(let k=Math.floor(a);k<Math.min(FN/2-1,z);k++)p=Math.max(p,re[k]*re[k]+im[k]*im[k]);db[i]=10*Math.log10(p/(FN*FN*.06)+1e-9)+i*.42;if(db[i]>top)top=db[i]}
  // The scale follows the song's own loudest moments and only drifts back over many seconds, so quiet mixes and loud masters both use the full range.
  peakDb+=(Math.max(-42,top)-peakDb)*(top>peakDb?q(.05):q(12));peakW+=(Math.max(.05,pk)-peakW)*(pk>peakW?q(.02):q(6));
  for(let i=0;i<NB;i++){const v=Math.min(1,Math.max(0,(db[i]-peakDb+34)/34)),e=v*v,was=S.band[i],b=Math.min(1.1,e*lift);S.band[i]+=(b-was)*(b>was?q(.006):q(.11));
    // A hit is a pitch jumping above its own recent level.
    const n=Math.min(1.35,Math.max(0,e-S.slow[i]-.06/sens)*1.7*sens);S.hit[i]+=(n-S.hit[i])*(n>S.hit[i]?q(.005):q(.05));S.slow[i]+=(e-S.slow[i])*q(e>S.slow[i]?.09:.16)}
  // Overall bass, mids and highs. The drums come from ears.js: kick, snap for snares and claps, tick for hats.
  const avg=(a,i,j)=>{let s=0;for(let k=i;k<j;k++)s+=a[k];return s/(j-i)},mx=(a,i,j)=>{let s=0;for(let k=i;k<j;k++)s=Math.max(s,a[k]);return s};
  S.lo=mx(S.band,0,14);S.mi=avg(S.band,16,42)*1.3;S.hi=avg(S.band,44,64)*1.5;const hard=sens<1?sens:lift;S.kick=Math.min(1.35,drums.kick*hard);S.snap=Math.min(1,drums.snare*hard);S.tick=Math.min(1,drums.hat*hard);
  // Brightness is only let up once in a third of a second, however fast the drums are, so a snare roll never turns into a strobe.
  // Movement still follows every hit.
  const lit=Math.min(1,S.kick+S.snap);if(S.t-S.litAt>.36&&lit>S.glow+.05)S.litAt=S.t;S.glow=lit>S.glow&&S.t-S.litAt<.05?lit:Math.min(S.glow,Math.max(lit,S.glow*Math.exp(-dt/.2)));
  S.loud+=((on&&pk>.002?1:0)-S.loud)*q(.35);
  // Line the wave up with the previous one: try each start, keep the best match.
  let best=-1e9,at=0;for(let o=0;o<700;o+=4){let s=0;for(let k=0;k<64;k++)s+=mixd[o+k*20]*last[k];if(s>best){best=s;at=o}}
  let e=1e-6;for(let k=0;k<64;k++){const v=mixd[at+k*20];last[k]+=(v-last[k])*.5;e+=last[k]*last[k]}e=Math.sqrt(e);for(let k=0;k<64;k++)last[k]=last[k]/e*.5;
  if(!on)for(let k=0;k<64;k++)last[k]=Math.sin(k*.2);
  const s=lift/peakW;for(let i=0;i<512;i++){const p=at+i*2.5|0;S.wave[i]=mixd[p]*s}
}
// Goes at the top of every shader. QUAD covers the window with one triangle, and FS adds helpers:
// hash is a fixed random number, soft reads a picture without blocky edges, fin keeps bright colors from clipping and hides banding.
const H0=`#version 300 es
precision highp float;precision highp sampler2D;
`,QUAD=H0+`out vec2 uv;void main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);uv=p*.5+.5;gl_Position=vec4(p,0,1);}`;
const FS=H0+`in vec2 uv;out vec4 o;uniform vec2 res;uniform float t,dt;uniform vec3 c1,c2,c3;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec4 cub(float v){vec4 n=vec4(1.,2.,3.,4.)-v;vec4 s=n*n*n;float x=s.x,y=s.y-4.*s.x,z=s.z-4.*s.y+6.*s.x;return vec4(x,y,z,6.-x-y-z)/6.;}
vec4 soft(sampler2D T,vec2 p){vec2 ts=vec2(textureSize(T,0)),q=p*ts-.5,f=fract(q);q-=f;vec4 x=cub(f.x),y=cub(f.y);vec4 c=q.xxyy+vec2(-.5,1.5).xyxy,s=vec4(x.xz+x.yw,y.xz+y.yw),of=(c+vec4(x.yw,y.yw)/s)/ts.xxyy;float sx=s.x/(s.x+s.y),sy=s.z/(s.z+s.w);return mix(mix(texture(T,of.yw),texture(T,of.xw),sx),mix(texture(T,of.yz),texture(T,of.xz),sx),sy);}
vec3 fin(vec3 c){c=max(c,0.);c=c/(1.+max(max(c.r,c.g),c.b)*.22);return c+(hash(gl_FragCoord.xy+fract(t))-.5)/200.;}
`;
// Build a shader. full is one that colors the whole window.
function prog(vs,fs){const p=gl.createProgram();for(const[k,s]of[[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const h=gl.createShader(k);gl.shaderSource(h,s);gl.compileShader(h);if(!gl.getShaderParameter(h,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(h));gl.attachShader(p,h)}gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));p.u={};return p}
const full=fs=>prog(QUAD,FS+fs);
// A picture on the graphics card, and one that can also be drawn into.
function tex(w,h,f=gl.RGBA16F,filter=gl.LINEAR){const x=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,x);gl.texStorage2D(gl.TEXTURE_2D,1,f,w,h);for(const[k,v]of[[gl.TEXTURE_MIN_FILTER,filter],[gl.TEXTURE_MAG_FILTER,filter],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);return Object.assign(x,{w,h})}
function buf2(w,h){const x=tex(w,h);x.fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,x.fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,x,0);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);return x}
// Two copies of a picture: read the old one, write the new one, swap.
const pair=(w,h)=>{const p={a:buf2(w,h),b:buf2(w,h),w,h,flip(){[p.a,p.b]=[p.b,p.a]},drop(){for(const x of[p.a,p.b]){gl.deleteFramebuffer(x.fb);gl.deleteTexture(x)}}};return p};
// The colors in use, and the size of the window.
let PAL=[[0,0,0],[1,1,1],[1,1,1]],view=[0,0,1,1];
// Select a shader and hand it its inputs, whatever kind they are.
function use(p,u={}){gl.useProgram(p);let n=0;const all={t:S.t%1000,c1:PAL[0],c2:PAL[1],c3:PAL[2],...u};for(const k in all){const l=p.u[k]===undefined?p.u[k]=gl.getUniformLocation(p,k):p.u[k];const v=all[k];if(l===null)continue;
  if(v instanceof WebGLTexture){gl.activeTexture(gl.TEXTURE0+n);gl.bindTexture(gl.TEXTURE_2D,v);gl.uniform1i(l,n++)}else if(typeof v==='number')gl.uniform1f(l,v);else if(v instanceof Float32Array)gl.uniform4fv(l,v);else gl['uniform'+v.length+'fv'](l,v)}}
// Choose where to draw: into a picture, or the window. pass runs one full-window shader.
function into(d){if(d){gl.bindFramebuffer(gl.FRAMEBUFFER,d.fb);gl.viewport(0,0,d.w,d.h)}else{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(...view)}}
function pass(p,d,u){into(d);gl.disable(gl.BLEND);use(p,{res:d?[d.w,d.h]:[view[2],view[3]],...u});gl.drawArrays(gl.TRIANGLES,0,3)}
// Light adds up. put sends numbers to the graphics card as a picture.
const add=()=>{gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE)};
const put=(x,w,h,f,d)=>{gl.bindTexture(gl.TEXTURE_2D,x);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,f,gl.FLOAT,d)};

/* ---------- A real fluid ----------
   Sound pushes it at points. Where it goes after that is worked out by the fluid itself: it rolls, curls, collides and slows down. */
// The steps of the simulation, in the order they run:
//   splat  each jet pushes the liquid and adds color      curl, spin  keep the small swirls alive
//   div, pres, grad  stop the liquid from piling up        move        carry everything along with the flow
const F={
 move:full(`uniform sampler2D V,Q;uniform float asp,fade,cool;void main(){vec2 p=uv-dt*texture(V,uv).xy/vec2(asp,1.);o=texture(Q,p)*vec4(fade,cool,1,1);}`),
 curl:full(`uniform sampler2D V;void main(){vec2 e=1./res;float c=texture(V,uv+vec2(e.x,0)).y-texture(V,uv-vec2(e.x,0)).y-texture(V,uv+vec2(0,e.y)).x+texture(V,uv-vec2(0,e.y)).x;o=vec4(c*.5,0,0,1);}`),
 spin:full(`uniform sampler2D V,C,D;uniform float eps,lift;void main(){vec2 e=1./res;float l=abs(texture(C,uv-vec2(e.x,0)).x),r=abs(texture(C,uv+vec2(e.x,0)).x),b=abs(texture(C,uv-vec2(0,e.y)).x),a=abs(texture(C,uv+vec2(0,e.y)).x),c=texture(C,uv).x;vec2 g=vec2(a-b,l-r);g/=length(g)+1e-4;vec2 v=texture(V,uv).xy+g*c*eps*dt;v.y+=lift*texture(D,uv).x*dt;vec2 w=min(uv,1.-uv);v*=smoothstep(0.,.03,min(w.x,w.y))*.15+.85;o=vec4(clamp(v,-6.,6.),0,1);}`),
 div:full(`uniform sampler2D V;void main(){vec2 e=1./res;o=vec4(.5*(texture(V,uv+vec2(e.x,0)).x-texture(V,uv-vec2(e.x,0)).x+texture(V,uv+vec2(0,e.y)).y-texture(V,uv-vec2(0,e.y)).y),0,0,1);}`),
 pres:full(`uniform sampler2D P,D;void main(){vec2 e=1./res;o=vec4((texture(P,uv+vec2(e.x,0)).x+texture(P,uv-vec2(e.x,0)).x+texture(P,uv+vec2(0,e.y)).x+texture(P,uv-vec2(0,e.y)).x-texture(D,uv).x)*.25,0,0,1);}`),
 grad:full(`uniform sampler2D V,P;void main(){vec2 e=1./res;vec2 g=.5*vec2(texture(P,uv+vec2(e.x,0)).x-texture(P,uv-vec2(e.x,0)).x,texture(P,uv+vec2(0,e.y)).x-texture(P,uv-vec2(0,e.y)).x);o=vec4(texture(V,uv).xy-g,0,1);}`),
 splat:prog(H0+`uniform vec4 P[64],Q[64];uniform float asp;out vec2 k;out vec4 v;void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vec4 p=P[gl_InstanceID];k=c*2.4;v=Q[gl_InstanceID];gl_Position=vec4((p.xy+c*2.4*p.z/vec2(asp,1.))*2.-1.,0,1);}`,H0+`in vec2 k;in vec4 v;out vec4 o;void main(){o=v*exp(-dot(k,k));}`)};
class Fluid{
 constructor(w,h){const asp=w/h,sh=144,sw=Math.round(sh*asp),dh=Math.min(h,540),dw=Math.round(dh*asp);this.asp=asp;this.v=pair(sw,sh);this.p=pair(sw,sh);this.c=buf2(sw,sh);this.d=buf2(sw,sh);this.q=pair(dw,dh);this.P=new Float32Array(256);this.Q=new Float32Array(256);this.V=new Float32Array(256)}
 // Give the memory back.
 drop(){for(const x of[this.v,this.p,this.q])x.drop();for(const x of[this.c,this.d]){gl.deleteFramebuffer(x.fb);gl.deleteTexture(x)}}
 // n jets: P holds x, y, size. V holds the push. Q holds the color that comes out.
 step(dt,n,{drag=.4,fade=1,cool=.16,eps=14,lift=0}={}){const{v,p,q,c,d,asp}=this;
  add();gl.useProgram(F.splat);for(const[to,k]of[[v,this.V],[q,this.Q]]){into(to.a);add();use(F.splat,{'P[0]':this.P,'Q[0]':k,asp});gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n)}
  pass(F.curl,c,{V:v.a});pass(F.spin,v.b,{V:v.a,C:c,D:q.a,eps,lift,dt});v.flip();pass(F.div,d,{V:v.a});for(let i=0;i<22;i++){pass(F.pres,p.b,{P:p.a,D:d});p.flip()}pass(F.grad,v.b,{V:v.a,P:p.a});v.flip();
  pass(F.move,v.b,{V:v.a,Q:v.a,asp,dt,fade:Math.exp(-dt*drag),cool:Math.exp(-dt*drag)});v.flip();pass(F.move,q.b,{V:v.a,Q:q.a,asp,dt,fade:Math.exp(-dt/fade),cool:Math.exp(-dt/cool)});q.flip()}
}
/* ---------- Sail, Burn, Reactor and Plume ----------
   Each has step, which moves it on by dt seconds, and draw. drop gives its memory back. */
// Smooth a line of numbers by blending each with its neighbours.
const smooth=(a,r)=>{const o=new Float32Array(a.length);for(let i=0;i<a.length;i++){let s=0,n=0;for(let k=-r;k<=r;k++){const j=i+k;if(j<0||j>=a.length)continue;const w=1+Math.cos(Math.PI*k/(r+1));s+=a[j]*w;n+=w}o[i]=s/n}return o};

// Sail: a sheet of silk cut out of the song. Its front edge is the live wave; every earlier moment is still in the cloth, moving away.
const SAIL={bg:full(`void main(){vec2 p=uv;vec3 c=mix(c1*.35,c1*1.5,smoothstep(0.,1.,p.y));c+=c2*.30*exp(-dot((p-vec2(.62,.62))*vec2(1.1,2.2),(p-vec2(.62,.62))*vec2(1.1,2.2))*3.);o=vec4(fin(c),1);}`),
 cloth:prog(H0+`uniform sampler2D W;uniform float asp,off,flip;out vec3 n,wp;out vec4 k;out float age;const float NX=255.,NZ=110.;
 vec4 r(float x,float z){vec4 a=texelFetch(W,ivec2(int(clamp(x,0.,1.)*255.),int(clamp(z,0.,127.))),0),b=texelFetch(W,ivec2(min(int(clamp(x,0.,1.)*255.)+1,255),int(clamp(z,0.,127.))),0);return mix(a,b,fract(clamp(x,0.,1.)*255.));}
 vec4 at(float x,float z){float q=z+off,i=floor(q);return mix(r(x,i),r(x,i+1.),q-i);}
 vec3 pos(float x,float z){vec4 w=at(x,z);float a=z/NZ,h=w.x*(.52+.30*a);float X=(x*2.-1.);return vec3(X*(1.25+2.6*a)*asp,h*(1.+.5*a)*mix(.35,1.,step(0.,flip))-.56+a*1.95-(flip<0.?.30-.2*a:0.),-a*3.4);}
 void main(){int c=gl_VertexID,row=gl_InstanceID;float x=float(c>>1)/NX,z=float(row+(c&1))/NZ*(NZ-2.);vec3 p=pos(x,z),dx=pos(x+1./NX,z)-pos(x-1./NX,z),dz=pos(x,z+1.)-pos(x,max(0.,z-1.));n=normalize(cross(dz,dx));wp=p;k=at(x,z);age=z/NZ;float w=2.05-p.z;gl_Position=vec4(p.x*2./asp,p.y*2.,0.,w);gl_Position.w=w;}`,
 H0+`in vec3 n,wp;in vec4 k;in float age;out vec4 o;uniform vec3 c1,c2,c3;uniform float dim;void main(){vec3 N=normalize(n),V=normalize(vec3(0,.05,2.05)-wp);float f=1.-abs(dot(N,V));vec3 L=normalize(vec3(-.4,.8,.5));float s=pow(max(0.,abs(dot(N,normalize(L+V)))),38.);float edge=exp(-age*95.);vec3 c=mix(c2,c3,clamp(f*.8+k.z*.5,0.,1.))*(.035+.62*f*f*f+.08*k.y)+c3*s*(.12+.8*k.w)+c3*edge*(.16+1.5*k.w)+c2*k.w*(.12+.6*f*f)*exp(-age*2.2);o=vec4(c*(1.-age*.9)*(1.-smoothstep(.45,.97,age))*dim,1);}`)};
// d holds the last 128 moments of the wave, newest first, with how hard each one hit.
class Sail{constructor(){this.d=new Float32Array(256*128*4);this.x=tex(256,128,gl.RGBA32F,gl.NEAREST);this.cur=new Float32Array(256);this.acc=0}
 drop(){gl.deleteTexture(this.x)}
 step(dt){const w=smooth(S.wave,13),idle=1-S.loud,q=1-Math.exp(-dt/.014),d=this.d;for(let i=0;i<256;i++){const x=i/255,e=Math.sin(Math.PI*x)**.5,v=w[i*2]*(.62+.75*Math.min(1,S.kick+S.snap))*(.55+.45*e)+idle*.16*Math.sin(x*5+S.t*.7)*Math.sin(x*2.1-S.t*.43+1);this.cur[i]+=(v-this.cur[i])*q}
  const row=()=>{for(let i=0;i<256;i++){d[i*4]=this.cur[i];d[i*4+1]=S.lo;d[i*4+2]=S.mi;d[i*4+3]=Math.min(1.3,S.kick+S.snap*.8)}};this.acc+=dt*(34+60*Math.min(1,S.kick+S.snap));while(this.acc>=1){this.acc--;d.copyWithin(1024,0,256*127*4);row()}row();put(this.x,256,128,gl.RGBA,d)}
 draw(){pass(SAIL.bg,null,{});add();const asp=view[2]/view[3];for(const[flip,dim]of[[-1,.30],[1,1]]){use(SAIL.cloth,{W:this.x,asp,off:Math.max(0,this.acc-1),flip,dim});gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,512,108)}}}

// Burn: one beam of light, steered by the song's own wave, drawing onto a screen that keeps glowing. Bass throws the old light outward.
const BURN={fade:full(`uniform sampler2D Q;uniform float zoom,turn,asp,keep;void main(){vec2 p=(uv-.5)*vec2(asp,1.);float r=length(p);float a=turn*(1.-.8*r);p=mat2(cos(a),-sin(a),sin(a),cos(a))*p*(1.-zoom*(.35+r));vec2 q=p/vec2(asp,1.)+.5;vec2 e=.6/res;vec4 c=texture(Q,q)*.72+.07*(texture(Q,q+vec2(e.x,e.y))+texture(Q,q-vec2(e.x,e.y))+texture(Q,q+vec2(-e.x,e.y))+texture(Q,q+vec2(e.x,-e.y)));vec2 w=min(q,1.-q);o=c*keep*smoothstep(0.,.02,min(w.x,w.y));}`),
 beam:prog(H0+`uniform sampler2D W;uniform vec2 res;uniform float size,wid;out float s,b;
 float w(float i){return texelFetch(W,ivec2(int(clamp(i,0.,511.)),0),0).x;}
 vec2 at(float i){return vec2(w(i),w(i+34.))*size*.62*vec2(res.y/res.x,1.);}
 void main(){float i=float(gl_VertexID>>1)*.5,d=float(gl_VertexID&1)*2.-1.;vec2 lo=at(floor(i)),hi=at(floor(i)+1.),p=mix(lo,hi,fract(i)),a=at(floor(i)-1.),e=at(floor(i)+2.);vec2 T=normalize((mix(hi,e,fract(i))-mix(a,lo,fract(i)))*res+1e-4);float sp=length((hi-lo)*res);vec2 fromC=p*vec2(res.x/res.y,1.);b=smoothstep(.0,.42,length(fromC))/(.8+sp*.022*760./res.y)*smoothstep(0.,26.,i)*(1.-smoothstep(415.,443.,i));s=d;gl_Position=vec4(p+vec2(-T.y,T.x)*d*wid*2./res,0,1);}`,H0+`in float s,b;out vec4 o;uniform float hot;void main(){o=vec4(exp(-s*s*5.)*b*hot,0,0,1);}`),
 look:full(`uniform sampler2D Q;uniform float hit;void main(){float v=soft(Q,uv).x*(.75+1.5*hit),g=0.;for(int i=0;i<12;i++){float a=float(i)*2.4;g+=soft(Q,uv+vec2(cos(a),sin(a))*sqrt(float(i)+.5)*.011*vec2(res.y/res.x,1.)).x;}g*=(.75+1.5*hit)/12.;vec3 c=c1*.10+c1*3.*g+c2*1.25*pow(v,1.15)+c3*1.3*smoothstep(.45,1.7,v)*v;vec2 p=uv-.5;o=vec4(fin(c*(1.-.5*dot(p,p))),1);}`)};
// q is the glowing screen. z keeps it a readable size. push is how fast old light flies out.
class Burn{constructor(w,h){this.asp=w/h;const y=Math.min(h,720);this.q=pair(Math.round(y*this.asp),y);this.x=tex(512,1,gl.R32F,gl.NEAREST);this.z=2;this.push=0;this.cur=new Float32Array(512)}
 drop(){this.q.drop();gl.deleteTexture(this.x)}
 step(dt){const w=smooth(S.wave,14),idle=1-S.loud,k=1-Math.exp(-dt/.012);for(let i=0;i<512;i++)this.cur[i]+=(w[i]+idle*.34*Math.sin(i*.046+S.t*.5)*(1+.3*Math.sin(i*.0148-S.t))-this.cur[i])*k;put(this.x,512,1,gl.RED,this.cur);let m=0;for(const v of this.cur)m+=v*v;m=Math.sqrt(m/512);this.z+=((.62+.30*Math.min(1,m*2))/Math.max(.10,m)-this.z)*(1-Math.exp(-dt/.09));
  this.push+=((S.kick+S.snap*.7)*6-this.push)*(1-Math.exp(-dt/((S.kick+S.snap*.7)*6>this.push?.010:.09)));const q=this.q;
  pass(BURN.fade,q.b,{Q:q.a,zoom:dt*(.12+this.push*1.3),turn:dt*(.10+.9*S.mi-.8*S.snap),asp:this.asp,keep:Math.exp(-dt/.24)});q.flip();into(q.a);add();use(BURN.beam,{W:this.x,res:[q.w,q.h],size:this.z,wid:Math.max(2,q.h/210),hot:dt*60*(.30+.35*S.loud*S.mi+1.9*S.glow**1.5+.25*S.tick)});gl.drawArrays(gl.TRIANGLE_STRIP,0,1020*1)}
 draw(){pass(BURN.look,null,{Q:this.q.a,hit:S.glow})}}

// Reactor: five cores sharing one chamber of glowing liquid. The big one in the middle fires on the bass, and the four around it
// each listen to a higher part of the song. Their blasts meet, push against each other and mix.
// CORES: where each sits, how big its ring is, how many jets it has, and the first and last pitch it hears (of 64).
const CORES=[[.5,.5,.105,16,0,13],[.19,.73,.052,12,14,25],[.81,.27,.052,12,26,38],[.81,.73,.052,12,39,50],[.19,.27,.052,12,51,62]];
const REA={look:full(`uniform sampler2D Q;uniform vec4 e,C[5];uniform float asp;void main(){vec2 d=1.5/vec2(textureSize(Q,0));vec2 q=soft(Q,uv).xy;float v=q.x,gx=soft(Q,uv+vec2(d.x,0)).x-soft(Q,uv-vec2(d.x,0)).x,gy=soft(Q,uv+vec2(0,d.y)).x-soft(Q,uv-vec2(0,d.y)).x;vec3 n=normalize(vec3(-gx,-gy,.22+.1*v));float l=max(0.,dot(n,normalize(vec3(-.5,.7,.55)))),sp=pow(max(0.,dot(n,normalize(vec3(-.3,.5,.9)))),30.);float x=1.-exp(-v*1.5),ed=1.-exp(-length(vec2(gx,gy))*7./(v+.12)),fresh=smoothstep(.75,1.,x);vec3 c=c1*.10+c1*.8*smoothstep(0.,.4,x)*(.2+.6*l)+c2*ed*smoothstep(.02,.35,x)*(.08+.62*l)*(.55+.9*e.y)+mix(c2,c3,smoothstep(.2,1.4,q.y))*(1.-exp(-q.y*2.2))*(.45+1.3*l)+c3*sp*smoothstep(.1,.5,x)*.5;vec2 p=(uv-.5)*vec2(asp,1.);for(int i=0;i<5;i++){vec2 w=(uv-C[i].xy)*vec2(asp,1.);float m=length(w)/C[i].z;c+=c2*(.04+.5*C[i].w)*exp(-m*m*1.6)+c2*(.05+.30*C[i].w)*exp(-pow((m-.72)*9.,2.));}o=vec4(fin(c),1);}`)};
class Reactor{constructor(w,h){this.f=new Fluid(w,h);this.a=0;this.C=new Float32Array(20)}
 drop(){this.f.drop()}
 step(dt){const f=this.f;let n=0;this.a+=dt*(.12+.35*S.mi);CORES.forEach(([x,y,r,jets,from,to],k)=>{
   // A tall window has less room at the sides, so the outer cores move up and down instead.
   if(f.asp<1&&k){x=.5+(x-.5)*.75;y=.5+(y-.5)*1.25}
   const big=k?0:1,turn=(k%2?-1:1);let top=0;
   for(let i=0;i<jets;i++){const b=from+(i*5%jets)/(jets-1)*(to-from),j=b|0,fr=b-j,h=S.hit[j]*(1-fr)+S.hit[j+1]*fr,L=S.band[j]*(1-fr)+S.band[j+1]*fr,a=(i+.5)/jets*2*Math.PI+turn*this.a*(.5+.12*k),c=Math.cos(a),s=Math.sin(a),jag=.6+.4*Math.sin(i*2.399+this.a*3+k);top=Math.max(top,h);
    // Each jet pushes outward and a little sideways, so every core spins, neighbours in opposite directions.
    const F=dt*jag*(h*(big?330:235)+L*3),out=dt*(h*(big?20:17)+L*.7)+dt*(1-S.loud)*(big?.35:.5);
    f.P.set([x+c*r/f.asp,y+s*r,big?.030:.017,0],n*4);f.V.set([F*(c-turn*s*.8),F*(s+turn*c*.8),0,0],n*4);f.Q.set([out,dt*h*(big?34:38),0,0],n*4);n++}
   this.C.set([x,y,r,Math.min(1,top)],k*4)});
  f.step(dt,n,{drag:3.4,fade:.34,cool:.085,eps:20})}
 draw(){pass(REA.look,null,{Q:this.f.q.a,e:[S.lo,S.glow,0,0],asp:this.f.asp,'C[0]':this.C})}}

// Plume: glowing smoke rising in the dark. Bass blows up the middle, higher notes rise toward the sides.
// Fresh smoke burns brightest, then cools to the chosen color and thins out into black.
const PLU={look:full(`uniform sampler2D Q;uniform float hit;void main(){vec2 d=1.5/vec2(textureSize(Q,0));vec2 q=soft(Q,uv).xy;float v=q.x*.55+q.y*.5;
 vec2 g=vec2(soft(Q,uv+vec2(d.x,0)).x-soft(Q,uv-vec2(d.x,0)).x,soft(Q,uv+vec2(0,d.y)).x-soft(Q,uv-vec2(0,d.y)).x);
 float l=dot(normalize(vec3(-g,.10+.10*v)),normalize(vec3(-.45,.65,.6)))*.5+.5,edge=1.-exp(-length(g)*5./(v+.15)),x=1.-exp(-v*4.6),hot=1.-exp(-q.y*1.5);
 vec3 c=mix(c1*2.6,c2,smoothstep(0.,.75,x))*x*(.16+1.0*l*l+.75*edge)*(.8+.5*hit)+mix(c2,c3,smoothstep(.15,.95,hot))*hot*(.40+1.3*l);o=vec4(fin(c),1);}`)};
class Plume{constructor(w,h){this.f=new Fluid(w,h)}
 drop(){this.f.drop()}
 step(dt){const f=this.f,n=33;for(let i=0;i<n;i++){const m=Math.abs(i-16),b=2+m*3.6,k=b|0,fr=b-k,h=S.hit[k]*(1-fr)+S.hit[Math.min(63,k+1)]*fr,L=S.band[k]*(1-fr)+S.band[Math.min(63,k+1)]*fr,x=.5+(i-16)/16*.46,low=1-m/16;f.P.set([x,.045,.017+.030*low,0],i*4);
   // Hits throw the smoke up, held notes keep feeding it, and each jet leans outward so the cloud opens toward the sides.
   const F=dt*(h*(215+230*low)+L*(7+7*low));f.V.set([F*((i-16)/16*.30+.16*Math.sin(S.t*1.3+i*2.1)),F,0,0],i*4);f.Q.set([dt*(h*14+L*1.1)+dt*(1-S.loud)*1.6*(m<4),dt*h*40,0,0],i*4)}
  f.step(dt,n,{drag:1.85,fade:.60,cool:.13,eps:17,lift:.8})}
 draw(){pass(PLU.look,null,{Q:this.f.q.a,hit:S.glow})}}
/* ---------- Dust ----------
   Every speck has a place and a speed, kept on the graphics card. Each frame the song adds forces, and the specks move by themselves. */
// Places need finer numbers than colors do. FINE is whether this card can store them.
const FINE=!!gl.getExtension('EXT_color_buffer_float'),tex32=(w,h)=>{const x=tex(w,h,FINE?gl.RGBA32F:gl.RGBA16F,gl.NEAREST);x.fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,x.fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,x,0);return x};
const pair32=(w,h)=>{const p={a:tex32(w,h),b:tex32(w,h),w,h,flip(){[p.a,p.b]=[p.b,p.a]},drop(){for(const x of[p.a,p.b]){gl.deleteFramebuffer(x.fb);gl.deleteTexture(x)}}};return p};
// 163,840 specks, kept as a picture with one dot each. LIB is what every concept can use: random numbers, the bands, the wave and a swirling wind.
const PW=512,PH=320;
const LIB=`uniform sampler2D P,V,B,W;uniform float kick,snap,tick,lo,mi,hi,uk,us,ut,loud,sa,sb,mo,spin,asp;
float hs(uint n){n=n*747796405u+2891336453u;n=((n>>((n>>28u)+4u))^n)*277803737u;return float((n>>22u)^n)/4294967295.;}
vec2 bd(float x){float y=clamp(x,0.,1.)*63.,i=floor(y);return mix(texelFetch(B,ivec2(int(i),0),0).xy,texelFetch(B,ivec2(int(min(i+1.,63.)),0),0).xy,y-i);}
float wv(float i){float f=floor(i);return mix(texelFetch(W,ivec2(int(clamp(f,0.,511.)),0),0).x,texelFetch(W,ivec2(int(clamp(f+1.,0.,511.)),0),0).x,i-f);}
vec3 ball(float a,float b){float z=a*2.-1.,r=sqrt(1.-z*z);return vec3(cos(b*6.28318)*r,sin(b*6.28318)*r,z);}
mat2 R(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec3 g3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx)*2.-1.;}
vec3 vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(g3(i),g3(i+vec3(1,0,0)),f.x),mix(g3(i+vec3(0,1,0)),g3(i+vec3(1,1,0)),f.x),f.y),mix(mix(g3(i+vec3(0,0,1)),g3(i+vec3(1,0,1)),f.x),mix(g3(i+vec3(0,1,1)),g3(i+vec3(1,1,1)),f.x),f.y),f.z);}
vec3 curl(vec3 p){float e=.12;vec3 x=vn(p+vec3(e,0,0))-vn(p-vec3(e,0,0)),y=vn(p+vec3(0,e,0))-vn(p-vec3(0,e,0)),z=vn(p+vec3(0,0,e))-vn(p-vec3(0,0,e));return vec3(y.z-z.y,z.x-x.z,x.y-y.x)/(2.*e);}
`;
// Each one says what pushes a speck. h1 to h6 are its own fixed random numbers.
const KINDS={
// Shatter: today's mirrored figures, but made of loose dust. A hit really breaks them apart and they pull themselves back together.
shatter:{glow:.62,keep:.38,g:`vec3 fig(float k,float a,float b){float u=a*6.28318,w=b*6.28318;vec3 q;int n=int(k+.5);
 if(n==0){q=vec3(cos(u)*(.62+.2*cos(w)),sin(u)*(.62+.2*cos(w)),.2*sin(w));}
 else if(n==1){float s=b*2.-1.;q=vec3(cos(u)*(.18+.6*s*s),s*.95,sin(u)*(.18+.6*s*s));}
 else if(n==2){float s=u+floor(b*3.)*2.0944;q=vec3(sin(u*2.+floor(b*3.)*2.0944)*.75,sin(u*3.)*.72,cos(u)*.4);q+=.035*ball(fract(b*3.),fract(b*47.));}
 else if(n==3){q=ball(a,b)*.8;q*=.62+.38*abs(sin(q.x*6.)*sin(q.y*6.));}
 else if(n==4){float r=sqrt(b)*.9;q=vec3(cos(u)*r,sin(u)*r,.35*cos(r*9.));}
 else{float s=b*2.-1.;q=vec3(cos(u+s*4.)*.42,s*.95,sin(u+s*4.)*.42)+vec3(cos(u*3.)*.15,0,sin(u*3.)*.15);}
 return q;}
 vec3 home(){vec3 q=mix(fig(sa,h1,h2),fig(sb,h1,h2),mo);q.xz=R(spin)*q.xz;q.yz=R(.35*sin(spin*.7))*q.yz;q*=.78+.16*lo;return q;}`,
 f:`vec3 d=home()-p;acc=d*(210.+120.*h3)-v*(15.+7.*h4);
 vec3 away=normalize(p+vec3(0,0,.001)+.25*ball(h5,h6));float pick=step(h5,.35+.65*uk);v+=away*uk*pick*(4.+16.*h6*h6*h6);
 v+=us*step(.55,h3)*vec3(sign(p.x)*(2.+8.*h6),(h4-.5)*5.,0)*step(.2,abs(sin(p.y*22.+t)));v+=curl(p*3.+t*.2)*ut*.9;`},
// Orbit: every speck belongs to one pitch. Bass sits in the core, highs in the outer shells, and each only jumps when its own pitch sounds.
orbit:{glow:0.42,keep:.55,g:`vec3 home(){float s=floor(h1*22.)/22.;float r=.10+.92*pow(s,.85)+.012*(h2-.5);float a=h3*6.28318+t*(.55-.4*s)*(mod(floor(h1*22.),2.)<1.?1.:-1.);vec3 q=vec3(cos(a),sin(a),0)*r;q.yz=R(1.02+.35*sin(s*5.+t*.11))*q.yz;q.xy=R(.25*sin(t*.09)+s*.6)*q.xy;return q;}`,
 f:`float s=floor(h1*22.)/22.;vec2 e=bd(s*.96);vec3 q=home();float w=.5+.5*sin(h3*6.28318*(2.+floor(s*7.))+t*1.5);acc=(q-p)*(55.+90.*s)-v*(6.+5.*s);vec3 up=normalize(q+ball(h5,h6)*.7);acc+=up*e.y*(190.-60.*s)*w*(.35+h4);acc+=cross(q,vec3(0,.5,1.))*e.x*3.;`},
// Strand: the dust gathers on the song's own wave, drawn in space. Loose specks lag behind and trail off it.
strand:{glow:0.24,keep:.42,g:`vec3 home(){float i=20.+h1*420.;vec3 q=vec3(wv(i),wv(i+34.),wv(i+68.));q.xz=R(t*.16)*q.xz;q.yz=R(.4*sin(t*.11))*q.yz;return q*sa;}`,
 f:`float loose=h3*h3;vec3 q=home()+ball(h5,h6)*(.010+.22*loose*loose);acc=(q-p)*mix(520.,16.,sqrt(loose))-v*mix(38.,3.2,sqrt(loose));acc+=curl(p*2.6+t*.15)*loose*(1.2+7.*hi+5.*mi);v+=normalize(p+.3*ball(h6,h5))*uk*loose*4.5;`},
// Magnet: iron dust on the lines of a magnetic field. Every line is a pitch and swells when it sounds. A kick surges along all of them.
magnet:{glow:0.62,keep:.35,g:`vec3 home(){float L=floor(h1*15.),s=L/15.;vec2 e=bd(s*.95);float ph=floor(h2*12.)/12.*6.28318+s*1.3+t*.09;float th=.10+2.94*fract(h3+t*(.05+.03*s)*(1.+0.*e.x));float r=(.24+1.05*s+.10*e.x+.42*e.y)*sin(th)*sin(th);vec3 q=vec3(r*sin(th)*cos(ph),r*cos(th)*1.25,r*sin(th)*sin(ph));q.x+=sign(cos(ph))*.05;q.xy=R(.38+.22*sin(t*.13))*q.xy;return q*.95;}`,
 f:`vec3 q=home();acc=(q-p)*(420.-120.*h4)-v*(27.-6.*h4);float loose=step(.93,h4);acc+=loose*curl(p*3.+t*.2)*(3.+14.*mi);v+=normalize(q+1e-3)*uk*(.5+3.5*loose)*h5;v+=ball(h5,h6)*ut*.35;`}
};
// Build a concept's two shaders the first time it is shown: one works out speeds, the other moves the specks.
function ready(K){if(K.vel)return K;const SEED=`uint id=uint(gl_FragCoord.y)*${PW}u+uint(gl_FragCoord.x);h1=hs(id*6u);h2=hs(id*6u+1u);h3=hs(id*6u+2u);h4=hs(id*6u+3u);h5=hs(id*6u+4u);h6=hs(id*6u+5u);`,TOP=LIB+`float h1,h2,h3,h4,h5,h6;`+K.g;
 K.pos=full(TOP+`uniform float first;void main(){${SEED}ivec2 c=ivec2(gl_FragCoord.xy);vec4 p=texelFetch(P,c,0);p.xyz+=texelFetch(V,c,0).xyz*dt;if(first>.5)p=vec4(home(),1.);o=p;}`);
 K.vel=full(TOP+`void main(){${SEED}ivec2 c=ivec2(gl_FragCoord.xy);vec3 p=texelFetch(P,c,0).xyz,v=texelFetch(V,c,0).xyz,acc=vec3(0);${K.f}v+=acc*dt;float m=length(v);if(m>14.)v*=14./m;o=vec4(v,0);}`);return K}
// DOT draws the specks, brighter the faster they move. FADE dims the last frame to leave short trails. SHOW puts it on screen.
const DOT=prog(H0+`uniform sampler2D P,V;uniform float asp,px,glow;uniform vec3 c2,c3;out vec3 c;float hs(uint n){n=n*747796405u+2891336453u;n=((n>>((n>>28u)+4u))^n)*277803737u;return float((n>>22u)^n)/4294967295.;}
void main(){ivec2 q=ivec2(gl_VertexID%${PW},gl_VertexID/${PW});vec4 p=texelFetch(P,q,0);vec3 v=texelFetch(V,q,0).xyz;float s=hs(uint(gl_VertexID)*11u),w=2.6-p.z;float sp=length(v),big=pow(s,40.);gl_Position=vec4(p.x*2.45/asp,p.y*2.45,0,w);gl_PointSize=clamp((1.0+.55*s+big*1.7)*px*2.6/w,1.,6.);c=mix(c2,c3,clamp(.25+sp*.42+big,0.,1.))*glow*(.26+.62*min(sp*.42,1.5)+big*.9)*clamp(2.6/w,.4,2.2);}`,
 H0+`in vec3 c;out vec4 o;void main(){float d=length(gl_PointCoord-.5)*2.;o=vec4(c*(1.-smoothstep(.35,1.,d)),1);}`),
 FADE=full(`uniform sampler2D Q;uniform float keep;void main(){o=texture(Q,uv)*keep;}`),SHOW=full(`uniform sampler2D Q;uniform float hit;void main(){vec3 c=texture(Q,uv).rgb;vec2 p=uv-.5;c+=c1*.05*(1.-dot(p,p)*2.);o=vec4(fin(c*(1.+.35*hit)),1);}`);
// P and V: places and speeds. q: the picture being drawn into. sa, sb and mo: the old figure, the new one, and how far between them.
class Dust{constructor(k,w,h){this.K=ready(KINDS[k]);this.k=k;this.asp=w/h;this.P=pair32(PW,PH);this.V=pair32(PW,PH);this.q=pair(w,h);this.B=tex(64,1,gl.RG32F,gl.NEAREST);this.W=tex(512,1,gl.R32F,gl.NEAREST);this.bd=new Float32Array(128);this.cur=new Float32Array(512);this.first=1;this.pk=[0,0,0];this.sa=0;this.sb=2;this.mo=1;this.n=0;this.spin=0;this.z=1;this.wait=0}
 drop(){for(const x of[this.P,this.V,this.q])x.drop();gl.deleteTexture(this.B);gl.deleteTexture(this.W)}
 step(dt){const up=[S.kick,S.snap,S.tick].map((v,i)=>{const r=Math.max(0,v-this.pk[i]);this.pk[i]=v;return r});for(let i=0;i<64;i++){this.bd[i*2]=S.band[i];this.bd[i*2+1]=S.hit[i]}put(this.B,64,1,gl.RG,this.bd);
  const w=smooth(S.wave,10),kk=1-Math.exp(-dt/.014),idle=1-S.loud;let m=0;for(let i=0;i<512;i++){this.cur[i]+=(w[i]+idle*.4*Math.sin(i*.046+S.t*.4)-this.cur[i])*kk;m+=this.cur[i]**2}m=Math.sqrt(m/512);this.z+=((.42+.34*Math.min(1,m*2))/Math.max(.1,m)-this.z)*(1-Math.exp(-dt/.09));put(this.W,512,1,gl.RED,this.cur);
  // Shatter picks a new figure every few kicks, in the middle of the break, so the change is part of the hit.
  this.wait+=dt;if(this.k==='shatter'){if(up[0]>.25&&this.wait>1.1){this.wait=0;this.sa=this.sb;this.sb=(this.sb+1+(this.n++*2)%4)%6;this.mo=0}this.mo=Math.min(1,this.mo+dt*9)}this.spin+=dt*(.12+.55*S.mi+.9*S.snap);
  const u={P:this.P.a,V:this.V.a,B:this.B,W:this.W,kick:S.kick,snap:S.snap,tick:S.tick,lo:S.lo,mi:S.mi,hi:S.hi,uk:up[0],us:up[1],ut:up[2],loud:S.loud,sa:this.k==='strand'?this.z*.95:this.sa,sb:this.sb,mo:this.mo,spin:this.spin,asp:this.asp,first:this.first};
  const n=dt>.02?2:1;for(let i=0;i<n;i++){const e=i?{uk:0,us:0,ut:0}:{};pass(this.K.vel,this.V.b,{...u,...e,P:this.P.a,V:this.V.a,dt:dt/n});this.V.flip();pass(this.K.pos,this.P.b,{...u,...e,P:this.P.a,V:this.V.a,dt:dt/n});this.P.flip()}this.first=0;
  const q=this.q,cnt=Math.round(PW*PH*Math.min(1,Math.max(.22,q.w*q.h/900000))),keep=this.K.keep?Math.pow(this.K.keep,dt*60/1.6):0;pass(FADE,q.b,{Q:q.a,keep});q.flip();into(q.a);add();use(DOT,{P:this.P.a,V:this.V.a,asp:this.asp,px:Math.max(1,q.h/620),glow:(q.w*q.h/900000)*(PW*PH/cnt)*this.K.glow*(1-keep*.8)/Math.max(1,q.h/620)**2});gl.drawArrays(gl.POINTS,0,cnt)}
 draw(){pass(SHOW,null,{Q:this.q.a,hit:S.glow})}}

const dust=k=>class extends Dust{constructor(w,h){super(k,w,h)}};
const KIND={sail:Sail,burn:Burn,reactor:Reactor,plume:Plume,shatter:dust('shatter'),orbit:dust('orbit'),strand:dust('strand'),magnet:dust('magnet')};let live=null;
// One frame. L and R are the last 2,048 samples on each side, drums is what ears.js heard in them, on is whether anything is playing, and colors are dark, main, bright.
function draw(name,{dt,L,R,on,rate,sens,colors,w,h,drums}){
  inp[0].set(L);inp[1].set(R);S.rate=rate;dt=Math.max(.001,Math.min(.034,dt));hear(dt,on,sens,drums);
  // These need a deeper dark than the rest of the visualizers, so light has something to stand out against.
  PAL=colors.map(c=>c.map(v=>v/255));const[a,b,c]=PAL[0],k=Math.min(1,.36/Math.max(a,b,c,.01),.115/(.21*a+.72*b+.07*c+.001));PAL[0]=PAL[0].map(v=>v*k);
  // Start fresh when the visualizer or the window size changes, and free what the last one used.
  view=[0,0,w,h];if(!live||live.name!==name||live.w!==w||live.h!==h){live?.s.drop();live=null;live={name,w,h,s:new KIND[name](w,h)}}
  gl.disable(gl.DEPTH_TEST);// Liquid moved in one big step turns grainy, so a long frame is split in two.
  const n=live.s.f&&dt>.02?2:1;for(let i=0;i<n;i++)live.s.step(dt/n);live.s.draw();
  // Leave the canvas the way the other visualizers expect it.
  gl.disable(gl.BLEND);gl.activeTexture(gl.TEXTURE0);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
return{draw,free(){live?.s.drop();live=null},S};
};
