// SPDX-License-Identifier: GPL-2.0-only
import { M6A_SEQUENCES } from './m6a-scenes.mjs';
import { Display } from '../render/display.mjs';
import { STUDY_SECTIONS, parseStudyPreset, studyWorkingPresets, studyPresetPack, parseStudyPack } from '../render/fx/redux-controls.mjs';
import { STUDY_BACKGROUNDS } from '../render/fx/redux-backgrounds.mjs';
import { studyStep, studyInitialTrace, ReduxStudyRenderer, STUDY_DEFAULTS, STUDY_LOOKS } from '../render/fx/redux-study.mjs';

export class ReduxStudySession {
  constructor(data,name) { this.data=data;this.name=name;this.reset(); }
  reset() {
    this.driver=M6A_SEQUENCES[this.name].make(this.data);this.stepNumber=0;
    this.trace=studyInitialTrace(this.driver.game);
    this.renderers=Object.fromEntries(Object.keys(STUDY_LOOKS).map(k=>[k,new ReduxStudyRenderer(k)]));
    this.reference=new Display();this.reference.configure({look:'classic',background:'dynamic'});
  }
  get game(){return this.driver.game;}
  get max(){return M6A_SEQUENCES[this.name].steps;}
  advance(){
    if(this.stepNumber>=this.max)return;
    this.trace=studyStep(this.driver);this.stepNumber++;
    for(const renderer of Object.values(this.renderers))renderer.observeStudy(this.game,this.trace);
  }
  seek(n){n=Math.min(this.max,Math.max(0,Math.round(n)));if(n<this.stepNumber)this.reset();while(this.stepNumber<n)this.advance();}
  draw(key,ctx,options){if(key==='classic'){this.reference.configure({look:'classic',background:'dynamic',reduceFlashing:options.reduced?'strict':'off'});this.reference.draw(ctx,this.game);return;}this.renderers[key].drawStudy(ctx,this.game,this.trace,options);}
}
export function startReduxStudy(data,win){
  const doc=win.document,$=id=>doc.getElementById(id),params=new URLSearchParams(win.location.search);
  let name=Object.hasOwn(M6A_SEQUENCES,params.get('seq'))?params.get('seq'):'d130-capture',session=new ReduxStudySession(data,name);
  const presetKey='arashi-redux.m6-review.study-working.v1', controls=new Map();
  let working=studyWorkingPresets();
  try{const raw=win.localStorage.getItem(presetKey);if(raw)working=parseStudyPack(raw);}catch{/* No stored draft or unavailable storage. */}
  const edit=$('edit-look'),json=$('study-preset'),status=$('preset-status');
  const pickOptions=()=>working[edit.value==='all'?'A':edit.value];
  const editTargets=()=>edit.value==='all'?Object.keys(STUDY_LOOKS):[edit.value];
  const motionQuery=win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const effective=key=>({...working[key],reduced:working[key].reduced||!!motionQuery?.matches});
  function persist(){try{win.localStorage.setItem(presetKey,JSON.stringify(studyPresetPack(working)));}catch{status.textContent='Working options apply now but could not be saved; export them to keep a copy.';}}
  function setValue(key,val){for(const target of editTargets())working[target][key]=val;}
  function syncControls(){for(const c of controls.values())c.sync();}
  function changed(){syncControls();persist();paint();}

  for(const [section,items] of STUDY_SECTIONS) {
    const box=doc.createElement(section.startsWith('Archived')?'details':'section');
    const h=doc.createElement(section.startsWith('Archived')?'summary':'h2');h.textContent=section;box.append(h);
    for(const [key,label,from,to] of items){
      const row=doc.createElement('label'),caption=doc.createElement('span');caption.textContent=label;
      let input;
      if(Array.isArray(from)){
        input=doc.createElement('select');
        for(const [value,text] of from){const el=doc.createElement('option');el.value=value;el.textContent=text;input.append(el);}
      }else{
        input=doc.createElement('input');
        if(typeof from==='number'){input.type='range';input.min=from;input.max=to;row.classList.add('range');}
        else{input.type='checkbox';row.classList.add('check');}
      }
      const out=doc.createElement('output');
      if(input.type==='checkbox'){row.append(input,caption);input.checked=pickOptions()[key];}
      else{row.append(caption,out,input);input.value=pickOptions()[key];}
      function sync(){if(input.type==='checkbox')input.checked=pickOptions()[key];else input.value=pickOptions()[key];if(input.type==='range')out.textContent=pickOptions()[key]+'%';}
      input.id='study-'+key;controls.set(key,{input,sync});sync();
      input.addEventListener('input',()=>{setValue(key,input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value);changed();});
      box.append(row);
    }
    $('controls').append(box);
  }
  motionQuery?.addEventListener?.('change',()=>paint());
  for(const [k,seq] of Object.entries(M6A_SEQUENCES)){const el=doc.createElement('option');el.value=k;el.textContent=seq.label;$('scene').append(el);}
  $('scene').value=name;
  const panels=new Map();
  for(const [key,label] of Object.entries({classic:'Classic · approved reference',old:'Original silhouettes',...STUDY_LOOKS,...Object.fromEntries(STUDY_BACKGROUNDS.map(([k,label])=>['bg-'+k,label]))})){
    const article=doc.createElement('article'), header=doc.createElement('h2'), canvas=doc.createElement('canvas');header.textContent=key==='classic'||key==='old'||key.startsWith('bg-')?label:key+' · '+label;
    canvas.width=960;canvas.height=720;canvas.setAttribute('aria-label',header.textContent);article.dataset.look=key;article.append(header,canvas);$('views').append(article);panels.set(key,{article,header,ctx:canvas.getContext('2d')});
    if(key.startsWith('bg-')){
      const choose=doc.createElement('button');choose.textContent='Use this backdrop';choose.className='choose-bg';
      choose.onclick=()=>{const pair=$('pair').value;edit.value=pair;working[pair].background=key.slice(3);edit.onchange();changed();};article.append(choose);
    }
  }
  let playing=false,speed=1,prior=0,acc=0;
  let bgAnimating=false,bgOffset=0,bgPrior=0,bgAcc=0;
  const canAnimateBackground=()=>{const o=effective($('pair').value);return $('view').value==='backgrounds'&&o.motion&&!o.reduced&&o.backgroundMotion>0&&o.backgroundStrength>0;};
  function setBackgroundPreview(v){bgAnimating=v&&canAnimateBackground();bgOffset=bgPrior=bgAcc=0;if(bgAnimating)setPlaying(false);}
  function paint(){
    const mode=$('view').value;
    const pair=$('pair').value;
    if(bgAnimating&&!canAnimateBackground())setBackgroundPreview(false);
    const preview=$('bg-preview');
    preview.hidden=mode!=='backgrounds';preview.disabled=!canAnimateBackground();
    preview.textContent=bgAnimating?'Stop background animation':'Animate backgrounds';
    preview.setAttribute('aria-pressed',String(bgAnimating));
    const note=$('bg-preview-status');note.hidden=mode!=='backgrounds';
    note.textContent=bgAnimating?'Backdrop animation running · replay frame held':!canAnimateBackground()?'Backdrop motion disabled by motion, strength or reduced-motion settings.':'Animate the backdrops without advancing the game.';
    for(const [key,p] of panels){
      const background=key.startsWith('bg-'),normal=key!=='old'&&!background;
      p.article.hidden=!(mode==='backgrounds'&&background||mode==='all'&&normal||mode==='compare'&&normal&&key!=='classic'||mode===key||mode==='pair'&&['classic',pair].includes(key)||mode==='enemyPair'&&['old',pair].includes(key));
      if(!p.article.hidden){
        if(background){const kind=key.slice(3);session.draw(pair,p.ctx,{...effective(pair),background:kind,backgroundFrame:bgAnimating?session.game.frameCounter+bgOffset:undefined});p.article.querySelector('button').textContent=working[pair].background===kind?'Selected for '+pair:'Use for '+pair;}
        else if(key==='old'){p.header.textContent=pair+' · Original silhouettes';session.draw(pair,p.ctx,{...effective(pair),enemyDesign:'original',projectileDesign:'original'});}
        else {if(key!=='classic')p.header.textContent=key+' · '+STUDY_LOOKS[key]+(mode==='enemyPair'?' · New silhouettes':'');session.draw(key,p.ctx,mode==='enemyPair'?{...effective(pair),enemyDesign:'redux'}:effective(key==='classic'?pair:key));}
      }
    }
    $('views').classList.toggle('single',!['all','compare','pair','enemyPair','backgrounds'].includes(mode));$('views').classList.toggle('triple',['compare','backgrounds'].includes(mode));$('pair').hidden=!['pair','enemyPair','backgrounds'].includes(mode);
    $('timeline').max=session.max;$('timeline').value=session.stepNumber;
    $('time').textContent=(session.stepNumber/20.05).toFixed(2)+' s / '+(session.max/20.05).toFixed(2)+' s';
    $('source').textContent=M6A_SEQUENCES[name].source;
    const counts={};for(const a of session.trace.actors)counts[a.kind]=(counts[a.kind]||0)+1;
    $('actors').textContent=Object.entries(counts).map(([k,n])=>k+' '+n).join(' · ')||'No tagged draws on this frame';
    $('state').textContent='Level '+session.game.level.lvNumber+' · Score '+session.game.hero.score+' · '+session.game.phase+' · '+session.trace.births.length+' impact/crack births';
  }
  function setPlaying(v){if(v&&bgAnimating)setBackgroundPreview(false);playing=v;$('play').textContent=v?'Pause':'Play';$('play').setAttribute('aria-pressed',String(v));prior=0;acc=0;}
  function seek(n){setBackgroundPreview(false);setPlaying(false);session.seek(n);paint();}
  $('enemy').onchange=()=>{
    const kind=$('enemy').value;if(!kind)return;
    let best=null;
    // Select a real, large on-screen example using emitted vectors, never spawn an actor.
    for(const key of Object.keys(M6A_SEQUENCES)){
      const probe=M6A_SEQUENCES[key].make(data);
      for(let i=1;i<=M6A_SEQUENCES[key].steps;i++){
        const trace=studyStep(probe);
        for(const a of trace.actors.filter(a=>a.kind===kind)){
          let score=0;
          for(let j=0;j<a.lines.length;j+=5)score+=Math.hypot(a.lines[j+2]-a.lines[j],a.lines[j+3]-a.lines[j+1]);
          if(!a.lines.length&&a.spotEnd>a.spot)score=a.spotEnd-a.spot;
          if(!best||score>best.score)best={key,i,score};
        }
      }
    }
    if(best){name=best.key;$('scene').value=name;session=new ReduxStudySession(data,name);seek(best.i);}
    $('enemy').value='';
  };
  $('scene').onchange=()=>{name=$('scene').value;session=new ReduxStudySession(data,name);seek(1);};
  $('play').onclick=()=>{if(!playing&&session.stepNumber===session.max)session.seek(1);setPlaying(!playing);paint();};
  $('bg-preview').onclick=()=>{setBackgroundPreview(!bgAnimating);paint();};
  $('back').onclick=()=>seek(session.stepNumber-1);$('next').onclick=()=>seek(session.stepNumber+1);
  $('timeline').oninput=()=>seek(Number($('timeline').value));const matchBackgroundControls=()=>{if($('view').value!=='backgrounds')setBackgroundPreview(false);if($('view').value==='backgrounds'){edit.value=$('pair').value;edit.onchange();}paint();};
  $('view').onchange=matchBackgroundControls;$('pair').onchange=matchBackgroundControls;
  $('speed').onchange=()=>{speed=Number($('speed').value);};
  for(const btn of doc.querySelectorAll('[data-preset]'))btn.onclick=()=>{
    const preset={subtle:[30,85,65,8],balanced:[70,100,100,25],intense:[95,125,135,50]}[btn.dataset.preset];
    ['energy','lines','surfaces','halo'].forEach((k,i)=>setValue(k,preset[i]));changed();
  };
  $('reset').onclick=()=>{for(const k of editTargets())working[k]={...STUDY_DEFAULTS};changed();};
  edit.onchange=()=>{if($('view').value==='backgrounds'&&edit.value!=='all')$('pair').value=edit.value;syncControls();$('edit-hint').textContent=edit.value==='all'?'Controls show A; changing a value applies it to all three.':'Changes apply only to '+edit.value+'; compare on the same frame.';paint();};
  function sendJSON(value,message){json.value=JSON.stringify(value,null,2);json.focus();json.select();status.textContent=message;}
  $('export-one').onclick=()=>{const k=$('export-look').value;sendJSON(parseStudyPreset({version:1,look:k,options:working[k]}),'Copy this '+k+' preset into the playable candidate.');};
  $('export-all').onclick=()=>sendJSON(studyPresetPack(working),'All three presets generated. Copy this JSON to keep or hand off your selections.');
  $('import-study').onclick=()=>{
    try{
      const raw=JSON.parse(json.value);
      if(raw.presets){working=parseStudyPack(raw);status.textContent='All three drafts imported.';}
      else{const p=parseStudyPreset(raw);if(!Object.hasOwn(STUDY_LOOKS,p.look))throw Error('Select a Redux A, B or C preset.');working[p.look]=p.options;edit.value=p.look;edit.onchange();status.textContent=p.look+' draft imported.';}
      changed();
    }catch(e){status.textContent=e.message;}
  };
  $('link').onclick=()=>{const url=new URL(win.location.href);url.searchParams.set('seq',name);url.searchParams.set('step',session.stepNumber);url.searchParams.set('view',$('view').value);url.searchParams.set('pair',$('pair').value);url.searchParams.delete('animate');$('address').value=url.href;$('address').hidden=false;$('address').select();};
  function loop(now){
    if(playing){if(prior)acc+=Math.min(now-prior,175)*speed;prior=now;let drew=false;while(acc>=1000/20.05){acc-=1000/20.05;session.advance();drew=true;if(session.stepNumber>=session.max){setPlaying(false);break;}}if(drew)paint();}
    else if(bgAnimating){
      if(bgPrior)bgAcc+=Math.min(now-bgPrior,175)*20/1000;bgPrior=now;
      const n=Math.floor(bgAcc);if(n){bgAcc-=n;bgOffset+=n;paint();}
    }
    win.requestAnimationFrame(loop);
  }
  const initial=params.has('step')?Number(params.get('step')):name==='d130-capture'?40:1;
  if([...$('view').options].some(o=>o.value===params.get('view')))$('view').value=params.get('view');
  if(Object.hasOwn(STUDY_LOOKS,params.get('pair')))$('pair').value=params.get('pair');
  if($('view').value==='backgrounds'){edit.value=$('pair').value;edit.onchange();}
  seek(Number.isFinite(initial)?initial:1);
  if(params.get('animate')==='1'&&canAnimateBackground()){setBackgroundPreview(true);paint();}
  win.requestAnimationFrame(loop);
}
