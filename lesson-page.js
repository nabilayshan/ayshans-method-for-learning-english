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
  let scrubbingTurnIndex = null;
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
    dictationCards.forEach(function(entry){if(entry&&entry.seek)entry.seek.disabled=false;});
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
    dictationTitle.textContent='اختبار الفهم والاستماع';
    const hiddenBadge=document.createElement('span');
    hiddenBadge.className='dictation-hidden-badge';
    hiddenBadge.textContent='النص مخفي';
    dictationHead.append(dictationTitle,hiddenBadge);

    const dictationHint=document.createElement('p');
    dictationHint.className='dictation-hint';
    dictationHint.textContent='استمع إلى الفقرة، ثم اكتب ما فهمته وما سمعته.';

    const dictationListen=document.createElement('button');
    dictationListen.type='button';
    dictationListen.className='dictation-listen';
    dictationListen.textContent=hasAudio?'▶ استمع إلى الفقرة':'🔊 انطق الفقرة';

    const dictationMeaningSection=document.createElement('section');
    dictationMeaningSection.className='dictation-task dictation-meaning-task';
    const meaningTitle=document.createElement('h4');
    meaningTitle.textContent='1. اشرح الفكرة بالعربية';
    const meaningHint=document.createElement('p');
    meaningHint.textContent='اكتب فهمك بأسلوبك. لا يلزم تطابق الكلمات.';
    const dictationMeaningTextarea=document.createElement('textarea');
    dictationMeaningTextarea.className='dictation-meaning-input';
    dictationMeaningTextarea.rows=4;
    dictationMeaningTextarea.dir='rtl';
    dictationMeaningTextarea.lang='ar';
    dictationMeaningTextarea.spellcheck=true;
    dictationMeaningTextarea.placeholder='اشرح ما فهمته من الفقرة…';
    dictationMeaningSection.append(meaningTitle,meaningHint,dictationMeaningTextarea);

    const meaningActions=document.createElement('div');
    meaningActions.className='dictation-task-actions meaning-task-actions';
    const meaningSubmit=document.createElement('button');
    meaningSubmit.type='button';
    meaningSubmit.className='dictation-submit meaning-submit';
    meaningSubmit.textContent='قيّم فهمي';
    const meaningClear=document.createElement('button');
    meaningClear.type='button';
    meaningClear.className='dictation-clear meaning-clear';
    meaningClear.textContent='مسح الشرح';
    const meaningTranslationButton=document.createElement('button');
    meaningTranslationButton.type='button';
    meaningTranslationButton.className='dictation-translation-button';
    meaningTranslationButton.textContent='عرض الترجمة الصحيحة';
    meaningTranslationButton.disabled=true;
    meaningActions.append(meaningSubmit,meaningClear,meaningTranslationButton);

    const meaningResult=document.createElement('div');
    meaningResult.className='dictation-meaning-result';
    meaningResult.hidden=true;
    const meaningTranslation=document.createElement('section');
    meaningTranslation.className='dictation-arabic-translation meaning-reference';
    meaningTranslation.hidden=true;
    const meaningTranslationText=document.createElement('p');
    meaningTranslationText.dir='rtl';
    meaningTranslationText.lang='ar';
    meaningTranslation.appendChild(meaningTranslationText);

    const dictationEnglishSection=document.createElement('section');
    dictationEnglishSection.className='dictation-task dictation-english-task';
    const englishTitle=document.createElement('h4');
    englishTitle.textContent='2. اكتب ما سمعته بالإنجليزية';
    const englishHint=document.createElement('p');
    englishHint.textContent='اكتب ما سمعته من التسجيل.';
    const dictationTextarea=document.createElement('textarea');
    dictationTextarea.className='dictation-input';
    dictationTextarea.rows=4;
    dictationTextarea.dir='ltr';
    dictationTextarea.lang='en';
    dictationTextarea.spellcheck=false;
    dictationTextarea.autocapitalize='off';
    dictationTextarea.placeholder='Type what you hear…';
    dictationEnglishSection.append(englishTitle,englishHint,dictationTextarea);

    const englishActions=document.createElement('div');
    englishActions.className='dictation-task-actions english-task-actions';
    const dictationSubmit=document.createElement('button');
    dictationSubmit.type='button';
    dictationSubmit.className='dictation-submit english-submit';
    dictationSubmit.textContent='صحّح كتابتي';
    const englishClear=document.createElement('button');
    englishClear.type='button';
    englishClear.className='dictation-clear english-clear';
    englishClear.textContent='مسح النص';
    englishActions.append(dictationSubmit,englishClear);

    const dictationResult=document.createElement('div');
    dictationResult.className='dictation-result english-result';
    dictationResult.hidden=true;

    const dictationActions=document.createElement('div');
    dictationActions.className='dictation-actions snapshot-actions';
    const dictationSave=document.createElement('button');
    dictationSave.type='button';
    dictationSave.className='dictation-save';
    dictationSave.textContent='حفظ هذه المرحلة';
    dictationSave.disabled=true;
    const dictationClose=document.createElement('button');
    dictationClose.type='button';
    dictationClose.className='dictation-close';
    dictationClose.textContent='إخفاء الاختبار وإظهار النص';
    dictationClose.hidden=true;
    dictationActions.append(dictationSave);

    dictationPanel.append(
      dictationHead,dictationHint,
      dictationMeaningSection,meaningActions,meaningResult,meaningTranslation,
      dictationEnglishSection,englishActions,dictationResult,
      dictationActions
    );
    card.append(dictationPanel,dictationToggle);
    dictationCards[turnIndex]={
      card:card,words:words,panel:dictationPanel,toggle:dictationToggle,
      readingToggle:readingToggle,replay:null,repeatButton:null,
      textarea:dictationTextarea,meaningTextarea:dictationMeaningTextarea,
      result:dictationResult,meaningResult:meaningResult,
      meaningTranslation:meaningTranslation,meaningTranslationText:meaningTranslationText,
      meaningSubmit:meaningSubmit,meaningClear:meaningClear,meaningTranslationButton:meaningTranslationButton,
      submit:dictationSubmit,clear:englishClear,save:dictationSave,close:dictationClose,
      updateSaveState:updateSaveState,
      lastComparison:null,lastMeaningResult:null,savedSnapshotId:null
    };
    dictationHead.appendChild(dictationListen);
    dictationListen.addEventListener('click',function(){listenToDictationTurn(turnIndex);});
    dictationToggle.addEventListener('click',function(){toggleDictation(turnIndex);});
    dictationClose.addEventListener('click',function(){toggleDictation(turnIndex,false);});
    meaningSubmit.addEventListener('click',function(){renderMeaningResult(turnIndex);});
    dictationSubmit.addEventListener('click',function(){renderDictationResult(turnIndex);});
    dictationSave.addEventListener('click',function(){saveDictationSnapshot(turnIndex);});

    function updateSaveState(){
      const current=dictationCards[turnIndex];
      current.save.disabled=!(current.lastComparison||current.lastMeaningResult)||!!current.savedSnapshotId;
      current.save.textContent=current.savedSnapshotId?'✓ حُفظت هذه المرحلة':'حفظ هذه المرحلة';
    }
    function invalidateMeaning(){
      const current=dictationCards[turnIndex];
      current.lastMeaningResult=null;
      current.meaningResult.hidden=true;
      current.meaningResult.replaceChildren();
      current.meaningTranslation.hidden=true;
      current.meaningTranslationText.textContent='';
      current.meaningTranslationButton.disabled=true;
      current.savedSnapshotId=null;
      updateSaveState();
    }
    function invalidateEnglish(){
      const current=dictationCards[turnIndex];
      current.lastComparison=null;
      current.result.hidden=true;
      current.result.replaceChildren();
      current.savedSnapshotId=null;
      updateSaveState();
    }
    meaningClear.addEventListener('click',function(){
      dictationMeaningTextarea.value='';
      invalidateMeaning();
    });
    englishClear.addEventListener('click',function(){
      dictationTextarea.value='';
      invalidateEnglish();
    });
    meaningTranslationButton.addEventListener('click',function(){
      const current=dictationCards[turnIndex];
      if(!current.lastMeaningResult)return;
      const shown=!current.meaningTranslation.hidden;
      current.meaningTranslation.hidden=shown;
      current.meaningTranslationButton.textContent=shown?'عرض الترجمة الصحيحة':'إخفاء الترجمة';
    });
    dictationMeaningTextarea.addEventListener('input',invalidateMeaning);
    dictationTextarea.addEventListener('input',invalidateEnglish);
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

  // A single floating audio dock remains available while the learner scrolls.
  const readerDock=document.createElement('div');
  readerDock.className='reader-dock';
  readerDock.setAttribute('role','region');
  readerDock.setAttribute('aria-label','أدوات الاستماع والتنقل الصوتي');
  const readerDockButtons=document.createElement('div');
  readerDockButtons.className='reader-dock-buttons';
  const readerPlay=document.createElement('button');
  readerPlay.type='button';
  readerPlay.className='reader-dock-play';
  readerPlay.textContent='▶';
  readerPlay.setAttribute('aria-label','تشغيل الصوت');
  const readerRepeat=document.createElement('button');
  readerRepeat.type='button';
  readerRepeat.className='reader-dock-repeat';
  readerRepeat.textContent='↻ تكرار الفقرة';
  readerRepeat.setAttribute('aria-pressed','false');
  const readerStop=document.createElement('button');
  readerStop.type='button';
  readerStop.className='reader-dock-stop';
  readerStop.textContent='■';
  readerStop.setAttribute('aria-label','إيقاف الصوت');
  const readerTime=document.createElement('span');
  readerTime.className='reader-dock-time';
  readerTime.textContent='0:00 / 0:00';
  readerDockButtons.append(readerPlay,readerRepeat,readerStop,readerTime);
  const readerSeek=document.createElement('input');
  readerSeek.type='range';
  readerSeek.className='reader-dock-seek';
  readerSeek.min='0';readerSeek.max='1000';readerSeek.step='1';readerSeek.value='0';
  readerSeek.dir='ltr';
  readerSeek.setAttribute('aria-label','موضع الاستماع في التسجيل');
  readerSeek.disabled=!hasAudio;
  readerDock.append(readerDockButtons,readerSeek);
  document.body.appendChild(readerDock);
  document.body.classList.add('has-reader-dock');
  function formatReaderTime(seconds){
    if(!Number.isFinite(seconds)||seconds<0)return '0:00';
    const minutes=Math.floor(seconds/60),remainder=Math.floor(seconds%60);
    return minutes+':'+String(remainder).padStart(2,'0');
  }
  function updateReaderDock(){
    const duration=Number.isFinite(audio.duration)?audio.duration:0;
    const current=Number.isFinite(audio.currentTime)?audio.currentTime:0;
    readerSeek.disabled=!hasAudio||duration<=0;
    if(!readerSeek.matches(':active'))readerSeek.value=duration>0?String(Math.round(current/duration*1000)):'0';
    readerTime.textContent=formatReaderTime(current)+' / '+formatReaderTime(duration);
    readerPlay.textContent=playing?'Ⅱ':'▶';
    readerPlay.setAttribute('aria-label',playing?'إيقاف مؤقت':'تشغيل الصوت');
    const active=repeatTurnIndex!==null;
    readerRepeat.classList.toggle('is-active',active);
    readerRepeat.setAttribute('aria-pressed',String(active));
    readerRepeat.textContent=active?'■ إيقاف التكرار':'↻ تكرار الفقرة';
  }
  readerPlay.addEventListener('click',function(){
    if(!hasAudio)return;
    if(!audio.paused)audio.pause();
    else{
      if(audio.ended)audio.currentTime=0;
      playAudio();
    }
    updateReaderDock();
  });
  readerStop.addEventListener('click',function(){
    setRepeatTurn(null);
    audio.pause();audio.currentTime=0;playing=false;
    paragraphStopIndex=null;completedParagraph=null;lastMark='';
    $('play').textContent='▶ تشغيل';
    syncDictationButtons();updateReaderDock();markAt(0);
  });
  readerRepeat.addEventListener('click',function(){
    if(!hasAudio&&!('speechSynthesis' in window)){setStatus('التكرار الصوتي غير متاح في هذا المتصفح.');return;}
    const index=hasAudio?turnAt(audio.currentTime):Math.max(0,turnEls.findIndex(el=>el.classList.contains('active')));
    if(repeatTurnIndex===index){
      setRepeatTurn(null);
      if(hasAudio&&playing)audio.pause();
      setStatus('أُوقف التكرار المستمر.');
      updateReaderDock();return;
    }
    if(hasAudio&&!isTurnReadingEnabled(index)){setStatus('فعّل قراءة هذه الفقرة أولاً.');return;}
    setRepeatTurn(index);
    if(hasAudio)beginAudioRepeat(index);
    else speakRepeatTurn(index);
    updateReaderDock();
  });
  readerSeek.addEventListener('input',function(){
    if(!hasAudio||!Number.isFinite(audio.duration)||audio.duration<=0)return;
    const ratio=Math.max(0,Math.min(1,Number(readerSeek.value)/1000));
    const target=audio.duration*ratio;
    expectedInternalSeek=null;
    audio.currentTime=target;
    lastScrubbedTurnIndex=turnAt(target);
    lastScrubbedTime=target;
    if($('reading-mode').value==='paragraph')paragraphStopIndex=turnAt(target);
    completedParagraph=null;
    updateReaderDock();
  });
  audio.addEventListener('timeupdate',updateReaderDock);
  audio.addEventListener('loadedmetadata',updateReaderDock);
  audio.addEventListener('durationchange',updateReaderDock);
  audio.addEventListener('play',updateReaderDock);
  audio.addEventListener('pause',updateReaderDock);
  audio.addEventListener('ended',updateReaderDock);
  window.addEventListener('resize',updateReaderDock);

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
    const dictationEntry=dictationCards[turnIndex];
    if(dictationEntry&&!dictationEntry.panel.hidden&&dictationEntry.seek){
      const turnFraction=Math.max(0,Math.min(1,(time-getTurnStart(turnIndex))/duration));
      if(scrubbingTurnIndex!==turnIndex)dictationEntry.seek.value=String(Math.round(turnFraction*1000));
      if(dictationEntry.seekLabel&&scrubbingTurnIndex!==turnIndex){
        dictationEntry.seekLabel.textContent='موضع الاستماع: '+Math.round(turnFraction*100)+'% · اسحب المؤشر للانتقال داخل الفقرة.';
      }
    }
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
      const active=dictationTurnIndex===index&&repeatTurnIndex===index;
      entry.listen.textContent=active?'⏹ إيقاف التكرار':'⟳ تكرار مستمر';
      entry.listen.setAttribute('aria-pressed',String(active));
      entry.listen.title=active?'إيقاف التكرار المستمر لهذه الفقرة':'تشغيل الفقرة باستمرار حتى إيقافه يدوياً';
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
    if(!isTurnReadingEnabled(index)){setStatus('القراءة الصوتية متوقفة لهذه الفقرة. أعد تفعيلها قبل اختبار الاستماع.');return;}
    if(repeatTurnIndex===index){
      setRepeatTurn(null);if(hasAudio&&playing)audio.pause();
      setStatus('أُوقف التكرار المستمر. إجابتك المكتوبة لم تُمسح.');return;
    }
    if(repeatTurnIndex!==null)setRepeatTurn(null);
    dictationTurnIndex=index;paragraphStopIndex=index;completedParagraph=null;
    setRepeatTurn(index);
    if(hasAudio)beginAudioRepeat(index,true);else speakRepeatTurn(index);
    syncDictationButtons();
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
    if(typeof text.normalize==='function'){
      try{text=text.normalize('NFKC');}catch(_){}
    }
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
    let value=String(token||'');
    if(value.indexOf('بال')===0&&value.length>4)value=value.slice(2);
    else if(value.indexOf('لل')===0&&value.length>4)value=value.slice(2);
    if(value.indexOf('ال')===0&&value.length>3)value=value.slice(2);
    return value;
  }

  function meaningPhraseCovered(studentText, variants){
    const studentTokens=normalizeMeaningText(studentText).split(' ').filter(Boolean);
    for(const variant of variants){
      const variantTokens=normalizeMeaningText(variant).split(' ').filter(Boolean).map(normalizeMeaningToken);
      if(!variantTokens.length||variantTokens.length>studentTokens.length)continue;
      for(let start=0;start<studentTokens.length;start++){
        if(normalizeMeaningToken(studentTokens[start])!==variantTokens[0])continue;
        let cursor=start+1,matched=true;
        for(let offset=1;offset<variantTokens.length;offset++){
          let found=-1;
          const limit=Math.min(studentTokens.length-1,cursor+2);
          for(let index=cursor;index<=limit;index++){
            if(normalizeMeaningToken(studentTokens[index])===variantTokens[offset]){
              found=index;
              break;
            }
          }
          if(found<0){matched=false;break;}
          cursor=found+1;
        }
        if(!matched)continue;
        const preceding=studentTokens.slice(Math.max(0,start-4),start);
        const negationIndex=Math.max(preceding.lastIndexOf('لا'),preceding.lastIndexOf('ولا'));
        const hasDirectNegation=preceding.some(token=>['ليس','ليست','لم','لن','بدون','دون','وليس','وليست','ولم','ولن'].includes(token));
        const hasNegatedLa=negationIndex>=0&&preceding[negationIndex+1]!=='يزال'&&preceding[negationIndex+1]!=='زال';
        if(hasDirectNegation||hasNegatedLa)continue;
        return true;
      }
    }
    return false;
  }

  function evaluateArabicMeaning(answer,turn){
    const source=Array.isArray(turn.meaningRubric)?turn.meaningRubric:[];
    const normalized=normalizeMeaningText(answer);
    const totalWeight=source.reduce(function(sum,item){return sum+Math.max(0,Number(item.weight)||0);},0);
    if(!normalized||!source.length||!totalWeight){
      return {score:null,matched:[],missing:source.map(item=>String(item.label||'')).filter(Boolean),hasAnswer:!!normalized};
    }
    let earned=0;
    const matched=[],missing=[];
    source.forEach(function(item){
      const variants=Array.isArray(item.variants)?item.variants:[];
      if(meaningPhraseCovered(normalized,variants)){
        earned+=Math.max(0,Number(item.weight)||0);
        if(item.label)matched.push(String(item.label));
      }else if(item.label){
        missing.push(String(item.label));
      }
    });
    return {
      score:Math.max(0,Math.min(100,Math.round(earned/totalWeight*100))),
      matched:matched,
      missing:missing,
      hasAnswer:true,
      earnedWeight:earned,
      totalWeight:totalWeight
    };
  }

  function appendMeaningItems(parent,title,items,className,emptyText){
    const group=document.createElement('div');
    group.className='dictation-meaning-list '+className;
    const heading=document.createElement('h5');
    heading.textContent=title;
    const list=document.createElement('ul');
    (items||[]).forEach(function(value){
      const li=document.createElement('li');
      li.textContent=value;
      list.appendChild(li);
    });
    if(!items||!items.length){
      const li=document.createElement('li');
      li.textContent=emptyText;
      list.appendChild(li);
    }
    group.append(heading,list);
    parent.appendChild(group);
  }

  function appendEnglishContext(parent,label,context,focusText,kind){
    if(!context)return;
    const box=document.createElement('div');
    box.className='dictation-context '+(kind||'');
    const heading=document.createElement('div');
    heading.className='dictation-context-heading';
    heading.textContent=label+' · الجملة '+context.sentenceNumber+' · الموضع '+context.wordPosition;
    const sentence=document.createElement('p');
    sentence.className='dictation-context-sentence';
    sentence.textContent=context.sentenceText;
    const focus=document.createElement('div');
    focus.className='dictation-context-focus';
    const before=document.createElement('span');
    before.className='context-before';
    before.textContent=(context.before||[]).join(' ');
    const target=document.createElement('strong');
    target.className='context-target '+(kind||'');
    target.textContent=focusText||'…';
    const after=document.createElement('span');
    after.className='context-after';
    after.textContent=(context.after||[]).join(' ');
    focus.append(before,target,after);
    box.append(heading,sentence,focus);
    parent.appendChild(box);
  }

  function renderMeaningItem(parent,item){
    const row=document.createElement('article');
    row.className='meaning-criterion meaning-'+item.status;
    const title=document.createElement('strong');
    title.textContent=item.label||'عنصر معنى';
    const status=document.createElement('span');
    status.className='meaning-criterion-status';
    const statusLabels={full:'مفهوم بالكامل',partial:'فهم جزئي',absent:'لم يظهر',contradicted:'معنى معاكس'};
    status.textContent=statusLabels[item.status]||'بحاجة إلى مراجعة';
    row.append(title,status);
    if(item.evidence){
      const evidence=document.createElement('p');
      evidence.className='meaning-evidence';
      evidence.textContent='من إجابتك: «'+item.evidence+'»';
      row.appendChild(evidence);
    }
    if(item.feedback){
      const feedback=document.createElement('p');
      feedback.className='meaning-feedback';
      feedback.textContent=item.feedback;
      row.appendChild(feedback);
    }
    parent.appendChild(row);
  }

  async function renderMeaningResult(index){
    const entry=dictationCards[index];
    if(!entry)return;
    const answer=String(entry.meaningTextarea.value||'').trim();
    if(!answer){
      entry.meaningResult.hidden=false;
      entry.meaningResult.replaceChildren();
      const message=document.createElement('p');
      message.className='meaning-assessment-message';
      message.textContent='اكتب شرحك بالعربية أولاً.';
      entry.meaningResult.appendChild(message);
      return;
    }
    const auth=window.AyshanAuth;
    if(!auth||typeof auth.getAccessToken!=='function'){
      setStatus('خدمة تقييم الفهم غير جاهزة. حدّث الصفحة ثم حاول مجدداً.',true);
      return;
    }
    const turn=L.turns[index];
    const rubric=Array.isArray(turn.meaningRubric)?turn.meaningRubric:[];
    if(!rubric.length||!turn.arabicTranslation){
      setStatus('لا تتوفر معايير أو ترجمة مرجعية لهذه الفقرة بعد.',true);
      return;
    }
    entry.meaningSubmit.disabled=true;
    entry.meaningSubmit.textContent='جارٍ تقييم الفهم…';
    entry.meaningResult.hidden=false;
    entry.meaningResult.replaceChildren();
    const loading=document.createElement('p');
    loading.className='meaning-assessment-message is-loading';
    loading.textContent='يحلّل الإجابة ويقارن الأفكار الأساسية…';
    entry.meaningResult.appendChild(loading);
    try{
      const accessToken=await auth.getAccessToken();
      if(!accessToken){
        throw new Error('sign_in_required');
      }
      const response=await fetch('https://ayshan-meaning-assessor.nabilayshan.workers.dev',{
        method:'POST',
        headers:{
          'Authorization':'Bearer '+accessToken,
          'Content-Type':'application/json'
        },
        body:JSON.stringify({
          studentAnswer:answer,
          sourceText:String(turn.text||''),
          referenceTranslation:String(turn.arabicTranslation||''),
          rubric:rubric.map(function(item,i){
            return {
              id:'c'+(i+1),
              weight:Number(item.weight)||0,
              label:String(item.label||''),
              variants:Array.isArray(item.variants)?item.variants:[]
            };
          })
        })
      });
      const result=await response.json().catch(()=>null);
      if(!response.ok){
        if(response.status===401)throw new Error(result&&result.error==='session_expired'?'session_expired':'sign_in_required');
        if(response.status===429)throw new Error('daily_or_minute_limit');
        throw new Error(result&&result.error?result.error:'assessment_failed');
      }
      if(!result||!Number.isFinite(Number(result.score))||!Array.isArray(result.items)||result.items.length!==rubric.length){
        throw new Error('invalid_assessment_response');
      }
      entry.lastMeaningResult=result;
      entry.savedSnapshotId=null;
      entry.meaningTranslationText.textContent=String(turn.arabicTranslation);
      entry.meaningTranslation.hidden=true;
      entry.meaningTranslationButton.disabled=false;
      entry.meaningTranslationButton.textContent='عرض الترجمة الصحيحة';
      entry.meaningResult.replaceChildren();

      const head=document.createElement('div');
      head.className='meaning-result-head';
      const score=document.createElement('div');
      score.className='dictation-meaning-score';
      score.textContent=String(result.score)+'%';
      const summary=document.createElement('div');
      summary.className='meaning-result-summary';
      const label=document.createElement('strong');
      label.textContent=result.score>=90?'استيعاب قوي للأفكار':result.score>=75?'فهم جيد مع نقاط للمراجعة':result.score>=50?'فهم جزئي للفقرة':'تحتاج الفقرة إلى مراجعة';
      const detail=document.createElement('p');
      const fullCount=result.items.filter(x=>x.status==='full').length;
      const partialCount=result.items.filter(x=>x.status==='partial').length;
      detail.textContent=fullCount+' كاملة · '+partialCount+' جزئية · '+(result.items.length-fullCount-partialCount)+' غير مكتملة';
      summary.append(label,detail);
      head.append(score,summary);
      entry.meaningResult.appendChild(head);

      const bar=document.createElement('div');
      bar.className='dictation-meaning-track';
      const fill=document.createElement('div');
      fill.className='dictation-meaning-fill';
      fill.style.width=Number(result.score)+'%';
      bar.appendChild(fill);
      entry.meaningResult.appendChild(bar);

      const note=document.createElement('p');
      note.className='dictation-meaning-note';
      note.textContent='تُقيّم الأفكار لا تطابق الألفاظ. راجع الأدلة والتفاصيل الجزئية قبل اعتماد النتيجة.';
      entry.meaningResult.appendChild(note);

      [
        ['full','الأفكار التي نقلتها بالكامل'],
        ['partial','أفكار فهمتها جزئياً'],
        ['absent','أفكار لم تذكرها'],
        ['contradicted','أفكار عكست معناها']
      ].forEach(function(group){
        const items=result.items.filter(item=>item.status===group[0]);
        if(!items.length)return;
        const section=document.createElement('section');
        section.className='meaning-criterion-group group-'+group[0];
        const heading=document.createElement('h5');
        heading.textContent=group[1];
        section.appendChild(heading);
        items.forEach(item=>renderMeaningItem(section,item));
        entry.meaningResult.appendChild(section);
      });
      entry.updateSaveState();
      updateLessonRecord(function(record){
        if(!Array.isArray(record.dictationAttempts))record.dictationAttempts=[];
        record.dictationAttempts.push({
          id:'meaning-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
          turnIndex:index,score:null,meaningScore:Number(result.score),
          typedText:'',arabicExplanation:answer,
          meaningItems:result.items,createdAt:Date.now()
        });
        record.dictationAttempts=record.dictationAttempts.slice(-30);
      });
      setStatus('اكتمل تقييم فهمك. راجع الأفكار الجزئية أو المعاكسة ثم اعرض الترجمة عند الحاجة.');
    }catch(error){
      entry.lastMeaningResult=null;
      entry.meaningTranslationButton.disabled=true;
      entry.meaningResult.replaceChildren();
      const message=document.createElement('p');
      message.className='meaning-assessment-message is-error';
      const errorCode=error&&error.message?error.message:'';
      message.textContent=errorCode==='sign_in_required'
        ?'سجّل الدخول إلى حسابك لاستخدام تقييم الفهم الدلالي.'
        :errorCode==='daily_or_minute_limit'
          ?'وصلت إلى حد التقييم المجاني مؤقتاً. حاول لاحقاً.'
          :errorCode==='assessment_failed'||errorCode==='invalid_assessment_response'
            ?'تعذر إكمال التقييم هذه المرة. أعد المحاولة بعد قليل.'
            :'تعذر الاتصال بخدمة تقييم الفهم.';
      entry.meaningResult.appendChild(message);
      entry.updateSaveState();
      setStatus(message.textContent,true);
    }finally{
      entry.meaningSubmit.disabled=false;
      entry.meaningSubmit.textContent='قيّم فهمي';
    }
  }

  function renderDictationResult(index){
    const entry=dictationCards[index];
    if(!entry)return;
    const core=window.AyshanDictationCore;
    if(!core||typeof core.compare!=='function'){
      setStatus('تعذر تحميل أداة تصحيح الاستماع. حدّث الصفحة ثم حاول مجدداً.',true);
      return;
    }
    const typed=String(entry.textarea.value||'').trim();
    if(!typed){
      entry.result.hidden=false;
      entry.result.replaceChildren();
      const empty=document.createElement('p');
      empty.className='meaning-assessment-message';
      empty.textContent='اكتب ما سمعته بالإنجليزية أولاً.';
      entry.result.appendChild(empty);
      return;
    }
    if(repeatTurnIndex===index)setRepeatTurn(null);
    if(dictationTurnIndex===index&&playing)audio.pause();
    const turn=L.turns[index];
    const comparison=core.compare(String(turn.text||''),entry.textarea.value);
    const counts=comparison.counts;
    entry.lastComparison=comparison;
    entry.savedSnapshotId=null;
    entry.updateSaveState();
    entry.result.replaceChildren();
    entry.result.hidden=false;

    const head=document.createElement('div');
    head.className='dictation-result-head';
    const score=document.createElement('div');
    score.className='dictation-score';
    score.textContent=String(comparison.score)+'%';
    const intro=document.createElement('div');
    intro.className='dictation-result-intro';
    const title=document.createElement('strong');
    title.textContent=comparison.perfect?'ممتاز، لا توجد أخطاء مسجلة.':'نتيجة الكتابة والاستماع';
    const details=document.createElement('p');
    details.textContent='تمت مطابقة '+counts.correct+' من '+counts.expectedWords+' كلمات مرجعية.';
    intro.append(title,details);
    head.append(score,intro);
    entry.result.appendChild(head);

    const bar=document.createElement('div');
    bar.className='dictation-score-track';
    const fill=document.createElement('div');
    fill.className='dictation-score-fill';
    fill.style.width=comparison.score+'%';
    bar.appendChild(fill);
    entry.result.appendChild(bar);

    const stats=document.createElement('div');
    stats.className='dictation-stats';
    [
      ['صحيح',counts.correct,'stat-correct'],
      ['تهجئة',counts.spelling,'stat-spelling'],
      ['كلمة مختلفة',counts.wrong,'stat-wrong'],
      ['ناقص',counts.missing,'stat-missing'],
      ['جزء اختصار',counts.missingSuffix,'stat-suffix'],
      ['زائد',counts.extra,'stat-extra']
    ].forEach(function(item){
      const chip=document.createElement('div');
      chip.className='dictation-stat '+item[2];
      const number=document.createElement('strong');
      number.textContent=String(item[1]);
      const label=document.createElement('span');
      label.textContent=item[0];
      chip.append(number,label);
      stats.appendChild(chip);
    });
    entry.result.appendChild(stats);

    const review=document.createElement('section');
    review.className='dictation-review';
    const reviewTitle=document.createElement('h4');
    reviewTitle.textContent='النص الذي كتبته';
    const typedLine=document.createElement('p');
    typedLine.className='dictation-typed-line';
    const shownTokens=new Set();
    comparison.operations.forEach(function(op){
      if(!op.actual)return;
      const key=String(op.typedIndex)+':'+op.actual;
      if(shownTokens.has(key))return;
      shownTokens.add(key);
      const span=document.createElement('span');
      span.className='dictation-token '+({correct:'token-correct',spelling:'token-spelling',wrong:'token-wrong',extra:'token-extra'}[op.kind]||'');
      span.textContent=op.actual;
      typedLine.append(span,document.createTextNode(' '));
    });
    if(!typedLine.textContent.trim())typedLine.textContent='لم تكتب أي كلمات.';
    review.append(reviewTitle,typedLine);
    entry.result.appendChild(review);

    const corrections=comparison.operations.filter(function(op){return op.kind!=='correct';});
    const correctionSection=document.createElement('section');
    correctionSection.className='dictation-corrections';
    const correctionTitle=document.createElement('h4');
    correctionTitle.textContent=corrections.length?'مواضع التصحيح في الجمل':'لا توجد أخطاء تحتاج إلى تصحيح';
    correctionSection.appendChild(correctionTitle);
    corrections.forEach(function(op){
      const item=document.createElement('article');
      item.className='dictation-correction dictation-correction-'+op.kind;
      const badge=document.createElement('span');
      badge.className='dictation-correction-badge';
      const body=document.createElement('div');
      body.className='dictation-correction-body';
      const explanation=document.createElement('p');
      if(op.kind==='missing-suffix'){
        badge.textContent='جزء من اختصار ناقص';
        const prefix=op.matchedPrefix?'كتبت «'+op.matchedPrefix+'» فقط؛ ': '';
        explanation.textContent=prefix+'الاختصار الصحيح «'+op.expectedWord+'»، والجزء الناقص هو «'+op.displayExpected+'».';
        body.appendChild(explanation);
        appendEnglishContext(body,'موضع الجزء الناقص',op.expectedContext,op.displayExpected,'context-missing');
      }else if(op.kind==='missing'){
        badge.textContent='كلمة ناقصة';
        explanation.textContent='الكلمة التي لم تكتبها: «'+op.displayExpected+'».';
        body.appendChild(explanation);
        appendEnglishContext(body,'موضع الكلمة في النص',op.expectedContext,op.displayExpected,'context-missing');
      }else if(op.kind==='extra'){
        badge.textContent='كلمة زائدة';
        explanation.textContent='أضفت كلمة «'+op.actual+'» وهي غير موجودة في هذه الجملة المرجعية.';
        body.appendChild(explanation);
        appendEnglishContext(body,'موضع الكلمة في إجابتك',op.typedContext,op.actual,'context-extra');
      }else if(op.kind==='spelling'){
        badge.textContent='خطأ في تهجئة الكلمة';
        explanation.textContent='كتبت «'+op.actual+'»، والصحيح «'+op.expected+'».';
        body.appendChild(explanation);
        appendEnglishContext(body,'موضع الكلمة في الجملة',op.expectedContext,op.expected,'context-spelling');
        appendDiffLine(body,'الصحيح',op.characterDiff&&op.characterDiff.expected);
        appendDiffLine(body,'كتابتك',op.characterDiff&&op.characterDiff.typed);
      }else{
        badge.textContent='كلمة مختلفة';
        explanation.textContent='كتبت «'+op.actual+'»، والصحيح «'+op.expected+'». هاتان كلمتان مختلفتان، وليس مجرد اختلاف في التهجئة.';
        body.appendChild(explanation);
        appendEnglishContext(body,'الموضع الصحيح في الجملة',op.expectedContext,op.expected,'context-wrong');
        if(op.typedContext&&op.typedContext.sentenceText!== (op.expectedContext&&op.expectedContext.sentenceText)){
          appendEnglishContext(body,'الموضع في إجابتك',op.typedContext,op.actual,'context-extra');
        }
      }
      item.append(badge,body);
      correctionSection.appendChild(item);
    });
    entry.result.appendChild(correctionSection);

    const model=document.createElement('details');
    model.className='dictation-model-answer';
    const modelSummary=document.createElement('summary');
    modelSummary.textContent='عرض النص الإنجليزي الصحيح';
    const modelText=document.createElement('p');
    modelText.textContent=String(turn.text||'');
    model.append(modelSummary,modelText);
    entry.result.appendChild(model);

    updateLessonRecord(function(record){
      if(!Array.isArray(record.dictationAttempts))record.dictationAttempts=[];
      record.dictationAttempts.push({
        id:'dictation-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
        turnIndex:index,score:comparison.score,meaningScore:null,
        counts:counts,typedText:entry.textarea.value,arabicExplanation:'',
        createdAt:Date.now()
      });
      record.dictationAttempts=record.dictationAttempts.slice(-30);
    });
    setStatus('اكتمل تصحيح الكتابة. تعرض كل ملاحظة الكلمة والجملة والموضع والسياق.');
  }

  function saveDictationSnapshot(index){
    const entry=dictationCards[index];
    if(!entry||(!entry.lastComparison&&!entry.lastMeaningResult)){
      setStatus('أكمل تقييم الفهم أو تصحيح الكتابة أولاً، ثم احفظ المرحلة.');
      return;
    }
    const store=readJSON(DICTATION_SNAPSHOTS_KEY,{version:1,items:[]});
    if(!store||typeof store!=='object'||!Array.isArray(store.items))store.items=[];
    const comparison=entry.lastComparison,meaning=entry.lastMeaningResult,now=Date.now();
    const meaningItems=meaning&&Array.isArray(meaning.items)?meaning.items:[];
    const snapshot={
      id:'snapshot-'+now+'-'+Math.random().toString(36).slice(2,8),
      lessonId:String(lessonIndex),
      lessonTitle:L.title||'',
      turnIndex:index,
      arabicExplanation:String(entry.meaningTextarea.value||'').trim(),
      typedEnglish:String(entry.textarea.value||''),
      meaningScore:meaning&&Number.isFinite(Number(meaning.score))?Number(meaning.score):null,
      meaningMatched:meaningItems.filter(x=>x.status==='full').map(x=>x.label),
      meaningPartial:meaningItems.filter(x=>x.status==='partial').map(x=>x.label),
      meaningMissing:meaningItems.filter(x=>x.status==='absent').map(x=>x.label),
      meaningContradicted:meaningItems.filter(x=>x.status==='contradicted').map(x=>x.label),
      meaningItems:meaningItems,
      referenceTranslation:String(L.turns[index].arabicTranslation||''),
      sourceText:String(L.turns[index].text||''),
      score:comparison?Number(comparison.score):null,
      counts:comparison?{
        correct:Number(comparison.counts.correct)||0,
        spelling:Number(comparison.counts.spelling)||0,
        wrong:Number(comparison.counts.wrong)||0,
        missing:Number(comparison.counts.missing)||0,
        missingSuffix:Number(comparison.counts.missingSuffix)||0,
        extra:Number(comparison.counts.extra)||0,
        expectedWords:Number(comparison.counts.expectedWords)||0,
        typedWords:Number(comparison.counts.typedWords)||0
      }:null,
      createdAt:now
    };
    store.version=2;
    store.items.push(snapshot);
    store.items=store.items.slice(-400);
    try{
      localStorage.setItem(DICTATION_SNAPSHOTS_KEY,JSON.stringify(store));
      entry.savedSnapshotId=snapshot.id;
      entry.updateSaveState();
      const account=document.getElementById('cloud-sync-account');
      setStatus(account&&!account.hidden
        ?'حُفظت هذه المرحلة وستتم مزامنتها مع حسابك.'
        :'حُفظت هذه المرحلة على هذا الجهاز. سجّل الدخول لمزامنتها بين أجهزتك.');
    }catch(error){
      setStatus('تعذر حفظ المرحلة. مساحة التخزين في المتصفح قد تكون ممتلئة.',true);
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