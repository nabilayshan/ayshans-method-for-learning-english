(function(){
'use strict';
const THEME_KEY='ayshan-theme-v1';
const root=document.documentElement;
const readTheme=()=>{
  try{return localStorage.getItem(THEME_KEY)==='dark'?'dark':'light';}
  catch(_){return root.getAttribute('data-theme')==='dark'?'dark':'light';}
};
let currentTheme=readTheme();
function setTheme(theme,persist){
  currentTheme=theme==='dark'?'dark':'light';
  root.setAttribute('data-theme',currentTheme);
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta)meta.setAttribute('content',currentTheme==='dark'?'#101d31':'#eef5ff');
  if(persist!==false){
    try{localStorage.setItem(THEME_KEY,currentTheme);}catch(_){}
  }
  updateThemeButtons();
}
function makeButton(className,label,ariaLabel){
  const button=document.createElement('button');
  button.type='button';button.className=className;
  button.setAttribute('aria-label',ariaLabel||label);
  button.title=ariaLabel||label;
  button.textContent=label;
  return button;
}
const host=document.querySelector('.dashboard-header .header-row')||
  document.querySelector('.top')||
  document.querySelector('nav.top')||
  document.querySelector('header');
if(!host||document.getElementById('site-shell-tools'))return;
const tools=document.createElement('div');
tools.id='site-shell-tools';tools.className='site-shell-tools';
const menuButton=makeButton('site-menu-button','☰','فتح قائمة المنصة');
menuButton.setAttribute('aria-expanded','false');menuButton.setAttribute('aria-controls','site-drawer');
const themeButton=makeButton('site-theme-button','','تغيير الوضع اللوني');
themeButton.innerHTML='<span class="theme-symbol" aria-hidden="true"></span><span class="theme-label"></span>';
tools.append(menuButton,themeButton);
host.appendChild(tools);

const backdrop=document.createElement('div');
backdrop.className='site-drawer-backdrop';backdrop.id='site-drawer-backdrop';backdrop.hidden=true;
const drawer=document.createElement('aside');
drawer.className='site-drawer';drawer.id='site-drawer';drawer.setAttribute('aria-label','قائمة المنصة');drawer.setAttribute('aria-hidden','true');
drawer.setAttribute('aria-modal','true');drawer.setAttribute('role','dialog');
const head=document.createElement('div');head.className='site-drawer-head';
const brand=document.createElement('div');brand.className='site-drawer-brand';
const mark=document.createElement('span');mark.className='site-drawer-brand-mark';mark.textContent='AY';
const brandText=document.createElement('span');brandText.textContent="AYSHAN'S METHOD";
brand.append(mark,brandText);
const closeButton=makeButton('site-drawer-close','×','إغلاق القائمة');
head.append(brand,closeButton);
const profile=document.createElement('div');profile.className='site-drawer-profile';
const avatar=document.createElement('span');avatar.className='site-drawer-avatar';avatar.textContent='A';
const user=document.createElement('div');user.className='site-drawer-user';
const userName=document.createElement('strong');userName.textContent='حسابك التعليمي';
const userSub=document.createElement('small');userSub.textContent='لم تسجل الدخول بعد';
user.append(userName,userSub);profile.append(avatar,user);
const nav=document.createElement('nav');nav.className='site-drawer-links';nav.setAttribute('aria-label','روابط المنصة');
const section1=document.createElement('div');section1.className='site-drawer-section-label';section1.textContent='التعلّم';
nav.appendChild(section1);
function link(icon,label,href,key){
 const a=document.createElement('a');a.href=href;a.dataset.navKey=key||'';
 const glyph=document.createElement('span');glyph.className='site-drawer-link-icon';glyph.setAttribute('aria-hidden','true');glyph.textContent=icon;
 const text=document.createElement('span');text.textContent=label;
 a.append(glyph,text);nav.appendChild(a);return a;
}
const currentPath=location.pathname.split('/').pop()||'index.html';
const params=new URLSearchParams(location.search);
const lessonId=params.get('id');
const seriesId=params.get('id');
link('⌂','الرئيسية','./index.html#home','home');
link('▤','مسارات التعلّم والسلاسل','./index.html#paths','paths');
let currentLessonHref='';
if((currentPath==='lesson.html'||currentPath==='practice.html')&&lessonId!==null){
 currentLessonHref='./lesson.html?id='+encodeURIComponent(lessonId);
}
if(currentPath==='series.html'&&seriesId!==null){
 link('≡','السلسلة الحالية','./series.html?id='+encodeURIComponent(seriesId),'series');
}
if(currentLessonHref&&currentPath!=='lesson.html')link('↩','العودة إلى الدرس',''+currentLessonHref,'lesson');
if(lessonId!==null&&(currentPath==='lesson.html'||currentPath==='practice.html')){
 link('✎','التدريب والاختبار','./practice.html?id='+encodeURIComponent(lessonId),'practice');
}
const divider=document.createElement('div');divider.className='site-drawer-divider';nav.appendChild(divider);
const section2=document.createElement('div');section2.className='site-drawer-section-label';section2.textContent='حسابك وتقدّمك';nav.appendChild(section2);
link('◉','حسابي','./index.html#account','account');
link('▥','التقدّم والنتائج وسجل الأخطاء','./progress.html','progress');
const themeRow=document.createElement('div');themeRow.className='site-drawer-theme';
const themeText=document.createElement('span');themeText.textContent='مظهر المنصة';
const drawerTheme=makeButton('drawer-theme-toggle','','تبديل الوضع اللوني');
drawerTheme.innerHTML='<span class="theme-symbol" aria-hidden="true"></span><span class="theme-label"></span>';
themeRow.append(themeText,drawerTheme);
const foot=document.createElement('div');foot.className='site-drawer-foot';foot.textContent="Ayshan's Method for Learning English";
drawer.append(head,profile,nav,themeRow,foot);
document.body.append(backdrop,drawer);
function updateThemeButtons(){
 const dark=currentTheme==='dark';
 [themeButton,drawerTheme].forEach(button=>{
  const symbol=button.querySelector('.theme-symbol'),label=button.querySelector('.theme-label');
  if(symbol)symbol.textContent=dark?'☀':'☾';
  if(label)label.textContent=dark?'نهاري':'ليلي';
  button.title=dark?'التبديل إلى الوضع النهاري':'التبديل إلى الوضع الليلي';
  button.setAttribute('aria-label',button.title);
  button.setAttribute('aria-pressed',String(dark));
 });
}
function toggleTheme(){setTheme(currentTheme==='dark'?'light':'dark',true);}
function openDrawer(){
 backdrop.hidden=false;
 requestAnimationFrame(()=>{backdrop.classList.add('is-open');drawer.classList.add('is-open');});
 drawer.setAttribute('aria-hidden','false');menuButton.setAttribute('aria-expanded','true');
 document.body.dataset.drawerOpen='true';document.body.style.overflow='hidden';
 closeButton.focus();
}
function closeDrawer(){
 drawer.classList.remove('is-open');backdrop.classList.remove('is-open');
 drawer.setAttribute('aria-hidden','true');menuButton.setAttribute('aria-expanded','false');
 delete document.body.dataset.drawerOpen;document.body.style.overflow='';
 window.setTimeout(()=>{if(!drawer.classList.contains('is-open'))backdrop.hidden=true;},240);
 menuButton.focus();
}
menuButton.addEventListener('click',()=>drawer.classList.contains('is-open')?closeDrawer():openDrawer());
closeButton.addEventListener('click',closeDrawer);
backdrop.addEventListener('click',closeDrawer);
themeButton.addEventListener('click',toggleTheme);
drawerTheme.addEventListener('click',toggleTheme);
nav.addEventListener('click',event=>{if(event.target.closest('a'))closeDrawer();});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&drawer.classList.contains('is-open'))closeDrawer();
});
function updateAccount(user){
 const meta=user&&user.user_metadata?user.user_metadata:{};
 const name=user?(meta.full_name||meta.name||meta.given_name||(user.email||'').split('@')[0]||'متعلم'):'حسابك التعليمي';
 userName.textContent=name;
 userSub.textContent=user?(user.email||'حسابك متصل'):'لم تسجل الدخول بعد';
 const picture=meta.avatar_url||meta.picture||'';
 let safe='';
 try{const parsed=new URL(picture);if(parsed.protocol==='https:')safe=parsed.href;}catch(_){}
 const current=document.getElementById('site-drawer-avatar')||avatar;
 if(user&&safe){
  if(current.tagName==='IMG'&&current.src===safe)return;
  const img=document.createElement('img');img.className='site-drawer-avatar';img.id='site-drawer-avatar';img.alt='الصورة الشخصية';img.src=safe;
  current.replaceWith(img);
 }else{
  if(current.tagName==='IMG'){
   const fallback=document.createElement('span');fallback.className='site-drawer-avatar';fallback.id='site-drawer-avatar';fallback.textContent=name.trim().slice(0,1).toUpperCase()||'A';current.replaceWith(fallback);
  }else{current.textContent=name.trim().slice(0,1).toUpperCase()||'A';}
 }
}
window.addEventListener('ay-account-change',event=>updateAccount(event.detail&&event.detail.user||null));
if(window.AyshanAccount)updateAccount(window.AyshanAccount);
window.addEventListener('storage',event=>{
 if(event.key===THEME_KEY)setTheme(event.newValue==='dark'?'dark':'light',false);
});
setTheme(currentTheme,false);
const activeKey=currentPath==='index.html'?(location.hash==='#paths'?'paths':(location.hash==='#account'?'account':'home')):
 currentPath==='progress.html'?'progress':currentPath==='series.html'?'series':
 currentPath==='practice.html'?'practice':currentPath==='lesson.html'?'lesson':'';
if(activeKey){
 const active=nav.querySelector('[data-nav-key="'+activeKey+'"]');
 if(active)active.setAttribute('aria-current','page');
}
})();
