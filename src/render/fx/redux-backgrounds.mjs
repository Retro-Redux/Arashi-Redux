// SPDX-License-Identifier: GPL-2.0-only
// Decorative Redux backdrops. These never read or mutate the simulation, never
// invent a hazard, and never replace the real travel star layer. All texture and
// star positions are deterministic, with a dim central stage for the vectors.
import { fxClamp, fxRandom, fxCss } from './fxcore.mjs';
import { STUDY_MATERIALS, studyBlend } from './redux-materials.mjs';

export const STUDY_BACKGROUNDS=[
  ['black','Black'],
  ['depth','Atmospheric horizon'],
  ['stars','Deep-space starfield'],
  ['nebula','Nebula clouds'],
  ['aurora','Ion aurora'],
];
const BG_WIDTH=192,BG_HEIGHT=144, BG_TAU=2*Math.PI, BG_PHASES=4;
const bgSmooth=(a,b,x)=>{const t=fxClamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const bgGauss=(x,width)=>Math.exp(-((x/width)**2));
const bgHash=(x,y,seed)=>{
  let n=Math.imul(x+seed,374761393)^Math.imul(y-seed,668265263);
  n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;
};
function bgNoise(x,y,seed){
  const i=Math.floor(x),j=Math.floor(y),u=bgSmooth(0,1,x-i),v=bgSmooth(0,1,y-j);
  const a=bgHash(i,j,seed)*(1-u)+bgHash(i+1,j,seed)*u,b=bgHash(i,j+1,seed)*(1-u)+bgHash(i+1,j+1,seed)*u;
  return a*(1-v)+b*v;
}
function bgFractal(x,y,seed){
  let z=0,amp=.55;
  for(let n=0;n<4;n++){z+=amp*bgNoise(x,y,seed+n*13);x=x*2.04+3.7;y=y*2.04-1.1;amp*=.48;}
  return z;
}
const bgPalette=(style)=>{
  const m=STUDY_MATERIALS[style]||STUDY_MATERIALS.A;
  // In a background the accent colors are much darker than the field edges.
  return {cool:studyBlend(m.near,[30,67,145],.34),warm:studyBlend(m.far,[126,57,178],.24),highlight:studyBlend(m.third,m.near,.35)};
};
function bgStage(x,y){return .48+.52*bgSmooth(.16,1.12,Math.hypot(x*.87,y*.86));}
function bgTint(p,base,cool,warm,highlight){
  return [0,1,2].map(i=>Math.min(105,Math.max(0,base[i]+p.cool[i]*cool+p.warm[i]*warm+p.highlight[i]*highlight)));
}

// Normalized sample, x and y in -1..1, full (100%) background strength. The
// channel cap, plus the dark central attenuation, keeps even an intense backdrop
// well below the high-luminance player, projectile and text cores.
export function studyBackdropSample(kind,style,x,y,phase=0){
  if(kind==='black'||kind==='stars')return [0,0,0];
  const p=bgPalette(style),stage=bgStage(x,y);
  // Phase 0 is the original composition. Spatially varying phase offsets
  // let light/weather move within it instead of panning the entire image.
  const drift=(f,offset=0)=>Math.sin(phase*f+offset)-Math.sin(offset);
  if(kind==='depth'){
    // A planet-like atmospheric limb, sweeping from lower left to the right
    // edge. Airglow is soft, with no gameplay-like grid or discrete particles.
    const d=Math.hypot((x+.72)/1.86,(y-1.46)/1.44),h=d-1.12-.013*drift(1,x*1.7);
    const glow=bgGauss(h,.16),edge=bgGauss(h-.014,.039);
    const shadow=bgSmooth(-.22,-.01,h),side=bgGauss(x+.25,1.35);
    const top=bgGauss(x-.82-.17*drift(1),1.20)*bgGauss(y+.67,.54);
    const shimmer=1+.085*drift(1,x*3.8);
    return bgTint(p,[2,3,8],(.04+.18*glow*shadow+.21*edge*shimmer)*stage,(.025+.11*top)*stage,.045*side*edge*stage);
  }
  if(kind==='nebula'){
    // Domain-warped multiscale clouds. Two crossing wisps have different
    // colors and a carved-out dark stage; they are not a single radial glow.
    const n=bgFractal(x*3.1+6+.32*drift(1),y*3.1+2+.24*drift(1,Math.PI/2),73),warp=bgFractal(x*1.5+12-.23*drift(1,.8),y*1.5+4+.18*drift(1,2.1),93)-.48;
    const a=bgGauss(y+.54*x+.33+warp*.64+.065*drift(1,x*1.9),.34),b=bgGauss(y-.48*x-.48+warp*.48-.075*drift(1,1.4-x*1.8),.36);
    const ridges=bgSmooth(.27,.68,n),cloud=bgSmooth(.18,.67,n+warp*.14);
    const cool=(.036+.47*a*cloud)*stage,warm=(.027+.43*b*ridges)*stage;
    const high=.12*bgGauss(n-.63,.14)*(a*.72+b*.34)*stage;
    return bgTint(p,[1,2,5],cool,warm,high);
  }
  if(kind==='aurora'){
    // Long, translucent sheets of ion light at the periphery. The fine
    // suspended folds run along the sheets, never along a gameplay lane.
    const wave=(u,f,phase)=>Math.sin(u*f+phase);
    const n=bgFractal(x*4.0+7,y*3.2,223);
    const wr=wave(x,2.0,.7)*.20+wave(x,5.1,1.3)*.075+.105*drift(1,x*2.5+.4);
    const upper=y+.61-wr,lower=y-.72+wave(x,2.5,1.1)*.19+.079*drift(1,1.6-x*2.1);
    const fold=.50+.50*wave(x,15.0+n*3.3,y*1.5+.45*drift(1,x*1.4));
    const sheet=bgGauss(upper,.20)*(.45+.55*n),hem=bgGauss(upper-.075,.044);
    const second=bgGauss(lower,.24)*(.45+.55*n),seam=bgGauss(lower+.045,.05);
    return bgTint(p,[1,3,7],stage*(.035+.32*sheet+.18*hem),stage*(.025+.26*second+.11*seam),stage*(.16*hem*fold+.06*sheet));
  }
  return [0,0,0];
}

// Four bounded keyframes are generated once per style/treatment; the render
// path blends cached images, avoiding procedural math or allocations per frame.
// Canvas creation works on
// DOM canvases, OffscreenCanvas and native Node canvas checks. No web assets,
// external libraries at runtime, pixel reads on each frame, or game RNG.
const bgTextures=new Map();
function bgMakeCanvas(ctx,w,h){
  if(ctx.canvas?.ownerDocument){const c=ctx.canvas.ownerDocument.createElement('canvas');c.width=w;c.height=h;return c;}
  if(typeof OffscreenCanvas==='function')return new OffscreenCanvas(w,h);
  try{return new ctx.canvas.constructor(w,h);}catch{return null;}
}
function bgTextureFrames(ctx,kind,style){
  const key=kind+':'+style;
  if(bgTextures.has(key))return bgTextures.get(key);
  const frames=[];
  for(let n=0;n<BG_PHASES;n++){
    const c=bgMakeCanvas(ctx,BG_WIDTH,BG_HEIGHT);if(!c?.getContext)return null;
    const g=c.getContext('2d'),data=g.createImageData(BG_WIDTH,BG_HEIGHT),phase=n*BG_TAU/BG_PHASES;
    for(let y=0;y<BG_HEIGHT;y++)for(let x=0;x<BG_WIDTH;x++){
      const rgb=studyBackdropSample(kind,style,2*x/(BG_WIDTH-1)-1,2*y/(BG_HEIGHT-1)-1,phase),i=(y*BG_WIDTH+x)*4;
      data.data[i]=rgb[0];data.data[i+1]=rgb[1];data.data[i+2]=rgb[2];data.data[i+3]=255;
    }
    g.putImageData(data,0,0);frames.push(c);
  }
  bgTextures.set(key,frames);return frames;
}
const bgStars=(()=>{
  const r=fxRandom(0x79d65b1a);
  return Array.from({length:230},(_,i)=>{
    const z=r(),brightness=.38+.62*r()**1.4;
    return {x:r(),y:r(),z,brightness,phase:r()*BG_TAU,tint:r(),size:z>.91?2.25:z>.65?1.55:.9};
  });
})();
function bgDrawStars(ctx,style,w,h,strength,t,amount){
  const p=bgPalette(style);
  // This is a distant sky, not the animated projectiles or the original
  // travel stars: round/faint pinpoints, limited movement, no crosshairs or streaks.
  const count=Math.round((amount/100)*bgStars.length);
  for(let i=0;i<count;i++){
    const s=bgStars[i],d=.12+s.z*s.z,drift=(Math.sin(t*.23+s.phase)-Math.sin(s.phase))*d;
    const x=s.x*w+drift*w*.018,y=s.y*h+(Math.sin(t*.17+s.phase)-Math.sin(s.phase))*d*h*.009;
    const stage=bgStage(2*x/w-1,2*y/h-1);
    const c=studyBlend(studyBlend(p.cool,p.warm,s.tint),[220,226,245],.53+s.z*.18);
    // Only a minority of pinpoints slowly scintillate, with bounded
    // amplitude and different phases. Never blink or change the whole sky.
    const twinkle=s.z>.6?1+.055*(Math.sin(t*.85+s.phase)-Math.sin(s.phase)):1;
    const alpha=Math.min(.58,Math.sqrt(strength)*s.brightness*(.14+.86*stage)*(.68+.32*s.z)*1.1*twinkle);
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
    // Deliberately not the depth background plus invisible dots. Near-black
    // deep space, no atmospheric limb; 3 layers of visible, restrained stars.
    bgDrawStars(ctx,style,w,h,strength,t,detail);
  }else{
    const frames=bgTextureFrames(ctx,kind,style);
    if(frames){
      // Slow spatial morphs, synchronized to the real replay/game frame.
      // Each phase has its own shape; cross-fading opaque cached images over
      // black requires these two source-over weights to keep strength stable.
      const rate=kind==='depth'?.54:kind==='nebula'?.73:.93;
      const pos=((t*rate/BG_TAU*BG_PHASES)%BG_PHASES+BG_PHASES)%BG_PHASES;
      const i=Math.floor(pos),f=bgSmooth(0,1,pos-i),a=Math.sqrt(strength),b=a*f;
      const over=.035,rect=[-w*over,-h*over,w*(1+over*2),h*(1+over*2)];
      if(f<1){ctx.globalAlpha=a*(1-f)/(1-b);ctx.drawImage(frames[i],...rect);}
      if(b>0){ctx.globalAlpha=b;ctx.drawImage(frames[(i+1)%BG_PHASES],...rect);}
      ctx.globalAlpha=1;
    }
    // A nebula has only a handful of distant specks, not a second busy sky.
    if(kind==='nebula')bgDrawStars(ctx,style,w,h,strength*.58,t,detail*.22);
  }
  ctx.restore();
}
