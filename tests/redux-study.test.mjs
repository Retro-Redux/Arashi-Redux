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
  assert.deepEqual(STUDY_BACKGROUNDS.map(([k])=>k),['black','depth','stars','nebula','aurora']);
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
  for(const kind of ['depth','nebula','aurora'])for(const style of ['A','B','C']){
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
  assert.equal(signatures.size,9);
  for(const kind of ['black','stars','unknown'])assert.deepEqual(studyBackdropSample(kind,'A',0,0),[0,0,0]);
});
test('background starfield is independently adjustable, deterministic and freezes with reduced motion',async()=>{
  const {drawStudyBackground}=await import('../src/render/fx/redux-backgrounds.mjs');
  const draw=(opts,frame)=>{
    const calls=[],ctx={save(){},restore(){},beginPath(){},arc(...a){calls.push(a);},fill(){},set fillStyle(v){calls.push(v);}};
    drawStudyBackground(ctx,'A',{...STUDY_DEFAULTS,...opts},{frame});
    return calls;
  };
  assert.deepEqual(draw({background:'black'},100),[]);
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

test('animated horizon, nebula and aurora have distinct bounded, cyclic phase samples',async()=>{
  const {studyBackdropSample}=await import('../src/render/fx/redux-backgrounds.mjs');
  for(const style of ['A','B','C'])for(const kind of ['depth','nebula','aurora']){
    const signatures=new Set();
    for(const phase of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
      const pixels=[];
      for(let y=-1;y<=1;y+=.125)for(let x=-1;x<=1;x+=.125){
        const color=studyBackdropSample(kind,style,x,y,phase);
        assert(color.every(c=>Number.isFinite(c)&&c>=0&&c<=105));
        const repeat=studyBackdropSample(kind,style,x,y,phase+2*Math.PI);
        assert(color.every((c,i)=>Math.abs(c-repeat[i])<1e-8));
        pixels.push(color.map(Math.round));
      }
      signatures.add(JSON.stringify(pixels));
    }
    assert.equal(signatures.size,4,kind+' '+style);
  }
});
test('background morphs use cached phase textures, stable opacity and motion accessibility overrides',async()=>{
  const {drawStudyBackground}=await import('../src/render/fx/redux-backgrounds.mjs');
  let created=0;
  const doc={createElement(){
    const id=++created;
    return {id,width:0,height:0,getContext(){return {
      createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)};},putImageData(){},
    };}};
  }};
  for(const background of ['depth','nebula','aurora']){
    const draw=(frame,opts={})=>{
      const calls=[],ctx={canvas:{ownerDocument:doc},save(){},restore(){},globalAlpha:1,
        drawImage(texture,...rect){calls.push({id:texture.id,alpha:this.globalAlpha,rect});}};
      drawStudyBackground(ctx,'A',{...STUDY_DEFAULTS,background,backgroundDetail:0,...opts},{frame});
      return calls;
    };
    const before=created,initial=draw(0);
    assert.equal(created-before,4);
    assert.equal(initial.length,1);
    assert.deepEqual(draw(999,{reduced:true}),initial);
    assert.deepEqual(draw(888,{motion:false}),initial);
    assert.deepEqual(draw(777,{backgroundMotion:0}),initial);
    assert.deepEqual(draw(777,{backgroundStrength:0}),[]);
    const active=draw(175);
    assert.equal(active.length,2);
    assert.notDeepEqual(active,initial);
    assert(Math.abs(active[0].alpha*(1-active[1].alpha)+active[1].alpha-Math.sqrt(.45))<1e-10);
    assert.equal(created-before,4,'no per-frame texture generation');
  }
});
