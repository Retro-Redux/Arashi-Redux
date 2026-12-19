// SPDX-License-Identifier: GPL-2.0-only
// Procedural, presentation-only backdrops. The animation is a pure function of
// the supplied visual frame; it does not read the game RNG, tick or input.
import { fxClamp, fxRandom, fxCss } from './fxcore.mjs';
import { STUDY_MATERIALS, studyBlend } from './redux-materials.mjs';

export const STUDY_BACKGROUNDS=[
  ['black','Black'],
  ['depth','Atmospheric horizon'],
  ['stars','Deep-space starfield'],
  ['nebula','Nebula clouds'],
  ['aurora','Ion aurora'],
];
const BG_WIDTH=192,BG_HEIGHT=144,BG_TAU=2*Math.PI;
const BG_NOISE_W=256,BG_NOISE_H=128;
const bgSmooth=(a,b,x)=>{const t=fxClamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const bgGauss=(x,width)=>Math.exp(-((x/width)**2));
const bgWrap=x=>x-Math.floor(x);
const bgHash=(x,y,seed)=>{
  let n=Math.imul(x+seed,374761393)^Math.imul(y-seed,668265263);
  n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;
};
// Wrap the lattice, not the finished picture. Clouds can flow indefinitely
// from one edge to the other without a hard seam or a backwards pan.
function bgPeriodicNoise(u,v,frequency,seed){
  const x=u*frequency,y=v*frequency,i=Math.floor(x),j=Math.floor(y);
  const a=bgSmooth(0,1,x-i),b=bgSmooth(0,1,y-j),mask=frequency-1;
  const q=bgHash(i&mask,j&mask,seed)*(1-a)+bgHash((i+1)&mask,j&mask,seed)*a;
  const r=bgHash(i&mask,(j+1)&mask,seed)*(1-a)+bgHash((i+1)&mask,(j+1)&mask,seed)*a;
  return q*(1-b)+r*b;
}
let bgNoiseFields;
function bgCloudFields(){
  if(bgNoiseFields)return bgNoiseFields;
  bgNoiseFields=[73,223,93].map(seed=>{
    const map=new Float32Array(BG_NOISE_W*BG_NOISE_H);
    for(let j=0;j<BG_NOISE_H;j++)for(let i=0;i<BG_NOISE_W;i++){
      let z=0,amp=.53;
      for(let k=0;k<5;k++){
        z+=amp*bgPeriodicNoise(i/BG_NOISE_W,j/BG_NOISE_H,4<<k,seed+k*19);
        amp*=.50;
      }
      map[j*BG_NOISE_W+i]=z;
    }
    return map;
  });
  return bgNoiseFields;
}
function bgReadCloud(map,u,v){
  const x=u*BG_NOISE_W,y=v*BG_NOISE_H,i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
  const x0=i&(BG_NOISE_W-1),x1=(i+1)&(BG_NOISE_W-1);
  const y0=(j&(BG_NOISE_H-1))*BG_NOISE_W,y1=((j+1)&(BG_NOISE_H-1))*BG_NOISE_W;
  return (map[y0+x0]*(1-a)+map[y0+x1]*a)*(1-b)+(map[y1+x0]*(1-a)+map[y1+x1]*a)*b;
}
const bgPalette=style=>{
  const m=STUDY_MATERIALS[style]||STUDY_MATERIALS.A;
  return {cool:studyBlend(m.near,[30,67,145],.34),warm:studyBlend(m.far,[126,57,178],.24),highlight:studyBlend(m.third,m.near,.35)};
};
function bgStage(x,y){return .48+.52*bgSmooth(.16,1.12,Math.hypot(x*.87,y*.86));}
function bgTint(p,base,cool,warm,highlight,out,i=0){
  for(let k=0;k<3;k++)out[i+k]=Math.min(105,Math.max(0,base[k]+p.cool[k]*cool+p.warm[k]*warm+p.highlight[k]*highlight));
}
const bgDepthBase=[2,3,8],bgCloudBase=[1,2,5],bgAuroraBase=[1,3,7];
function bgSample(kind,p,x,y,t,stage,out,i=0){
  if(kind==='depth'){
    // The planet stays still. Broad travelling illumination and two softer
    // atmospheric bands follow its actual curved limb, not the whole screen.
    const dx=(x+.72)/1.86,dy=(y-1.46)/1.44;
    const h=Math.sqrt(dx*dx+dy*dy)-1.12;
    const wave=.018*Math.sin(x*4.4-t*1.35);
    const drift=.5+.5*Math.sin(x*5.8-t*1.7+.8*Math.sin(x*2.3-t*.34));
    const eddy=.5+.5*Math.sin(x*2.8-t*.95+1.3);
    const glow=bgGauss(h-wave,.16),edge=bgGauss(h-.014-wave,.045);
    const outer=bgGauss(h-.094-wave*.8,.034),shadow=bgSmooth(-.22,-.01,h);
    const sky=bgGauss(x-.72+.23*Math.sin(t*.37),1.2)*bgGauss(y+.67,.54);
    bgTint(p,bgDepthBase,(.035+.17*glow*shadow+(.12+.22*drift)*edge+.075*outer*eddy)*stage,
      (.021+.105*sky+.055*outer*drift)*stage,(.045+.07*eddy)*edge*stage,out,i);
    return;
  }
  if(kind==='nebula'){
    // Independent advected density fields, with a travelling turbulence field
    // warping the sampling coordinates. The cloud shapes themselves translate,
    // shear and reform; no static texture is merely cross-faded or moved.
    const [cloud,far,turbulence]=bgCloudFields();
    const u=x*.39+.50-t*.090,v=y*.35+.48;
    const v2=y*.37+.21+t*.004,u2=x*.35+.12-t*.051;
    const curl=bgReadCloud(turbulence,x*.33+.3-t*.062,y*.31+.2+t*.023)-.50;
    const shear=.038*Math.sin(y*4.3+t*.63);
    const warp=.064*Math.sin(x*3.1-t*.74+y*3.6);
    const n=bgReadCloud(cloud,u+curl*.17+shear,v+warp+curl*.13);
    const m=bgReadCloud(far,u2-curl*.14-shear*.68,v2-warp*.72);
    // The broad cloud streams also curl around each other whilst their
    // fine structures drift steadily across the window at different speeds.
    const band=.19*Math.sin(BG_TAU*(u*.84+.11))+.105*Math.sin(BG_TAU*(u*1.34+.21));
    const band2=.20*Math.sin(BG_TAU*(u2*.91+.43))+.095*Math.sin(BG_TAU*(u2*1.45+.20));
    const a=bgGauss(y+.32+band+curl*.48,.39),b=bgGauss(y-.47+band2-curl*.34,.37);
    const cloud1=bgSmooth(.23,.68,n),cloud2=bgSmooth(.26,.69,m);
    const high=.15*a*bgSmooth(.48,.73,n)+.045*b*bgSmooth(.51,.73,m);
    bgTint(p,bgCloudBase,(.027+.60*a*cloud1)*stage,(.024+.49*b*cloud2)*stage,high*stage,out,i);
    return;
  }
  if(kind==='aurora'){
    // Continuous travelling waves, moving curtain folds and independent
    // upper/lower speeds. Broad diffuse bands, not gameplay-shaped lines.
    const upper=y+.62-.19*Math.sin(x*2.5-t*1.16+.7)-.083*Math.sin(x*5.7+t*.78+1.3);
    const lower=y-.73+.18*Math.sin(x*2.8+t*.83+1.1)+.064*Math.sin(x*5.4-t*.63);
    const fold=.50+.50*Math.sin(x*20.5-t*1.72+1.2*Math.sin(x*3.7+t*.61)+y*1.6);
    const fold2=.50+.50*Math.sin(x*13.1+t*1.15+Math.sin(x*4.1-t*.60));
    const breadth=.17+.045*(.5+.5*Math.sin(x*3.9-t*.75));
    const sheet=bgGauss(upper,breadth)*(.62+.38*fold);
    const hem=bgGauss(upper-.052,.049);
    const second=bgGauss(lower,.21)*(.68+.32*fold2),seam=bgGauss(lower+.043,.056);
    bgTint(p,bgAuroraBase,stage*(.025+.31*sheet+.24*hem),
      stage*(.025+.27*second+(.08+.09*fold2)*seam),
      stage*(.13*hem*fold+.055*sheet),out,i);
    return;
  }
  out[i]=out[i+1]=out[i+2]=0;
}
// The same sampler drives both tests and the displayed low-resolution canvas.
// t is elapsed animation time in seconds (already scaled by motion strength).
export function studyBackdropSample(kind,style,x,y,t=0){
  const result=[0,0,0];
  bgSample(kind,bgPalette(style),x,y,t,bgStage(x,y),result);
  return result;
}

const bgTextures=new Map();
const bgStages=Float32Array.from({length:BG_WIDTH*BG_HEIGHT},(_,i)=>
  bgStage(2*(i%BG_WIDTH)/(BG_WIDTH-1)-1,2*Math.floor(i/BG_WIDTH)/(BG_HEIGHT-1)-1));
const bgXs=Float32Array.from({length:BG_WIDTH},(_,i)=>2*i/(BG_WIDTH-1)-1);
const bgYs=Float32Array.from({length:BG_HEIGHT},(_,i)=>2*i/(BG_HEIGHT-1)-1);
function bgMakeCanvas(ctx,w,h){
  if(ctx.canvas?.ownerDocument){const c=ctx.canvas.ownerDocument.createElement('canvas');c.width=w;c.height=h;return c;}
  if(typeof OffscreenCanvas==='function')return new OffscreenCanvas(w,h);
  try{return new ctx.canvas.constructor(w,h);}catch{return null;}
}
function bgTextureAt(ctx,kind,style,t){
  const key=kind+':'+style;
  let entry=bgTextures.get(key);
  if(!entry){
    const c=bgMakeCanvas(ctx,BG_WIDTH,BG_HEIGHT);if(!c?.getContext)return null;
    const g=c.getContext('2d'),data=g.createImageData(BG_WIDTH,BG_HEIGHT);
    for(let i=3;i<data.data.length;i+=4)data.data[i]=255;
    entry={c,g,data,p:bgPalette(style),last:null};bgTextures.set(key,entry);
  }
  // Reuse one small image buffer per material/effect. No fresh noise fields,
  // canvas allocations, per-pixel object allocation, or pixel readback per frame.
  if(entry.last!==t){
    const {g,data,p}=entry,pixels=data.data;
    for(let y=0;y<BG_HEIGHT;y++)for(let x=0;x<BG_WIDTH;x++){
      const j=y*BG_WIDTH+x;
      bgSample(kind,p,bgXs[x],bgYs[y],t,bgStages[j],pixels,j*4);
    }
    g.putImageData(data,0,0);entry.last=t;
  }
  return entry.c;
}
const bgStars=(()=>{
  const r=fxRandom(0x79d65b1a);
  return Array.from({length:230},()=>{
    const z=r(),brightness=.38+.62*r()**1.4;
    return {x:r(),y:r(),z,brightness,phase:r()*BG_TAU,tint:r(),size:z>.91?2.25:z>.65?1.55:.9};
  });
})();
function bgDrawStars(ctx,style,w,h,strength,t,amount){
  const p=bgPalette(style),count=Math.round((amount/100)*bgStars.length);
  for(let i=0;i<count;i++){
    const s=bgStars[i],d=s.z*s.z;
    // Independent continuous depth-dependent drift. The gentle edge fade
    // removes the visual discontinuity as a star leaves one side and wraps.
    const u=bgWrap(s.x-t*(.009+.058*d)),x=u*w;
    const y=(s.y+(Math.sin(t*.22+s.phase)-Math.sin(s.phase))*.012*(.2+d))*h;
    const edge=bgSmooth(0,.024,Math.min(u,1-u));
    const stage=bgStage(2*x/w-1,2*y/h-1);
    const c=studyBlend(studyBlend(p.cool,p.warm,s.tint),[220,226,245],.53+s.z*.18);
    const twinkle=s.z>.6?1+.055*(Math.sin(t*.85+s.phase)-Math.sin(s.phase)):1;
    const alpha=Math.min(.58,Math.sqrt(strength)*s.brightness*(.14+.86*stage)*(.68+.32*s.z)*1.1*twinkle)*edge;
    const size=s.size*(.80+.20*stage);
    if(s.z>.91&&stage>.76){
      ctx.fillStyle=fxCss(c,alpha*.14);ctx.beginPath();ctx.arc(x,y,size*1.65,0,BG_TAU);ctx.fill();
    }
    ctx.fillStyle=fxCss(c,alpha);ctx.beginPath();ctx.arc(x,y,Math.max(.32,size*.68),0,BG_TAU);ctx.fill();
  }
}

export function drawStudyBackground(ctx,style,o,{w=640,h=480,frame=0}={}){
  const kind=o.background,strength=fxClamp((o.backgroundStrength??45)/100,0,1);
  if(!strength||kind==='black'||!STUDY_BACKGROUNDS.some(([k])=>k===kind))return;
  const motion=o.motion&&!o.reduced?fxClamp((o.backgroundMotion??35)/100,0,1):0,t=frame/20*motion;
  const detail=fxClamp(o.backgroundDetail??65,0,100);
  ctx.save();
  if(kind==='stars'){
    bgDrawStars(ctx,style,w,h,strength,t,detail);
  }else{
    const tex=bgTextureAt(ctx,kind,style,t);
    if(tex){
      ctx.globalAlpha=Math.sqrt(strength);ctx.drawImage(tex,0,0,w,h);ctx.globalAlpha=1;
    }
    if(kind==='nebula')bgDrawStars(ctx,style,w,h,strength*.58,t,detail*.22);
  }
  ctx.restore();
}
