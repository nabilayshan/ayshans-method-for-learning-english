(function(){
'use strict';
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const lessonIndex = Number(params.get('id'));
const DB_KEY = 'ayshan-practice-v1';
const TRANSLATION_KEY = 'ayshan-translation-cache-v1';
const READING_SETTINGS_KEY = 'ayshan-reading-enabled-v1';
const ERRORS_KEY = 'ayshan-errors-v1';
const LEARNING_PROGRESS_KEY = 'ayshan-learning-progress-v1';
const DICTATION_SNAPSHOTS_KEY = 'ayshan-dictation-snapshots-v1';

function readJSON(key, fallback){
  try { return JSON.parse(localStorage.getItem(key) || ''); } catch (_) { return fallback; }
}
function readDB(){ return readJSON(DB_KEY, {}); }
function writeDB(db){
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); return true; } catch (_) { return false; }
}
function getLessonRecord(){
  const db = readDB();
  return db[String(lessonIndex)] || {items:[], writing:{}, tenses:{}};
}
function updateLessonRecord(mutator){
  const db = readDB();
  const record = db[String(lessonIndex)] || {items:[], writing:{}, tenses:{}};
  if (!Array.isArray(record.items)) record.items = [];
  if (!record.writing) record.writing = {};
  if (!record.tenses) record.tenses = {};
  mutator(record);
  db[String(lessonIndex)] = record;
  if (!writeDB(db)) setStatus('تعذر حفظ التغييرات. مساحة التخزين في المتصفح قد تكون ممتلئة.');
}
function setStatus(message){ $('status').textContent = message || ''; }
function saveLearningProgress(turnIndex, opening){
  const all = readJSON(LEARNING_PROGRESS_KEY, {});
  const key = String(lessonIndex), old = all[key] && typeof all[key] === 'object' ? all[key] : {};
  const index = Math.max(0, Number(turnIndex) || 0), now = Date.now();
  const visited = Array.isArray(old.visitedTurns) ? old.visitedTurns : [];
  if (visited.indexOf(index) === -1) visited.push(index);
  old.lessonId = lessonIndex;
  old.lessonTitle = window.LESSONS && window.LESSONS[lessonIndex] ? window.LESSONS[lessonIndex].title : old.lessonTitle || '';
  old.lastTurnIndex = index;
  old.furthestTurnIndex = Math.max(Number(old.furthestTurnIndex) || 0, index);
  old.turnsTotal = window.LESSONS && window.LESSONS[lessonIndex] && Array.isArray(window.LESSONS[lessonIndex].turns)
    ? window.LESSONS[lessonIndex].turns.length : Number(old.turnsTotal) || 0;
  old.visitedTurns = visited.slice(-300);
  old.progressPercent = old.turnsTotal ? Math.round((old.furthestTurnIndex + 1) / old.turnsTotal * 100) : 0;
  old.lastOpenedAt = opening ? now : (Number(old.lastOpenedAt) || now);
  old.updatedAt = now;
  all[key] = old;
  try { localStorage.setItem(LEARNING_PROGRESS_KEY, JSON.stringify(all)); } catch (_) {}
}
function fail(message){
  $('page-title').textContent = 'تعذر فتح الدرس';
  $('page-sub').textContent = message;
}

async function start(){
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(function(){});
  }
  if (!Array.isArray(window.LESSONS) || !Number.isInteger(lessonIndex) || lessonIndex < 0 || lessonIndex >= window.LESSONS.length) {
    fail('رابط الدرس غير صحيح. ارجع إلى مكتبة الدروس واختر موضوعاً.');
    return;
  }
  const L = window.LESSONS[lessonIndex];
  if (!Array.isArray(L.turns)) {
    fail('بيانات هذا الدرس غير مكتملة.');
    return;
  }

  $('page-title').textContent = L.title;
  $('page-sub').textContent = L.subtitle || '';
  saveLearningProgress(0, true);
  document.title = L.title + ' — Ayshan\'s Method';
  $('ltitle').textContent = L.title;
  $('lsub').textContent = L.subtitle || '';

  const hasAudio = typeof L.audio === 'string' && L.audio.trim().length > 0;
  if (!hasAudio) {
    $('audio-box').hidden = true;
    ['play','stop','next','prev','save'].forEach(function(id){ $(id).hidden = true; });
    $('rate').closest('label').hidden = true;
    $('reading-mode').closest('label').hidden = true;
    $('offline').textContent = 'النص والتدريب متاحان الآن. سيُضاف الصوت إلى هذا الدرس عند تجهيز ملفه.';
  }

  const names = {
    Host:'Talk Show Host — المذيعة',
    Adams:'Dr. Adams — الدكتور آدامز',
    'Speaker 1':'Speaker 1 — المتحدث الأول',
    'Speaker 2':'Speaker 2 — المتحدث الثاني'
  };
  const turnsRoot = $('turns');
  const turnEls = [], wordEls = [], starts = [], wordTimingWeights = [];
  const dictationCards = [];
  let dictationTurnIndex = null;
  const allReadingSettings = readJSON(READING_SETTINGS_KEY, {});
  const lessonReadingSettings = allReadingSettings[String(lessonIndex)] &&
    typeof allReadingSettings[String(lessonIndex)] === 'object'
    ? allReadingSettings[String(lessonIndex)] : {};
  function isTurnReadingEnabled(turnIndex){
    return lessonReadingSettings[String(turnIndex)] !== false;
  }
  let repeatTurnIndex = null;
  let repeatSpeechTimer = null;
  let pendingAudioRepeatIndex = null;
  let audioTimingReady = false;
  let expectedInternalSeek = null;
  let lastTrackedProgressTurn = null;
  let floatingScrubbing = false;
  let floatingScrubTurnIndex = null;
  let lastScrubbedTurnIndex = null;
  let lastScrubbedTime = null;
  const repeatButtons = [];
  function stopSpeechRepeat(){
    if (repeatSpeechTimer) clearTimeout(repeatSpeechTimer);
    repeatSpeechTimer = null;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }
  function speakRepeatTurn(turnIndex){
    if (repeatTurnIndex !== turnIndex) return;
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setRepeatTurn(null);
      setStatus('ميزة القراءة الصوتية غير متاحة في هذا المتصفح.');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(String(L.turns[turnIndex].text || ''));
    utterance.lang = 'en-US';
    utterance.rate = 0.88;
    utterance.onstart = function(){ setStatus('تُقرأ الفقرة ' + (turnIndex + 1) + ' بصوت إنجليزي أمريكي.'); };
    utterance.onend = function(){
      if (repeatTurnIndex === turnIndex) {
        repeatSpeechTimer = setTimeout(function(){ speakRepeatTurn(turnIndex); }, 250);
      }
    };
    utterance.onerror = function(){
      if (repeatTurnIndex === turnIndex) {
        setRepeatTurn(null);
        setStatus('تعذر تكرار القراءة الصوتية لهذه الفقرة على هذا الجهاز.');
      }
    };
    window.speechSynthesis.speak(utterance);
  }
  function updateRepeatButtons(){
    repeatButtons.forEach(function(button, index){
      if (!button) return;
      const active = repeatTurnIndex === index;
      const timingAvailable = !hasAudio || Number(L.turns[index].duration) > 0;
      button.disabled = !timingAvailable;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      button.textContent = !timingAvailable ? 'التوقيت غير متاح' : (active ? '⏹ إيقاف التكرار' : '⟳ تكرار مستمر');
      button.title = !timingAvailable
        ? 'لا يمكن تكرار هذه الفقرة لأن توقيتها غير محدد في ملف الدرس'
        : (active ? 'إيقاف التكرار المستمر لهذه الفقرة' : 'إعادة تشغيل هذه الفقرة باستمرار حتى إيقافه يدوياً');
    });
  }
  function setRepeatTurn(turnIndex){
    const nextTurn = Number.isInteger(turnIndex) ? turnIndex : null;
    if (repeatTurnIndex !== nextTurn) stopSpeechRepeat();
    repeatTurnIndex = nextTurn;
    if (nextTurn === null) {
      pendingAudioRepeatIndex = null;
      expectedInternalSeek = null;
    }
    updateRepeatButtons();
    syncDictationButtons();
    const floatingRepeat=$('floating-repeat');
    if(floatingRepeat){
      const active=repeatTurnIndex!==null;
      floatingRepeat.classList.toggle('is-active',active);
      floatingRepeat.setAttribute('aria-pressed',String(active));
      floatingRepeat.textContent='⟳';
      floatingRepeat.title=active?'إيقاف التكرار المستمر للفقرة '+(repeatTurnIndex+1):'تفعيل التكرار المستمر للفقرة الحالية';
      floatingRepeat.setAttribute('aria-label',floatingRepeat.title);
    }
    if (repeatTurnIndex !== null) {
      setStatus('التكرار المستمر مفعّل للفقرة ' + (repeatTurnIndex + 1) + '. اضغط زر إيقاف التكرار عند الانتهاء.');
    }
  }
  function saveTurnReadingSetting(turnIndex, enabled){
    lessonReadingSettings[String(turnIndex)] = enabled;
    allReadingSettings[String(lessonIndex)] = lessonReadingSettings;
    try { localStorage.setItem(READING_SETTINGS_KEY, JSON.stringify(allReadingSettings)); }
    catch (_) { setStatus('تعذر حفظ حالة القراءة لهذه الفقرة على الجهاز.'); }
  }

  const ERROR_CATEGORIES = {
    spelling:{label:'إملاء', color:'#e34d4d', className:'error-spelling'},
    pronunciation:{label:'صوت', color:'#3488e5', className:'error-pronunciation'},
    tense:{label:'أزمنة', color:'#ed922e', className:'error-tense'},
    grammar:{label:'قواعد', color:'#98653d', className:'error-grammar'}
  };
  function readErrorStore(){
    const store = readJSON(ERRORS_KEY, {});
    if (!store || typeof store !== 'object') return {version:1, active:[], events:[]};
    if (!Array.isArray(store.active)) store.active = [];
    if (!Array.isArray(store.events)) store.events = [];
    store.version = 1;
    return store;
  }
  function saveErrorStore(store){
    try {
      localStorage.setItem(ERRORS_KEY, JSON.stringify(store));
      return true;
    } catch (_) {
      setStatus('تعذر حفظ سجل الأخطاء. قد تكون مساحة التخزين في المتصفح ممتلئة.');
      return false;
    }
  }
  function normalizeErrorText(text){
    return String(text || '').normalize('NFKC').toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9']+/g, ' ')
      .trim().replace(/\\s+/g, ' ');
  }
  function recordLearningError(text, category, turnIndex){
    const clean = String(text || '').replace(/\\s+/g, ' ').trim();
    const normalized = normalizeErrorText(clean);
    if (!clean || !normalized || !ERROR_CATEGORIES[category]) return;
    const store = readErrorStore();
    const now = Date.now();
    const lessonId = String(lessonIndex);
    let entry = store.active.find(function(item){
      return item.category === category && item.normalized === normalized;
    });
    const source = {lessonId:lessonId, lessonTitle:L.title, turnIndex:Number.isInteger(turnIndex) ? turnIndex : 0};
    if (entry) {
      entry.occurrences = (Number(entry.occurrences) || 1) + 1;
      entry.lastAddedAt = now;
      if (!Array.isArray(entry.sources)) entry.sources = [];
      if (!entry.sources.some(function(item){ return item.lessonId === lessonId; })) entry.sources.push(source);
    } else {
      entry = {
        id:'error-' + now + '-' + Math.random().toString(36).slice(2,8),
        text:clean,
        normalized:normalized,
        category:category,
        occurrences:1,
        firstAddedAt:now,
        lastAddedAt:now,
        sources:[source]
      };
      store.active.push(entry);
    }
    store.events.push({
      id:'event-' + now + '-' + Math.random().toString(36).slice(2,8),
      errorId:entry.id,
      text:clean,
      normalized:normalized,
      category:category,
      timestamp:now,
      lessonId:lessonId,
      lessonTitle:L.title,
      turnIndex:Number.isInteger(turnIndex) ? turnIndex : 0,
      repeated:entry.occurrences > 1
    });
    if (!saveErrorStore(store)) return;
    applyErrorHighlights();
    setStatus('تم حفظ العنصر في سجل ' + ERROR_CATEGORIES[category].label + '، وسيظل مميزاً في الدروس.');
  }
  function applyErrorHighlights(){
    const store = readErrorStore();
    const markerSets = wordEls.map(function(list){
      return list.map(function(){ return new Set(); });
    });
    wordEls.forEach(function(list, turnIndex){
      const tokens = list.map(function(span){ return normalizeErrorText(span.textContent); });
      store.active.forEach(function(entry){
        const phrase = normalizeErrorText(entry.normalized || entry.text).split(' ').filter(Boolean);
        if (!phrase.length || !ERROR_CATEGORIES[entry.category]) return;
        for (let start = 0; start <= tokens.length - phrase.length; start++) {
          let matches = true;
          for (let offset = 0; offset < phrase.length; offset++) {
            if (tokens[start + offset] !== phrase[offset]) { matches = false; break; }
          }
          if (matches) {
            for (let offset = 0; offset < phrase.length; offset++) {
              markerSets[turnIndex][start + offset].add(entry.category);
            }
          }
        }
      });
    });
    const colors = {spelling:'#e34d4d', pronunciation:'#3488e5', tense:'#ed922e', grammar:'#98653d'};
    wordEls.forEach(function(list, turnIndex){
      list.forEach(function(span, wordIndex){
        Object.keys(ERROR_CATEGORIES).forEach(function(category){
          span.classList.remove(ERROR_CATEGORIES[category].className);
        });
        const categories = Array.from(markerSets[turnIndex][wordIndex]);
        categories.forEach(function(category){
          span.classList.add(ERROR_CATEGORIES[category].className);
        });
        if (categories.length) {
          span.style.backgroundImage = categories.map(function(category){
            return 'linear-gradient(to right,' + colors[category] + ' 0 100%)';
          }).join(',');
          span.style.backgroundSize = categories.map(function(){ return '100% 3px'; }).join(',');
          span.style.backgroundPosition = categories.map(function(_, index){
            return 'left calc(100% - ' + (index * 3) + 'px)';
          }).join(',');
          span.style.backgroundRepeat = 'no-repeat';
          span.style.paddingBottom = Math.max(3, categories.length * 3) + 'px';
          span.title = 'خطأ مسجل: ' + categories.map(function(category){
            return ERROR_CATEGORIES[category].label;
          }).join('، ');
        } else {
          span.style.backgroundImage = '';
          span.style.backgroundSize = '';
          span.style.backgroundPosition = '';
          span.style.backgroundRepeat = '';
          span.style.paddingBottom = '';
          span.removeAttribute('title');
        }
      });
    });
  }
  function estimateSyllables(raw){
    const word=String(raw||'').toLowerCase().replace(/[^a-z]/g,'');
    const known={people:2,every:2,business:2,different:2,comfortable:3,interesting:3,family:2,usually:4,really:2,hours:1,our:1,fire:1,power:2,idea:3,language:2,several:2,general:3,actually:4,video:3,area:3,learned:1};
    if(known[word])return known[word];
    if(!word)return 1;
    let reduced=word;
    if(reduced.length>3)reduced=reduced.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/,'');
    const groups=reduced.match(/[aeiouy]+/g);
    let count=groups?groups.length:1;
    if(/[^aeiouy]le$/.test(word)&&word.length>3)count++;
    return Math.max(1,count);
  }
  function estimateWordTimingWeight(token){
    const word=String(token||'').replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi,'');
    const syllables=estimateSyllables(word);
    let weight=0.38+syllables*0.62+Math.max(0,word.length-7)*0.025;
    const mark=String(token||'').slice(-1);
    if(mark==='.'||mark==='!'||mark==='?')weight+=0.48;
    else if(mark===';'||mark===':')weight+=0.30;
    else if(mark===',')weight+=0.20;
    return weight;
  }
  let timingElapsed=0;
  L.turns.forEach(function(turn,turnIndex){
    starts.push(timingElapsed);
    const tokens=String(turn.text||'').trim().split(/\s+/).filter(Boolean);
    wordTimingWeights[turnIndex]=tokens.map(estimateWordTimingWeight);
    timingElapsed+=Math.max(0.05,Number(turn.duration)||0);
  });
  const estimatedTrackDuration=timingElapsed;
  let timingScale=1;
  function getTurnStart(turnIndex){return (starts[turnIndex]||0)*timingScale;}
  function getTurnDuration(turnIndex){return Math.max(0.05,(Number(L.turns[turnIndex].duration)||0)*timingScale);}
  function calibrateTimingToAudio(){
    const mediaDuration=Number(audio.duration);
    if(!Number.isFinite(mediaDuration)||mediaDuration<=0||estimatedTrackDuration<=0)return;
    timingScale=mediaDuration/estimatedTrackDuration;
    audioTimingReady=true;
    const floatingSeek=$('floating-audio-seek');
    if(floatingSeek)floatingSeek.disabled=false;
    lastMark='';
    if(!audio.seeking)markAt(audio.currentTime||0);
    if(pendingAudioRepeatIndex!==null&&repeatTurnIndex===pendingAudioRepeatIndex){
      const pending=pendingAudioRepeatIndex;pendingAudioRepeatIndex=null;beginAudioRepeat(pending);
    }
  }

  L.turns.forEach(function(turn,turnIndex){
    const card = document.createElement('div');
    card.className = 'turn';
    card.id = 'turn-' + turnIndex;
    card.dataset.speaker = turn.speaker || '';

    const cardHeader = document.createElement('div');
    cardHeader.className = 'turn-head';

    const speaker = document.createElement('div');
    speaker.className = 'speaker';
    speaker.textContent = names[turn.speaker] || turn.speaker || 'Speaker';

    const readingToggle = document.createElement('button');
    readingToggle.type = 'button';
    if (!hasAudio) readingToggle.hidden = true;
    readingToggle.className = 'turn-reading-toggle';
    readingToggle.setAttribute('aria-pressed', String(isTurnReadingEnabled(turnIndex)));
    readingToggle.setAttribute('aria-label', 'تبديل القراءة الصوتية لهذه الفقرة');
    readingToggle.title = 'السماح أو منع تشغيل صوت هذه الفقرة عند النقر على كلماتها';

    const readingIndicator = document.createElement('span');
    readingIndicator.className = 'reading-indicator';
    readingIndicator.setAttribute('aria-hidden', 'true');

    const readingLabel = document.createElement('span');
    readingLabel.className = 'reading-label';

    function updateReadingToggle(){
      const enabled = isTurnReadingEnabled(turnIndex);
      readingToggle.classList.toggle('is-off', !enabled);
      readingToggle.setAttribute('aria-pressed', String(enabled));
      readingLabel.textContent = enabled ? 'صوت' : 'صامت';
    }
    readingToggle.append(readingIndicator, readingLabel);
    updateReadingToggle();
    readingToggle.addEventListener('click', function(){
      const enabled = !isTurnReadingEnabled(turnIndex);
      saveTurnReadingSetting(turnIndex, enabled);
      updateReadingToggle();
      if (!enabled && repeatTurnIndex === turnIndex) setRepeatTurn(null);
      if (!enabled && playing && turnAt(audio.currentTime) === turnIndex) {
        audio.pause();
        setStatus('أوقفت القراءة الصوتية لهذه الفقرة.');
      }
    });

    cardHeader.append(speaker, readingToggle);
    card.appendChild(cardHeader);

    const words = document.createElement('div');
    words.className = 'words';
    const wordList = String(turn.text || '').trim().split(/\s+/);
    wordEls.push([]);
    wordList.forEach(function(word, wordIndex){
      const span = document.createElement('span');
      span.className = 'w';
      span.textContent = word;
      span.dataset.turn = String(turnIndex);
      span.dataset.word = String(wordIndex);
      span.addEventListener('click', function(event){
        if (selectionToolEnabled) {
          event.preventDefault();
          return;
        }
        if (longPressTriggered) {
          longPressTriggered = false;
          event.preventDefault();
          return;
        }
        const activeSelection = window.getSelection();
        if (suppressNextWordClick ||
            (selectionIsInsideLesson(activeSelection) && activeSelection.toString().trim().length >= 2)) {
          suppressNextWordClick = false;
          event.preventDefault();
          return;
        }
        if (activeSelection) activeSelection.removeAllRanges();
        if (currentBubble && currentBubble.isConnected) {
          currentBubble.remove();
          currentBubble = null;
          currentSelection = '';
          currentTranslation = '';
          translationRequestId++;
        }
        if (!isTurnReadingEnabled(turnIndex)) {
          setStatus('القراءة الصوتية متوقفة لهذه الفقرة. شغّل زر القراءة أعلى البطاقة أولاً.');
          return;
        }
        if (repeatTurnIndex !== null && repeatTurnIndex !== turnIndex) setRepeatTurn(null);
        seekTo(turnIndex, wordIndex);
      });
      words.appendChild(span);
      if (wordIndex < wordList.length - 1) words.appendChild(document.createTextNode(' '));
      wordEls[turnIndex].push(span);
    });
    card.appendChild(words);

    const dictationToggle=document.createElement('button');
    dictationToggle.type='button';
    dictationToggle.className='dictation-launch';
    dictationToggle.textContent='✍ اختبر نفسك الآن';
    dictationToggle.setAttribute('aria-expanded','false');
    dictationToggle.setAttribute('aria-controls','dictation-panel-'+turnIndex);
    const dictationPanel=document.createElement('section');
    dictationPanel.className='dictation-panel';
    dictationPanel.id='dictation-panel-'+turnIndex;
    dictationPanel.hidden=true;
    dictationPanel.setAttribute('aria-label','اختبار الاستماع والكتابة للفقرة '+(turnIndex+1));

    const dictationHead=document.createElement('div');
    dictationHead.className='dictation-panel-head';
    const dictationTitle=document.createElement('strong');
    dictationTitle.textContent='اختبار الفقرة';
    const hiddenBadge=document.createElement('span');
    hiddenBadge.className='dictation-hidden-badge';
    hiddenBadge.textContent='النص الأصلي مخفي';
    dictationHead.append(dictationTitle,hiddenBadge);

    const dictationHint=document.createElement('p');
    dictationHint.className='dictation-hint';
    dictationHint.textContent='اختبر فهمك أولاً، ثم دقة ما سمعته.';

    const dictationListen=document.createElement('button');
    dictationListen.type='button';
    dictationListen.className='dictation-listen';
    dictationListen.textContent=hasAudio?'▶ استمع إلى الفقرة':'🔊 انطق الفقرة';

    const dictationMeaningSection=document.createElement('section');
    dictationMeaningSection.className='dictation-task dictation-meaning-task';
    const meaningTitle=document.createElement('h4');
    meaningTitle.textContent='1 · فهم المعنى بالعربية';
    const meaningHint=document.createElement('p');
    meaningHint.textContent='اشرح الفكرة بأسلوبك، لا تترجم كلمة بكلمة.';
    const dictationMeaningTextarea=document.createElement('textarea');
    dictationMeaningTextarea.className='dictation-meaning-input';
    dictationMeaningTextarea.rows=4;
    dictationMeaningTextarea.dir='rtl';
    dictationMeaningTextarea.lang='ar';
    dictationMeaningTextarea.spellcheck=true;
    dictationMeaningTextarea.placeholder='اكتب ما فهمته من الفقرة…';
    const meaningActions=document.createElement('div');
    meaningActions.className='dictation-actions dictation-meaning-actions';
    const meaningSubmit=document.createElement('button');
    meaningSubmit.type='button';
    meaningSubmit.className='dictation-submit';
    meaningSubmit.textContent='انظر نتيجة الفهم';
    const meaningClear=document.createElement('button');
    meaningClear.type='button';
    meaningClear.className='dictation-clear';
    meaningClear.textContent='مسح الإجابة';
    const translationButton=document.createElement('button');
    translationButton.type='button';
    translationButton.className='dictation-translation-button';
    translationButton.textContent='اعرض الترجمة الصحيحة';
    meaningActions.append(meaningSubmit,meaningClear,translationButton);
    const meaningResult=document.createElement('div');
    meaningResult.className='dictation-meaning-result';
    meaningResult.hidden=true;
    const translationBox=document.createElement('div');
    translationBox.className='dictation-arabic-translation';
    translationBox.hidden=true;
    const translationText=document.createElement('p');
    translationText.dir='rtl';translationText.lang='ar';
    translationText.textContent=String(turn.arabicTranslation||'الترجمة المرجعية غير متاحة لهذه الفقرة.');
    translationBox.appendChild(translationText);
    dictationMeaningSection.append(meaningTitle,meaningHint,dictationMeaningTextarea,meaningActions,meaningResult,translationBox);

    const dictationEnglishSection=document.createElement('section');
    dictationEnglishSection.className='dictation-task dictation-english-task';
    const englishTitle=document.createElement('h4');
    englishTitle.textContent='2 · كتابة ما سمعته بالإنجليزية';
    const englishHint=document.createElement('p');
    englishHint.textContent='اكتب الكلمات كما سمعتها؛ تُقبل الاختصارات والصيغ المكافئة.';
    const dictationTextarea=document.createElement('textarea');
    dictationTextarea.className='dictation-input';
    dictationTextarea.rows=4;
    dictationTextarea.dir='ltr';
    dictationTextarea.lang='en';
    dictationTextarea.spellcheck=false;
    dictationTextarea.autocapitalize='off';
    dictationTextarea.placeholder='Type what you hear…';
    const englishActions=document.createElement('div');
    englishActions.className='dictation-actions dictation-english-actions';
    const englishSubmit=document.createElement('button');
    englishSubmit.type='button';
    englishSubmit.className='dictation-submit';
    englishSubmit.textContent='انظر نتيجة الاستماع';
    const englishClear=document.createElement('button');
    englishClear.type='button';
    englishClear.className='dictation-clear';
    englishClear.textContent='مسح الإجابة';
    const dictationSave=document.createElement('button');
    dictationSave.type='button';
    dictationSave.className='dictation-save';
    dictationSave.textContent='حفظ المرحلة';
    dictationSave.disabled=true;
    englishActions.append(englishSubmit,englishClear,dictationSave,dictationListen);
    const englishResult=document.createElement('div');
    englishResult.className='dictation-result';
    englishResult.hidden=true;
    dictationEnglishSection.append(englishTitle,englishHint,dictationTextarea,englishActions,englishResult);

    const dictationClose=document.createElement('button');
    dictationClose.type='button';
    dictationClose.className='dictation-close';
    dictationClose.textContent='إخفاء الاختبار وإظهار النص';
    dictationClose.hidden=true;
    dictationPanel.append(dictationHead,dictationHint,dictationMeaningSection,dictationEnglishSection);
    card.append(dictationPanel,dictationToggle);
    dictationCards[turnIndex]={
      card:card,words:words,panel:dictationPanel,toggle:dictationToggle,
      readingToggle:readingToggle,replay:null,repeatButton:null,listen:dictationListen,
      textarea:dictationTextarea,meaningTextarea:dictationMeaningTextarea,
      meaningSubmit:meaningSubmit,meaningClear:meaningClear,translationButton:translationButton,
      meaningResult:meaningResult,translationBox:translationBox,
      englishSubmit:englishSubmit,englishClear:englishClear,englishResult:englishResult,
      result:englishResult,save:dictationSave,close:dictationClose,
      lastComparison:null,lastMeaningResult:null,savedSnapshotId:null
    };
    dictationToggle.addEventListener('click',function(){toggleDictation(turnIndex);});
    dictationClose.addEventListener('click',function(){toggleDictation(turnIndex,false);});
    dictationListen.addEventListener('click',function(){listenToDictationTurn(turnIndex);});
    meaningSubmit.addEventListener('click',function(){startMeaningAssessment(turnIndex);});
    englishSubmit.addEventListener('click',function(){renderEnglishResult(turnIndex);});
    function updateSaveState(){
      dictationCards[turnIndex].savedSnapshotId=null;
      dictationSave.disabled=!dictationCards[turnIndex].lastComparison&&!dictationCards[turnIndex].lastMeaningResult;
      dictationSave.textContent='حفظ المرحلة';
    }
    function invalidateMeaningResult(){
      dictationCards[turnIndex].meaningResult.hidden=true;
      dictationCards[turnIndex].meaningRequestId=(dictationCards[turnIndex].meaningRequestId||0)+1;
      dictationCards[turnIndex].lastMeaningResult=null;
      translationBox.hidden=true;
      translationButton.textContent='اعرض الترجمة الصحيحة';
      updateSaveState();
    }
    function invalidateEnglishResult(){
      englishResult.hidden=true;
      dictationCards[turnIndex].lastComparison=null;
      updateSaveState();
    }
    meaningClear.addEventListener('click',function(){
      dictationMeaningTextarea.value='';
      invalidateMeaningResult();
    });
    englishClear.addEventListener('click',function(){
      dictationTextarea.value='';
      invalidateEnglishResult();
    });
    translationButton.addEventListener('click',function(){
      translationBox.hidden=!translationBox.hidden;
      translationButton.textContent=translationBox.hidden?'اعرض الترجمة الصحيحة':'إخفاء الترجمة';
    });
    dictationSave.addEventListener('click',function(){saveDictationSnapshot(turnIndex);});
    dictationTextarea.addEventListener('input',invalidateEnglishResult);
    dictationMeaningTextarea.addEventListener('input',invalidateMeaningResult);

    const replay = document.createElement('button');
    replay.className = 'replay';
    if (!hasAudio) replay.hidden = true;
    replay.textContent = '↻ إعادة هذه الفقرة';
    replay.addEventListener('click', function(){
      if (!isTurnReadingEnabled(turnIndex)) {
        setStatus('القراءة الصوتية متوقفة لهذه الفقرة. شغّل زر القراءة أعلى البطاقة أولاً.');
        return;
      }
      if (repeatTurnIndex !== null && repeatTurnIndex !== turnIndex) setRepeatTurn(null);
      seekTo(turnIndex, 0);
    });
    card.appendChild(replay);
    dictationCards[turnIndex].replay=replay;

    const repeatButton = document.createElement('button');
    repeatButton.type = 'button';
    repeatButton.className = 'repeat-toggle';
    repeatButton.setAttribute('aria-pressed', 'false');
    repeatButtons[turnIndex] = repeatButton;
    updateRepeatButtons();
    repeatButton.addEventListener('click', function(){
      if (hasAudio && !isTurnReadingEnabled(turnIndex)) {
        setStatus('القراءة الصوتية متوقفة لهذه الفقرة. شغّل زر القراءة أعلى البطاقة أولاً.');
        return;
      }
      if (repeatTurnIndex === turnIndex) {
        setRepeatTurn(null);
        setStatus('أُوقف التكرار المستمر. يمكنك متابعة التشغيل العادي.');
        return;
      }
      setRepeatTurn(turnIndex);
      if (hasAudio) beginAudioRepeat(turnIndex);
      else speakRepeatTurn(turnIndex);
    });
    card.appendChild(repeatButton);
    dictationCards[turnIndex].repeatButton=repeatButton;
    turnsRoot.appendChild(card);
    turnEls.push(card);
  });
  const resumeMatch = location.hash.match(/^#turn-(\d+)$/);
  if (resumeMatch) {
    const resumeIndex = Number(resumeMatch[1]);
    requestAnimationFrame(function(){
      const resumeCard = turnEls[resumeIndex];
      if (resumeCard) resumeCard.scrollIntoView({block:'start',behavior:'auto'});
    });
  }
  applyErrorHighlights();
  window.addEventListener('storage', function(event){
    if (event.key === ERRORS_KEY) applyErrorHighlights();
  });

  const audio = $('audio-player');
  audio.preload = 'metadata';
  audio.playsInline = true;
  audio.playbackRate = Number($('rate').value) || 1;

  const remoteUrl = hasAudio ? new URL(L.audio, document.baseURI).href : '';
  const audioName = hasAudio ? new URL(remoteUrl).pathname.split('/').pop() : '';
  const localUrl = hasAudio ? new URL('./' + audioName, document.baseURI).href : '';
  const audioSources = hasAudio ? (localUrl !== remoteUrl ? [localUrl, remoteUrl] : [remoteUrl]) : [];
  let sourceIndex = 0;
  let playing = false;
  let raf = null;
  let lastMark = '';
  let paragraphStopIndex = null;
  let completedParagraph = null;

  function loadSource(index){
    sourceIndex = index;
    audio.src = audioSources[index];
    audio.load();
  }
  if (hasAudio) loadSource(0);

  function turnAt(time){
    for(let i=0;i<L.turns.length;i++){
      const end=getTurnStart(i)+getTurnDuration(i);
      if(time<end||i===L.turns.length-1)return i;
    }
    return L.turns.length-1;
  }

  function formatAudioTime(seconds){
    const safe=Math.max(0,Math.floor(Number(seconds)||0));
    const minutes=Math.floor(safe/60),rest=safe%60;
    return String(minutes).padStart(2,'0')+':'+String(rest).padStart(2,'0');
  }
  function updateFloatingAudio(time){
    const dock=$('floating-audio-dock'),seek=$('floating-audio-seek'),label=$('floating-audio-time');
    if(!dock||!seek||!hasAudio)return;
    const current=Math.max(0,Number(time)||0);
    const activeTurn=floatingScrubbing&&Number.isInteger(floatingScrubTurnIndex)
      ? floatingScrubTurnIndex : (dictationTurnIndex!==null ? dictationTurnIndex : turnAt(current));
    const paragraphStart=getTurnStart(activeTurn);
    const paragraphDuration=getTurnDuration(activeTurn);
    const withinParagraph=Math.max(0,Math.min(paragraphDuration,current-paragraphStart));
    if(paragraphDuration>0){
      if(!floatingScrubbing)seek.value=String(Math.round(Math.max(0,Math.min(1,withinParagraph/paragraphDuration))*1000));
      seek.disabled=false;
    }else seek.disabled=true;
    if(label)label.textContent='الفقرة '+(activeTurn+1)+' · '+formatAudioTime(withinParagraph)+' / '+formatAudioTime(paragraphDuration);
    seek.setAttribute('aria-label','التقدم داخل الفقرة '+(activeTurn+1)+' فقط');
  }
  const floatingDock=$('floating-audio-dock');
  const floatingSeek=$('floating-audio-seek');
  const floatingRepeat=$('floating-repeat');
  const floatingPlayToggle=$('floating-play-toggle');
  function syncFloatingPlayback(){
    if(!floatingPlayToggle)return;
    const active=!!(hasAudio&&!audio.paused&&!audio.ended);
    floatingPlayToggle.classList.toggle('is-active',active);
    floatingPlayToggle.setAttribute('aria-pressed',String(active));
    floatingPlayToggle.textContent=active?'Ⅱ':'▶';
    floatingPlayToggle.title=active?'إيقاف مؤقت للصوت':'استئناف تشغيل الصوت';
    floatingPlayToggle.setAttribute('aria-label',floatingPlayToggle.title);
  }
  function updateFloatingKeyboardInset(){
    if(!floatingDock)return;
    const viewport=window.visualViewport;
    let inset=0;
    if(viewport){
      const covered=Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop);
      const active=document.activeElement;
      const editing=active&&((active.tagName==='TEXTAREA')||
        (active.tagName==='INPUT'&&!['range','button','checkbox','radio'].includes(active.type))||active.isContentEditable);
      if(editing&&covered>100)inset=covered;
    }
    document.documentElement.style.setProperty('--floating-keyboard-inset',Math.round(inset)+'px');
  }
  if(window.visualViewport){
    window.visualViewport.addEventListener('resize',updateFloatingKeyboardInset);
    window.visualViewport.addEventListener('scroll',updateFloatingKeyboardInset);
  }
  document.addEventListener('focusin',function(){setTimeout(updateFloatingKeyboardInset,80);});
  document.addEventListener('focusout',function(){setTimeout(updateFloatingKeyboardInset,180);});
  window.addEventListener('resize',updateFloatingKeyboardInset);
  updateFloatingKeyboardInset();
  if(floatingDock){floatingDock.hidden=!hasAudio;document.body.classList.toggle('has-floating-audio-dock',hasAudio);}
  if(floatingPlayToggle){
    floatingPlayToggle.hidden=!hasAudio;
    floatingPlayToggle.addEventListener('click',function(){
      if(!hasAudio)return;
      if(!audio.paused){audio.pause();}
      else{if(audio.ended)audio.currentTime=0;playAudio();}
      syncFloatingPlayback();
    });
  }
  audio.addEventListener('play',syncFloatingPlayback);
  audio.addEventListener('pause',syncFloatingPlayback);
  audio.addEventListener('ended',syncFloatingPlayback);
  syncFloatingPlayback();
  if(floatingSeek){
    floatingSeek.disabled=!hasAudio;
    floatingSeek.addEventListener('pointerdown',function(){
      floatingScrubbing=true;
      floatingScrubTurnIndex=turnAt(Number(audio.currentTime)||0);
      updateFloatingAudio(audio.currentTime);
    });
    function finishFloatingScrub(){
      floatingScrubbing=false;
      floatingScrubTurnIndex=null;
      updateFloatingAudio(audio.currentTime);
    }
    floatingSeek.addEventListener('pointerup',finishFloatingScrub);
    floatingSeek.addEventListener('pointercancel',finishFloatingScrub);
    floatingSeek.addEventListener('change',finishFloatingScrub);
    floatingSeek.addEventListener('input',function(){
      if(!hasAudio||!audioTimingReady)return;
      const activeTurn=Number.isInteger(floatingScrubTurnIndex)?floatingScrubTurnIndex:turnAt(Number(audio.currentTime)||0);
      const ratio=Math.max(0,Math.min(1,Number(floatingSeek.value)/1000));
      const start=getTurnStart(activeTurn),duration=getTurnDuration(activeTurn);
      const target=Math.min(start+duration-0.02,start+duration*ratio);
      if(repeatTurnIndex!==null&&repeatTurnIndex!==activeTurn)setRepeatTurn(null);
      lastScrubbedTurnIndex=activeTurn;lastScrubbedTime=target;expectedInternalSeek=null;
      audio.currentTime=target;markAt(target);updateFloatingAudio(target);
    });
  }
  if(floatingRepeat){
    floatingRepeat.setAttribute('aria-label','تفعيل التكرار المستمر');
    floatingRepeat.addEventListener('click',function(){
      if(!hasAudio)return;
      const activeTurn=dictationTurnIndex!==null?dictationTurnIndex:turnAt(Number(audio.currentTime)||0);
      if(repeatTurnIndex!==null){setRepeatTurn(null);setStatus('أُوقف التكرار المستمر.');return;}
      if(!isTurnReadingEnabled(activeTurn)){setStatus('القراءة الصوتية متوقفة لهذه الفقرة. فعّلها أولاً.');return;}
      setRepeatTurn(activeTurn);
      beginAudioRepeat(activeTurn,true);
    });
  }
  audio.addEventListener('timeupdate',function(){updateFloatingAudio(audio.currentTime);});
  audio.addEventListener('durationchange',function(){updateFloatingAudio(audio.currentTime);});
  function wordTime(turnIndex,wordIndex){
    const weights=wordTimingWeights[turnIndex]||[];
    const total=weights.reduce(function(sum,value){return sum+value;},0)||1;
    const before=weights.slice(0,Math.max(0,wordIndex)).reduce(function(sum,value){return sum+value;},0);
    return getTurnStart(turnIndex)+getTurnDuration(turnIndex)*before/total;
  }
  function markAt(time){
    const turnIndex=turnAt(time);
    const weights=wordTimingWeights[turnIndex]||[];
    const total=weights.reduce(function(sum,value){return sum+value;},0)||1;
    const duration=getTurnDuration(turnIndex);
    const fraction=Math.max(0,Math.min(1,(time-getTurnStart(turnIndex))/duration));
    let passed=0;
    let wordIndex=Math.max(0,weights.length-1);
    for(let i=0;i<weights.length;i++){
      passed+=weights[i]/total;
      if(fraction<=passed){wordIndex=i;break;}
    }
    updateFloatingAudio(time);
    const key = turnIndex + ':' + wordIndex;
    if (key === lastMark) return;
    lastMark = key;
    if (lastTrackedProgressTurn !== turnIndex) {
      lastTrackedProgressTurn = turnIndex;
      saveLearningProgress(turnIndex, false);
    }
    wordEls.forEach(function(list, i){
      list.forEach(function(el, j){
        el.classList.remove('read', 'now');
        if (i === turnIndex && j === wordIndex) el.classList.add('now');
      });
    });
    turnEls.forEach(function(el, i){ el.classList.toggle('active', i === turnIndex); });
    $('status').textContent = 'الفقرة ' + (turnIndex + 1) + ' / ' + L.turns.length;
    const activeWord = wordEls[turnIndex] && wordEls[turnIndex][wordIndex];
    if(activeWord&&(!dictationCards[turnIndex]||dictationCards[turnIndex].panel.hidden))activeWord.scrollIntoView({block:'center',behavior:'smooth'});
  }
  function animationTick(){
    if(!audio.seeking&&!expectedInternalSeek&&!checkRepeatedAudio()&&!checkDictationBoundary())markAt(audio.currentTime);
    if(playing)raf=requestAnimationFrame(animationTick);
  }
  function playAudio(){
    if (!hasAudio) { setStatus('الصوت سيُضاف إلى هذا الدرس لاحقاً؛ يمكنك متابعة القراءة والتدريب حالياً.'); return; }
    if(dictationTurnIndex!==null){
      paragraphStopIndex=dictationTurnIndex;
      if(completedParagraph===dictationTurnIndex||turnAt(audio.currentTime)!==dictationTurnIndex){
        audio.currentTime=getTurnStart(dictationTurnIndex)+0.01;
        completedParagraph=null;
      }
    }else if(completedParagraph!==null&&$('reading-mode').value==='paragraph'){
      audio.currentTime=getTurnStart(completedParagraph);
      completedParagraph=null;
    }
    if ($('reading-mode').value === 'paragraph' && paragraphStopIndex === null) {
      paragraphStopIndex = turnAt(audio.currentTime);
    }
    audio.playbackRate = Number($('rate').value) || 1;
    const result = audio.play();
    if (result && typeof result.catch === 'function') {
      result.catch(function(error){ setStatus('تعذر بدء التشغيل: ' + (error.message || 'تحقق من اتصالك بالصوت.')); });
    }
  }
  function seekTo(turnIndex, wordIndex){
    if (!hasAudio) { setStatus('الصوت سيُضاف إلى هذا الدرس لاحقاً. استخدم الضغط المطوّل للترجمة والنطق.'); return; }
    const ti=Math.max(0,Math.min(turnIndex,L.turns.length-1));
    if(repeatTurnIndex!==null&&repeatTurnIndex!==ti)setRepeatTurn(null);
    if(dictationTurnIndex!==null&&dictationTurnIndex!==ti)dictationTurnIndex=null;
    syncDictationButtons();
    const target=wordTime(ti,Math.max(0,wordIndex||0));
    expectedInternalSeek=null;audio.currentTime=target;
    paragraphStopIndex=ti;completedParagraph=null;lastMark='';
    saveLearningProgress(ti,false);playAudio();
  }

  audio.addEventListener('play', function(){
    if($('reading-mode').value==='paragraph'&&paragraphStopIndex===null)paragraphStopIndex=turnAt(audio.currentTime);
    playing=true;
    syncDictationButtons();
    $('play').textContent='⏸ إيقاف مؤقت';
    cancelAnimationFrame(raf);
    animationTick();
  });
  audio.addEventListener('pause', function(){
    playing=false;
    cancelAnimationFrame(raf);
    syncDictationButtons();
    if(!audio.ended)$('play').textContent='▶ متابعة';
  });
  function beginAudioRepeat(repeatIndex,useScrubbedPosition){
    if(repeatTurnIndex!==repeatIndex||!hasAudio)return;
    if(!audioTimingReady){
      pendingAudioRepeatIndex=repeatIndex;
      setStatus('جارٍ تحميل توقيت الصوت؛ سيبدأ التكرار تلقائياً فور جهوزيته.');
      return;
    }
    const canResumeFromScrub=!!useScrubbedPosition&&lastScrubbedTurnIndex===repeatIndex&&Number.isFinite(lastScrubbedTime);
    const target=canResumeFromScrub?lastScrubbedTime:getTurnStart(repeatIndex)+0.01;
    if(canResumeFromScrub||!useScrubbedPosition){lastScrubbedTurnIndex=null;lastScrubbedTime=null;}
    paragraphStopIndex=repeatIndex;completedParagraph=null;lastMark='';
    expectedInternalSeek={turnIndex:repeatIndex,target:target};audio.currentTime=target;
    saveLearningProgress(repeatIndex,false);
    const result=audio.play();
    if(result&&typeof result.catch==='function'){
      result.catch(function(error){
        expectedInternalSeek=null;setRepeatTurn(null);
        setStatus('تعذر بدء التكرار الصوتي: '+(error.message||'تحقق من ملف الصوت.'));
      });
    }
    markAt(target);
  }

  function restartRepeatedAudio(){
    const repeatIndex=repeatTurnIndex;
    if(repeatIndex===null||!hasAudio)return false;
    if(audio.seeking||expectedInternalSeek)return false;
    if(!isTurnReadingEnabled(repeatIndex)){setRepeatTurn(null);return false;}
    const repeatDuration=getTurnDuration(repeatIndex);
    if(repeatDuration<=0){setRepeatTurn(null);setStatus('لا يمكن تكرار هذه الفقرة لأن توقيتها غير محدد.');return false;}
    const target=getTurnStart(repeatIndex)+0.01;
    expectedInternalSeek={turnIndex:repeatIndex,target:target};audio.currentTime=target;
    paragraphStopIndex=repeatIndex;completedParagraph=null;lastMark='';
    if(audio.paused){
      const result=audio.play();
      if(result&&typeof result.catch==='function'){
        result.catch(function(error){
          expectedInternalSeek=null;setRepeatTurn(null);
          setStatus('تعذرت إعادة تشغيل الفقرة: '+(error.message||'تحقق من ملف الصوت.'));
        });
      }
    }
    return true;
  }

  function checkRepeatedAudio(){
    if (!playing || repeatTurnIndex === null || !hasAudio || audio.seeking || expectedInternalSeek) return false;
    const repeatIndex = repeatTurnIndex;
    if (!isTurnReadingEnabled(repeatIndex)) {
      setRepeatTurn(null);
      return false;
    }
    const repeatDuration=getTurnDuration(repeatIndex);
    if (repeatDuration <= 0) {
      setRepeatTurn(null);
      setStatus('لا يمكن تكرار هذه الفقرة لأن توقيتها غير محدد.');
      return false;
    }
    const repeatStart=getTurnStart(repeatIndex);
    const repeatEnd=repeatStart+repeatDuration;
    // timeupdate is throttled by browsers. Check the paragraph boundary
    // before asking turnAt(), which would already report the next paragraph.
    if(audio.currentTime>=repeatEnd-0.015){
      restartRepeatedAudio();
      return true;
    }
    // A deliberate seek outside the selected paragraph ends repeat mode.
    if (audio.currentTime < repeatStart - 0.15) {
      setRepeatTurn(null);
    }
    return false;
  }

  function checkDictationBoundary(){
    if(!playing||dictationTurnIndex===null||!hasAudio||repeatTurnIndex===dictationTurnIndex)return false;
    const index=dictationTurnIndex,start=getTurnStart(index),end=start+getTurnDuration(index);
    if(audio.currentTime>=end-0.015){
      audio.pause();
      audio.currentTime=Math.max(start,end-0.015);
      completedParagraph=index;
      markAt(audio.currentTime);
      setStatus('اكتمل الاستماع إلى الفقرة. اكتب ما سمعته ثم اضغط «انظر نتيجتك الآن».');
      return true;
    }
    return false;
  }

  audio.addEventListener('seeked', function(){
    const internal=expectedInternalSeek;
    const isExpectedInternal=!!(internal&&Math.abs(audio.currentTime-internal.target)<0.35);
    if(internal)expectedInternalSeek=null;
    if(!isExpectedInternal&&repeatTurnIndex!==null&&audioTimingReady&&turnAt(audio.currentTime)!==repeatTurnIndex)setRepeatTurn(null);
    markAt(audio.currentTime);
  });
  audio.addEventListener('timeupdate', function(){
    if(expectedInternalSeek&&Math.abs(audio.currentTime-expectedInternalSeek.target)<0.35)expectedInternalSeek=null;
    if(audio.seeking||expectedInternalSeek||checkRepeatedAudio())return;
    if(playing&&dictationTurnIndex!==null&&checkDictationBoundary())return;
    markAt(audio.currentTime);
    if(playing&&dictationTurnIndex!==null){
      // The boundary was already checked above; keep the one-paragraph dictation stop active.
    }else if(playing&&$('reading-mode').value==='paragraph'&&paragraphStopIndex!==null){
      const start=getTurnStart(paragraphStopIndex),end=start+getTurnDuration(paragraphStopIndex);
      if(audio.currentTime>=end-0.015){
        audio.pause();audio.currentTime=Math.max(start,end-0.015);
        completedParagraph=paragraphStopIndex;markAt(audio.currentTime);
        $('play').textContent='▶ إعادة الفقرة';
        setStatus('انتهت الفقرة المحددة. اختر الفقرة التالية أو أعد تشغيلها.');
      }
    }
  });
  audio.addEventListener('ended', function(){
    if (repeatTurnIndex !== null && restartRepeatedAudio()) {
      playing = true;
      $('play').textContent = '⏸ إيقاف مؤقت';
      return;
    }
    playing = false;
    completedParagraph = null;
    $('play').textContent = '▶ تشغيل من البداية';
  });
  function syncDictationButtons(){
    dictationCards.forEach(function(entry,index){
      if(!entry||!entry.listen)return;
      const active=dictationTurnIndex===index&&playing;
      entry.listen.textContent=active?'⏸ إيقاف الاستماع':'▶ استمع إلى الفقرة';
      entry.listen.setAttribute('aria-pressed',String(active));
      entry.listen.title=active?'إيقاف الاستماع إلى هذه الفقرة':'تشغيل هذه الفقرة مرة واحدة';
    });
  }

  function closeDictation(index){
    const entry=dictationCards[index];
    if(!entry)return;
    if(dictationTurnIndex===index){
      if(repeatTurnIndex===index)setRepeatTurn(null);
      if(hasAudio&&playing)audio.pause();
      if(!hasAudio&&'speechSynthesis'in window)window.speechSynthesis.cancel();
      dictationTurnIndex=null;completedParagraph=null;
      updateFloatingAudio(audio.currentTime);
    }
    entry.words.hidden=false;
    entry.panel.hidden=true;
    entry.card.classList.remove('dictation-active');
    entry.toggle.textContent='✍ اختبر نفسك الآن';
    entry.toggle.setAttribute('aria-expanded','false');
    entry.readingToggle.hidden=!hasAudio;
    if(entry.replay)entry.replay.hidden=!hasAudio;
    if(entry.repeatButton)entry.repeatButton.hidden=false;
    syncDictationButtons();
  }

  function toggleDictation(index,forceOpen){
    const entry=dictationCards[index];
    if(!entry)return;
    const open=typeof forceOpen==='boolean'?forceOpen:entry.panel.hidden;
    if(!open){closeDictation(index);return;}
    dictationCards.forEach(function(other,otherIndex){
      if(otherIndex!==index&&other&&!other.panel.hidden)closeDictation(otherIndex);
    });
    if(playing)audio.pause();
    if(repeatTurnIndex!==null)setRepeatTurn(null);
    if(currentBubble&&currentBubble.isConnected){
      currentBubble.remove();currentBubble=null;currentSelection='';currentTranslation='';translationRequestId++;
    }
    dictationTurnIndex=index;
    completedParagraph=null;
    updateFloatingAudio(audio.currentTime);
    entry.words.hidden=true;
    entry.panel.hidden=false;
    entry.card.classList.add('dictation-active');
    entry.toggle.textContent='إخفاء الاختبار وإظهار النص';
    entry.toggle.setAttribute('aria-expanded','true');
    entry.readingToggle.hidden=!hasAudio;
    if(entry.replay)entry.replay.hidden=true;
    if(entry.repeatButton)entry.repeatButton.hidden=true;
    syncDictationButtons();
    setStatus('النص مخفي. استمع إلى الفقرة ثم اكتب ما سمعته في المساحة الفارغة.');
  }

  function listenToDictationTurn(index){
    const entry=dictationCards[index];if(!entry)return;
    if(!isTurnReadingEnabled(index)){setStatus('القراءة الصوتية متوقفة لهذه الفقرة. فعّلها أولاً.');return;}
    if(hasAudio){
      if(playing&&dictationTurnIndex===index){audio.pause();return;}
      if(repeatTurnIndex!==null)setRepeatTurn(null);
      dictationTurnIndex=index;paragraphStopIndex=index;completedParagraph=null;
      updateFloatingAudio(audio.currentTime);
      playAudio();
      return;
    }
    if(!('speechSynthesis'in window)||!('SpeechSynthesisUtterance'in window)){
      setStatus('ميزة النطق غير متاحة على هذا المتصفح.');return;
    }
    window.speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance(String(L.turns[index].text||''));
    utterance.lang='en-US';utterance.rate=0.9;
    utterance.onend=function(){setStatus('انتهى الاستماع إلى الفقرة.');};
    window.speechSynthesis.speak(utterance);
  }

  function appendDiffLine(parent,label,parts){
    const row=document.createElement('div');
    row.className='dictation-char-line';
    const caption=document.createElement('span');
    caption.className='dictation-char-label';
    caption.textContent=label;
    const content=document.createElement('span');
    content.className='dictation-char-content';
    (parts||[]).forEach(function(part){
      const span=document.createElement('span');
      span.className='dictation-char '+(part.type==='same'?'is-same':(part.type==='missing'?'is-missing':'is-extra'));
      span.textContent=part.text;
      content.appendChild(span);
    });
    if(!content.textContent)content.textContent='—';
    row.append(caption,content);
    parent.appendChild(row);
  }


  function normalizeMeaningText(value){
    let text=String(value||'');
    if(typeof text.normalize==='function'){try{text=text.normalize('NFKC');}catch(_){}}
    return text
      .replace(/[\u064B-\u065F\u0670\u0640]/g,'')
      .replace(/[أإآٱ]/g,'ا')
      .replace(/ى/g,'ي')
      .replace(/ة/g,'ه')
      .replace(/ؤ/g,'و')
      .replace(/ئ/g,'ي')
      .replace(/[،؛؟٪٬٫]/g,' ')
      .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g,' ')
      .replace(/\s+/g,' ')
      .trim()
      .toLowerCase();
  }

  function normalizeMeaningToken(token){
    let value=normalizeMeaningText(token);
    const prefixes=['وال','بال','كال','فال','لل','ال','و','ف','ب','ك','ل'];
    for(const prefix of prefixes){
      if(value.indexOf(prefix)===0&&value.length-prefix.length>=3){value=value.slice(prefix.length);break;}
    }
    const suffixes=['كما','هما','هم','هن','كم','كن','نا','ها','ه','ية','ات','ون','ين','ان','ة','ي'];
    for(const suffix of suffixes){
      if(value.length-suffix.length>=3&&value.endsWith(suffix)){value=value.slice(0,-suffix.length);break;}
    }
    return value;
  }

  function meaningWordDistance(a,b){
    if(a===b)return 0;
    if(!a||!b)return 99;
    const rows=a.length+1,cols=b.length+1;
    const dp=Array.from({length:rows},function(){return new Array(cols).fill(0);});
    for(let i=0;i<rows;i++)dp[i][0]=i;
    for(let j=0;j<cols;j++)dp[0][j]=j;
    for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){
      const cost=a[i-1]===b[j-1]?0:1;
      dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+cost);
    }
    return dp[a.length][b.length];
  }

  function meaningTokens(value){
    const text=String(value||'');
    const sentences=text.split(/[\n.!?؟,،;؛]+|\b(?:لكن|ولكن|بل)\b/);
    const out=[];
    sentences.forEach(function(sentence,sentenceIndex){
      const normalized=normalizeMeaningText(sentence);
      const rx=/[\u0600-\u06FFa-zA-Z0-9]+/g;
      let match;
      while((match=rx.exec(normalized))!==null){
        out.push({text:match[0],stem:normalizeMeaningToken(match[0]),sentence:sentenceIndex});
      }
    });
    return out;
  }

  function meaningIsNegation(tokens,index){
    const token=tokens[index],word=token?token.text:'';
    if(!['لا','ليس','ليست','لم','لن','ما','غير','دون','بدون','ولا','وليس','وليست','ولم','ولن','ماعاد','لميعد'].includes(word))return false;
    const next=tokens[index+1]?tokens[index+1].text:'';
    if((word==='لا'||word==='ما')&&['يزال','تزال','زال','زالت','زلت','زلنا','زلتم','زلن','يزالون','تزالان'].includes(next))return false;
    return true;
  }
  function meaningHasNegation(studentTokens,first,last,targetTokens){
    for(let i=0;i<targetTokens.length;i++){
      if(meaningIsNegation(targetTokens,i))return false;
    }
    if(first<0||last<first)return false;
    const start=Math.max(0,first-8);
    const end=Math.min(studentTokens.length-1,Math.max(last,first)+5);
    const clause=studentTokens[first]?studentTokens[first].sentence:null;
    for(let i=start;i<=end;i++){
      if(clause!==null&&studentTokens[i].sentence!==clause)continue;
      if(meaningIsNegation(studentTokens,i))return true;
    }
    return false;
  }

  function evaluateMeaningVariant(studentTokens,variant){
    const target=meaningTokens(variant);
    if(!target.length||!studentTokens.length)return {coverage:0,evidence:'',first:-1,last:-1};
    const targetTokens=target.map(function(token){return token.stem;});
    const sentenceIds=Array.from(new Set(studentTokens.map(function(token){return token.sentence;})));
    let best={coverage:0,evidence:'',first:-1,last:-1};
    sentenceIds.forEach(function(sentenceId){
      const sentenceTokens=studentTokens.filter(function(token){return token.sentence===sentenceId;});
      const offset=studentTokens.findIndex(function(token){return token.sentence===sentenceId;});
      for(let start=0;start<sentenceTokens.length;start++){
        let cursor=start,matched=0,first=-1,last=-1;
        for(let t=0;t<targetTokens.length;t++){
          let found=-1;
          const limit=Math.min(sentenceTokens.length-1,cursor+3);
          for(let k=cursor;k<=limit;k++){
            const left=sentenceTokens[k].stem,right=targetTokens[t];
            const distance=meaningWordDistance(left,right);
            if(left===right||(Math.min(left.length,right.length)>=5&&distance===1)){found=k;break;}
          }
          if(found>=0){
            if(first<0)first=found;
            last=found;
            matched++;
            cursor=found+1;
          }
        }
        let coverage=matched/targetTokens.length;
        if(meaningHasNegation(studentTokens,offset+first,offset+last,target))coverage=0;
        const evidence=first>=0&&last>=first?sentenceTokens.slice(first,last+1).map(function(token){return token.text;}).join(' '):'';
        if(coverage>best.coverage)best={coverage:coverage,evidence:evidence,first:offset+first,last:offset+last};
      }
    });
    return best;
  }

  function evaluateArabicMeaning(answer,turn){
    const source=Array.isArray(turn.meaningRubric)?turn.meaningRubric:[];
    const student=meaningTokens(answer);
    const totalWeight=source.reduce(function(sum,item){return sum+Math.max(0,Number(item.weight)||0);},0);
    if(!student.length||!source.length||!totalWeight){
      return {score:null,matched:[],partial:[],missing:source.map(function(item){return String(item.label||'');}).filter(Boolean),details:[],hasAnswer:!!student.length};
    }
    let earned=0;
    const matched=[],partial=[],missing=[],details=[];
    source.forEach(function(item,index){
      const rawFull=Array.isArray(item.fullVariants)&&item.fullVariants.length?item.fullVariants:
        (Array.isArray(item.variants)?item.variants:[]);
      const rawPartial=Array.isArray(item.partialVariants)?item.partialVariants:[];
      const fullVariants=rawFull.filter(function(value){return String(value||'').trim();});
      const partialVariants=rawPartial.filter(function(value){return String(value||'').trim();});
      let bestFull={coverage:0,evidence:''};
      fullVariants.forEach(function(variant){
        const candidate=evaluateMeaningVariant(student,variant);
        if(candidate.coverage>bestFull.coverage)bestFull=candidate;
      });
      let bestPartial={coverage:0,evidence:''};
      partialVariants.forEach(function(variant){
        const candidate=evaluateMeaningVariant(student,variant);
        if(candidate.coverage>bestPartial.coverage)bestPartial=candidate;
      });
      const weight=Math.max(0,Number(item.weight)||0);
      let ratio=0,basis='missing',evidence='';
      if(bestFull.coverage>=0.85){
        ratio=1;basis='full';evidence=bestFull.evidence;
      }else{
        const fullPartial=bestFull.coverage>=0.45?bestFull.coverage*0.25:0;
        const partialMatch=bestPartial.coverage>=0.5?bestPartial.coverage*0.18:0;
        if(fullPartial>=partialMatch&&fullPartial>0){
          ratio=fullPartial;basis='partial';evidence=bestFull.evidence;
        }else if(partialMatch>0){
          ratio=partialMatch;basis='partial';evidence=bestPartial.evidence;
        }
      }
      const points=weight*ratio;
      earned+=points;
      const detail={
        label:String(item.label||('الفكرة '+(index+1))),
        weight:weight,
        coverage:Math.round(ratio*100),
        earned:Math.round(points*10)/10,
        status:basis,
        evidence:evidence
      };
      details.push(detail);
      if(basis==='full')matched.push(detail.label);
      else if(basis==='partial')partial.push(detail.label);
      else missing.push(detail.label);
    });
    return {
      score:Math.max(0,Math.min(100,Math.round(earned/totalWeight*100))),
      matched:matched,partial:partial,missing:missing,details:details,hasAnswer:true,
      earnedWeight:earned,totalWeight:totalWeight
    };
  }

    function appendMeaningItems(parent,title,items,className,emptyText){
    const group=document.createElement('div');
    group.className='dictation-meaning-list '+className;
    const heading=document.createElement('h5');heading.textContent=title;
    const list=document.createElement('ul');
    (items||[]).forEach(function(value){
      const li=document.createElement('li');li.textContent=value;list.appendChild(li);
    });
    if(!items||!items.length){const li=document.createElement('li');li.textContent=emptyText;list.appendChild(li);}
    group.append(heading,list);parent.appendChild(group);
  }

  function appendMeaningEvidence(parent,title,items,className){
    if(!items||!items.length)return;
    const group=document.createElement('section');group.className='dictation-meaning-evidence '+className;
    const heading=document.createElement('h5');heading.textContent=title;group.appendChild(heading);
    items.forEach(function(detail){
      const row=document.createElement('div');row.className='meaning-evidence-row';
      const label=document.createElement('strong');label.textContent=detail.label+' · '+detail.coverage+'%';
      row.appendChild(label);
      if(detail.evidence){
        const quote=document.createElement('blockquote');quote.textContent='«'+detail.evidence+'»';row.appendChild(quote);
      }
      group.appendChild(row);
    });
    parent.appendChild(group);
  }

  function updateDictationAttempt(index){
    const entry=dictationCards[index];if(!entry)return;
    const attemptId=entry.attemptRecordId||(entry.attemptRecordId='dictation-'+Date.now()+'-'+Math.random().toString(36).slice(2,7));
    updateLessonRecord(function(record){
      if(!Array.isArray(record.dictationAttempts))record.dictationAttempts=[];
      let attempt=record.dictationAttempts.find(function(item){return item.id===attemptId;});
      if(!attempt){
        attempt={id:attemptId,turnIndex:index,createdAt:Date.now()};
        record.dictationAttempts.push(attempt);
      }
      attempt.turnIndex=index;
      attempt.score=entry.lastComparison?entry.lastComparison.score:null;
      attempt.meaningScore=entry.lastMeaningResult?entry.lastMeaningResult.score:null;
      attempt.counts=entry.lastComparison?entry.lastComparison.counts:null;
      attempt.typedText=entry.textarea.value;
      attempt.arabicExplanation=entry.meaningTextarea.value;
      attempt.updatedAt=Date.now();
      record.dictationAttempts=record.dictationAttempts.slice(-30);
    });
  }

  function setMeaningStatus(entry,message,kind){
    if(!entry||!entry.meaningResult)return;
    let node=entry.meaningResult.querySelector('.dictation-ai-status');
    if(!node){node=document.createElement('p');node.className='dictation-ai-status';entry.meaningResult.appendChild(node);}
    node.textContent=message;
    node.dataset.kind=kind||'info';
  }

  function mapAiMeaningResult(data){
    const criteria=Array.isArray(data.criteria)?data.criteria:[];
    const details=criteria.map(function(item){
      return {
        label:String(item.label||''),
        weight:Number(item.weight)||0,
        coverage:Number(item.coverage)||0,
        earned:Number(item.earned)||0,
        status:String(item.status||'missing'),
        evidence:String(item.evidence||''),
        feedback:String(item.feedback||'')
      };
    });
    return {
      method:'ai_semantic',
      score:Math.max(0,Math.min(100,Number(data.score)||0)),
      matched:details.filter(function(item){return item.status==='full';}).map(function(item){return item.label;}),
      partial:details.filter(function(item){return item.status==='partial';}).map(function(item){return item.label;}),
      missing:details.filter(function(item){return item.status==='missing'||item.status==='contradicted';}).map(function(item){return item.label;}),
      details:details,
      feedback:String(data.feedback||''),
      hasAnswer:true
    };
  }

  async function startMeaningAssessment(index){
    const entry=dictationCards[index];if(!entry)return;
    const answer=String(entry.meaningTextarea.value||'').trim();
    if(!answer){setStatus('اكتب شرحك بالعربية أولاً.');entry.meaningTextarea.focus();return;}
    const requestId=(entry.meaningRequestId||0)+1;
    entry.meaningRequestId=requestId;
    renderMeaningResult(index,evaluateArabicMeaning(answer,L.turns[index]));
    const client=window.AyshanSupabase;
    if(!client||!client.auth||!client.functions){
      setMeaningStatus(entry,'التقييم الأساسي جاهز. يتطلب التحليل الدلالي الإضافي تسجيل الدخول إلى الحساب.','info');
      return;
    }
    try{
      const sessionResult=await client.auth.getSession();
      if(entry.meaningRequestId!==requestId)return;
      const session=sessionResult&&sessionResult.data?sessionResult.data.session:null;
      if(!session){
        setMeaningStatus(entry,'التقييم الأساسي جاهز. سجّل الدخول لتفعيل التحليل الدلالي المتقدم.','info');
        return;
      }
      setMeaningStatus(entry,'جارٍ تحليل المعنى والسياق والمرادفات والنفي…','loading');
      const turn=L.turns[index];
      const criteria=(Array.isArray(turn.meaningRubric)?turn.meaningRubric:[]).map(function(item,criterionIndex){
        return {
          id:'c'+criterionIndex,
          label:String(item.label||''),
          weight:Number(item.weight)||0,
          fullVariants:Array.isArray(item.fullVariants)&&item.fullVariants.length?item.fullVariants:(Array.isArray(item.variants)?item.variants:[]),
          partialVariants:Array.isArray(item.partialVariants)?item.partialVariants:[]
        };
      });
      const response=await client.functions.invoke('arabic-meaning-grader',{
        body:{
          answer:answer,
          referenceArabic:String(turn.arabicTranslation||''),
          referenceEnglish:String(turn.text||''),
          criteria:criteria
        }
      });
      if(entry.meaningRequestId!==requestId)return;
      if(response.error||!response.data||response.data.error){
        let code=response.data&&response.data.error?response.data.error:'';
        if(!code&&response.error&&response.error.context&&typeof response.error.context.clone==='function'){
          try{
            const errorBody=await response.error.context.clone().json();
            code=errorBody&&errorBody.error?errorBody.error:'';
          }catch(_){}
        }
        const message=code==='AI_NOT_CONFIGURED'
          ?'التقييم المحلي جاهز. فعّل التحليل الذكي بإضافة مفتاح Cloudflare مرة واحدة إلى أسرار Supabase.'
          :code==='RATE_LIMITED'
            ?'وصلت إلى حد طلبات التحليل في الدقيقة. يمكنك استخدام النتيجة الأساسية والمحاولة لاحقاً.'
            :code==='AI_PROVIDER_ERROR'
              ?'تعذر الوصول إلى نموذج Cloudflare. تحقق من صلاحية Workers AI Read ومن الحصة المجانية.'
              :'تعذر تشغيل التحليل الذكي الآن؛ احتفظنا بالنتيجة الأساسية ولم نفقد إجابتك.';
        setMeaningStatus(entry,message,'warning');
        return;
      }
      if(response.data.method!=='ai_semantic'||!Array.isArray(response.data.criteria)){
        setMeaningStatus(entry,'وصل رد غير مكتمل من خدمة التقييم؛ بقيت النتيجة الأساسية كما هي.','warning');
        return;
      }
      const enhanced=mapAiMeaningResult(response.data);
      renderMeaningResult(index,enhanced);
      setStatus('اكتمل التحليل الدلالي المتقدم لإجابتك العربية.');
    }catch(_){
      if(entry.meaningRequestId===requestId){
        setMeaningStatus(entry,'تعذر الاتصال بخدمة التقييم المتقدم. النتيجة الأساسية محفوظة.','warning');
      }
    }
  }

  function renderMeaningResult(index,suppliedResult){
    const entry=dictationCards[index];if(!entry)return;
    const answer=String(entry.meaningTextarea.value||'').trim();
    if(!answer){setStatus('اكتب شرحك بالعربية أولاً.');entry.meaningTextarea.focus();return;}
    const turn=L.turns[index],result=suppliedResult||evaluateArabicMeaning(answer,turn);
    entry.lastMeaningResult=result;entry.savedSnapshotId=null;
    entry.save.disabled=false;entry.save.textContent='حفظ المرحلة';
    const root=entry.meaningResult;root.replaceChildren();root.hidden=false;
    const top=document.createElement('div');top.className='dictation-meaning-top';
    const score=document.createElement('div');score.className='dictation-meaning-score';score.textContent=String(result.score)+'%';
    const intro=document.createElement('div');intro.className='dictation-meaning-intro';
    const summary=document.createElement('strong');
    summary.textContent=result.method==='ai_semantic'
      ?(result.score>=90?'التحليل الدلالي: فهم ممتاز':result.score>=75?'التحليل الدلالي: فهم جيد جداً':result.score>=50?'التحليل الدلالي: فهم جزئي':'التحليل الدلالي: تحتاج الإجابة إلى مراجعة')
      :(result.score>=90?'فهمت معظم الأفكار الأساسية':result.score>=75?'فهم جيد مع نقاط قليلة للمراجعة':result.score>=50?'فهم جزئي؛ راجع الأفكار غير المكتملة':'تحتاج الإجابة إلى مراجعة الفكرة العامة');
    const detail=document.createElement('p');
    detail.textContent='الأفكار الكاملة: '+result.matched.length+' · الجزئية: '+result.partial.length+' · غير المرصودة: '+result.missing.length;
    intro.append(summary,detail);top.append(score,intro);root.appendChild(top);
    const track=document.createElement('div');track.className='dictation-meaning-track';
    const fill=document.createElement('div');fill.className='dictation-meaning-fill';fill.style.width=result.score+'%';track.appendChild(fill);root.appendChild(track);
    appendMeaningEvidence(root,'أفكار التقطتها بالكامل',result.details.filter(x=>x.coverage>=85),'is-matched');
    appendMeaningEvidence(root,'أفكار التقطتها جزئياً',result.details.filter(x=>x.status==='partial'||(x.coverage>=35&&x.coverage<85)),'is-partial');
    appendMeaningItems(root,'أفكار لم تظهر بوضوح',result.missing,'is-missing','لا توجد أفكار أساسية مفقودة في معيار هذه الفقرة.');
    const note=document.createElement('p');note.className='dictation-meaning-note';
    note.textContent=result.method==='ai_semantic'
      ?'هذه نتيجة تحليل دلالي مدعوم بنموذج ذكاء اصطناعي، مع التحقق من الاقتباسات الواردة من إجابتك. راجع الأدلة قبل اعتمادها.'
      :'الدرجة تميّز بين الصياغات الكاملة والأدلة الجزئية، وتفحص النفي والسياق. تبقى النتيجة آلية قابلة للمراجعة وليست حكماً معصوماً.';
    root.appendChild(note);
    if(result.feedback){
      const aiFeedback=document.createElement('p');aiFeedback.className='dictation-ai-feedback';
      aiFeedback.textContent=result.feedback;root.appendChild(aiFeedback);
    }
    updateDictationAttempt(index);
    setStatus('ظهرت نتيجة فهم المعنى بالعربية. يمكنك مراجعة الترجمة الصحيحة بشكل مستقل.');
  }

  function appendOperationContext(parent,op){
    const position=op.position||{};
    const loc=document.createElement('div');loc.className='dictation-error-location';
    const parts=[];
    if(position.line)parts.push('السطر '+position.line);
    if(position.sentence)parts.push('الجملة '+position.sentence);
    if(position.wordPosition)parts.push('الكلمة '+position.wordPosition);
    loc.textContent=parts.length?'الموضع: '+parts.join(' · '):'موضع الخطأ في النص';
    parent.appendChild(loc);
    if(position.referenceContext){
      const ref=document.createElement('div');ref.className='dictation-error-context';
      const label=document.createElement('small');label.textContent='السياق الصحيح';
      const text=document.createElement('p');text.textContent=position.referenceContext;
      ref.append(label,text);parent.appendChild(ref);
    }
    if(position.typedSentence){
      const typed=document.createElement('div');typed.className='dictation-error-context is-typed';
      const label=document.createElement('small');label.textContent='ما كتبته في هذه الجملة';
      const text=document.createElement('p');text.textContent=position.typedSentence;
      typed.append(label,text);parent.appendChild(typed);
    }
  }

  function renderEnglishResult(index){
    const entry=dictationCards[index];if(!entry)return;
    const core=window.AyshanDictationCore;
    if(!core||typeof core.compare!=='function'){setStatus('تعذر تحميل أداة تصحيح الاستماع. حدّث الصفحة ثم حاول مجدداً.');return;}
    const answer=String(entry.textarea.value||'').trim();
    if(!answer){setStatus('اكتب ما سمعته بالإنجليزية أولاً.');entry.textarea.focus();return;}
    if(repeatTurnIndex===index)setRepeatTurn(null);
    if(dictationTurnIndex===index&&playing)audio.pause();
    const turn=L.turns[index],comparison=core.compare(String(turn.text||''),answer),counts=comparison.counts;
    entry.lastComparison=comparison;entry.savedSnapshotId=null;
    entry.save.disabled=false;entry.save.textContent='حفظ المرحلة';
    const root=entry.englishResult;root.replaceChildren();root.hidden=false;

    const head=document.createElement('div');head.className='dictation-result-head';
    const score=document.createElement('div');score.className='dictation-score';score.textContent=String(comparison.score)+'%';
    const intro=document.createElement('div');intro.className='dictation-result-intro';
    const title=document.createElement('strong');title.textContent=comparison.perfect?'لا توجد أخطاء في الكتابة':'نتيجة الاستماع والكتابة';
    const details=document.createElement('p');
    details.textContent='صحيح: '+counts.correct+' · تهجئة: '+counts.spelling+' · ناقص: '+counts.missing+' · زائد: '+counts.extra+' · اختصار غير مكتمل: '+counts.partial;
    intro.append(title,details);head.append(score,intro);root.appendChild(head);
    const bar=document.createElement('div');bar.className='dictation-score-track';
    const fill=document.createElement('div');fill.className='dictation-score-fill';fill.style.width=comparison.score+'%';bar.appendChild(fill);root.appendChild(bar);

    const review=document.createElement('section');review.className='dictation-review';
    const reviewTitle=document.createElement('h4');reviewTitle.textContent='إجابتك مع مواضع التصحيح';
    const typedLine=document.createElement('p');typedLine.className='dictation-typed-line';
    const operationsByTyped=new Map();
    comparison.operations.forEach(function(op){if(op.typedIndex!==null&&op.typedIndex!==undefined)operationsByTyped.set(op.typedIndex,op);});
    (comparison.typedTokens||[]).forEach(function(token){
      const op=operationsByTyped.get(token.index),span=document.createElement('span');
      span.className='dictation-token '+(op?({spelling:'token-spelling',wrong:'token-wrong',extra:'token-extra','partial-contraction':'token-partial'}[op.kind]||''):'token-correct');
      span.textContent=token.text;typedLine.append(span,document.createTextNode(' '));
    });
    if(!typedLine.textContent.trim())typedLine.textContent='لم تكتب أي كلمات.';
    review.append(reviewTitle,typedLine);root.appendChild(review);

    const corrections=comparison.operations.filter(function(op){return op.kind!=='correct';});
    const section=document.createElement('section');section.className='dictation-corrections';
    const sectionTitle=document.createElement('h4');sectionTitle.textContent=corrections.length?'تفاصيل مواضع الأخطاء':'كل الكلمات متوافقة مع النص';
    section.appendChild(sectionTitle);
    corrections.forEach(function(op){
      const item=document.createElement('article');item.className='dictation-correction dictation-correction-'+op.kind;
      const badge=document.createElement('span');badge.className='dictation-correction-badge';
      const body=document.createElement('div');body.className='dictation-correction-body';
      if(op.kind==='missing'){
        badge.textContent='كلمة ناقصة';
        const line=document.createElement('p');line.textContent='الكلمة المفقودة: '+op.expected;body.appendChild(line);
      }else if(op.kind==='partial-contraction'){
        badge.textContent='نهاية الاختصار ناقصة';
        const line=document.createElement('p');line.textContent='كتبت "'+op.actual+'"، والصيغة في النص "'+op.expected+'". ينقصك الجزء "'+op.missingSuffix+'".';body.appendChild(line);
      }else if(op.kind==='extra'){
        badge.textContent='كلمة زائدة';
        const line=document.createElement('p');line.textContent='كتبت كلمة غير موجودة هنا: '+op.actual;body.appendChild(line);
      }else if(op.kind==='spelling'){
        badge.textContent='تهجئة قريبة';
        const line=document.createElement('p');line.textContent='كتبت "'+op.actual+'" والصحيح "'+op.expected+'".';body.appendChild(line);
        appendDiffLine(body,'الصحيح',op.characterDiff&&op.characterDiff.expected);
        appendDiffLine(body,'كتابتك',op.characterDiff&&op.characterDiff.typed);
      }else{
        badge.textContent='كلمة مختلفة';
        const line=document.createElement('p');line.textContent='كتبت "'+op.actual+'" والصحيح "'+op.expected+'".';body.appendChild(line);
      }
      appendOperationContext(body,op);
      item.append(badge,body);section.appendChild(item);
    });
    root.appendChild(section);
    const model=document.createElement('details');model.className='dictation-model-answer';
    const summary=document.createElement('summary');summary.textContent='اعرض النص الإنجليزي الصحيح كاملاً';
    const text=document.createElement('p');text.textContent=String(turn.text||'');model.append(summary,text);root.appendChild(model);
    updateDictationAttempt(index);
    setStatus(comparison.perfect?'أحسنت، كتابتك مطابقة للمحتوى المنطوق.':'اكتمل تصحيح الكتابة مع تحديد الجملة والسطر والسياق.');
  }

    function saveDictationSnapshot(index){
    const entry=dictationCards[index];
    if(!entry||(!entry.lastComparison&&!entry.lastMeaningResult)){
      setStatus('اعرض نتيجة الفهم أو نتيجة الاستماع أولاً، ثم احفظ المرحلة.');
      return;
    }
    const store=readJSON(DICTATION_SNAPSHOTS_KEY,{version:1,items:[]});
    if(!store||typeof store!=='object'||!Array.isArray(store.items))store.items=[];
    const comparison=entry.lastComparison,now=Date.now();
    const snapshot={
      id:'snapshot-'+now+'-'+Math.random().toString(36).slice(2,8),
      lessonId:String(lessonIndex),
      lessonTitle:L.title||'',
      turnIndex:index,
      arabicExplanation:String(entry.meaningTextarea.value||'').trim(),
      typedEnglish:String(entry.textarea.value||''),
      meaningScore:entry.lastMeaningResult&&entry.lastMeaningResult.score!==null?Number(entry.lastMeaningResult.score):null,
      meaningMatched:entry.lastMeaningResult?entry.lastMeaningResult.matched:[],
      meaningMissing:entry.lastMeaningResult?entry.lastMeaningResult.missing:[],
      meaningPartial:entry.lastMeaningResult?entry.lastMeaningResult.partial:[],
      meaningDetails:entry.lastMeaningResult?entry.lastMeaningResult.details:[],
      meaningMethod:entry.lastMeaningResult&&entry.lastMeaningResult.method?entry.lastMeaningResult.method:'local_rubric',
      meaningFeedback:entry.lastMeaningResult&&entry.lastMeaningResult.feedback?entry.lastMeaningResult.feedback:'',
      referenceTranslation:String(L.turns[index].arabicTranslation||''),
      sourceText:String(L.turns[index].text||''),
      score:comparison?Number(comparison.score):null,
      counts:comparison?{
        correct:Number(comparison.counts.correct)||0,
        spelling:Number(comparison.counts.spelling)||0,
        wrong:Number(comparison.counts.wrong)||0,
        missing:Number(comparison.counts.missing)||0,
        extra:Number(comparison.counts.extra)||0,
        partial:Number(comparison.counts.partial)||0,
        expectedWords:Number(comparison.counts.expectedWords)||0,
        typedWords:Number(comparison.counts.typedWords)||0
      }:null,
      transcriptionCorrections:comparison?comparison.operations.map(function(op){return {kind:op.kind,expected:op.expected||'',actual:op.actual||'',missingSuffix:op.missingSuffix||'',position:op.position||null};}):[],
      createdAt:now
    };
    store.version=1;
    store.items.push(snapshot);
    store.items=store.items.slice(-400);
    try{
      localStorage.setItem(DICTATION_SNAPSHOTS_KEY,JSON.stringify(store));
      entry.savedSnapshotId=snapshot.id;
      entry.save.disabled=true;
      entry.save.textContent='✓ حُفظت هذه المرحلة';
      const account=document.getElementById('cloud-sync-account');
      setStatus(account&&!account.hidden
        ?'حُفظت المرحلة وستتم مزامنتها مع حسابك السحابي.'
        :'حُفظت المرحلة على هذا الجهاز. سجّل الدخول من صفحة حسابي لمزامنتها سحابياً.');
    }catch(error){
      setStatus('تعذر حفظ المرحلة. مساحة التخزين في المتصفح قد تكون ممتلئة.');
    }
  }

  audio.addEventListener('loadstart', function(){ $('player-hint').textContent = 'يتم تجهيز بيانات التشغيل الأولية؛ لا يلزم تنزيل الملف كاملاً قبل الاستماع.'; });
  audio.addEventListener('loadedmetadata',function(){
    calibrateTimingToAudio();
    $('player-hint').textContent='الصوت جاهز. عُيّر توقيت الفقرات مع مدة ملف الصوت، ويُقدّر تظليل الكلمات وفق المقاطع الصوتية وعلامات الوقف.';
    refreshOffline();
  });
  // Cached audio can expose metadata before this listener is attached.
  if (audio.readyState >= 1) calibrateTimingToAudio();
  audio.addEventListener('canplay', function(){ $('player-hint').textContent = 'يمكنك التشغيل الآن.'; });
  audio.addEventListener('error', function(){
    if (sourceIndex < audioSources.length - 1) {
      $('player-hint').textContent = 'تعذر المصدر الأول؛ تتم تجربة عنوان الصوت البديل…';
      loadSource(sourceIndex + 1);
    } else {
      $('player-hint').textContent = 'تعذر الوصول إلى الصوت. تحقق من الاتصال أو استخدم خيار حفظه دون إنترنت.';
    }
  });

  $('play').addEventListener('click', function(){
    if (!audio.paused) audio.pause();
    else {
      if (audio.ended) audio.currentTime = 0;
      playAudio();
    }
  });
  $('stop').addEventListener('click', function(){
    setRepeatTurn(null);
    audio.pause();
    audio.currentTime = 0;
    playing = false;
    paragraphStopIndex = null;
    completedParagraph = null;
    lastMark = '';
    $('play').textContent = '▶ تشغيل';
    syncDictationButtons();
    setStatus('');
    wordEls.forEach(function(list){ list.forEach(function(el){ el.classList.remove('read', 'now'); }); });
    turnEls.forEach(function(el){ el.classList.remove('active'); });
  });
  $('next').addEventListener('click', function(){
    setRepeatTurn(null);
    seekTo(Math.min(turnAt(audio.currentTime) + 1, L.turns.length - 1), 0);
  });
  $('prev').addEventListener('click', function(){
    setRepeatTurn(null);
    seekTo(Math.max(turnAt(audio.currentTime) - 1, 0), 0);
  });
  $('rate').addEventListener('input', function(event){ audio.playbackRate = Number(event.target.value); });
  $('reading-mode').addEventListener('change', function(){
    paragraphStopIndex = $('reading-mode').value === 'paragraph' && !audio.paused ? turnAt(audio.currentTime) : null;
    completedParagraph = null;
    setStatus($('reading-mode').value === 'full' ? 'سيستمر الصوت عبر جميع الفقرات تلقائياً.' : 'سيتوقف الصوت عند نهاية الفقرة الحالية.');
  });

  const cacheKey = audioSources[0];
  async function refreshOffline(){
    if (!hasAudio) return;
    let cached = false;
    try {
      if (window.caches) {
        for (const source of audioSources) {
          if (await caches.match(source)) { cached = true; break; }
        }
      }
    } catch (_) {}
    $('save').textContent = cached ? '✓ الصوت محفوظ دون إنترنت' : 'حفظ الصوت كاملاً دون إنترنت';
    if (!navigator.onLine) {
      $('offline').textContent = cached ? 'أنت دون اتصال — ملف الصوت محفوظ ويمكن تشغيله.' : 'أنت دون اتصال — النص والتدريب متاحان، لكن الصوت لم يُحفظ بعد.';
    } else {
      $('offline').textContent = cached ? 'الصوت محفوظ على هذا الجهاز للاستماع دون إنترنت.' : 'متصل — يبدأ الصوت بالتدفق عند التشغيل. احفظه كاملاً فقط إذا أردت الاستماع دون إنترنت.';
    }
  }
  async function saveOffline(){
    const button = $('save');
    button.disabled = true;
    button.textContent = 'جارٍ حفظ الصوت…';
    $('offline').textContent = 'يُنزّل ملف الصوت الكامل لهذا الدرس ويحفظه محلياً. اترك الصفحة مفتوحة حتى يكتمل.';
    try {
      const registration = await navigator.serviceWorker.ready;
      const worker = navigator.serviceWorker.controller || registration.active || registration.waiting;
      if (!worker) throw new Error('خدمة التخزين غير جاهزة. أعد تحميل الصفحة ثم حاول مجدداً.');
      await new Promise(function(resolve, reject){
        const channel = new MessageChannel();
        const timer = setTimeout(function(){ reject(new Error('انتهت مهلة الحفظ؛ تحقق من الاتصال وحاول مجدداً.')); }, 300000);
        channel.port1.onmessage = function(event){
          clearTimeout(timer);
          if (event.data && event.data.ok) resolve();
          else reject(new Error(event.data && event.data.error || 'فشل حفظ الملف.'));
        };
        worker.postMessage({type:'CACHE_AUDIO', url:cacheKey}, [channel.port2]);
      });
      button.textContent = '✓ محفوظ دون إنترنت';
      $('offline').textContent = 'تم حفظ الصوت الكامل على هذا الجهاز. يمكنك تشغيله بعد إغلاق الصفحة ودون اتصال.';
    } catch (error) {
      button.textContent = 'إعادة محاولة حفظ الصوت';
      $('offline').textContent = error.message || 'تعذر حفظ الصوت.';
    } finally {
      button.disabled = false;
      refreshOffline();
    }
  }
  $('save').addEventListener('click', saveOffline);
  addEventListener('online', refreshOffline);
  addEventListener('offline', refreshOffline);
  if (hasAudio) refreshOffline();

  // Quickly tap a word to resume lesson audio there; long-press it to translate and pronounce it.
  let pressTimer = null;
  let longPressTriggered = false;
  let longPressAt = 0;
  let pressStart = null;
  let selectionToolEnabled = readJSON('ayshan-selection-tool-enabled-v1', false) === true;
  let selectionDrag = null;
  let nativeSelectionInProgress = false;
  let suppressNextWordClick = false;
  let currentSelection = '';
  let currentTurnIndex = 0;
  let currentTranslation = '';
  let currentBubble = null;
  let selectionTimer = null;
  let translationRequestId = 0;

  const selectionToolButton = $('selection-tool');
  function updateSelectionToolButton(){
    if (!selectionToolButton) return;
    selectionToolButton.classList.toggle('is-active', selectionToolEnabled);
    selectionToolButton.setAttribute('aria-pressed', String(selectionToolEnabled));
    selectionToolButton.textContent = selectionToolEnabled
      ? '✓ أداة تحديد الجمل مفعّلة'
      : '✎ أداة تحديد الجمل';
    document.body.classList.toggle('selection-tool-active', selectionToolEnabled);
    $('selection-help').classList.toggle('tool-active', selectionToolEnabled);
  }
  if (selectionToolButton) {
    updateSelectionToolButton();
    selectionToolButton.addEventListener('click', function(){
      selectionToolEnabled = !selectionToolEnabled;
      try { localStorage.setItem('ayshan-selection-tool-enabled-v1', JSON.stringify(selectionToolEnabled)); } catch (_) {}
      if (!selectionToolEnabled) {
        selectionDrag = null;
        const selection = window.getSelection();
        if (selection) selection.removeAllRanges();
        $('selection-help').textContent = 'النقرة السريعة تشغّل صوت الدرس من الكلمة إذا كانت قراءة الفقرة مفعّلة. الضغط المطوّل يترجم الكلمة وينطقها دائمًا. لتحديد جملة أو سطر، فعّل «أداة تحديد الجمل» من شريط التحكم ثم اسحب إصبعك فوق النص من بدايته إلى نهايته.';
        setStatus('أُوقفت أداة تحديد الجمل. عاد النقر السريع إلى تشغيل صوت الدرس.');
      } else {
        $('selection-help').textContent = 'أداة التحديد مفعّلة: اسحب إصبعك أو مؤشر الفأرة فوق الكلمات لتحديد جملة أو سطر كامل. ستظهر بطاقة الترجمة بعد رفع إصبعك.';
        setStatus('أداة تحديد الجمل مفعّلة. اسحب على النص لتحديد عبارة أو سطر.');
      }
      updateSelectionToolButton();
    });
    if (selectionToolEnabled) {
      $('selection-help').textContent = 'أداة التحديد مفعّلة: اسحب إصبعك أو مؤشر الفأرة فوق الكلمات لتحديد جملة أو سطر كامل. ستظهر بطاقة الترجمة بعد رفع إصبعك.';
      setStatus('أداة تحديد الجمل مفعّلة. اسحب على النص لتحديد عبارة أو سطر.');
    }
  }

  function selectionIsInsideLesson(selection){
    return !!(selection && !selection.isCollapsed &&
      turnsRoot.contains(selection.anchorNode) && turnsRoot.contains(selection.focusNode));
  }
  function getCurrentText(target){
    const selection = window.getSelection();
    if (selectionIsInsideLesson(selection) && selection.toString().trim()) return selection.toString().trim();
    return target.textContent.trim();
  }
  function getSelectionRange(){
    const selection = window.getSelection();
    if (!selectionIsInsideLesson(selection) || !selection.rangeCount) return null;
    return selection.getRangeAt(0).cloneRange();
  }
  function caretRangeAtPoint(x, y){
    let range = null;
    try {
      if (typeof document.caretRangeFromPoint === 'function') {
        range = document.caretRangeFromPoint(x, y);
      } else if (typeof document.caretPositionFromPoint === 'function') {
        const position = document.caretPositionFromPoint(x, y);
        if (position) {
          range = document.createRange();
          range.setStart(position.offsetNode, position.offset);
          range.collapse(true);
        }
      }
    } catch (_) { range = null; }
    if (!range || !range.startContainer || !turnsRoot.contains(range.startContainer)) return null;
    const node = range.startContainer.nodeType === 1
      ? range.startContainer : range.startContainer.parentElement;
    if (!node || !node.closest || !node.closest('.words')) return null;
    return range.cloneRange();
  }
  function updateManualSelection(endRange){
    if (!selectionDrag || !endRange) return false;
    const startRange = selectionDrag.startRange;
    const range = document.createRange();
    const order = startRange.compareBoundaryPoints(window.Range.START_TO_START, endRange);
    try {
      if (order <= 0) {
        range.setStart(startRange.startContainer, startRange.startOffset);
        range.setEnd(endRange.startContainer, endRange.startOffset);
      } else {
        range.setStart(endRange.startContainer, endRange.startOffset);
        range.setEnd(startRange.startContainer, startRange.startOffset);
      }
      const selection = window.getSelection();
      if (!selection) return false;
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (_) {
      return false;
    }
  }
  function openCurrentSelectedPhrase(){
    const selection = window.getSelection();
    if (!selectionIsInsideLesson(selection) || selection.toString().trim().length < 2) return false;
    const range = getSelectionRange();
    const node = selection.anchorNode && (selection.anchorNode.nodeType === 1
      ? selection.anchorNode : selection.anchorNode.parentElement);
    const card = node && node.closest ? node.closest('.turn') : null;
    const index = card ? Array.prototype.indexOf.call(turnsRoot.children, card) : 0;
    openSelection(selection.toString(), index, node, range);
    return true;
  }
  function getTurnCard(anchor, range, turnIndex){
    if (anchor && anchor.closest) {
      const card = anchor.closest('.turn');
      if (card) return card;
    }
    if (range && range.startContainer) {
      const node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      const card = node && node.closest ? node.closest('.turn') : null;
      if (card) return card;
    }
    return turnEls[turnIndex] || null;
  }
  function placeInlineBubble(bubble, card, anchor, range){
    if (!bubble || !card) return;
    const cardRect = card.getBoundingClientRect();
    let targetRect = null;
    try { if (range) targetRect = range.getBoundingClientRect(); } catch (_) {}
    if (!targetRect || (!targetRect.width && !targetRect.height)) {
      targetRect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : cardRect;
    }
    const centerX = targetRect.left + targetRect.width / 2 - cardRect.left;
    // Keep the translation panel above the selected line, even when this requires
    // letting it extend slightly beyond the top edge of the paragraph card.
    const top = targetRect.top - cardRect.top - bubble.offsetHeight - 28;
    const maxLeft = Math.max(8, cardRect.width - bubble.offsetWidth - 8);
    const left = Math.max(8, Math.min(maxLeft, centerX - bubble.offsetWidth / 2));
    bubble.style.top = Math.round(top) + 'px';
    bubble.style.left = Math.round(left) + 'px';
  }
  function translationCache(){ return readJSON(TRANSLATION_KEY, {}); }
  function saveTranslationCache(cache){
    try { localStorage.setItem(TRANSLATION_KEY, JSON.stringify(cache)); } catch (_) {}
  }
  function translationKey(text){ return text.toLowerCase().replace(/\s+/g, ' ').trim(); }
  function splitForTranslation(text){
    const tokens = text.split(/\s+/);
    const chunks = [];
    let current = '';
    tokens.forEach(function(token){
      const candidate = current ? current + ' ' + token : token;
      if (new TextEncoder().encode(candidate).length > 450 && current) {
        chunks.push(current);
        current = token;
      } else current = candidate;
    });
    if (current) chunks.push(current);
    return chunks;
  }
  async function translateText(text){
    const key = translationKey(text);
    const cached = translationCache();
    if (cached[key]) return cached[key];
    const chunks = splitForTranslation(text);
    const translated = [];
    for (const chunk of chunks) {
      const query = new URLSearchParams();
      query.set('q', chunk);
      query.set('langpair', 'en|ar');
      query.set('mt', '1');
      const controller = new AbortController();
      const timeout = setTimeout(function(){ controller.abort(); }, 15000);
      let response, data;
      try {
        response = await fetch('https://api.mymemory.translated.net/get?' + query.toString(), {
          method:'GET',
          headers:{Accept:'application/json'},
          signal:controller.signal,
          cache:'no-store'
        });
        data = await response.json().catch(function(){ return null; });
      } finally {
        clearTimeout(timeout);
      }
      if (!response.ok) throw new Error('خدمة الترجمة أعادت رمز HTTP ' + response.status + '.');
      if (!data || Number(data.responseStatus) !== 200 || !data.responseData || !data.responseData.translatedText) {
        if (data && data.quotaFinished) throw new Error('وصلت خدمة الترجمة إلى حد الاستخدام اليومي المجاني. حاول لاحقاً.');
        throw new Error(data && data.responseDetails || 'خدمة الترجمة لم تُرجع نتيجة صالحة.');
      }
      const translatedChunk = String(data.responseData.translatedText).trim();
      if (!translatedChunk || /MYMEMORY WARNING/i.test(translatedChunk)) {
        throw new Error('خدمة الترجمة لم تُرجع ترجمة فعلية لهذا النص.');
      }
      translated.push(translatedChunk);
    }
    const result = translated.join(' ');
    cached[key] = result;
    saveTranslationCache(cached);
    return result;
  }
  function updateStoredTranslation(text, translation){
    updateLessonRecord(function(record){
      const item = record.items.find(function(entry){ return translationKey(entry.text) === translationKey(text); });
      if (item) item.translation = translation;
    });
  }
  function speakText(text){
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      setStatus('ميزة النطق الصوتي غير متاحة في هذا المتصفح.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 0.88;
    utterance.onstart = function(){ setStatus('يُنطق النص المحدد باللغة الإنجليزية.'); };
    utterance.onerror = function(){ setStatus('تعذر نطق النص المحدد على هذا الجهاز.'); };
    window.speechSynthesis.speak(utterance);
  }
  function addTrainingItem(text, translation, turnIndex){
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    let added = false;
    updateLessonRecord(function(record){
      const exists = record.items.some(function(item){ return translationKey(item.text) === translationKey(clean); });
      if (!exists) {
        record.items.push({
          id: 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2,7),
          text: clean,
          translation: translation || '',
          turnIndex: Number.isInteger(turnIndex) ? turnIndex : 0,
          createdAt: Date.now()
        });
        added = true;
      } else {
        record.items = record.items.map(function(item){
          if (translationKey(item.text) === translationKey(clean) && translation && !item.translation) item.translation = translation;
          return item;
        });
      }
    });
    renderSelectedItems();
    setStatus(added ? 'أُضيف النص إلى قائمة التدريب وحُفظ تلقائياً.' : 'هذا النص موجود بالفعل في قائمة التدريب.');
    if (currentBubble) currentBubble.remove();
    currentBubble = null;
  }
  function renderSelectedItems(){
    const record = getLessonRecord();
    const list = $('selected-list');
    list.replaceChildren();
    $('selected-count').textContent = String(record.items.length);
    if (!record.items.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-note';
      empty.textContent = 'لم تضف كلمات أو جملاً بعد. اضغط مطولاً على كلمة لترجمتها أو حدّد جملة بالسحب.';
      list.appendChild(empty);
    } else {
      record.items.forEach(function(item){
        const row = document.createElement('div');
        row.className = 'selected-item';
        const text = document.createElement('span');
        text.textContent = item.text;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-item';
        remove.textContent = 'إزالة';
        remove.addEventListener('click', function(){
          updateLessonRecord(function(record){ record.items = record.items.filter(function(entry){ return entry.id !== item.id; }); });
          renderSelectedItems();
          setStatus('تمت إزالة العنصر من قائمة التدريب.');
        });
        row.append(text, remove);
        list.appendChild(row);
      });
    }
    $('open-practice').textContent = record.items.length
      ? 'فتح التدريب والاختبار (' + record.items.length + ' عناصر)'
      : 'فتح اختبار الأزمنة من النص الكامل';
  }
  function openSelection(text, turnIndex, anchorElement, suppliedRange){
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const range = suppliedRange || getSelectionRange();
    const card = getTurnCard(anchorElement, range, turnIndex);
    if (!card) return;
    const existingText = currentSelection;
    if (currentBubble && currentBubble.isConnected &&
        existingText === clean && currentBubble.parentElement === card) return;

    currentSelection = clean.slice(0, 500);
    currentTurnIndex = Number.isInteger(turnIndex) ? turnIndex : 0;
    currentTranslation = '';
    if (currentBubble) currentBubble.remove();

    const bubble = document.createElement('div');
    bubble.className = 'inline-translation';
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-live', 'polite');

    const translationButton = document.createElement('div');
    translationButton.className = 'translation-result';
    translationButton.textContent = 'جارٍ ترجمة النص…';
    translationButton.setAttribute('aria-live', 'polite');

    const hint = document.createElement('span');
    hint.className = 'translation-hint';
    hint.textContent = 'يُنطق النص الإنجليزي تلقائياً، وتظهر ترجمته هنا.';

    const actions = document.createElement('div');
    actions.className = 'translation-actions';

    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'translation-add';
    addButton.textContent = '＋ إضافة إلى التدريب';
    addButton.addEventListener('click', function(){
      addTrainingItem(currentSelection, currentTranslation, currentTurnIndex);
    });

    const errorButtons = document.createElement('div');
    errorButtons.className = 'translation-error-actions';
    [
      {category:'spelling', label:'إملاء'},
      {category:'pronunciation', label:'صوت'},
      {category:'tense', label:'أزمنة'},
      {category:'grammar', label:'قواعد'}
    ].forEach(function(item){
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'translation-error-button error-button-' + item.category;
      button.textContent = item.label;
      button.title = 'إضافة النص المحدد إلى أخطاء ' + ERROR_CATEGORIES[item.category].label;
      button.addEventListener('click', function(){
        recordLearningError(currentSelection, item.category, currentTurnIndex);
      });
      errorButtons.appendChild(button);
    });

    actions.append(addButton, errorButtons);
    bubble.append(translationButton, hint, actions);
    card.appendChild(bubble);
    currentBubble = bubble;
    placeInlineBubble(bubble, card, anchorElement, range);
    const requestId = ++translationRequestId;
    const requestedText = currentSelection;
    speakText(requestedText);

    async function requestTranslation(){
      translationButton.textContent = 'جارٍ ترجمة النص…';
      hint.textContent = 'يُنطق النص الإنجليزي تلقائياً، ويتم الاتصال بخدمة الترجمة.';
      try {
        const translation = await translateText(requestedText);
        if (requestId !== translationRequestId) return;
        currentTranslation = translation;
        if (currentBubble === bubble) {
          translationButton.textContent = translation;
          hint.textContent = 'المعنى العربي الأشهر. يمكنك إضافته إلى التدريب أو تصنيف نوع الخطأ.';
          requestAnimationFrame(function(){ placeInlineBubble(bubble, card, anchorElement, range); });
        }
        try {
          updateStoredTranslation(requestedText, translation);
        } catch (saveError) {
          // A local-save error must not disguise a successful translation.
          setStatus('ظهرت الترجمة، لكن تعذر تحديث سجل التدريب المحلي.');
        }
      } catch (error) {
        if (requestId !== translationRequestId || currentBubble !== bubble) return;
        translationButton.textContent = 'تعذرت الترجمة';
        hint.textContent = error && error.message ? error.message : 'تحقق من اتصال الإنترنت ثم حاول مجدداً.';
          }
    }
    requestTranslation();
  }

  $('open-practice').addEventListener('click', function(){ location.href = './practice.html?id=' + lessonIndex; });
  $('clear-selected').addEventListener('click', function(){
    if (!getLessonRecord().items.length) return;
    if (!confirm('هل تريد حذف الكلمات والجمل المحددة من قائمة التدريب؟')) return;
    updateLessonRecord(function(record){ record.items = []; });
    renderSelectedItems();
    setStatus('تم مسح قائمة العناصر المحددة.');
  });


  document.addEventListener('selectionchange', function(){
    // Do not place the translation panel while the learner is still dragging.
    if (pressStart || selectionDrag || nativeSelectionInProgress || suppressNextWordClick) return;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(function(){
      const selection = window.getSelection();
      if (!selectionIsInsideLesson(selection) || selection.toString().trim().length < 2) return;
      const range = getSelectionRange();
      const node = selection.anchorNode && (selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement);
      const card = node && node.closest ? node.closest('.turn') : null;
      const index = card ? Array.prototype.indexOf.call(turnsRoot.children, card) : 0;
      openSelection(selection.toString(), index, node, range);
    }, 420);
  });

  // Close the inline translation when the user taps outside it.
  // Taps on lesson words are handled by the word listener; taps inside the bubble remain available.
  document.addEventListener('pointerdown', function(event){
    const target = event.target;
    if (target && target.closest && (target.closest('.inline-translation') || target.closest('.w'))) return;
    if (!currentBubble || !currentBubble.isConnected) return;
    currentBubble.remove();
    currentBubble = null;
    currentSelection = '';
    currentTranslation = '';
    translationRequestId++;
  });

  document.addEventListener('pointerdown', function(event){
    if (!selectionToolEnabled || event.button > 0) return;
    const target = event.target;
    const words = target && target.closest ? target.closest('.words') : null;
    if (!words || !turnsRoot.contains(words) || (target.closest && target.closest('.inline-translation'))) return;
    const startRange = caretRangeAtPoint(event.clientX, event.clientY);
    if (!startRange) {
      nativeSelectionInProgress = true;
      return; // Keep native browser selection as a fallback.
    }
    clearTimeout(pressTimer);
    pressTimer = null;
    pressStart = null;
    if (currentBubble && currentBubble.isConnected) {
      currentBubble.remove();
      currentBubble = null;
      currentSelection = '';
      currentTranslation = '';
      translationRequestId++;
    }
    selectionDrag = {
      pointerId:event.pointerId,
      startRange:startRange,
      moved:false,
      startX:event.clientX,
      startY:event.clientY
    };
    try { if (target.setPointerCapture) target.setPointerCapture(event.pointerId); } catch (_) {}
    event.preventDefault();
  });

  document.addEventListener('pointermove', function(event){
    if (!selectionToolEnabled || !selectionDrag ||
        (selectionDrag.pointerId !== undefined && event.pointerId !== selectionDrag.pointerId)) return;
    const distance = Math.hypot(event.clientX - selectionDrag.startX, event.clientY - selectionDrag.startY);
    if (distance > 5) selectionDrag.moved = true;
    const endRange = caretRangeAtPoint(event.clientX, event.clientY);
    if (endRange) updateManualSelection(endRange);
    event.preventDefault();
  }, {passive:false});

  document.addEventListener('pointerup', function(event){
    if (!selectionToolEnabled || !selectionDrag ||
        (selectionDrag.pointerId !== undefined && event.pointerId !== selectionDrag.pointerId)) return;
    const endRange = caretRangeAtPoint(event.clientX, event.clientY);
    if (endRange) updateManualSelection(endRange);
    const moved = selectionDrag.moved;
    selectionDrag = null;
    pressStart = null;
    if (moved && openCurrentSelectedPhrase()) {
      suppressNextWordClick = true;
      setTimeout(function(){ suppressNextWordClick = false; }, 900);
      setStatus('تم تحديد النص. يمكنك ترجمته أو إضافته إلى التدريب أو تصنيف الخطأ.');
    }
    event.preventDefault();
  }, {passive:false});

  document.addEventListener('pointerup', function(){
    if (!nativeSelectionInProgress) return;
    nativeSelectionInProgress = false;
    setTimeout(function(){
      if (openCurrentSelectedPhrase()) {
        suppressNextWordClick = true;
        setTimeout(function(){ suppressNextWordClick = false; }, 900);
      }
    }, 70);
  });

  document.addEventListener('pointercancel', function(){
    selectionDrag = null;
    nativeSelectionInProgress = false;
  });

  document.addEventListener('pointerdown', function(event){
    const word = event.target.closest && event.target.closest('.w');
    if (!word || selectionToolEnabled) return;
    longPressTriggered = false;
    pressStart = {x:event.clientX, y:event.clientY, word:word, moved:false};
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function(){
      if (!pressStart || pressStart.moved) return;
      longPressTriggered = true;
      longPressAt = Date.now();
      const selection = window.getSelection();
      if (selection) selection.removeAllRanges();
      const card = word.closest('.turn');
      const index = card ? Array.prototype.indexOf.call(turnsRoot.children, card) : 0;
      openSelection(word.textContent.trim(), index, word, null);
    }, 560);
  });
  document.addEventListener('pointermove', function(event){
    if (!pressStart) return;
    if (Math.abs(event.clientX - pressStart.x) > 12 || Math.abs(event.clientY - pressStart.y) > 12) {
      pressStart.moved = true;
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  });
  function clearPress(){
    clearTimeout(pressTimer);
    pressTimer = null;
    pressStart = null;
  }
  function openCompletedPhraseSelection(){
    const selection = window.getSelection();
    if (!selectionIsInsideLesson(selection) || selection.toString().trim().length < 2) return false;
    const range = getSelectionRange();
    const node = selection.anchorNode && (selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement);
    const card = node && node.closest ? node.closest('.turn') : null;
    const index = card ? Array.prototype.indexOf.call(turnsRoot.children, card) : 0;
    openSelection(selection.toString(), index, node, range);
    return true;
  }
  document.addEventListener('pointerup', function(){
    clearPress();
    if (openCompletedPhraseSelection()) {
      // pointerup precedes the synthetic click; stop that click from seeking audio or clearing the range.
      suppressNextWordClick = true;
      clearTimeout(selectionTimer);
      selectionTimer = null;
      setTimeout(function(){ suppressNextWordClick = false; }, 900);
    }
  });
  document.addEventListener('pointercancel', clearPress);
  document.addEventListener('contextmenu', function(event){
    const word = event.target.closest && event.target.closest('.w');
    if (!word || selectionToolEnabled) return;
    event.preventDefault();
    clearTimeout(pressTimer);
    pressTimer = null;
    longPressTriggered = true;
    longPressAt = Date.now();
    const selection = window.getSelection();
    if (selection) selection.removeAllRanges();
    const card = word.closest('.turn');
    const index = card ? Array.prototype.indexOf.call(turnsRoot.children, card) : 0;
    openSelection(word.textContent.trim(), index, word, null);
  });

    $('offline').textContent = navigator.onLine ? 'متصل بالإنترنت — الصوت يبدأ بالتدفق عند تشغيله.' : 'وضع عدم الاتصال — النص والتدريب متاحان.';
  renderSelectedItems();

  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(function(){});
  }
}

start().catch(function(error){ fail(error && error.message || 'حدث خطأ غير متوقع.'); });
})();