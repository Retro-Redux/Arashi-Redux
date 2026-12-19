// SPDX-License-Identifier: GPL-2.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { M6A_SEQUENCES } from '../src/lab/m6a-scenes.mjs';
import { studyStep, studyTransitionPoint, studyClosedPaths, studyEnemyModel, STUDY_DEFAULTS, STUDY_LOOKS, STUDY_TRAIL_MODES, STUDY_ENEMY_KINDS } from '../src/render/fx/redux-study.mjs';
import { ReduxStudySession } from '../src/lab/redux-study.mjs';
import { DEPTH } from '../src/core/grid.mjs';
import { build } from '../tools/build.mjs';
const data=JSON.parse(readFileSync(new URL('../src/data/arashi-data.json',import.meta.url)));
test('every replay stays identical with and without instrumentation',()=>{
  const kinds=new Set();let crackCount=0,impactCount=0,breakCount=0;
  for(const seq of Object.values(M6A_SEQUENCES)){
    const a=seq.make(data),b=seq.make(data);
    for(let t=0;t<seq.steps;t++){
      a.step();const trace=studyStep(b);
      assert.deepEqual(b.game.snapshot(),a.game.snapshot());
      assert.deepEqual(b.game.dl,a.game.dl);
      assert.deepEqual(b.game.events,a.game.events);
      assert.deepEqual(b.game.sounds,a.game.sounds);
      for(const d of trace.actors){
        kinds.add(d.kind);
        assert.deepEqual(d.lines,b.game.dl.lines.slice(d.start,d.end));
        assert.equal(Object.hasOwn(b.game,'drawFlipper'),false);
      }
      crackCount+=trace.births.filter(e=>e.kind==='crack').length;
      impactCount+=trace.births.filter(e=>e.kind==='impact').length;
      breakCount+=trace.breaks.length;
    }
  }
  for(const k of ['Flipper','Tanker','Spiker','Fuseball','Pulsar','Plasma','Player','Shot'])assert(kinds.has(k),k);
  assert(crackCount>0);assert(impactCount>0);assert(breakCount>0);
});
test('closed polygons use only actual closed outlines',()=>{
  const triangle=[0,0,5,0,1,5,0,3,3,1,3,3,0,0,1];
  assert.equal(studyClosedPaths(triangle).length,1);
  assert.equal(studyClosedPaths(triangle.slice(0,10)).length,0);
});
test('seeking reproduces the same effect history and raw state',()=>{
  const s=new ReduxStudySession(data,'d131-zap-dense');s.seek(147);
  const snap=JSON.stringify({game:s.game.snapshot(),trace:s.trace,sparks:s.renderers.A.particles,trails:s.renderers.C.trail});
  s.seek(12);s.seek(147);
  assert.equal(JSON.stringify({game:s.game.snapshot(),trace:s.trace,sparks:s.renderers.A.particles,trails:s.renderers.C.trail}),snap);
});
test('owner-approved lab defaults',()=>{
  assert.deepEqual([STUDY_DEFAULTS.energy,STUDY_DEFAULTS.lines,STUDY_DEFAULTS.surfaces,STUDY_DEFAULTS.halo,STUDY_DEFAULTS.activity],[95,125,135,50,70]);
  for(const k of ['lane','object','details','motion','depthWeight','rimAlerts','enemyAnim','hitFeedback','evolve'])assert.equal(STUDY_DEFAULTS[k],true);
  assert.deepEqual([STUDY_DEFAULTS.shot,STUDY_DEFAULTS.debris,STUDY_DEFAULTS.trails],['streak','spray','subtle']);
});
test('standalone study and previous lab match build',()=>{
  for(const name of ['dist/redux-study.html','dist/m6a-lab.html'])assert.equal(build(name),readFileSync(new URL('../'+name,import.meta.url),'utf8'));
});

test('all six original enemy draw classes have bespoke finite silhouette models',()=>{
  const seen=new Set(),variants=new Map();
  for(const seq of Object.values(M6A_SEQUENCES)){
    const driver=seq.make(data);
    for(let t=0;t<seq.steps;t++){
      const trace=studyStep(driver);
      for(const actor of trace.actors){
        const before=JSON.stringify(actor),model=studyEnemyModel(actor,driver.game.grid);
        assert.equal(JSON.stringify(actor),before);
        if(!model)continue;
        assert(STUDY_ENEMY_KINDS.includes(actor.kind));
        assert(model.parts.length>=2);
        assert(model.parts.every(p=>p.points.every(q=>q.every(Number.isFinite))));
        assert(model.center.every(Number.isFinite));
        if(!seen.has(actor.kind))variants.set(actor.kind,model.parts.map(p=>p.points.length).join(','));
        seen.add(actor.kind);
      }
    }
  }
  assert.deepEqual([...seen].sort(),[...STUDY_ENEMY_KINDS].sort());
  assert.equal(new Set(variants.values()).size,6,'each class has a distinct topology');
});
test('D removed; redesigned silhouettes and muted, short trails are the defaults',()=>{
  assert.deepEqual(Object.keys(STUDY_LOOKS),['A','B','C']);
  assert.equal(STUDY_DEFAULTS.enemyDesign,'redux');
  assert.equal(STUDY_DEFAULTS.trails,'subtle');
  assert(STUDY_TRAIL_MODES.subtle.life<=4);
  assert(STUDY_TRAIL_MODES.subtle.alpha<.06);
  assert(STUDY_TRAIL_MODES.long.life<=8);
});

test('travel layers capture the real emitted stars, both moving fields and exact projected borders',()=>{
  const counts={fieldRide:0,flyGrid:0,stars:0};let arrival=0,oldGridFrame=false;
  for(const name of ['l1-early','d129-transition']){
    const s=new ReduxStudySession(data,name);
    if(name==='l1-early')assert(s.trace.starfields[0].spots.length>0);
    for(let t=1;t<=s.max;t++){
      s.advance();const g=s.game;
      for(const method of ['rideStars','fieldRide','flyGrid'])assert.equal(Object.hasOwn(g,method),false);
      for(const stars of s.trace.starfields){
        assert.deepEqual(stars.spots,g.dl.spots.slice(stars.start,stars.end));assert(stars.center.every(Number.isFinite));
        counts.stars+=stars.spots.length/3;
      }
      for(const f of s.trace.fields){
        counts[f.method]++;
        if(f.method==='flyGrid'&&g.phase==='intro')oldGridFrame=true;
        assert.deepEqual(f.lines,g.dl.lines.slice(f.start,f.end));
        assert.equal(f.borders.length,f.n+1);
        for(let i=0;i<=f.n;i++){
          const j=f.method==='flyGrid'?(f.wraps&&i===f.n?f.n-1:f.n-(f.wraps?1:0)-i):i;
          assert.deepEqual([...f.borders[i].near,...f.borders[i].far],f.lines.slice(j*5,j*5+4));
          assert.deepEqual(studyTransitionPoint(f,i,0),f.borders[i].near);
          assert.deepEqual(studyTransitionPoint(f,i,1),f.borders[i].far);
          assert(studyTransitionPoint(f,i,.4).every(Number.isFinite));
          if(f.method==='fieldRide'&&f.nearDepth===0){
            assert.deepEqual(f.borders[i].near,[g.grid.x[i][0],g.grid.y[i][0]]);
            assert.deepEqual(f.borders[i].far,[g.grid.x[i][DEPTH],g.grid.y[i][DEPTH]]);
            arrival++;
          }
        }
      }
    }
  }
  assert(counts.fieldRide>50);assert(counts.flyGrid>60);assert(counts.stars>100);assert(arrival>0);assert(oldGridFrame);
  assert.equal(new ReduxStudySession(data,'l8-zap').trace.starfields.length,0);
});

test('shared material palette maintains identity, level tint, and HUD contrast',async()=>{
  const {studyTheme,studyHUDInk,studyActorInk,STUDY_MATERIALS}=await import('../src/render/fx/redux-materials.mjs');
  const {fxLuminance}=await import('../src/render/fx/fxcore.mjs');
  const levels=[[0,0,255],[255,0,0],[0,0,0],[0,255,0],[255,255,255]];
  for(const style of Object.keys(STUDY_LOOKS)){
    for(const rgb of levels){
      assert(fxLuminance(studyHUDInk(style,rgb))>=.55);
      assert(fxLuminance(studyActorInk('Player',rgb,[116,255,240],.7))>=.67);
      const theme=studyTheme(style,rgb);assert(theme.near.every(v=>Number.isFinite(v)&&v>=0&&v<=255));
    }
    assert.notDeepEqual(studyTheme(style,levels[0]).near,studyTheme(style,levels[1]).near);
    assert.notDeepEqual(studyTheme(style,levels[0],{evolution:.18}).near,studyTheme(style,levels[0]).near);
  }
  assert.equal(new Set(Object.values(STUDY_MATERIALS).map(x=>x.face)).size,3);
  assert.equal(new Set(Object.keys(STUDY_LOOKS).map(k=>JSON.stringify(studyTheme(k,levels[0]).near))).size,3);
});
test('independent A/B/C drafts round-trip with complete settings and reject malformed packs',async()=>{
  const {studyWorkingPresets,studyPresetPack,parseStudyPack,parseStudyPreset}=await import('../src/render/fx/redux-controls.mjs');
  const w=studyWorkingPresets();w.A.activity=32;w.B.hud='instrumented';w.C.energy=147;
  assert.equal(w.B.activity,STUDY_DEFAULTS.activity);assert.equal(w.C.hud,STUDY_DEFAULTS.hud);
  const pack=studyPresetPack(w);
  assert.deepEqual(parseStudyPack(JSON.stringify(pack)),w);
  assert.deepEqual(parseStudyPreset(pack.B??pack.presets.B).options,w.B);
  const bad=structuredClone(pack);bad.presets.C.options.energy=2000;
  assert.throws(()=>parseStudyPack(bad));assert.equal(w.C.energy,147);
  const wrong=structuredClone(pack);wrong.presets.C.look='A';assert.throws(()=>parseStudyPack(wrong));
});

test('Redux background choices remain independent of the look and old presets',async()=>{
  const {STUDY_BACKGROUNDS}=await import('../src/render/fx/redux-backgrounds.mjs');
  const {parseStudyPreset}=await import('../src/render/fx/redux-controls.mjs');
  assert.equal(STUDY_DEFAULTS.background,'black');
  assert.deepEqual(STUDY_BACKGROUNDS.map(([k])=>k),['black','stars','nebula','aurora']);
  for(const [background] of STUDY_BACKGROUNDS)for(const look of ['A','B','C']){
    const preset=parseStudyPreset({version:1,look,options:{background}});
    assert.equal(preset.options.background,background);
    assert.equal(preset.options.backgroundMotion,35);
    assert.equal(preset.options.backgroundDetail,65);
  }
  for(const options of [{background:'unknown'},{backgroundMotion:101},{backgroundDetail:-1}])
    assert.throws(()=>parseStudyPreset({version:1,look:'A',options}));
});
test('procedural background samples are deterministic, capped and materially distinct',async()=>{
  const {studyBackdropSample}=await import('../src/render/fx/redux-backgrounds.mjs');
  const signatures=new Set();
  for(const kind of ['nebula','aurora'])for(const style of ['A','B','C']){
    const values=[];
    for(let y=-1;y<=1;y+=.1)for(let x=-1;x<=1;x+=.1){
      const value=studyBackdropSample(kind,style,x,y);
      assert(value.every(n=>Number.isFinite(n)&&n>=0&&n<=105));
      assert.deepEqual(value,studyBackdropSample(kind,style,x,y));
      values.push(value.map(Math.round));
    }
    assert(new Set(values.map(v=>v.join(','))).size>40);
    signatures.add(JSON.stringify(values));
  }
  assert.equal(signatures.size,6);
  for(const kind of ['black','stars','depth','unknown'])assert.deepEqual(studyBackdropSample(kind,'A',0,0),[0,0,0]);
});
test('background starfield is independently adjustable, deterministic and freezes with reduced motion',async()=>{
  const {drawStudyBackground}=await import('../src/render/fx/redux-backgrounds.mjs');
  const draw=(opts,frame)=>{
    const calls=[],ctx={save(){},restore(){},beginPath(){},arc(...a){calls.push(a);},fill(){},set fillStyle(v){calls.push(v);}};
    drawStudyBackground(ctx,'A',{...STUDY_DEFAULTS,...opts},{frame});
    return calls;
  };
  assert.deepEqual(draw({background:'black'},100),[]);
  assert.deepEqual(draw({background:'depth'},100),[]);
  assert.deepEqual(draw({background:'stars',backgroundStrength:0},100),[]);
  assert.deepEqual(draw({background:'stars',backgroundDetail:0},100),[]);
  const stars=draw({background:'stars'},100);
  assert(stars.length>200);
  assert.deepEqual(stars,draw({background:'stars'},100));
  assert.notDeepEqual(stars,draw({background:'stars'},500));
  assert(draw({background:'stars',backgroundDetail:5},100).length<stars.length);
  assert.deepEqual(draw({background:'stars',reduced:true},100),draw({background:'stars',reduced:true},500));
  assert.deepEqual(draw({background:'stars',motion:false},100),draw({background:'stars',motion:false},500));
});

test('continuous atmospheric flow is bounded, smooth per step and visible within four seconds',async()=>{
  const {studyBackdropSample}=await import('../src/render/fx/redux-backgrounds.mjs');
  const lum=c=>c[0]*.2126+c[1]*.7152+c[2]*.0722;
  for(const style of ['A','B','C'])for(const kind of ['nebula','aurora']){
    let changed=0,total=0,adjacent=0;
    for(let y=-1;y<=1;y+=.08)for(let x=-1;x<=1;x+=.08){
      // 35% motion: four seconds of ordinary game time equals 1.4 motion seconds.
      const start=studyBackdropSample(kind,style,x,y,0),later=studyBackdropSample(kind,style,x,y,1.4);
      const next=studyBackdropSample(kind,style,x,y,1.4+.05*.35);
      for(const c of [start,later,next])assert(c.every(n=>Number.isFinite(n)&&n>=0&&n<=105));
      assert.deepEqual(later,studyBackdropSample(kind,style,x,y,1.4));
      if(Math.abs(lum(start)-lum(later))*Math.sqrt(.45)>=2)changed++;
      adjacent+=Math.abs(lum(next)-lum(later));total++;
    }
    assert(changed/total>.25,kind+' '+style+' four-second visible change');
    assert(adjacent/total<1,kind+' '+style+' adjacent frames change gently');
    // Advect long enough to cross the noise-tile boundaries; no NaNs or unbounded values.
    assert(studyBackdropSample(kind,style,.3,-.7,10000).every(c=>Number.isFinite(c)&&c>=0&&c<=105));
  }
});
test('flow textures reuse a single buffer, redraw at changed time, and freeze with motion overrides',async()=>{
  const {drawStudyBackground}=await import('../src/render/fx/redux-backgrounds.mjs');
  let created=0,updates=0;
  const doc={createElement(){
    const canvas={id:++created,width:0,height:0,checksum:0};
    canvas.getContext=()=>({
      createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},
      putImageData(image){updates++;let n=0;for(let i=0;i<image.data.length;i++)n=(Math.imul(n,31)+image.data[i])|0;canvas.checksum=n;},
    });
    return canvas;
  }};
  for(const background of ['nebula','aurora']){
    const draw=(frame,opts={})=>{
      const calls=[],ctx={canvas:{ownerDocument:doc},save(){},restore(){},globalAlpha:1,
        drawImage(texture,...rect){calls.push({id:texture.id,checksum:texture.checksum,alpha:this.globalAlpha,rect});}};
      drawStudyBackground(ctx,'A',{...STUDY_DEFAULTS,background,backgroundDetail:0,...opts},{frame});
      return calls;
    };
    const before=created,beforeUpdates=updates,initial=draw(0);
    assert.equal(created-before,1);
    assert.equal(initial.length,1);
    assert.deepEqual(draw(999,{reduced:true}),initial);
    assert.deepEqual(draw(888,{motion:false}),initial);
    assert.deepEqual(draw(777,{backgroundMotion:0}),initial);
    assert.equal(updates-beforeUpdates,1,'same visual time does not regenerate texture');
    assert.deepEqual(draw(777,{backgroundStrength:0}),[]);
    const active=draw(80);
    assert.equal(active.length,1);
    assert.notEqual(active[0].checksum,initial[0].checksum);
    assert.equal(active[0].id,initial[0].id);
    assert.equal(active[0].alpha,Math.sqrt(.45));
    assert.deepEqual(draw(80),active);
    assert.equal(updates-beforeUpdates,2,'only a new visual time redraws the buffer');
    assert.deepEqual(draw(200,{reduced:true}),initial);
    assert.equal(created-before,1,'no per-frame canvas allocation');
  }
});
test('starfield continuously drifts with differentiated depth speeds',async()=>{
  const {drawStudyBackground}=await import('../src/render/fx/redux-backgrounds.mjs');
  const positions=frame=>{
    const calls=[],ctx={save(){},restore(){},beginPath(){},arc(x,y,r){calls.push([x,y,r]);},fill(){},set fillStyle(v){}};
    drawStudyBackground(ctx,'A',{...STUDY_DEFAULTS,background:'stars'}, {frame});
    return calls;
  };
  const a=positions(0),b=positions(80);
  // Ignore halo discs: all pinpoints have radius <=1.53, and are emitted
  // in the same seeded order, even as their positions wrap the sky.
  const cores=list=>list.filter(p=>p[2]<2);
  const ac=cores(a),bc=cores(b);
  assert.equal(ac.length,bc.length);
  const moves=ac.map((p,i)=>{const d=Math.abs(p[0]-bc[i][0]);return Math.min(d,640-d);});
  assert(moves.some(m=>m>45),'near stars travel visibly');
  assert(moves.some(m=>m<15),'far stars move more slowly');
  assert(moves.every(m=>m>4&&m<70),'no whole-screen positional jumps');
});
test('background-only lab preview advances visual time but never advances its held game',async()=>{
  const {startReduxStudy}=await import('../src/lab/redux-study.mjs');
  const elements=new Map();
  class Node{
    constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.hidden=false;this.dataset={};this.listeners={};this.classList={add(){},toggle(){}};}
    set id(v){elements.set(v,this);}
    append(...nodes){for(const n of nodes){this.children.push(n);if(this.tagName==='select'&&this.children.length===1)this.value=n.value;}}
    get options(){return this.children;}
    addEventListener(n,fn){this.listeners[n]=fn;}
    setAttribute(k,v){this[k]=v;}
    querySelector(tag){return this.children.find(n=>n.tagName===tag);}
    getContext(){return {};}
    select(){}
  }
  const node=(id,tag='div',values=[])=>{const n=new Node(tag);n.id=id;for(const value of values){const option=new Node('option');option.value=value;n.append(option);}return n;};
  for(const id of ['study-preset','preset-status','controls','views','timeline','time','source','actors','state','play','back','next','bg-preview','bg-preview-status','edit-hint','reset','export-one','export-all','import-study','link','address'])node(id);
  for(const [id,values] of [['edit-look',['all','A','B','C']],['view',['compare','backgrounds']],['pair',['A','B','C']],['scene',[]],['enemy',['']],['speed',['1','.5','.25']],['export-look',['A','B','C']]])node(id,'select',values);
  const doc={getElementById:id=>elements.get(id),createElement:tag=>new Node(tag),querySelectorAll:()=>[]};
  let raf,query={matches:false,addEventListener(n,fn){this.change=fn;}};
  const win={document:doc,location:new URL('https://example.test/?view=backgrounds&pair=A&seq=l1-early&step=175&animate=1'),localStorage:{getItem:()=>null,setItem(){}},matchMedia:()=>query,requestAnimationFrame:fn=>{raf=fn;}};
  const realDraw=ReduxStudySession.prototype.draw,calls=[];
  ReduxStudySession.prototype.draw=function(key,ctx,options){calls.push({step:this.stepNumber,frame:this.game.frameCounter,backgroundFrame:options.backgroundFrame,snapshot:JSON.stringify(this.game.snapshot())});};
  try{
    startReduxStudy(data,win);
    const preview=elements.get('bg-preview'),play=elements.get('play');
    assert.equal(preview['aria-pressed'],'true');
    assert.deepEqual(elements.get('views').children.filter(n=>!n.hidden).map(n=>n.dataset.look),['bg-black','bg-stars','bg-nebula','bg-aurora']);
    const held=calls.at(-1);
    assert.equal(held.step,175);assert.equal(held.backgroundFrame,held.frame);
    raf(1000);raf(1051);raf(1102);
    const after=calls.at(-1);
    assert.equal(after.snapshot,held.snapshot);
    assert.equal(after.frame,held.frame);assert.equal(after.backgroundFrame,held.frame+2);
    play.onclick();assert.equal(preview['aria-pressed'],'false');
    raf(2000);raf(2051);
    assert.equal(calls.at(-1).step,176);
    assert.equal(calls.at(-1).backgroundFrame,undefined);
    preview.onclick();assert.equal(play['aria-pressed'],'false');
    const beforeMotionReduction=calls.at(-1).step;
    query.matches=true;query.change();
    assert.equal(preview.disabled,true);assert.equal(preview['aria-pressed'],'false');
    raf(3000);raf(3100);assert.equal(calls.at(-1).step,beforeMotionReduction);
    assert.equal(calls.at(-1).backgroundFrame,undefined);
    elements.get('link').onclick();assert(!elements.get('address').value.includes('animate='));
  }finally{ReduxStudySession.prototype.draw=realDraw;}
});

test('retired Horizon values migrate without discarding other review settings',async()=>{
  const {parseStudyPreset,parseStudyPack,studyWorkingPresets,studyPresetPack}=await import('../src/render/fx/redux-controls.mjs');
  const {candidateWorkingPresets}=await import('../src/app/redux-candidate.mjs');
  const old={version:1,look:'B',options:{background:'depth',backgroundStrength:68,activity:43}};
  const migrated=parseStudyPreset(old);
  assert.equal(migrated.options.background,'black');
  assert.equal(migrated.options.backgroundStrength,68);assert.equal(migrated.options.activity,43);
  assert.equal(old.options.background,'depth');
  const w=studyWorkingPresets();w.A.background='nebula';w.C.background='aurora';w.B.activity=43;
  const prior=studyPresetPack(w);prior.presets.B.options.background='depth';
  const result=parseStudyPack(prior);
  assert.deepEqual(result,w);
  assert.deepEqual(candidateWorkingPresets({...prior,look:'B'}),{look:'B',working:w});
  assert.equal(studyPresetPack(result).presets.B.options.background,'black');
  assert.throws(()=>parseStudyPreset({...old,options:{background:'not-a-backdrop'}}));
});
