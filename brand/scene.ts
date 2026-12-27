// The moving background: water behind every page, and a desert storm behind members' episodes.
// It is a small program for the graphics chip. T moves the water, S the sand, M goes from water (0) to storm (1),
// L from night (0) to day (1), and D holds up to four drops: across, up, age in seconds, and whether it is there.
// The line with .133 stops wave crests and blown sand from getting too bright for the words on top at night.
// The still colours behind it, for phones that can't draw it, are --sky in theme.css.
export const scene = `precision highp float;
uniform vec2 R;uniform float T,M,S,L;uniform vec4 D[4];
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n(p);p=p*2.03+17.;a*=.5;}return s;}
vec3 water(vec2 p,float gl0){
  float y=p.y;
  vec3 c=mix(vec3(.30,.33,.25),vec3(.17,.21,.17),smoothstep(.72,1.,y));
  c=mix(c,vec3(.55,.45,.23),.62*exp(-pow((y-.80)*9.,2.))*(.6+.4*sin(p.x*2.+T*.11)));
  for(int i=0;i<6;i++){
    float f=float(i),k=2.3+f*.35,b=.80-f*.145;
    float e=b+(.020+.004*f)*sin(p.x*k+T*(.34+.05*f)+f*1.9)+.010*sin(p.x*k*2.1-T*.27+f*4.1)+.012*sin(T*.22+f*1.3);
    vec3 a=mix(vec3(.06,.42,.62),vec3(.03,.38,.45),smoothstep(0.,3.,f));
    a=mix(a,vec3(.13,.24,.19),smoothstep(3.,5.,f));
    a=mix(a,vec3(.34,.36,.22),.42*(.5+.5*sin(p.x*1.6+f*1.1+T*.09))*(1.-f/7.));
    float d=e-y;
    a*=.80+.26*exp(-d*13.);
    a+=vec3(.14,.12,.07)*exp(-pow(d*130.,2.))*(.5+.5*sin(p.x*3.+f*2.+T*.16));
    c=mix(c,a,smoothstep(-.0025,.0035,d));
  }
  return c*.87+gl0*vec3(.13,.12,.08);
}
vec3 sand(vec2 p){
  float y=p.y;
  vec2 q=vec2(p.x*1.1-S*.10,y*2.6+.12*sin(p.x*2.+S*.08));
  float w=fb(q+vec2(0.,S*.015)),d=fb(q*vec2(1.6,2.4)+w*1.7+vec2(-S*.13,0.));
  vec3 c=mix(vec3(.44,.35,.11),vec3(.22,.25,.19),smoothstep(.05,1.,y));
  c=mix(c,vec3(.53,.43,.20),smoothstep(.38,.85,d)*.62);
  c=mix(c,vec3(.22,.20,.10),smoothstep(.55,.18,d)*.40);
  for(int i=0;i<3;i++){
    float f=float(i),b=.30-f*.10;
    float e=b+.05*sin(p.x*(1.7+f*.5)+f*2.2+.6)+.018*sin(p.x*4.1+f*3.);
    float z=e-y;vec3 a=mix(vec3(.47,.37,.13),vec3(.22,.18,.05),f/2.2);
    a*=.86+.24*exp(-z*16.);
    c=mix(c,a,smoothstep(-.003-.03*d,.004,z)*.86);
    c+=vec3(.14,.11,.05)*exp(-abs(z+.012)*46.)*smoothstep(.40,.75,fb(vec2(p.x*5.-S*.45,y*13.+f*9.)));
  }
  float g=n(vec2(p.x*34.-S*2.2,y*230.+3.*sin(p.x*3.)));
  return c*.92+vec3(.09,.07,.03)*smoothstep(.86,.98,g)*smoothstep(.35,.7,d);
}
void main(){
  vec2 u=gl_FragCoord.xy/R,p=vec2(gl_FragCoord.x/R.y*1.9,u.y);float s=0.;
  for(int i=0;i<4;i++){if(D[i].w>0.){vec2 v=gl_FragCoord.xy/R.y-D[i].xy;float r=length(v),a=D[i].z,x=r-a*.20;float k=sin(x*150.)*exp(-x*x*900.)*exp(-a*1.9)*smoothstep(0.,.08,a);p+=v/(r+.001)*k*.016;s+=k;}}
  vec3 c=M<=.001?water(p,s):M>=.999?sand(p):mix(water(p,s),sand(p),smoothstep(.2,.8,M+(fb(p*4.)-.5)*.5*(1.-abs(M*2.-1.))));
  float g=dot(c*c,vec3(.213,.715,.072));c*=mix(min(1.,sqrt(.133/max(g,.001))),1.,L);
  c=mix(c,vec3(.65)+c*.58,L);
  gl_FragColor=vec4(c+(h(gl_FragCoord.xy)-.5)/200.,1.);
}`;

/** The pictures made for shows without a cover: sky, then three waves. Members' shows get the dunes. */
export const covers = {
  moon: "#cdb166",
  sea: [["#414b3b", "#1a8fcb", "#0f6f93", "#1d4a4a"], ["#0e4f78", "#4fb6e6", "#1787b8", "#12506a"], ["#615116", "#2a9ccf", "#0f7a86", "#2c4a3a"], ["#255a55", "#7cc3e6", "#2788b4", "#174e66"]],
  dunes: [["#414b3b", "#a98d45", "#7d6726", "#4a3d10"], ["#615116", "#b89a52", "#86702c", "#4f4212"], ["#35524f", "#a08440", "#6f5b1c", "#43380f"]],
};
