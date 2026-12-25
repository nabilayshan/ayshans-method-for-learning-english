(function () {
  'use strict';

  const SUPABASE_URL = 'https://iiexnzazcxvezqokhake.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_JsBPlbaN-jZnx38UrTznuQ_bYVD0yRX';
  const TABLE = 'english_learning_user_data';
  const META_KEY = 'ayshan-cloud-sync-meta-v1';
  const DATA_KEYS = [
    'ayshan-practice-v1',
    'ayshan-errors-v1',
    'ayshan-reading-enabled-v1',
    'ayshan-selection-tool-enabled-v1',
    'ayshan-learning-progress-v1',
    'ayshan-dictation-snapshots-v1'
  ];

  const originalSetItem = Storage.prototype.setItem;
  const originalRemoveItem = Storage.prototype.removeItem;
  let supabaseClient = null;
  let activeUser = null;
  let applyingRemote = false;
  let syncTimer = null;
  let syncing = false;
  let syncAgain = false;
  let remoteReloadUsed = false;

  function readMeta() {
    try {
      return JSON.parse(localStorage.getItem(META_KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  }

  function writeMeta(meta) {
    try {
      originalSetItem.call(localStorage, META_KEY, JSON.stringify(meta));
    } catch (_) {
      setStatus('تعذر حفظ معلومات المزامنة على هذا الجهاز.');
    }
  }

  function setStatus(message, error) {
    const node = document.getElementById('cloud-sync-status');
    if (!node) return;
    node.textContent = message || '';
    node.classList.toggle('is-error', !!error);
  }

  function updateAccountUI(session) {
    activeUser = session && session.user ? session.user : null;
    const authForm = document.getElementById('cloud-sync-auth-form');
    const account = document.getElementById('cloud-sync-account');
    const email = document.getElementById('cloud-sync-email-label');
    if (authForm) authForm.hidden = !!activeUser;
    if (account) account.hidden = !activeUser;
    if (email && activeUser) email.textContent = activeUser.email || 'حسابك متصل';
    if (activeUser) {
      setStatus('الحساب متصل. جارٍ التحقق من البيانات المحفوظة…');
    } else {
      setStatus('لم تسجل الدخول بعد. سيستمر الحفظ المحلي والعمل دون إنترنت.');
    }
  }

  function buildPanel() {
    if (document.getElementById('cloud-sync-panel')) return;

    const accountMount = document.getElementById('account-sync-mount');
    const embedded = !!accountMount;
    const style = document.createElement('style');
    style.textContent = [
      '#cloud-sync-panel{'+(embedded?'position:static;z-index:auto;width:100%;max-width:760px;margin:15px 0 0;':'position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:1000;width:min(340px,calc(100vw - 24px));')+'direction:rtl;text-align:right;font:13px/1.6 system-ui,"Segoe UI",Tahoma,sans-serif;color:'+(embedded?'#263a34':'#eef6f7')+'}',
      '#cloud-sync-panel *{box-sizing:border-box}',
      '#cloud-sync-panel .cloud-card{background:'+(embedded?'#fff':'#10232df5')+';border:1px solid '+(embedded?'#e1e5db':'#73d5c277')+';border-radius:12px;box-shadow:'+(embedded?'0 2px 8px #263a340c':'0 8px 28px #0008')+';padding:14px}',
      '#cloud-sync-panel .cloud-toggle{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;background:'+(embedded?'#edf4ed':'#17333b')+';border:1px solid '+(embedded?'#d8e3d9':'#73d5c288')+';color:'+(embedded?'#245e4f':'#b7f3df')+';border-radius:9px;padding:10px 12px;font:700 13px system-ui,Tahoma;cursor:pointer}',
      '#cloud-sync-panel .cloud-content{padding:10px 2px 2px}',
      '#cloud-sync-panel label{display:block;color:'+(embedded?'#52665c':'#b7cbd0')+';font-size:12px;margin:4px 0}',
      '#cloud-sync-panel input{display:block;width:100%;direction:ltr;text-align:left;background:#f4f8f8;color:#17272b;border:1px solid #9ab6b9;border-radius:9px;padding:10px;margin:5px 0 8px;font:14px system-ui}',
      '#cloud-sync-panel button.cloud-action{background:#236c72;border:1px solid #73d5c288;color:#fff;border-radius:9px;padding:8px 11px;font:700 12px system-ui,Tahoma;cursor:pointer}',
      '#cloud-sync-panel button:disabled{opacity:.55;cursor:wait}',
      '#cloud-sync-panel .cloud-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}',
      '#cloud-sync-panel #cloud-sync-status{color:'+(embedded?'#536a60':'#b7d1d0')+';font-size:11px;margin:9px 2px 2px}',
      '#cloud-sync-panel #cloud-sync-status.is-error{color:#ffaaaa}',
      '#cloud-sync-panel .cloud-note{color:'+(embedded?'#6d7c72':'#a7bbc2')+';font-size:11px;margin:7px 2px 0}',
      '#cloud-sync-panel [hidden]{display:none!important}'
    ].join('\n');
    document.head.appendChild(style);

    const panel = document.createElement('section');
    panel.id = 'cloud-sync-panel';
    panel.innerHTML = [
      '<div class="cloud-card">',
      '<button type="button" class="cloud-toggle" id="cloud-sync-toggle" aria-expanded="false"><span>☁ الحساب والحفظ السحابي</span><span id="cloud-sync-arrow">＋</span></button>',
      '<div class="cloud-content" id="cloud-sync-content" hidden>',
      '<form id="cloud-sync-auth-form">',
      '<label for="cloud-sync-email">البريد الإلكتروني للحساب</label>',
      '<input id="cloud-sync-email" name="email" type="email" autocomplete="email" required placeholder="name@example.com">',
      '<button class="cloud-action" id="cloud-sync-send" type="submit">إرسال رابط تسجيل الدخول</button>',
      '<p class="cloud-note">سنرسل رابطاً آمناً إلى بريدك. لا تحتاج إلى إنشاء كلمة مرور هنا.</p>',
      '<p class="cloud-note">بعد إرسال الرابط إلى بريدك، افتحه لإكمال الدخول وربط تقدمك بالحساب.</p>',
      '</form>',
      '<div id="cloud-sync-account" hidden><div id="cloud-sync-email-label"></div><div class="cloud-actions"><button type="button" class="cloud-action" id="cloud-sync-now">مزامنة الآن</button><button type="button" class="cloud-action" id="cloud-sync-signout">تسجيل الخروج</button></div></div>',
      '<p id="cloud-sync-status" aria-live="polite">يتم إعداد الحفظ السحابي…</p>',
      '<p class="cloud-note">تظل نسخة هذا الجهاز محفوظة محلياً، ويظل الدرس والصوت متاحين وفق إعدادات العمل دون إنترنت.</p>',
      '</div></div>'
    ].join('');
    if (accountMount) {
      accountMount.appendChild(panel);
      document.getElementById('cloud-sync-content').hidden = false;
      document.getElementById('cloud-sync-toggle').setAttribute('aria-expanded','true');
      document.getElementById('cloud-sync-arrow').textContent='−';
    } else {
      document.body.appendChild(panel);
    }

    const toggle = document.getElementById('cloud-sync-toggle');
    const content = document.getElementById('cloud-sync-content');
    toggle.addEventListener('click', function () {
      const open = content.hidden;
      content.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      document.getElementById('cloud-sync-arrow').textContent = open ? '−' : '＋';
    });

    document.getElementById('cloud-sync-auth-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      if (!supabaseClient) {
        setStatus('مكتبة الاتصال السحابي غير متاحة. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.', true);
        return;
      }
      const input = document.getElementById('cloud-sync-email');
      const button = document.getElementById('cloud-sync-send');
      const email = input.value.trim();
      if (!email) return;
      button.disabled = true;
      button.textContent = 'جارٍ إرسال الرابط…';
      try {
        const redirectTo = 'https://ayshans-method-for-learning-english.vercel.app/index.html';
        const result = await supabaseClient.auth.signInWithOtp({
          email: email,
          options: { emailRedirectTo: redirectTo }
        });
        if (result.error) throw result.error;
        setStatus('أُرسل رابط تسجيل الدخول إلى بريدك. افتحه لإكمال ربط الحساب.');
      } catch (error) {
        setStatus('تعذر إرسال الرابط: ' + (error && error.message ? error.message : 'حدث خطأ غير معروف.'), true);
      } finally {
        button.disabled = false;
        button.textContent = 'إرسال رابط تسجيل الدخول';
      }
    });

    document.getElementById('cloud-sync-now').addEventListener('click', function () {
      if (activeUser) syncUser(activeUser);
    });

    document.getElementById('cloud-sync-signout').addEventListener('click', async function () {
      if (!supabaseClient) return;
      try {
        const result = await supabaseClient.auth.signOut();
        if (result.error) throw result.error;
        setStatus('تم تسجيل الخروج. سيستمر الحفظ المحلي على هذا الجهاز.');
      } catch (error) {
        setStatus('تعذر تسجيل الخروج: ' + (error && error.message ? error.message : 'حدث خطأ.'), true);
      }
    });
  }

  function scheduleSync() {
    if (!activeUser || !supabaseClient || applyingRemote || !navigator.onLine) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      syncUser(activeUser);
    }, 850);
  }

  async function performSync(user) {
    if (!navigator.onLine) {
      setStatus('لا يوجد اتصال. بياناتك تبقى محفوظة محلياً وستتم المزامنة عند عودة الإنترنت.');
      return;
    }
    setStatus('جارٍ مزامنة التقدم والاختبارات…');

    const result = await supabaseClient
      .from(TABLE)
      .select('payload')
      .eq('user_id', user.id)
      .maybeSingle();
    if (result.error) throw result.error;

    const remotePayload = result.data && result.data.payload && typeof result.data.payload === 'object'
      ? result.data.payload : {};
    const remoteSnapshots = remotePayload.snapshots && typeof remotePayload.snapshots === 'object'
      ? remotePayload.snapshots : {};
    const meta = readMeta();
    const snapshots = Object.assign({}, remoteSnapshots);
    let appliedRemote = false;

    DATA_KEYS.forEach(function (key) {
      const localValue = localStorage.getItem(key);
      const remoteEntry = remoteSnapshots[key];
      const remoteTime = remoteEntry && Number(remoteEntry.updatedAt) || 0;
      let localTime = Number(meta[key]) || 0;
      const deletedTime = meta.deleted && Number(meta.deleted[key]) || 0;
      localTime = Math.max(localTime, deletedTime);

      if (!localTime && localValue !== null) {
        localTime = Date.now();
        meta[key] = localTime;
      }

      if (remoteEntry && remoteTime > localTime) {
        applyingRemote = true;
        try {
          if (remoteEntry.value === null) originalRemoveItem.call(localStorage, key);
          else if (typeof remoteEntry.value === 'string') originalSetItem.call(localStorage, key, remoteEntry.value);
          if (!meta.deleted) meta.deleted = {};
          delete meta.deleted[key];
          meta[key] = remoteTime;
          appliedRemote = true;
        } finally {
          applyingRemote = false;
        }
      } else if (localValue === null && deletedTime > 0) {
        snapshots[key] = { updatedAt: deletedTime, value: null };
      } else if (localValue !== null) {
        snapshots[key] = { updatedAt: localTime || Date.now(), value: localValue };
        meta[key] = snapshots[key].updatedAt;
      } else if (remoteEntry) {
        snapshots[key] = remoteEntry;
      }
    });

    writeMeta(meta);

    const payload = {
      version: 1,
      snapshots: snapshots,
      lessonCatalog: Array.isArray(window.LESSONS) ? window.LESSONS : (remotePayload.lessonCatalog || []),
      lastSyncedAt: new Date().toISOString()
    };

    const saved = await supabaseClient.from(TABLE).upsert({
      user_id: user.id,
      payload: payload,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (saved.error) throw saved.error;

    setStatus('✓ اكتملت المزامنة السحابية. يمكنك استعادة بياناتك عند فتح الحساب على جهاز آخر.');
    if (appliedRemote && !remoteReloadUsed) {
      remoteReloadUsed = true;
      window.location.reload();
    }
  }

  async function syncUser(user) {
    if (!user || !supabaseClient) return;
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    try {
      do {
        syncAgain = false;
        await performSync(user);
      } while (syncAgain && activeUser && activeUser.id === user.id);
    } catch (error) {
      setStatus('تعذرت المزامنة السحابية: ' + (error && error.message ? error.message : 'تحقق من اتصالك وصلاحيات قاعدة البيانات.'), true);
    } finally {
      syncing = false;
    }
  }

  function installStorageHooks() {
    Storage.prototype.setItem = function (key, value) {
      originalSetItem.call(this, key, value);
      if (this === localStorage && DATA_KEYS.indexOf(String(key)) !== -1 && !applyingRemote) {
        const meta = readMeta();
        if (!meta.deleted) meta.deleted = {};
        delete meta.deleted[String(key)];
        meta[String(key)] = Date.now();
        writeMeta(meta);
        scheduleSync();
      }
    };
    Storage.prototype.removeItem = function (key) {
      originalRemoveItem.call(this, key);
      if (this === localStorage && DATA_KEYS.indexOf(String(key)) !== -1 && !applyingRemote) {
        const meta = readMeta();
        if (!meta.deleted) meta.deleted = {};
        meta.deleted[String(key)] = Date.now();
        writeMeta(meta);
        scheduleSync();
      }
    };
  }

  function initialize() {
    buildPanel();
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      setStatus('الحفظ المحلي يعمل. اتصل بالإنترنت لإتاحة تسجيل الدخول والمزامنة السحابية.');
      return;
    }

    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    installStorageHooks();

    supabaseClient.auth.onAuthStateChange(function (_event, session) {
      updateAccountUI(session);
      if (session && session.user) {
        Promise.resolve().then(function () { syncUser(session.user); });
      }
    });

    supabaseClient.auth.getSession().then(function (result) {
      if (result.error) throw result.error;
      updateAccountUI(result.data.session);
      if (result.data.session && result.data.session.user) {
        syncUser(result.data.session.user);
      }
    }).catch(function (error) {
      setStatus('تعذر التحقق من جلسة الحساب: ' + (error && error.message ? error.message : 'حدث خطأ.'), true);
    });

    window.addEventListener('online', function () {
      if (activeUser) syncUser(activeUser);
    });
    window.addEventListener('storage', function (event) {
      if (event.key && DATA_KEYS.indexOf(event.key) !== -1) scheduleSync();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize, { once: true });
  } else {
    initialize();
  }
})();