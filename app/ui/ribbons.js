/* Silk, Halo and Tide: slow, glowing scenes in the spirit of old handheld music players.
   The pictures are worked out per pixel on the graphics card. This file holds those programs and the listening behind them,
   and viz.js draws them. */
window.ribbons = (() => {
// Shared by all three. flow: a clock that runs faster in busy music. low, mid, high: how loud each part is against the
// song's own average, where .5 is normal. kick: 1 on a hit, then fading. prev: the last four seconds of sound, newest first.
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec2 res; uniform float time, flow, low, mid, high, kick; uniform vec3 c1, c2, c3; uniform sampler2D spec, prev; out vec4 o;
#define t time
#define dark (c1*.38)
float band(float x){ return texture(spec,vec2(clamp(x,.01,.99),.5)).r; }
// The sound s x 4 seconds ago: heavy push, mids, highs, kick. soft() is the same, blurred over a moment.
vec4 past(float s){float x=clamp(s,0.,1.)*255.,i=floor(x);return mix(texelFetch(prev,ivec2(i,0),0),texelFetch(prev,ivec2(min(i+1.,255.),0),0),x-i);}
vec4 soft(float s){vec4 v=vec4(0);for(int i=-3;i<=3;i++)v+=past(abs(s+float(i)*.009))*(4.-abs(float(i)));return v/16.;}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(hash(vec2(i,3.)),hash(vec2(i+1.,3.)),f)*2.-1.;}
vec3 sky(vec2 p){float g=smoothstep(-1.1,1.2,p.y+.35*sin(p.x*.6+t*.07)+.15*sin(t*.11));vec3 c=mix(dark*.55,mix(dark,(c2*.76),.55),g);return c+(c2*.76)*.28*exp(-dot(p-vec2(sin(t*.09)*.9,.45),p-vec2(sin(t*.09)*.9,.45))*1.1)*(.8+.35*mid);}
vec3 done(vec3 c,vec2 q){c*=1.-.35*dot(q,q)*.5;c=c/(1.+max(vec3(0),c-.75)*.55);return c+(hash(q*res+fract(t))-.5)/200.;}
`;
const programs = {
  // Silk: wide see-through ribbons that twist. Bass from the last moments travels outward along them.
  silk: HEAD + `void main(){vec2 q=gl_FragCoord.xy/res*2.-1.,p=vec2(q.x*res.x/res.y,q.y);vec3 c=sky(p);float ax=p.x+.25*sin(t*.13); ax=sqrt(ax*ax+.09)-.3; // Distance from the middle, rounded off so the ribbons never crease there.
vec4 e=soft(ax*.17);
for(int i=0;i<6;i++){float f=float(i),s=flow*(.34+.05*f)+f*1.7,sw=e.x*(.17+.03*f);float y=.12*(f-2.5)+.2*sin(p.x*(.85+.11*f)+s)+.09*sin(p.x*1.9-s*.7+f)+sw*sin(p.x*(1.5+.16*f)-s*1.1+f*2.1);
 float th=.03+(.15+.13*e.x)*sqrt(.025+pow(sin(p.x*(.62+.07*f)+s*.6+f*.9),2.)),d=(p.y-y)/th,a=abs(d),aa=2.5/(res.y*th);float in_=smoothstep(1.+aa,1.-aa,a);
 float rip=sin(d*(17.+f*2.)+p.x*3.+s)*.5+.5;vec3 tint=mix(c2,c3,.28+.12*f);float sheen=pow(max(0.,1.-abs(d-.55*sin(p.x*.8+s))),3.);
 c=mix(c,tint*(.55+.65*sheen),in_*(.10+.16*sheen));c+=tint*in_*(pow(a,9.)*.42+pow(rip,14.)*(.05+.3*e.z)*(1.-a*.5));c+=tint*.035*exp(-max(0.,a-1.)*2.6);}
for(int k=0;k<14;k++){float f=float(k);vec2 m=vec2(n1(f*3.1+flow*.09)*2.1,n1(f*7.7+flow*.07+40.)*.95);float r=length(p-m);c+=c3*(.0006+.0011*band(f/14.))/(r*r+.0006)*.22;}
o=vec4(done(c,q),1.);}`,
  // Halo: a ring woven from fine strands. Sound enters at the top and runs down both sides.
  halo: HEAD + `void main(){vec2 q=gl_FragCoord.xy/res*2.-1.,p=vec2(q.x*res.x/res.y,q.y);vec3 c=sky(p)*.62;float a=atan(p.x,p.y),r=length(p),m=.5-.5*cos(a);vec4 e=soft(m*.3);float s=flow*.42;
float tw=sin(a*2.+s)*.6+sin(a*3.-s*.8)*.4,wide=.10+.13*e.x,base=.56+.05*sin(a*3.+s*1.3)+.035*sin(a*5.-s)+e.x*.13-.05,px=1.6/res.y;vec3 g=vec3(0);
for(int i=0;i<30;i++){float f=float(i)/29.*2.-1.,b=band(abs(f)*.85);float R=base+f*wide*tw+.045*sin(a*4.+f*2.6+s*1.7)*(.4+e.y)+b*.03*sin(a*9.+f*9.-s*3.);float d=abs(r-R);float w=smoothstep(px*2.2,0.,d)*.30+.0016/(d+.006);g+=mix(c2,c3,.35+.5*abs(f))*w*(.45+.7*b);}
c+=g*(.5+.25*e.w);float in_=smoothstep(base+.02,base-.4,r);c+=mix(c2,c3,.3)*(.07+.1*low)*in_+c3*.05*kick*exp(-r*r*7.);c+=c2*.16*(.4+low)*exp(-abs(r-base)*5.5);
o=vec4(done(c,q),1.);}`,
  // Tide: glassy waves, one behind the other. Each hit enters at the right and rolls across.
  tide: HEAD + `void main(){vec2 q=gl_FragCoord.xy/res*2.-1.,p=vec2(q.x*res.x/res.y,q.y);float A=res.x/res.y;vec3 c=sky(p*vec2(1.,.8)-vec2(0.,.1));vec2 sun=vec2(.55*A*.6,.34+.04*sin(t*.2));float r=length(p-sun);c+=mix(c2,c3,.75)*(.32*exp(-r*r*9.)+.16*smoothstep(.27+.05*low,.24+.05*low,r))*(.7+.45*low);
for(int i=0;i<6;i++){float f=float(i),z=f/5.,sp=(.5+z*.7);vec4 e=soft((A-p.x)*(.24-.09*z)+(1.-z)*.05);float s=flow*sp+f*2.3;float y=.12-z*.86+(.075+.03*z)*sin(p.x*(1.5-.35*z)+s)+.035*sin(p.x*(3.1-.7*z)+s*1.6)+e.x*(.20+.14*z)*(.55+.45*sin(p.x*1.2+s*.8+f));
 float raw=y-p.y,aa=1.5/res.y,d=max(raw,0.);float in_=smoothstep(-aa,aa,raw);vec3 body=mix(mix(c2,c3,.30),dark*.6,smoothstep(0.,.55,d)*.92);float fold=.5+.5*sin(d*(26.-10.*z)-p.x*(1.6+.4*f)+s*1.4+2.*sin(p.x*.9+s));body+=c3*pow(fold,10.)*exp(-d*5.)*(.10+.30*e.z);
 float gl2=pow(.5+.5*sin(p.x*(1.1+.2*f)-s*1.2+d*5.+f),7.);body+=c3*gl2*.17*exp(-d*4.5);body+=c3*.10*exp(-abs(p.x-sun.x+.12*sin(d*22.+s*3.))*5.)*exp(-d*3.);
 c=mix(c,body,in_*(.62*exp(-d*1.9)+.16+.12*z));c+=mix(c2,c3,.6)*in_*exp(-d*16.)*(.10+.22*e.x)+c3*exp(-abs(raw)*200.)*(.10+.30*e.w+.12*(.5+.5*sin(p.x*1.4-s*1.7+f*2.)));}
o=vec4(done(c,q),1.);}`,
};
// LONG: moments of sound kept, 60 a second. trail: those moments, ready for the graphics card.
const LONG = 256, trail = new Float32Array(LONG * 4), now = { low: 0, mid: 0, high: 0, kick: 0, flow: 0 }, usual = [.25, .25, .25]; let push = 0, speed = 0, before = 0, carry = 0;
// Take in one frame of sound. bands: the 96 levels from viz.js. Everything eases in and out, so nothing jumps.
function hear(bands, dt) {
  // These values build on themselves, so one broken number would stay forever and leave the screen black. Start fresh instead.
  if (!(dt > 0)) dt = .016; if (![push, speed, before, carry, ...usual, ...Object.values(now)].every(Number.isFinite)) { push = speed = before = carry = 0; usual.fill(.25); trail.fill(0); for (const k in now) now[k] = 0; }
  const parts = [[2, 26], [26, 62], [62, 94]].map(([a, b], i) => {
    let s = 0; for (let k = a; k < b; k++) s += Math.max(0, bands[k] || 0) ** .588; s /= b - a;
    usual[i] += (Math.max(.12, s) - usual[i]) * (1 - Math.exp(-dt * .4)); return Math.min(1.3, s / usual[i] * .5); });
  const ease = (k, v, up, down) => { now[k] += (v - now[k]) * (1 - Math.exp(-dt * (v > now[k] ? up : down))); }, rise = Math.max(0, parts[0] - before); before = parts[0];
  ease('low', parts[0], 12, 3); ease('mid', parts[1], 10, 3); ease('high', parts[2], 16, 5); ease('kick', Math.min(1, rise * 4), 40, 4.5);
  // Big shapes follow a weight on a soft spring. It leans into a hit and settles without bouncing.
  speed += ((now.low + now.kick * .35 - push) * 38 - speed * 12.5) * dt; push += speed * dt; now.flow += dt * (.22 + now.mid * .55 + now.low * .35);
  carry += dt * 60; while (carry >= 1) { carry--; trail.copyWithin(4, 0, LONG * 4 - 4); trail.set([push, now.mid, now.high, now.kick], 0); }
  return now;
}
return { programs, hear, trail, LONG };
})();
