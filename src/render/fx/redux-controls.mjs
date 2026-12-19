// SPDX-License-Identifier: GPL-2.0-only
import { STUDY_DEFAULTS, STUDY_LOOKS } from './redux-study.mjs';
import { STUDY_BACKGROUNDS } from './redux-backgrounds.mjs';
export const STUDY_SECTIONS=[
  ['Backgrounds',[
    ['background','Backdrop',STUDY_BACKGROUNDS],['backgroundStrength','Background strength',0,100],['backgroundMotion','Background motion',0,100],['backgroundDetail','Star density',0,100],
  ]],
  ['Intensity',[
    ['energy','Effect intensity',0,150],['lines','Line weight',70,170],['surfaces','Surface strength',0,160],['halo','Tight halo',0,100],
  ]],
  ['Surfaces',[
    ['palette','Field colours',[['spectrum','Spectral palette'],['original','Original-led palette']]],
    ['surfaceMode','Surface behaviour',[['static','Static'],['flowing','Flowing colour'],['reactive','Gameplay reactive']]],
    ['activity','Surface activity',0,100],['lane','Reactive lane lighting'],['object','Shaded object interiors'],['details','Secondary geometry'],
    ['motion','Decorative motion'],['depthWeight','Depth-tapered lines'],['rimAlerts','Near-rim danger markers'],['enemyAnim','Animated enemy interiors'],
    ['hitFeedback','Contact edge highlight'],['evolve','Evolving field colours'],
  ]],
  ['Enemy treatments',[
    ['enemyDesign','Enemy silhouettes',[['redux','New Redux chassis'],['original','Original silhouettes']]],
    ['enemyStyle','Enemy materials',[['original','Original palette'],['class','Class-specific accents'],['faceted','Faceted armour'],['vertices','Illuminated vertices']]],['enemyAccent','Accent strength',0,100],
  ]],
  ['Gameplay effects',[
    ['playerDesign','Player chassis',[['wing','Swept wing'],['split','Split wing'],['original','Original']]],
    ['projectileDesign','Enemy plasma',[['dart','Plasma dart'],['orb','Charged core'],['original','Original']]],
    ['spikeDesign','Spikes',[['needle','Shaded needle'],['line','Highlighted line'],['original','Original']]],
    ['zapDesign','Superzapper',[['cascade','Lane cascade'],['original','No added cascade']]],
    ['deathDesign','Ship destruction',[['shards','Fragment burst'],['original','Standard fragments']]],
    ['shellDesign','Title / menus',[['material','Matched material'],['original','Original treatment']]],
  ]],
  ['Fragment study',[
    ['particleDepth','Debris response',[['screen','Screen-space'],['depth','Depth-scaled motion']]],['particleSpeed','Fragment speed',25,175],['particleLife','Fragment life',25,175],
    ['particleSize','Fragment size',25,175],['particleSpin','Fragment spin',0,175],
  ]],
  ['Transitions',[
    ['transitionStars','Transition stars',[['streaks','Spectral streaks'],['points','Luminous points']]],['starStreak','Travel streak length',0,100],
  ]],
  ['HUD',[
    ['hud','HUD treatment',[['original','Minimal vector · readable'],['bright','Crisp bold'],['instrumented','Minimal + superzapper state']]],['scoreFeedback','Score / extra ship feedback',[['off','Off'],['on','Actual points + extra ship']]],['reduced','Reduced motion / no added flashes'],
  ]],
  ['Archived approved effects',[
    ['shot','Player fire',[['original','Original spots'],['streak','Tapered streak'],['short','Short tracer']]],
    ['debris','Destruction',[['off','Original only'],['spray','Fine vector spray'],['coarse','Coarse fragments']]],
    ['trails','Ship trails',[['off','Off'],['subtle','Subtle (default)'],['long','Extended (muted)']]],
  ]],
];

export function parseStudyPreset(input){
  const obj=typeof input==='string'?JSON.parse(input):input;
  if(!obj||obj.version!==1||!['classic','legacy',...Object.keys(STUDY_LOOKS)].includes(obj.look)||!obj.options||typeof obj.options!=='object'||Array.isArray(obj.options))throw Error('Expected a version 1 Redux review preset.');
  const options={...STUDY_DEFAULTS},specs=STUDY_SECTIONS.flatMap(([,items])=>items);
  for(const [key,rawValue] of Object.entries(obj.options)){
    // Retired review backdrop: preserve the rest of a saved/imported preset
    // (including the other two looks), using the owner-approved black fallback.
    const value=key==='background'&&rawValue==='depth'?'black':rawValue;
    const spec=specs.find(s=>s[0]===key);if(!spec)throw Error('Unknown setting: '+key);
    const [,label,from,to]=spec;
    if(Array.isArray(from)?!from.some(([v])=>v===value):typeof from==='number'?typeof value!=='number'||!Number.isFinite(value)||value<from||value>to:typeof value!=='boolean')throw Error('Invalid '+label+'.');
    options[key]=value;
  }
  return {version:1,look:obj.look,options};
}

export function studyWorkingPresets(){
  return Object.fromEntries(Object.keys(STUDY_LOOKS).map(k=>[k,{...STUDY_DEFAULTS}]));
}
export function studyPresetPack(working){
  return {version:1,presets:Object.fromEntries(Object.keys(STUDY_LOOKS).map(k=>[k,parseStudyPreset({version:1,look:k,options:working[k]})]))};
}
// Validate the entire pack before applying it. A bad B cannot silently change A.
export function parseStudyPack(input){
  const obj=typeof input==='string'?JSON.parse(input):input;
  if(!obj||obj.version!==1||!obj.presets||Object.keys(obj.presets).sort().join(',')!=='A,B,C')throw Error('Expected an A/B/C review preset pack.');
  const result={};
  for(const key of Object.keys(STUDY_LOOKS)){
    const preset=parseStudyPreset(obj.presets[key]);if(preset.look!==key)throw Error('Preset look does not match '+key+'.');
    result[key]=preset.options;
  }
  return result;
}
