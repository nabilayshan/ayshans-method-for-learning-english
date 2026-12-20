(function(){
'use strict';
const DB_KEY = 'ayshan-practice-v1';
const params = new URLSearchParams(location.search);
const lessonIndex = Number(params.get('id'));
const $ = id => document.getElementById(id);

function readDB(){
  try { return JSON.parse(localStorage.getItem(DB_KEY) || '{}'); } catch (_) { return {}; }
}
function getRecord(){
  const db = readDB();
  const record = db[String(lessonIndex)] || {items:[], writing:{}, tenses:{}};
  if (!Array.isArray(record.items)) record.items = [];
  if (!record.writing) record.writing = {};
  if (!record.tenses) record.tenses = {};
  return record;
}
function saveRecord(record){
  const db = readDB();
  db[String(lessonIndex)] = record;
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    $('saved-stat').textContent = '✓ حُفظ التقدم على هذا الجهاز';
  } catch (_) {
    $('saved-stat').textContent = 'تعذر الحفظ: مساحة المتصفح قد تكون ممتلئة';
  }
}
function normalizeAnswer(value){
  return String(value || '').trim().toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ');
}
function speak(text){
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.88;
  window.speechSynthesis.speak(utterance);
}
function element(tag, className, text){
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

const tenseOptions = [
  {key:'presentSimple', label:'المضارع البسيط', english:'Present Simple'},
  {key:'pastSimple', label:'الماضي البسيط', english:'Past Simple'},
  {key:'presentContinuous', label:'المضارع المستمر', english:'Present Continuous'},
  {key:'pastContinuous', label:'الماضي المستمر', english:'Past Continuous'},
  {key:'presentPerfect', label:'المضارع التام', english:'Present Perfect'},
  {key:'future', label:'المستقبل', english:'Future'}
];
const tenseDefinitions = [
  {
    key:'future',
    regexes:[
      /\bwill(?:\s+still)?\s+(?:be|have|go|say|call|fill|put|need|find|make|do|use|work|show|come|change|help|take|start|look|fit|leave|move|run|want|keep|tell|learn|trip|replace)\b/i,
      /\b(?:am|is|are)\s+going\s+to\s+(?:be|have|go|use|fit|call|fill|look|need|find|make|do|work|show|change|help|take|start|put|leave|move)\b/i,
      /\bgonna\s+(?:have|be|go|read|find|do|use|work|look|make|start|learn|try)\b/i
    ]
  },
  {
    key:'pastContinuous',
    regexes:[
      /\b(?:was|were)\s+(?:building|working|talking|going|making|moving|doing|trying|looking|cutting|putting|using|planning|learning|running|getting|calling|coming|writing|reading|installing|connecting|testing|stacking|pulling|turning)\b/i
    ]
  },
  {
    key:'presentContinuous',
    regexes:[
      /\b(?:i'm|you're|we're|they're|he's|she's|it's|am|is|are)\s+(?:talking|starting|looking|trying|making|doing|building|going(?!\s+to)|cutting|working|using|learning|planning|moving|pulling|putting|stacking|connecting|testing|running|getting|calling|coming|writing|reading|installing|turning|replacing|finding|checking|drawing|showing|bending|mounting|walking)\b/i
    ]
  },
  {
    key:'presentPerfect',
    regexes:[
      /\b(?:haven't|hasn't|have|has|i've|you've|we've|they've|he's|she's|it's|hadn't|had)\s+(?:(?:not|yet|already|just)\s+)*(?:been|got|gone|done|made|taken|seen|known|found|worked|started|designed|learned|learnt|used|called|said|given|put|come|become|built|kept|mentioned|helped|finished|opened|closed|moved|changed|followed|caused|tried|forgotten|forgot|broken|written|read|heard|felt|left|run|set|cut|spent|bought|brought|thought|taught|caught|held|told|sold|understood|chosen|shown|proven|installed|approved|listed|tested|certified|planned|added|checked|saved|replaced|burned|melted)\b/i
    ]
  },
  {
    key:'pastSimple',
    regexes:[
      /\b(?:didn't|did not)\s+\w+\b/i,
      /\b(?:i|you|he|she|we|they|it|this|that|abb|people|someone|the panel|the breaker|the inspector|the electrician|a person)\s+(?:(?:just|really|actually|also|never|not)\s+)*(?:was|were)(?!\s+\w+ing)\b/i,
      /\b(?:i|you|he|she|we|they|it|this|that|abb|people|someone|the panel|the breaker|the inspector|the electrician|a person)\s+(?:(?:just|really|actually|also|never|not)\s+)*(?:took|became|went|had|said|made|found|thought|came|saw|gave|knew|left|built|felt|kept|told|heard|held|wrote|read|ran|cut|spent|brought|bought|chose|slept|stood|understood|taught|caught|set|began|started|worked|used|moved|looked|called|asked|showed|needed|wanted|tried|planned|learned|finished|followed|designed|installed|approved|tested|certified|melted|replaced|added|checked|saved|failed|forgot|burned|mentioned)\b/i
    ]
  },
  {
    key:'presentSimple',
    regexes:[
      /\b(?:you|we|they|people|some people|it|this|that|the panel|the breaker|the box|there|i)\s+(?:am|is|are|have|has|do|does|need|work|know|say|use|fit|include|look|make|mean|protect|want|try|like|help|come|feel|keep|leave|call|think|put|go|show|prefer|favor|plan|talk|contain|require|says|means|works|fits|includes|calls|looks|helps|protects|needs|wants|knows|uses)\b/i,
      /\b(?:am|is|are)\s+(?:a|an|the|not|usually|often|important|different|recessed|flush|called|mounted|available|meant|used|designed|located|built|inside)\b/i
    ]
  }
];

function matchDefinition(sentence, definition){
  for (const regex of definition.regexes) {
    const match = sentence.match(regex);
    if (!match) continue;
    if (definition.key === 'pastSimple' && /\\bif\\s+i\\s+were\\s+to\\b/i.test(sentence)) continue;
    if (definition.key === 'pastSimple') {
      const index = match.index || 0;
      const before = sentence.slice(Math.max(0, index - 36), index);
      if (/\b(?:have|has|haven't|hasn't|hadn't|you've|we've|they've|i've|it's|he's|she's)\s+(?:\w+\s+){0,2}$/i.test(before)) continue;
    }
    if (definition.key === 'presentContinuous' && /\bgoing\s+to\b/i.test(match[0])) continue;
    return match[0];
  }
  return '';
}
function sentenceParts(text){
  return (String(text || '').match(/[^.!?]+[.!?]?/g) || [String(text || '')])
    .map(function(sentence){ return sentence.trim(); })
    .filter(function(sentence){ return sentence.length > 10; });
}
function buildTenseQuestions(turns){
  const found = {};
  tenseDefinitions.forEach(function(definition){ found[definition.key] = []; });
  turns.forEach(function(turn, turnIndex){
    sentenceParts(turn.text).forEach(function(sentence){
      tenseDefinitions.forEach(function(definition){
        if (found[definition.key].length >= 3) return;
        const phrase = matchDefinition(sentence, definition);
        if (!phrase) return;
        const duplicate = found[definition.key].some(function(item){ return normalizeAnswer(item.sentence) === normalizeAnswer(sentence); });
        if (!duplicate) {
          found[definition.key].push({
            id:'tense-' + definition.key + '-' + found[definition.key].length,
            key:definition.key,
            sentence:sentence,
            phrase:phrase,
            turnIndex:turnIndex
          });
        }
      });
    });
  });
  const questions = [];
  tenseOptions.forEach(function(option){
    (found[option.key] || []).forEach(function(question){ questions.push(question); });
  });
  return questions;
}
function renderSentence(sentence, phrase){
  const node = element('div', 'source-text');
  const index = sentence.toLowerCase().indexOf(phrase.toLowerCase());
  if (index < 0) { node.textContent = sentence; return node; }
  node.appendChild(document.createTextNode(sentence.slice(0, index)));
  node.appendChild(element('strong', 'verb-hit', sentence.slice(index, index + phrase.length)));
  node.appendChild(document.createTextNode(sentence.slice(index + phrase.length)));
  return node;
}

function start(){
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(function(){});
  if (!Array.isArray(window.LESSONS) || !Number.isInteger(lessonIndex) || lessonIndex < 0 || lessonIndex >= window.LESSONS.length) {
    $('page-title').textContent = 'تعذر فتح الاختبار';
    $('page-sub').textContent = 'رابط الدرس غير صحيح.';
    return;
  }
  const lesson = window.LESSONS[lessonIndex];
  const record = getRecord();
  $('page-title').textContent = 'التدريب والاختبار';
  $('page-sub').textContent = lesson.title + ' — أجب عن كل سؤال على حدة وستظهر النتيجة فوراً.';
  document.title = 'التدريب والاختبار — ' + lesson.title;
  $('back-link').href = './lesson.html?id=' + lessonIndex;
  $('back-bottom').addEventListener('click', function(){ location.href = './lesson.html?id=' + lessonIndex; });

  function updateStats(){
    const current = getRecord();
    const writingDone = Object.keys(current.writing).filter(function(id){ return current.writing[id] && current.writing[id].checked; }).length;
    const tenseDone = Object.keys(current.tenses).filter(function(id){ return current.tenses[id] && current.tenses[id].checked; }).length;
    $('writing-stat').textContent = 'إجابات كتابة مُقيّمة: ' + writingDone + ' / ' + current.items.length;
    $('tense-stat').textContent = 'إجابات الأزمنة: ' + tenseDone;
  }

  function renderWriting(){
    const container = $('writing-questions');
    container.replaceChildren();
    const current = getRecord();
    if (!current.items.length) {
      container.appendChild(element('div', 'empty', 'لم تحدد كلمات أو جملاً لهذا الدرس بعد. ارجع إلى صفحة الدرس، واضغط مطولاً على العناصر التي تريد التدريب عليها. يمكنك مع ذلك حل اختبار الأزمنة أدناه.'));
      return;
    }
    current.items.forEach(function(item, index){
      const saved = current.writing[item.id] || {value:'', checked:false, correct:false};
      const card = element('article', 'question');
      const head = element('div', 'q-head');
      head.appendChild(element('span', 'q-type', item.text.indexOf(' ') === -1 ? 'كتابة كلمة' : 'كتابة عبارة أو جملة'));
      head.appendChild(element('span', 'q-number', 'السؤال ' + (index + 1)));
      card.appendChild(head);
      card.appendChild(element('p', 'prompt', 'اكتب النص الإنجليزي الذي حددته في الدرس:'));
      if (item.translation) {
        const translation = element('div', 'translation', item.translation);
        card.appendChild(translation);
      } else {
        card.appendChild(element('div', 'translation', 'استمع إلى نطق العبارة ثم اكتبها من الذاكرة.'));
      }
      const listen = element('button', '', '🔊 استمع إلى النطق');
      listen.type = 'button';
      listen.addEventListener('click', function(){ speak(item.text); });
      card.appendChild(listen);

      const isPhrase = item.text.trim().split(/\s+/).length > 3 || item.text.length > 35;
      const input = element(isPhrase ? 'textarea' : 'input');
      if (!isPhrase) input.type = 'text';
      input.placeholder = isPhrase ? 'اكتب الجملة هنا…' : 'اكتب الكلمة هنا…';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = saved.value || '';
      card.appendChild(input);

      const actions = element('div', 'q-actions');
      const check = element('button', 'primary', 'تحقق من هذه الإجابة');
      check.type = 'button';
      const remove = element('button', '', 'إزالة من التدريب');
      remove.type = 'button';
      actions.append(check, remove);
      card.appendChild(actions);
      const feedback = element('div', 'feedback');
      feedback.setAttribute('aria-live', 'polite');
      card.appendChild(feedback);

      function showResult(checked, correct){
        feedback.className = 'feedback ' + (correct ? 'good' : 'bad');
        feedback.textContent = correct
          ? '✓ إجابة صحيحة — أحسنت. تم حفظ النتيجة.'
          : '✗ ليست مطابقة تماماً. الصياغة الصحيحة: ' + item.text;
      }
      function checkAnswer(){
        const value = input.value.trim();
        if (!value) {
          feedback.className = 'feedback bad';
          feedback.textContent = 'اكتب إجابتك أولاً ثم اضغط تحقق.';
          return;
        }
        const correct = normalizeAnswer(value) === normalizeAnswer(item.text);
        const latest = getRecord();
        latest.writing[item.id] = {value:value, checked:true, correct:correct};
        saveRecord(latest);
        showResult(true, correct);
        updateStats();
      }
      input.addEventListener('input', function(){
        const latest = getRecord();
        const correct = normalizeAnswer(input.value) === normalizeAnswer(item.text);
        latest.writing[item.id] = {value:input.value, checked:correct, correct:correct};
        saveRecord(latest);
        if (correct) {
          showResult(true, true);
        } else {
          feedback.className = 'feedback';
          feedback.textContent = '';
        }
        updateStats();
      });
      input.addEventListener('keydown', function(event){
        if (event.key === 'Enter' && !isPhrase) {
          event.preventDefault();
          checkAnswer();
        }
      });
      check.addEventListener('click', checkAnswer);
      remove.addEventListener('click', function(){
        const latest = getRecord();
        latest.items = latest.items.filter(function(entry){ return entry.id !== item.id; });
        delete latest.writing[item.id];
        saveRecord(latest);
        renderWriting();
        updateStats();
      });
      if (saved.checked) showResult(true, !!saved.correct);
      container.appendChild(card);
    });
  }

  const tenseQuestions = buildTenseQuestions(lesson.turns);
  function renderTenses(){
    const container = $('tense-questions');
    container.replaceChildren();
    if (!tenseQuestions.length) {
      container.appendChild(element('div', 'empty', 'لم يتمكن النظام من استخراج أمثلة واضحة للأزمنة من هذا النص بعد.'));
      return;
    }
    const current = getRecord();
    const allLabels = {};
    tenseOptions.forEach(function(option){ allLabels[option.key] = option.label; });
    const byType = {};
    tenseOptions.forEach(function(option){ byType[option.key] = 0; });
    tenseQuestions.forEach(function(question, index){
      const saved = current.tenses[question.id] || {choice:'', checked:false, correct:false};
      const card = element('article', 'question');
      const head = element('div', 'q-head');
      const option = tenseOptions.find(function(entry){ return entry.key === question.key; });
      head.appendChild(element('span', 'q-type', 'تمييز الزمن — ' + option.label));
      head.appendChild(element('span', 'q-number', 'السؤال ' + (index + 1)));
      card.appendChild(head);
      card.appendChild(element('p', 'prompt', 'ما الزمن الذي يعبّر عنه الفعل أو التركيب المظلل؟'));
      card.appendChild(renderSentence(question.sentence, question.phrase));
      const options = element('div', 'options');
      tenseOptions.forEach(function(choice){
        const button = element('button', '', choice.label);
        button.type = 'button';
        if (saved.checked && saved.choice === choice.key) button.classList.add(saved.correct ? 'correct' : 'wrong');
        if (saved.checked && choice.key === question.key) button.classList.add('correct');
        button.addEventListener('click', function(){
          const latest = getRecord();
          const correct = choice.key === question.key;
          latest.tenses[question.id] = {choice:choice.key, checked:true, correct:correct};
          saveRecord(latest);
          options.querySelectorAll('button').forEach(function(btn){ btn.classList.remove('correct','wrong'); });
          if (correct) button.classList.add('correct');
          else {
            button.classList.add('wrong');
            options.querySelectorAll('button').forEach(function(btn, buttonIndex){
              if (tenseOptions[buttonIndex].key === question.key) btn.classList.add('correct');
            });
          }
          feedback.className = 'feedback ' + (correct ? 'good' : 'bad');
          feedback.textContent = correct
            ? '✓ صحيح — ' + option.label + ' (' + option.english + ').'
            : '✗ الصحيح هو: ' + option.label + ' (' + option.english + ').';
          updateStats();
        });
        options.appendChild(button);
      });
      card.appendChild(options);
      const feedback = element('div', 'feedback');
      feedback.setAttribute('aria-live', 'polite');
      card.appendChild(feedback);
      if (saved.checked) {
        feedback.className = 'feedback ' + (saved.correct ? 'good' : 'bad');
        feedback.textContent = saved.correct
          ? '✓ صحيح — ' + option.label + ' (' + option.english + ').'
          : '✗ الصحيح هو: ' + option.label + ' (' + option.english + ').';
      }
      container.appendChild(card);
      byType[question.key] += 1;
    });
  }

  renderWriting();
  renderTenses();
  updateStats();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function(){});
}
start();
})();