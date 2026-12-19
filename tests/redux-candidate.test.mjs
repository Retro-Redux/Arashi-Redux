// SPDX-License-Identifier: GPL-2.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Game,emptyInput} from '../src/core/game.mjs';
import {TitleSequence} from '../src/shell/title.mjs';
import {ReduxCandidateDisplay,reduxCandidateStore,parseCandidatePreset,CANDIDATE_PREFIX,CANDIDATE_DIRECTIONS,migrateCandidateDirections} from '../src/app/redux-candidate.mjs';
import {MemoryStore,Storage,SETTINGS_KEY} from '../src/app/storage.mjs';
import {InputState,MOUSE_MODES} from '../src/app/input.mjs';
import {defaultSettings} from '../src/shell/records.mjs';
import {STUDY_DEFAULTS,studyPlayerModel,studyEnemyModel,studyStep} from '../src/render/fx/redux-study.mjs';
import {M6A_SEQUENCES} from '../src/lab/m6a-scenes.mjs';
import {build,ARCHIVED} from '../tools/build.mjs';
import {createHash} from 'node:crypto';
const data=JSON.parse(readFileSync(new URL('../src/data/arashi-data.json',import.meta.url)));
test('candidate isolated storage cannot read, overwrite, or remove existing preview records',()=>{
 const base=new MemoryStore(),store=reduxCandidateStore(base);
 base.setItem('arashi-redux.records.v1','live');assert.equal(store.getItem('arashi-redux.records.v1'),null);
 store.setItem('arashi-redux.records.v1','review');assert.equal(base.getItem(CANDIDATE_PREFIX+'arashi-redux.records.v1'),'review');
 store.removeItem('arashi-redux.records.v1');assert.equal(base.getItem('arashi-redux.records.v1'),'live');
});
test('presets are versioned, default-complete, and reject invalid settings atomically',()=>{
 const good=parseCandidatePreset(JSON.stringify({version:1,look:'B',options:{playerDesign:'split',activity:70}}));
 assert.deepEqual(good.options,{...STUDY_DEFAULTS,playerDesign:'split'});assert.equal(good.look,'B');
 for(const invalid of [{version:2,look:'A',options:{}},{version:1,look:'D',options:{}},{version:1,look:'A',options:{activity:101}},{version:1,look:'A',options:{lane:'true'}},{version:1,look:'A',options:{playerDesign:'bad'}},{version:1,look:'A',options:{unexpected:0}}])assert.throws(()=>parseCandidatePreset(invalid));
});
test('candidate real shell step seam preserves all game states and return values',()=>{
 const a=new Game(data,{seed:108,startLevel:8}),b=new Game(data,{seed:108,startLevel:8}),d=new ReduxCandidateDisplay();
 for(let t=0;t<550;t++){
  const input={...emptyInput(),right:t%11<6,fire:t%3!==1,zap:t===180};
  a.step(input);assert.equal(d.track(b,()=>{b.step(input);return 'sentinel';}),'sentinel');
  assert.deepEqual(b.snapshot(),a.snapshot());assert.deepEqual(b.dl,a.dl);assert.deepEqual(b.events,a.events);assert.deepEqual(b.sounds,a.sounds);
  if(t%33===0)d.candidateLook=['A','B','C','classic','legacy'][Math.floor(t/33)%5];
 }
});
test('title/demo runs unchanged, tracks actual demo frame, and stops on normal inputs',()=>{
 const a=new TitleSequence(data,{rngSeed:41}),b=new TitleSequence(data,{rngSeed:41}),d=new ReduxCandidateDisplay();let demoSteps=0;
 for(let t=0;t<1100;t++){
  const before=b.demo,inp={};const ar=a.step(inp),br=d.track(b,()=>b.step(inp));assert.equal(ar,br);assert.deepEqual(b.dl,a.dl);assert.deepEqual(b.events,a.events);assert.deepEqual(b.sounds,a.sounds);
  if(b.demo&&b.demo===before){assert.equal(d.studyTrace.frame,b.demo.frameCounter);demoSteps++;}
 }
 assert(demoSteps>100);
});
test('player/plasma geometry, projected fly spikes, real strong zap and player debris',()=>{
 let player=0,plasma=0,zaps=0,death=0;
 for(const seq of Object.values(M6A_SEQUENCES)){
  const d=seq.make(data);
  for(let n=0;n<seq.steps;n++){
   const trace=studyStep(d);if(trace.zap)zaps++;
   death+=trace.births.filter(b=>b.player).length;
   for(const sp of trace.spikeLines)assert.deepEqual([...sp.base,...sp.tip,sp.color],d.game.dl.lines.slice(sp.start,sp.start+5));
   for(const a of trace.actors){
    if(a.kind==='Player'){
      const wing=studyPlayerModel(a,'wing'),split=studyPlayerModel(a,'split');
      if(wing&&split){assert.deepEqual(wing.center,split.center);assert.notDeepEqual(wing.parts,split.parts);assert(wing.parts.flatMap(p=>p.points).flat().every(Number.isFinite));player++;}
    }
    if(a.kind==='Plasma'){const dart=studyEnemyModel(a,d.game.grid,'dart'),orb=studyEnemyModel(a,d.game.grid,'orb');if(dart&&orb){assert.notDeepEqual(dart.parts,orb.parts);plasma++;}}
   }
  }
 }
 assert(player>100);assert(plasma>0);assert(zaps>0);assert(death>0);
 // The shipped transition has no spikes; exercise the existing flySpikes method separately.
 const g=new Game(data,{seed:108,startLevel:8});while(g.phase!=='play')g.step(emptyInput());g.hero.flydepth=4;g.spikers[0].top=60;g.dl.lines.length=0;
 const trace=studyStep({game:g,step:()=>g.flySpikes(4)});assert(trace.spikeLines.length>0);
 for(const sp of trace.spikeLines)assert.deepEqual([...sp.base,...sp.tip,sp.color],g.dl.lines.slice(sp.start,sp.start+5));
});
// M6B: the game (dist/index.html) is now the M6B build, pinned in docs/M6B_PRODUCTION_REDUX.md
// (tests/m6b.test.mjs). The review candidate page is archived as built at bea9240 (tools/build.mjs).
test('labs match their pinned rename-only rebuilds; the study matches source; the review candidate is the archived bea9240 build',()=>{
 const expected={'dist/visual-lab.html':'a7441a1a40ead83302101c21fa0f6f2878225a33','dist/m6a-lab.html':'f8f8d0e15f4bee469af93f28c3e2d3bfba8271e4'};
 for(const [name,sha] of Object.entries(expected)){
  const s=Buffer.from(build(name));assert.equal(createHash('sha1').update('blob '+s.length+'\0').update(s).digest('hex'),sha);
 }
 assert.equal(build('dist/redux-study.html'),readFileSync(new URL('../dist/redux-study.html',import.meta.url),'utf8'));
 const archived=readFileSync(new URL('../dist/redux-candidate.html',import.meta.url));
 assert.equal(createHash('sha256').update(archived).digest('hex'),ARCHIVED['dist/redux-candidate.html'].sha256);
 assert.equal(createHash('sha1').update('blob '+archived.length+'\0').update(archived).digest('hex'),'052b05449afad5ff4af9e68fcaeb596847512bfc');
});

test('review direction correction reaches old and fresh settings once; intentional later choices persist',()=>{
 const base=new MemoryStore(),store=reduxCandidateStore(base),storage=new Storage(store,data);
 base.setItem(SETTINGS_KEY,JSON.stringify(defaultSettings()));
 const fresh=migrateCandidateDirections(storage.loadSettings(),store);
 assert.equal(fresh.mouseMode,'left-clockwise');assert.equal(fresh.reverseKeys,true);
 storage.saveSettings({...defaultSettings(),sensitivity:7,masterVolume:42});
 const migrated=migrateCandidateDirections(storage.loadSettings(),store);
 assert.equal(migrated.mouseMode,'left-clockwise');assert.equal(migrated.reverseKeys,true);
 assert.equal(migrated.sensitivity,7);assert.equal(migrated.masterVolume,42);
 storage.saveSettings({...migrated,mouseMode:'right-clockwise',reverseKeys:false});
 const restored=migrateCandidateDirections(storage.loadSettings(),store);
 assert.equal(restored.mouseMode,'right-clockwise');assert.equal(restored.reverseKeys,false);
 assert.equal(restored.candidateDirectionsVersion,1);
 assert.deepEqual(JSON.parse(base.getItem(SETTINGS_KEY)),defaultSettings());
 storage.saveSettings({...defaultSettings(),mouseMode:'directional'});
 assert.equal(migrateCandidateDirections(storage.loadSettings(),store).mouseMode,'directional');
});
test('review defaults move the actual projected player left and right at the level 1 start',()=>{
 const settings=CANDIDATE_DIRECTIONS;
 for(const action of ['ArrowLeft','ArrowRight','KeyA','KeyD','mouse-left','mouse-right','pad-left','pad-right']){
  const g=new Game(data,{seed:108,startLevel:1,options:{...MOUSE_MODES[settings.mouseMode]}});
  let trace;
  for(let j=0;j<300;j++){trace=studyStep({game:g,step:()=>g.step(emptyInput())});if(g.phase==='play'&&trace.actors.some(a=>a.kind==='Player'))break;}
  const center=()=>studyPlayerModel(trace.actors.find(a=>a.kind==='Player'),'wing').center[0];
  const x0=center(),input=new InputState();input.configure({reverseKeys:settings.reverseKeys});
  const left=['ArrowLeft','KeyA','mouse-left','pad-left'].includes(action);
  for(let j=0;j<3;j++){
   if(action.startsWith('mouse'))input.mouseMove(left?-8:8,0);
   else if(action.startsWith('pad'))input.setPad({left,right:!left});
   else input.keyDown(action);
   trace=studyStep({game:g,step:()=>g.step(input.take())});
  }
  assert(left?center()<x0:center()>x0,action+' should move '+(left?'left':'right')+' on screen');
 }
});
test('review-only shell includes corrected reset, stable menu directions, and explicit direction labels',()=>{
 const html=readFileSync(new URL('../dist/redux-candidate.html',import.meta.url),'utf8');
 assert(html.includes('...CANDIDATE_DIRECTIONS, sensitivity: 4'));
 assert(html.includes('active, bound, reverseKeys: false'));
 assert(html.includes('focused, reverseKeys: false'));
 assert(html.includes('Keyboard / gamepad: right moves right at bottom (default)'));
 assert(html.includes('migrateCandidateDirections(storage.loadSettings(),store)'));
});

test('single-look review settings migrate without losing options and independent drafts remain distinct',async()=>{
 const {candidateWorkingPresets}=await import('../src/app/redux-candidate.mjs');
 const {studyPresetPack}=await import('../src/render/fx/redux-controls.mjs');
 const v=candidateWorkingPresets({version:1,look:'B',options:{activity:38,playerDesign:'split'}});
 assert.equal(v.look,'B');assert.equal(v.working.A.activity,38);assert.equal(v.working.C.playerDesign,'split');
 v.working.B.activity=55;assert.equal(v.working.A.activity,38);
 const pack={...studyPresetPack(v.working),look:'C'};
 assert.deepEqual(candidateWorkingPresets(pack),{look:'C',working:v.working});
 assert.throws(()=>candidateWorkingPresets({...pack,look:'D'}));
});
