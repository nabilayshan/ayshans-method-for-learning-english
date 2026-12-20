(function(){
'use strict';
const KEY='ayshan-errors-v1';
const CATEGORIES={
  spelling:{label:'إملاء',color:'#e34d4d'},
  pronunciation:{label:'صوت',color:'#3488e5'},
  tense:{label:'أزمنة',color:'#ed922e'},
  grammar:{label:'قواعد',color:'#98653d'}
};
const $=id=>document.getElementById(id);
function readStore(){
  try{
    const raw=JSON.parse(localStorage.getItem(KEY)||'{}');
    return {
      version:1,
      active:Array.isArray(raw.active)?raw.active:[],
      events:Array.isArray(raw.events)?raw.events:[]
    };
  }catch(_){return {version:1,active:[],events:[]};}
}
function saveStore(store){
  try{localStorage.setItem(KEY,JSON.stringify(store));return true;}
  catch(_){status('تعذر حفظ التغيير. مساحة التخزين في المتصفح قد تكون ممتلئة.');return false;}
}
function status(message){$('status').textContent=message||'';}
function stamp(value){
  const date=new Date(Number(value)||0);
  if(!Number.isFinite(date.getTime())||!value)return '—';
  return new Intl.DateTimeFormat('ar',{dateStyle:'medium',timeStyle:'short'}).format(date);
}
function shortDate(date){
  return new Intl.DateTimeFormat('ar',{day:'numeric',month:'numeric'}).format(date);
}
function weekStart(date){
  const d=new Date(date);
  d.setHours(0,0,0,0);
  const offset=(d.getDay()+6)%7;
  d.setDate(d.getDate()-offset);
  return d;
}
function el(tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined)node.textContent=String(text);
  return node;
}
function addEmpty(parent,message){
  parent.replaceChildren(el('div','empty',message));
}
function renderOverview(store){
  const now=new Date();
  const currentStart=now.getTime()-7*86400000;
  const previousStart=currentStart-7*86400000;
  const thisWeek=store.events.filter(e=>Number(e.timestamp)>=currentStart&&Number(e.timestamp)<=now.getTime()).length;
  const previousWeek=store.events.filter(e=>Number(e.timestamp)>=previousStart&&Number(e.timestamp)<currentStart).length;
  const lessons=new Set(store.events.map(e=>String(e.lessonId||'')).filter(Boolean));
  let comparison='لا توجد بيانات كافية للأسبوع السابق';
  if(previousWeek>0){
    const diff=thisWeek-previousWeek;
    const pct=Math.round(Math.abs(diff)/previousWeek*100);
    comparison=diff<0?'انخفض التسجيل '+pct+'% مقارنة بالأسبوع السابق':diff>0?'زاد التسجيل '+pct+'% مقارنة بالأسبوع السابق':'مساوٍ للأسبوع السابق';
  }else if(thisWeek>0){
    comparison='بدأ تسجيل الأخطاء هذا الأسبوع؛ لا توجد بيانات سابقة للمقارنة';
  }
  const metrics=[
    ['أخطاء نشطة',store.active.length,'العناصر التي ما زالت مميزة داخل الدروس'],
    ['مرات التسجيل',store.events.length,'إجمالي عمليات تصنيف الأخطاء'],
    ['آخر 7 أيام',thisWeek,comparison],
    ['دروس مسجلة',lessons.size,'عدد الدروس التي ظهر فيها تصنيف خطأ']
  ];
  const root=$('overview');root.replaceChildren();
  metrics.forEach(item=>{
    const card=el('div','metric');
    card.append(el('span','label',item[0]),el('strong','',item[1].toLocaleString('ar')),el('small','',item[2]));
    root.appendChild(card);
  });
}
function renderCategories(store){
  const root=$('category-metrics');root.replaceChildren();
  Object.keys(CATEGORIES).forEach(key=>{
    const active=store.active.filter(e=>e.category===key).length;
    const total=store.events.filter(e=>e.category===key).length;
    const card=el('div','category-card');
    card.style.setProperty('--cat',CATEGORIES[key].color);
    card.append(el('span','',CATEGORIES[key].label),el('strong','',active.toLocaleString('ar')),el('small','',total.toLocaleString('ar')+' مرة تسجيل'));
    root.appendChild(card);
  });
}
function renderWeekly(store){
  const root=$('weekly-chart');root.replaceChildren();
  const first=weekStart(new Date());
  const weeks=[];
  for(let i=7;i>=0;i--){
    const start=new Date(first);start.setDate(start.getDate()-i*7);
    const end=new Date(start);end.setDate(end.getDate()+7);
    const count=store.events.filter(e=>Number(e.timestamp)>=start.getTime()&&Number(e.timestamp)<end.getTime()).length;
    weeks.push({start,count});
  }
  const max=Math.max(1,...weeks.map(w=>w.count));
  weeks.forEach((week,index)=>{
    const col=el('div','bar-column');
    col.appendChild(el('span','bar-value',week.count.toLocaleString('ar')));
    const bar=el('div','bar');
    bar.style.height=Math.max(4,week.count/max*100)+'%';
    bar.setAttribute('role','img');
    bar.setAttribute('aria-label',week.count+' أخطاء مسجلة');
    col.appendChild(bar);
    col.appendChild(el('span','bar-label',index===7?'هذا الأسبوع':shortDate(week.start)));
    root.appendChild(col);
  });
  const current=weeks[7].count,previous=weeks[6].count;
  let summary='الأسبوع الحالي حتى الآن: '+current+' · الأسبوع السابق: '+previous;
  if(previous>0&&current<previous)summary+=' · انخفاض في مرات التسجيل';
  else if(current>previous)summary+=' · ارتفاع في مرات التسجيل';
  $('weekly-summary').textContent=summary;
}
function renderLessons(store){
  const root=$('lesson-chart');root.replaceChildren();
  const groups=new Map();
  store.events.forEach(event=>{
    const id=String(event.lessonId||'unknown');
    if(!groups.has(id))groups.set(id,{title:event.lessonTitle||('الدرس '+id),count:0,unique:new Set()});
    const group=groups.get(id);group.count++;group.unique.add(event.category+'|'+(event.normalized||event.text||''));
  });
  const rows=Array.from(groups.values()).sort((a,b)=>b.count-a.count).slice(0,10);
  if(!rows.length){addEmpty(root,'ستظهر مقارنة الدروس بعد تصنيف أول خطأ.');return;}
  const max=Math.max(1,...rows.map(r=>r.count));
  rows.forEach(row=>{
    const line=el('div','lesson-row');
    line.appendChild(el('div','lesson-name',row.title));
    const track=el('div','lesson-track');
    const fill=el('div','lesson-fill');
    fill.style.width=(row.count/max*100)+'%';
    track.appendChild(fill);
    line.append(track,el('div','lesson-count',row.count+' / '+row.unique.size));
    root.appendChild(line);
  });
}
function renderActive(store){
  const root=$('active-errors');root.replaceChildren();
  const category=$('category-filter').value;
  const query=$('search-errors').value.trim().toLowerCase();
  const rows=store.active.filter(entry=>{
    const categoryMatch=category==='all'||entry.category===category;
    const text=String(entry.text||'').toLowerCase();
    return categoryMatch&&(!query||text.includes(query));
  }).sort((a,b)=>Number(b.lastAddedAt||0)-Number(a.lastAddedAt||0));
  if(!rows.length){addEmpty(root,store.active.length?'لا توجد نتائج مطابقة للبحث أو التصفية.':'لا توجد أخطاء نشطة بعد. أضف أول خطأ من بطاقة ترجمة داخل أحد الدروس.');return;}
  rows.forEach(entry=>{
    const meta=CATEGORIES[entry.category]||{label:'غير مصنف',color:'#888'};
    const card=el('article','error-card');
    card.style.setProperty('--cat',meta.color);
    const top=el('div','error-card-top');
    top.append(el('span','pill',meta.label),el('span','error-meta','× '+(Number(entry.occurrences)||1)+' تسجيل'));
    card.append(top,el('div','error-text',entry.text||''));
    card.appendChild(el('div','error-meta','أول إضافة: '+stamp(entry.firstAddedAt)+' · آخر إضافة: '+stamp(entry.lastAddedAt)));
    const sources=Array.isArray(entry.sources)?entry.sources:[];
    const links=el('div','source-links');
    sources.forEach(source=>{
      const a=el('a','',source.lessonTitle||('فتح الدرس '+source.lessonId));
      a.href='./lesson.html?id='+encodeURIComponent(source.lessonId);
      links.appendChild(a);
    });
    if(links.childNodes.length)card.appendChild(links);
    const actions=el('div','card-actions');
    const remove=el('button','btn-danger','إزالة العلامة من الدروس');
    remove.addEventListener('click',()=>{
      if(!confirm('إزالة هذا الخطأ من القائمة النشطة؟ سيبقى محفوظاً في السجل التاريخي.'))return;
      const latest=readStore();
      latest.active=latest.active.filter(item=>item.id!==entry.id);
      if(saveStore(latest)){status('أُزيلت العلامة من الدروس، مع الاحتفاظ بتاريخها.');renderAll();}
    });
    actions.appendChild(remove);card.appendChild(actions);root.appendChild(card);
  });
}
function renderHistory(store){
  const root=$('history-list');root.replaceChildren();
  const events=store.events.slice().sort((a,b)=>Number(b.timestamp)-Number(a.timestamp)).slice(0,40);
  if(!events.length){addEmpty(root,'سيظهر هنا سجل كل الأخطاء التي تضيفها من الدروس.');return;}
  events.forEach(event=>{
    const meta=CATEGORIES[event.category]||{label:'غير مصنف',color:'#888'};
    const row=el('div','history-row');
    const cat=el('span','history-category',meta.label);cat.style.color=meta.color;
    row.append(cat,el('span','history-text',event.text||''),el('span','history-date',(event.lessonTitle||'')+' · '+stamp(event.timestamp)));
    root.appendChild(row);
  });
}
function renderAll(){
  const store=readStore();
  renderOverview(store);
  renderCategories(store);
  renderWeekly(store);
  renderLessons(store);
  renderActive(store);
  renderHistory(store);
}
$('category-filter').addEventListener('change',renderAll);
$('search-errors').addEventListener('input',renderAll);
$('reset-active').addEventListener('click',()=>{
  const store=readStore();
  if(!store.active.length){status('لا توجد أخطاء نشطة لإعادة ضبطها.');return;}
  if(!confirm('إزالة جميع علامات الأخطاء من الدروس؟ سيبقى سجل المراجعة التاريخي محفوظاً.'))return;
  store.active=[];
  if(saveStore(store)){status('أُعيد ضبط الأخطاء النشطة، مع الاحتفاظ بالتاريخ والإحصاءات.');renderAll();}
});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
renderAll();
window.addEventListener('storage',function(event){if(event.key===KEY)renderAll();});
})();