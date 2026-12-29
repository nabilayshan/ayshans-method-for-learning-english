(function(){
'use strict';
const KEY='ayshan-errors-v1';
const PROGRESS_KEY='ayshan-learning-progress-v1';
const PRACTICE_KEY='ayshan-practice-v1';
const SNAPSHOTS_KEY='ayshan-dictation-snapshots-v1';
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
function readJSON(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'')||fallback;}catch(_){return fallback;}}
function lessonList(){return Array.isArray(window.LESSONS)?window.LESSONS:[];}
function collectDictationAttempts(){
  const db=readJSON(PRACTICE_KEY,{});
  const attempts=[];
  Object.keys(db&&typeof db==='object'?db:{}).forEach(id=>{
    const record=db[id]||{};
    (Array.isArray(record.dictationAttempts)?record.dictationAttempts:[]).forEach(item=>{
      attempts.push({...item,lessonId:String(id),lessonTitle:lessonList()[Number(id)]?.title||('الدرس '+(Number(id)+1))});
    });
  });
  return attempts.sort((a,b)=>Number(b.createdAt)-Number(a.createdAt));
}
function renderLearningOverview(){
  const progress=readJSON(PROGRESS_KEY,{});
  const rows=Object.values(progress&&typeof progress==='object'?progress:{});
  const attempts=collectDictationAttempts();
  const avg=attempts.length?Math.round(attempts.reduce((sum,item)=>sum+(Number(item.score)||0),0)/attempts.length):0;
  const visited=rows.filter(item=>Number(item.lastOpenedAt)>0).length;
  const last=rows.slice().sort((a,b)=>Number(b.updatedAt)-Number(a.updatedAt))[0];
  const metrics=[
    ['دروس بدأت بها',visited,'الدروس التي فتحتها على هذا الحساب أو الجهاز'],
    ['محاولات الاستماع',attempts.length,'اختبارات الإملاء المسجلة'],
    ['متوسط الدرجات',attempts.length?avg+'%':'—','متوسط نتائج محاولاتك المسجلة'],
    ['آخر نشاط',last?stamp(last.updatedAt):'—',last?(last.lessonTitle||'آخر درس'):'لم يبدأ نشاط بعد']
  ];
  const root=$('learning-overview');if(!root)return;root.replaceChildren();
  metrics.forEach(item=>{const card=el('div','metric');card.append(el('span','label',item[0]),el('strong','',item[1]),el('small','',item[2]));root.appendChild(card);});
}
function renderCourseProgress(){
  const root=$('course-progress');if(!root)return;
  const progress=readJSON(PROGRESS_KEY,{}),lessons=lessonList();root.replaceChildren();
  if(!lessons.length){addEmpty(root,'لا توجد دروس متاحة حالياً.');return;}
  lessons.forEach((lesson,index)=>{
    const record=progress[String(index)]||{},total=Array.isArray(lesson.turns)?lesson.turns.length:0;
    const active=Number(record.lastOpenedAt)>0,visited=Number(record.furthestTurnIndex);
    const reached=active?Math.max(0,Math.min(total,visited+1)):0,percent=total?Math.round(reached/total*100):0;
    const row=el('div','course-progress-row'),info=el('div','');
    info.append(el('div','course-progress-title',lesson.title||('الدرس '+(index+1))),
      el('div','course-progress-sub',active?'آخر موضع وصلت إليه: الفقرة '+(Number(record.lastTurnIndex||0)+1)+' من '+total:'لم تبدأ هذا الدرس بعد'));
    const action=el('a','course-progress-action',active?'متابعة الدرس':'ابدأ الدرس');
    action.href='./lesson.html?id='+index+(active?'#turn-'+Number(record.lastTurnIndex||0):'');
    row.append(info,el('div','course-progress-meta',active?percent+'% من الفقرات':'جديد'),action);
    const track=el('div','course-progress-track'),fill=el('div','course-progress-fill');fill.style.width=percent+'%';
    track.appendChild(fill);row.appendChild(track);root.appendChild(row);
  });
}
function renderRecentDictation(){
  const root=$('recent-dictation');
  if(!root)return;
  root.replaceChildren();
  const attempts=collectDictationAttempts().slice(0,8);
  if(!attempts.length){addEmpty(root,'ستظهر هنا نتائج اختبارات الاستماع والكتابة بعد إرسال أول إجابة.');return;}
  attempts.forEach(item=>{
    const row=el('div','dictation-row'),details=el('div','');
    details.append(el('div','dictation-row-title',item.lessonTitle),
      el('div','dictation-row-meta','الفقرة '+(Number(item.turnIndex||0)+1)+' · '+stamp(item.createdAt)));
    const link=el('a','','مراجعة الدرس');
    link.href='./lesson.html?id='+encodeURIComponent(item.lessonId)+'#turn-'+Number(item.turnIndex||0);
    const score=el('span','dictation-score-pill',(Number(item.score)||0)+'%');
    details.appendChild(link);row.append(details,score);root.appendChild(row);
  });
}
function renderSavedSnapshots(){
  const root=$('saved-dictation-snapshots');
  if(!root)return;
  root.replaceChildren();
  const store=readJSON(SNAPSHOTS_KEY,{version:1,items:[]});
  const items=Array.isArray(store.items)?store.items:[];
  if(!items.length){
    addEmpty(root,'لم تحفظ مراحل مقارنة بعد. من بطاقة الاختبار اضغط «حفظ نتيجتك كما هي» بعد ظهور النتيجة.');
    return;
  }
  const chronological=items.slice().sort((a,b)=>Number(a.createdAt)-Number(b.createdAt));
  const previousScore=new Map(),previousMeaningScore=new Map();
  chronological.forEach(item=>{
    const key=String(item.lessonId)+'|'+String(item.turnIndex);
    item.previousScore=previousScore.has(key)?previousScore.get(key):null;
    if(item.score!==null&&item.score!==undefined&&Number.isFinite(Number(item.score))){
      previousScore.set(key,Number(item.score));
    }
    item.previousMeaningScore=previousMeaningScore.has(key)?previousMeaningScore.get(key):null;
    if(item.meaningScore!==null&&item.meaningScore!==undefined&&Number.isFinite(Number(item.meaningScore))){
      previousMeaningScore.set(key,Number(item.meaningScore));
    }
  });
  items.slice().sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)).slice(0,30).forEach(item=>{
    const row=el('article','saved-snapshot');
    const top=el('div','saved-snapshot-top');
    const details=el('div','');
    details.append(el('div','saved-snapshot-title',item.lessonTitle||('الدرس '+(Number(item.lessonId)+1))),
      el('div','saved-snapshot-meta','الفقرة '+(Number(item.turnIndex||0)+1)+' · '+stamp(item.createdAt)));
    const scores=el('div','saved-snapshot-scores');
    if(item.score!==null&&item.score!==undefined&&Number.isFinite(Number(item.score))){
      scores.appendChild(el('span','saved-snapshot-score','الاستماع '+Number(item.score)+'%'));
    }else{
      scores.appendChild(el('span','saved-snapshot-score is-unavailable','الاستماع —'));
    }
    if(item.meaningScore!==null&&item.meaningScore!==undefined&&Number.isFinite(Number(item.meaningScore))){
      scores.appendChild(el('span','saved-snapshot-meaning-score','الفهم '+Number(item.meaningScore)+'%'));
    }else{
      scores.appendChild(el('span','saved-snapshot-meaning-score is-unavailable','الفهم —'));
    }
    top.append(details,scores);row.appendChild(top);
    if(item.score!==null&&item.score!==undefined&&item.previousScore!==null&&item.previousScore!==undefined){
      const delta=(Number(item.score)||0)-Number(item.previousScore);
      row.appendChild(el('div','saved-snapshot-trend '+(delta>0?'up':(delta<0?'down':'same')),
        delta>0?'تحسن الاستماع '+delta+' نقطة مقارنة بالمحاولة السابقة':(delta<0?'انخفاض الاستماع '+Math.abs(delta)+' نقطة مقارنة بالمحاولة السابقة':'نتيجة الاستماع مماثلة للمحاولة السابقة')));
    }else{
      row.appendChild(el('div','saved-snapshot-trend same','خط الأساس الأول لدقة الاستماع لهذه الفقرة'));
    }
    if(item.meaningScore!==null&&item.meaningScore!==undefined&&item.previousMeaningScore!==null&&item.previousMeaningScore!==undefined){
      const meaningDelta=Number(item.meaningScore)-Number(item.previousMeaningScore);
      row.appendChild(el('div','saved-snapshot-trend '+(meaningDelta>0?'up':(meaningDelta<0?'down':'same')),
        meaningDelta>0?'تحسن الفهم '+meaningDelta+' نقطة مقارنة بالمحاولة السابقة':(meaningDelta<0?'انخفاض الفهم '+Math.abs(meaningDelta)+' نقطة مقارنة بالمحاولة السابقة':'نتيجة الفهم مماثلة للمحاولة السابقة')));
    }
    const review=document.createElement('details');
    review.className='saved-snapshot-details';
    const summary=document.createElement('summary');summary.textContent='عرض شرحي وإجابتي والمرجع المحفوظ';
    const meaningLabel=el('div','saved-snapshot-meta','شرحك بالعربية');
    const meaning=el('div','saved-snapshot-answer',item.arabicExplanation||'لم يُكتب شرح بالعربية في هذه المرحلة.');
    const matchedLabel=el('div','saved-snapshot-meta','أفكار التقطتها إجابتك');
    const matched=el('div','saved-snapshot-answer',Array.isArray(item.meaningMatched)&&item.meaningMatched.length?item.meaningMatched.join(' · '):'لا توجد بيانات محفوظة عن عناصر الفهم لهذه المحاولة.');
    const missingLabel=el('div','saved-snapshot-meta','أفكار تحتاج إلى مراجعة');
    const missing=el('div','saved-snapshot-answer',Array.isArray(item.meaningMissing)&&item.meaningMissing.length?item.meaningMissing.join(' · '):'لا توجد عناصر ناقصة محفوظة لهذه المحاولة.');
    const partialLabel=el('div','saved-snapshot-meta','أفكار فُهمت جزئياً');
    const partial=el('div','saved-snapshot-answer',Array.isArray(item.meaningPartial)&&item.meaningPartial.length?item.meaningPartial.join(' · '):'لا توجد أفكار جزئية محفوظة.');
    const methodLabel=el('div','saved-snapshot-meta','طريقة تقييم الفهم');
    const method=el('div','saved-snapshot-answer',item.meaningMethod==='ai_semantic'?'تحليل دلالي مدعوم بالذكاء الاصطناعي':'تصحيح محلي وفق معايير الدرس');
    const feedbackLabel=el('div','saved-snapshot-meta','ملاحظة التقييم');
    const feedback=el('div','saved-snapshot-answer',item.meaningFeedback||'لا توجد ملاحظة إضافية محفوظة.');
    const translationLabel=el('div','saved-snapshot-meta','الترجمة العربية المرجعية');
    const translation=el('div','saved-snapshot-answer translation',item.referenceTranslation||'لم تكن الترجمة المرجعية محفوظة في هذه اللقطة القديمة؛ افتح الدرس لعرض الترجمة الحالية.');
    const englishLabel=el('div','saved-snapshot-meta','النص الإنجليزي الذي كتبته');
    const typed=el('div','saved-snapshot-answer english',item.typedEnglish||'لم تُكتب إجابة إنجليزية في هذه المرحلة.');
    const sourceLabel=el('div','saved-snapshot-meta','النص الإنجليزي المرجعي');
    const source=el('div','saved-snapshot-answer original',item.sourceText||'ارجع إلى الدرس لعرض النص المرجعي.');
    review.append(summary,meaningLabel,meaning,matchedLabel,matched,partialLabel,partial,methodLabel,method,feedbackLabel,feedback,missingLabel,missing,
      translationLabel,translation,englishLabel,typed,sourceLabel,source);
    if(Array.isArray(item.transcriptionCorrections)&&item.transcriptionCorrections.length){
      const errorsLabel=el('div','saved-snapshot-meta','تصحيحات الكتابة المحفوظة');
      const errors=el('div','saved-snapshot-answer','');
      item.transcriptionCorrections.forEach(error=>{
        const line=document.createElement('div');
        const place=error.position?(' · السطر '+(error.position.line||'—')+' · الجملة '+(error.position.sentence||'—')):'';
        line.textContent=(error.kind==='partial-contraction'?'نقص لاحقة ':error.kind==='missing'?'كلمة ناقصة ':error.kind==='extra'?'كلمة زائدة ':'خطأ ')+(error.actual||'')+' ← '+(error.expected||'')+(error.missingSuffix||'')+place;
        errors.appendChild(line);
      });
      review.append(errorsLabel,errors);
    }
    row.appendChild(review);
    const link=el('a','saved-snapshot-open','افتح الدرس وراجع هذه الفقرة');
    link.href='./lesson.html?id='+encodeURIComponent(item.lessonId)+'#turn-'+Number(item.turnIndex||0);
    row.appendChild(link);
    root.appendChild(row);
  });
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
  renderLearningOverview();
  renderCourseProgress();
  renderRecentDictation();
  renderSavedSnapshots();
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