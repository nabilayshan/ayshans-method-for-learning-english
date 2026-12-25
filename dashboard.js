(function(){
'use strict';
const $=id=>document.getElementById(id);
const PROGRESS_KEY='ayshan-learning-progress-v1';
const PRACTICE_KEY='ayshan-practice-v1';
function readJSON(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'')||fallback;}catch(_){return fallback;}}
function lessons(){return Array.isArray(window.LESSONS)?window.LESSONS:[];}
function element(tag,className,text){
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!==undefined)node.textContent=String(text);
 return node;
}
function getProgress(index,lesson,store){
 const record=store[String(index)]||{};
 const total=Array.isArray(lesson.turns)?lesson.turns.length:0;
 let visited=Array.isArray(record.visitedTurns)?new Set(record.visitedTurns.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<total)).size:0;
 if(!visited&&Number(record.lastOpenedAt)>0)visited=Math.min(total,Math.max(0,Number(record.furthestTurnIndex)||0)+1);
 const percent=total?Math.round(visited/total*100):0;
 return {record,total,visited,percent,started:Number(record.lastOpenedAt)>0,complete:total>0&&visited>=total};
}
function getCourses(){
 const all=lessons(),progress=readJSON(PROGRESS_KEY,{}),groups=new Map(),singles=[];
 all.forEach((lesson,index)=>{
  const p=getProgress(index,lesson,progress);
  const item={lesson,index,progress:p};
  if(lesson.seriesId){
   if(!groups.has(lesson.seriesId))groups.set(lesson.seriesId,{id:lesson.seriesId,title:lesson.seriesTitle||lesson.title,description:lesson.seriesDescription||'سلسلة دروس متدرجة.',items:[]});
   groups.get(lesson.seriesId).items.push(item);
  }else singles.push(item);
 });
 const series=Array.from(groups.values()).map(group=>{
  group.items.sort((a,b)=>(Number(a.lesson.seriesOrder)||0)-(Number(b.lesson.seriesOrder)||0));
  group.total=group.items.reduce((s,x)=>s+x.progress.total,0);
  group.visited=group.items.reduce((s,x)=>s+x.progress.visited,0);
  group.percent=group.total?Math.round(group.visited/group.total*100):0;
  group.started=group.items.some(x=>x.progress.started);
  group.complete=group.total>0&&group.visited>=group.total;
  group.startedLessons=group.items.filter(x=>x.progress.started).length;
  group.completeLessons=group.items.filter(x=>x.progress.complete).length;
  group.latest=group.items.filter(x=>x.progress.started).sort((a,b)=>Number(b.progress.record.updatedAt)-Number(a.progress.record.updatedAt))[0]||null;
  return group;
 });
 return {series,singles,progress};
}
function statusInfo(percent,started){
 if(percent>=100)return {label:'مكتمل',className:'complete'};
 if(started)return {label:'قيد التعلّم',className:'started'};
 return {label:'لم يبدأ بعد',className:''};
}
function courseCard(item,isSeries){
 const p=isSeries?item:{...item,percent:item.progress.percent,started:item.progress.started,complete:item.progress.complete,total:item.progress.total,visited:item.progress.visited};
 const state=statusInfo(p.percent,p.started);
 const href=isSeries?'./series.html?id='+encodeURIComponent(item.id):'./lesson.html?id='+item.index;
 const a=element('a','course-card');a.href=href;
 const top=element('div','course-card-head');
 const icon=element('span','course-icon',isSeries?'▤':(item.lesson.category==='Electrical Engineering'?'ϟ':'◈'));
 const badge=element('span','course-state '+state.className,state.label);
 top.append(icon,badge);
 const title=element('h3','',isSeries?item.title:item.lesson.title||('الدرس '+(item.index+1)));
 const sub=element('p','',isSeries?(item.description||'سلسلة دروس متتابعة.'):item.lesson.subtitle||'استمع، اقرأ، وتدرّب.');
 const progress=element('div','course-progress');
 const track=element('div','course-track'),fill=element('div','course-fill');
 fill.style.width=Math.max(0,Math.min(100,p.percent))+'%';
 track.appendChild(fill);
 const percent=element('span','course-percent',p.percent+'%');
 progress.append(track,percent);
 const meta=element('div','course-meta');
 const count=element('span','',isSeries?p.items.length+' دروس':p.total+' فقرة');
 const done=element('span','',isSeries?p.completeLessons+' من '+p.items.length+' مكتملة':p.visited+' من '+p.total+' فقرات');
 const remaining=element('span','',p.percent>=100?'اكتمل المسار':'متبقي '+(100-p.percent)+'%');
 meta.append(count,done,remaining);
 a.append(top,title,sub,progress,meta);
 return a;
}
function appendCards(root,items,isSeries){
 if(!root)return;
 root.replaceChildren();
 if(!items.length){root.appendChild(element('div','empty','ستظهر الدروس هنا عند إضافتها.'));return;}
 items.forEach(item=>root.appendChild(courseCard(item,isSeries)));
}
function appendMixedCards(root,items){
 if(!root)return;
 root.replaceChildren();
 if(!items.length){root.appendChild(element('div','empty','ستظهر الدروس هنا عند إضافتها.'));return;}
 items.forEach(item=>root.appendChild(courseCard(item,!!item.items)));
}
function renderMetrics(data){
 const all=lessons();
 const allTotal=all.reduce((s,l)=>s+(l.turns||[]).length,0);
 const allVisited=all.reduce((s,l,i)=>s+getProgress(i,l,data.progress).visited,0);
 const started=all.filter((l,i)=>getProgress(i,l,data.progress).started).length;
 const completed=all.filter((l,i)=>getProgress(i,l,data.progress).complete).length;
 const practice=readJSON(PRACTICE_KEY,{});
 let attempts=0;
 Object.values(practice&&typeof practice==='object'?practice:{}).forEach(record=>{
  attempts+=(Array.isArray(record.dictationAttempts)?record.dictationAttempts.length:0);
 });
 const metrics=[
  ['▤',started,'دروس بدأت بها'],
  ['✓',completed,'دروس أكملتها'],
  ['◌',allTotal?Math.round(allVisited/allTotal*100)+'%':'0%','نسبة إنجازك'],
  ['✎',attempts,'محاولاتك التدريبية']
 ];
 ['dashboard-metrics'].forEach(id=>{
  const root=$(id);if(!root)return;root.replaceChildren();
  metrics.forEach(item=>{
   const card=element('div','dash-metric');
   card.append(element('span','dash-metric-icon',item[0]));
   const text=element('div','');
   text.append(element('strong','',item[1]),element('small','',item[2]));
   card.appendChild(text);root.appendChild(card);
  });
 });
 const summary=$('home-summary');
 if(summary){
  summary.replaceChildren();
  const completedSeries=data.series.filter(x=>x.complete).length;
  const activeSeries=data.series.filter(x=>x.started&&!x.complete).length;
  [['سلاسل مكتملة',completedSeries],['سلاسل بدأت بها',activeSeries],['إجمالي الفقرات',allTotal]].forEach(x=>{
   const item=element('div','path-summary-item');
   item.append(element('strong','',x[1]),element('span','',x[0]));
   summary.appendChild(item);
  });
 }
 const accountSummary=$('account-summary');
 if(accountSummary){
  accountSummary.replaceChildren();
  [['دروس بدأت بها',started],['دروس مكتملة',completed],['الإنجاز الكلي',allTotal?Math.round(allVisited/allTotal*100)+'%':'0%']].forEach(x=>{
   const item=element('div','path-summary-item');
   item.append(element('strong','',x[1]),element('span','',x[0]));
   accountSummary.appendChild(item);
  });
 }
}
function renderResume(data){
 const root=$('resume-card');if(!root)return;
 root.replaceChildren();
 let latest=null;
 Object.keys(data.progress).forEach(id=>{
  const p=data.progress[id]||{};
  if(!Number(p.lastOpenedAt))return;
  if(!latest||Number(p.updatedAt)>Number(latest.record.updatedAt)){
   latest={index:Number(id),record:p,lesson:lessons()[Number(id)]};
  }
 });
 if(!latest||!latest.lesson){
  const main=element('div','resume-main');
  main.append(element('span','resume-icon','▶'));
  const copy=element('div','resume-copy');
  copy.append(element('strong','','ابدأ رحلتك التعليمية'),element('small','','اختر أحد المسارات للبدء.'));
  main.appendChild(copy);
  const link=element('a','resume-action','اختر مسارًا');link.href='#paths';link.dataset.openTab='paths';
  root.append(main,link);return;
 }
 const p=getProgress(latest.index,latest.lesson,data.progress);
 const main=element('div','resume-main');
 main.append(element('span','resume-icon','▶'));
 const copy=element('div','resume-copy');
 copy.append(element('strong','',latest.lesson.title),element('small','','آخر موضع: الفقرة '+(Number(latest.record.lastTurnIndex||0)+1)+' · '+p.percent+'% من الدرس'));
 main.appendChild(copy);
 const link=element('a','resume-action','متابعة التعلّم');link.href='./lesson.html?id='+latest.index+'#turn-'+Math.max(0,Number(latest.record.lastTurnIndex)||0);
 root.append(main,link);
}
function render(data){
 appendCards($('series-list'),data.series,true);
 appendCards($('single-list'),data.singles,false);
 const allCards=data.series.concat(data.singles.map(item=>({...item,id:'lesson-'+item.index,title:item.lesson.title,description:item.lesson.subtitle,percent:item.progress.percent,started:item.progress.started,complete:item.progress.complete,total:item.progress.total,visited:item.progress.visited})));
 appendMixedCards($('home-path-preview'),allCards.slice(0,4));
 appendMixedCards($('account-paths'),allCards);
 const pathCount=$('paths-count');
 if(pathCount)pathCount.textContent=data.series.length+' سلاسل · '+data.singles.length+' دروس مستقلة';
 renderMetrics(data);
 renderResume(data);
}
function setTab(name,updateHash){
 const valid=['home','paths','account'].includes(name)?name:'home';
 document.querySelectorAll('.page-tab').forEach(section=>{section.hidden=section.id!=='tab-'+valid;});
 document.querySelectorAll('.main-tabs [data-tab]').forEach(button=>{
  button.setAttribute('aria-selected',String(button.dataset.tab===valid));
 });
 if(updateHash&&location.hash!=='#'+valid)history.replaceState(null,'','#'+valid);
 window.scrollTo({top:0,behavior:'smooth'});
}
function accountName(user){
 if(!user)return {name:'حسابك التعليمي',sub:'سجّل الدخول لحفظ تقدمك واستعادته على أجهزتك.'};
 const meta=user.user_metadata||{};
 const name=meta.full_name||meta.name||meta.given_name||String(user.email||'').split('@')[0]||'متعلم';
 return {name:name,sub:user.email||'حسابك متصل ومزامنتك جاهزة.'};
}
function renderAccountUser(user){
 const info=accountName(user);
 const h=$('account-display-name'),sub=$('account-display-sub'),avatar=$('account-avatar'),mini=$('header-user-label'),dot=$('header-user-dot');
 if(h)h.textContent=info.name;
 if(sub)sub.textContent=info.sub;
 if(avatar)avatar.textContent=info.name.trim().slice(0,1).toUpperCase();
 if(mini)mini.textContent=user?info.name.split(/\s+/)[0]:'حسابي';
 if(dot)dot.textContent=user?'✓':'◉';
}
document.addEventListener('click',event=>{
 const tabButton=event.target.closest('[data-tab]');
 const openButton=event.target.closest('[data-open-tab]');
 const anchor=event.target.closest('a[data-open-tab]');
 const target=tabButton||openButton||anchor;
 if(!target)return;
 event.preventDefault();
 setTab(target.dataset.tab||target.dataset.openTab,true);
});
window.addEventListener('ay-account-change',event=>renderAccountUser(event.detail&&event.detail.user||null));
window.addEventListener('storage',event=>{
 if(event.key===PROGRESS_KEY||event.key===PRACTICE_KEY)render(getCourses());
});
window.addEventListener('pageshow',()=>render(getCourses()));
window.addEventListener('focus',()=>render(getCourses()));
document.addEventListener('DOMContentLoaded',function(){
 const data=getCourses();
 render(data);
 renderAccountUser(window.AyshanAccount||null);
 const tab=location.hash.replace('#','')||new URLSearchParams(location.search).get('tab')||'home';
 setTab(tab,false);
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
});
})();
