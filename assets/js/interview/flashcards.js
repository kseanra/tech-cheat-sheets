/* Interview flashcards — /interview/flashcards/
 *
 * Quick-recall cards built from the published question bank: the question on the front, the key
 * points (and an optional full answer) on the back, and "Got it" / "Review again" buttons.
 * Cards come from the D1 API (/api/v1/questions, published questions only, never practice-only
 * ones) and fall back to /assets/data/interview-questions.json if the API is unavailable.
 *
 * Progress is a small Leitner system kept in localStorage:
 *   box 0 = missed (due now), boxes 1-4 wait 1, 3, 7 and 14 days; box 4 counts as mastered.
 *   Got it -> one box up.  Review again -> box 0, and the card comes back a few places later
 *   in the current deck.
 * Filters (levels, tags, deck size) are kept in localStorage and in the URL (?level=Senior&tag=async).
 */
(function(){
  'use strict';

  var API_URL = '/api/v1/questions';
  var DATA_URL = '/assets/data/interview-questions.json';   // fallback if the API is unavailable
  var TAGS_URL = '/assets/data/question-tags.json';
  var STORE_KEY = 'devprep.flashcards.v1';
  var LEVELS = ['Junior', 'Mid', 'Senior'];
  var OLD_LEVELS = {Beginner:'Junior', Intermediate:'Mid', Advanced:'Senior'};
  var INTERVAL_DAYS = [0, 1, 3, 7, 14];
  var MASTERED_BOX = 4;
  var DAY = 86400000;
  var REQUEUE_GAP = 3;          // a missed card comes back this many cards later
  var MAX_REPEATS = 2;          // ...at most this many times in one deck
  var DECK_SIZES = [10, 20, 0]; // 0 = all

  var app = document.getElementById('fcApp');
  if (!app) return;

  var cards = [];               // published questions
  var tagLabels = {};           // slug -> label
  var tagOrder = [];
  var store = load();
  var session = null;           // {queue:[id], pos, flipped, results:{id:'got'|'miss'}, repeats:{id:n}, total}
  var confirmReset = false;

  // ---------- helpers ----------
  function esc(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  /** Escape, then render `inline code` and **bold** (same rules as the interview runner). */
  function rich(text){
    return String(text).split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map(function(part){
      if (!part) return '';
      if (part.length > 1 && part[0] === '`' && part[part.length-1] === '`') return '<code>' + esc(part.slice(1,-1)) + '</code>';
      if (part.length > 3 && part.indexOf('**') === 0 && part.lastIndexOf('**') === part.length-2) return '<b>' + esc(part.slice(2,-2)) + '</b>';
      return esc(part);
    }).join('');
  }
  function shuffle(arr){
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--){ var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function plural(n, word){ return n + ' ' + word + (n === 1 ? '' : 's'); }
  function byId(id){ for (var i = 0; i < cards.length; i++) if (cards[i].id === id) return cards[i]; return null; }

  // ---------- storage ----------
  function load(){
    var s = null;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') s = {};
    s.cards = s.cards && typeof s.cards === 'object' ? s.cards : {};
    s.prefs = s.prefs && typeof s.prefs === 'object' ? s.prefs : {};
    return s;
  }
  function save(){
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* storage unavailable: works in memory */ }
  }
  function progress(id){ return store.cards[id] || null; }

  /** Status of a card for deck ordering: missed, new, due or later. */
  function status(id, now){
    var p = progress(id);
    if (!p) return 'new';
    if (p.box === 0) return 'missed';
    return p.due <= now ? 'due' : 'later';
  }

  function rate(id, got){
    var p = store.cards[id] || {box:0, due:0, right:0, wrong:0};
    if (got){
      p.box = Math.min(p.box + 1, MASTERED_BOX);
      p.right = (p.right || 0) + 1;
    } else {
      p.box = 0;
      p.wrong = (p.wrong || 0) + 1;
    }
    p.due = Date.now() + INTERVAL_DAYS[p.box] * DAY;
    p.seen = Date.now();
    store.cards[id] = p;
    save();
  }

  // ---------- filters ----------
  var prefs = {
    levels: Array.isArray(store.prefs.levels) && store.prefs.levels.length ? store.prefs.levels : LEVELS.slice(),
    tags: Array.isArray(store.prefs.tags) ? store.prefs.tags : [],
    size: DECK_SIZES.indexOf(store.prefs.size) >= 0 ? store.prefs.size : 10
  };
  (function fromUrl(){
    var params = new URLSearchParams(location.search);
    var lv = (params.get('level') || '').split(',').map(function(l){
      l = l.trim(); l = OLD_LEVELS[l] || l;
      var m = LEVELS.filter(function(x){ return x.toLowerCase() === l.toLowerCase(); })[0];
      return m || '';
    }).filter(Boolean);
    if (lv.length) prefs.levels = lv;
    var tg = (params.get('tag') || '').split(',').map(function(t){ return t.trim(); }).filter(Boolean);
    if (tg.length) prefs.tags = tg;
  })();

  function savePrefs(){
    store.prefs = {levels:prefs.levels, tags:prefs.tags, size:prefs.size};
    save();
    var params = new URLSearchParams();
    if (prefs.levels.length && prefs.levels.length < LEVELS.length) params.set('level', prefs.levels.join(','));
    if (prefs.tags.length) params.set('tag', prefs.tags.join(','));
    var qs = params.toString();
    try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '')); } catch (e) { /* ignore */ }
  }

  function matchesLevel(q){ return prefs.levels.indexOf(q.level) >= 0; }
  function matchesTags(q){
    if (!prefs.tags.length) return true;
    for (var i = 0; i < q.tags.length; i++) if (prefs.tags.indexOf(q.tags[i]) >= 0) return true;
    return false;
  }
  function selection(){ return cards.filter(function(q){ return matchesLevel(q) && matchesTags(q); }); }

  /** Missed first, then new, then due (oldest first); falls back to everything when nothing is due. */
  function buildDeck(list, anyway){
    var now = Date.now();
    var groups = {missed:[], 'new':[], due:[], later:[]};
    list.forEach(function(q){ groups[status(q.id, now)].push(q); });
    var byDue = function(a, b){ return progress(a.id).due - progress(b.id).due; };
    groups.missed.sort(byDue);
    groups.due.sort(byDue);
    groups.later.sort(byDue);
    var deck = shuffle(groups.missed).concat(shuffle(groups['new']), groups.due);
    if (anyway) deck = deck.concat(groups.later);
    var n = prefs.size || deck.length;
    return deck.slice(0, n).map(function(q){ return q.id; });
  }

  function counts(list){
    var now = Date.now(), c = {total:list.length, missed:0, 'new':0, due:0, later:0, mastered:0};
    list.forEach(function(q){
      c[status(q.id, now)]++;
      var p = progress(q.id);
      if (p && p.box >= MASTERED_BOX) c.mastered++;
    });
    c.ready = c.missed + c['new'] + c.due;
    return c;
  }

  // ---------- setup ----------
  function chip(attr, value, label, on, count){
    return '<label class="it-chip' + (on ? ' is-on' : '') + '"><input type="checkbox" class="sr-only" data-' + attr + '="' + esc(value) + '"' + (on ? ' checked' : '') + '>' +
      esc(label) + (count !== undefined ? ' <span class="it-chip-count">' + count + '</span>' : '') + '</label>';
  }

  function renderSetup(){
    session = null;
    var levelCount = {};
    cards.forEach(function(q){ if (matchesTags(q)) levelCount[q.level] = (levelCount[q.level] || 0) + 1; });
    var tagCount = {};
    cards.forEach(function(q){ if (matchesLevel(q)) q.tags.forEach(function(t){ tagCount[t] = (tagCount[t] || 0) + 1; }); });
    var tags = tagOrder.filter(function(t){ return tagCount[t] || prefs.tags.indexOf(t) >= 0; });
    var list = selection();
    var c = counts(list);
    var deckLen = prefs.size ? Math.min(prefs.size, c.ready) : c.ready;

    var h = '<div class="tool-panel"><div class="panel-label"><span>Build a deck</span><span>' + plural(cards.length, 'card') + '</span></div><div class="it-pad">';
    h += '<fieldset class="it-field"><legend class="it-label">Levels</legend><div class="it-chips">';
    LEVELS.forEach(function(l){ h += chip('level', l, l, prefs.levels.indexOf(l) >= 0, levelCount[l] || 0); });
    h += '</div></fieldset>';
    h += '<fieldset class="it-field"><legend class="it-label">Tags <span class="muted-inline">(none picked = all tags)</span>' +
         (prefs.tags.length ? ' <button type="button" class="it-link" id="fcClearTags">clear</button>' : '') + '</legend><div class="it-chips">';
    tags.forEach(function(t){ h += chip('tag', t, tagLabels[t] || t, prefs.tags.indexOf(t) >= 0, tagCount[t] || 0); });
    h += '</div></fieldset>';
    h += '<fieldset class="it-field"><legend class="it-label">Deck size</legend><div class="it-chips">';
    DECK_SIZES.forEach(function(n){
      h += '<label class="it-chip' + (prefs.size === n ? ' is-on' : '') + '"><input type="radio" name="fcSize" class="sr-only" data-size="' + n + '"' + (prefs.size === n ? ' checked' : '') + '>' + (n || 'All') + '</label>';
    });
    h += '</div></fieldset>';

    h += '<div class="fc-stats" role="status">' +
           stat(c.total, 'in selection') + stat(c.missed, 'to review', 'miss') + stat(c['new'], 'new') +
           stat(c.due, 'due') + stat(c.mastered, 'mastered', 'got') +
         '</div>';
    if (c.total){
      h += '<div class="fc-meter" aria-hidden="true"><div style="width:' + Math.round(c.mastered / c.total * 100) + '%"></div></div>';
    }

    h += '<div class="fc-actions">';
    if (!c.total){
      h += '<p class="it-muted fc-note">No cards match these filters. Pick another level or tag.</p>';
    } else if (deckLen){
      h += '<button type="button" class="btn primary" id="fcStart">Start ' + plural(deckLen, 'card') + ' →</button>';
    } else {
      var next = list.map(function(q){ return progress(q.id).due; }).sort(function(a, b){ return a - b; })[0];
      var days = Math.max(1, Math.ceil((next - Date.now()) / DAY));
      h += '<p class="it-muted fc-note">Nothing due in this selection. The next card is due in ' + plural(days, 'day') + '.</p>' +
           '<button type="button" class="btn primary" id="fcAnyway">Practise anyway →</button>';
    }
    h += '</div></div>';
    var touched = Object.keys(store.cards).length;
    if (touched){
      h += '<div class="fc-reset it-pad">' + (confirmReset
        ? 'Forget progress on all ' + plural(touched, 'card') + '? <button type="button" class="it-link" id="fcResetYes">yes, reset</button> · <button type="button" class="it-link" id="fcResetNo">cancel</button>'
        : '<span class="it-muted">Progress saved in this browser for ' + plural(touched, 'card') + '.</span> <button type="button" class="it-link" id="fcReset">reset progress</button>') + '</div>';
    }
    h += '</div>';
    app.innerHTML = h;
  }

  function stat(n, label, cls){
    return '<div class="fc-stat' + (cls ? ' ' + cls : '') + '"><b>' + n + '</b><span>' + label + '</span></div>';
  }

  // ---------- session ----------
  function start(ids){
    if (!ids.length) return;
    session = {queue:ids, pos:0, flipped:false, results:{}, repeats:{}, total:ids.length};
    renderCard();
    focusCard();
  }

  function focusCard(){
    var el = document.getElementById('fcCard');
    if (el) el.focus({preventScroll:true});
    var top = app.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) app.scrollIntoView({behavior:'smooth', block:'start'});
  }

  function renderCard(){
    var s = session;
    var q = byId(s.queue[s.pos]);
    var done = Object.keys(s.results).length;
    var p = progress(q.id);
    var again = s.repeats[q.id] ? ' <span class="it-badge score-0">again</span>' : '';
    var tags = q.tags.map(function(t){ return '<span class="it-tag">' + esc(tagLabels[t] || t) + '</span>'; }).join('');
    var meta = '<div class="it-tags"><span class="it-badge level-' + q.level.toLowerCase() + '">' + esc(q.level) + '</span>' +
               '<span class="muted-inline">' + esc(q.topic) + '</span>' + (tags ? '<span class="it-tag-row">' + tags + '</span>' : '') + again +
               '<span class="muted-inline it-qid">' + (p ? 'box ' + (p.box + 1) + '/5' : 'new') + '</span></div>';

    var back = '<h3 class="it-answer-head">Key points</h3><ul class="it-keypoints">' +
               q.keyPoints.map(function(k){ return '<li>' + rich(k) + '</li>'; }).join('') + '</ul>' +
               '<details class="fc-more"><summary>Full model answer</summary><div class="it-answer">' +
               String(q.answer).split(/\n{2,}/).map(function(par){ return '<p>' + rich(par) + '</p>'; }).join('') +
               (q.answerSteps && q.answerSteps.length
                 ? '<' + (q.answerStepsOrdered ? 'ol' : 'ul') + ' class="it-steps">' + q.answerSteps.map(function(x){ return '<li>' + rich(x) + '</li>'; }).join('') + '</' + (q.answerStepsOrdered ? 'ol' : 'ul') + '>'
                 : '') +
               (q.code ? '<pre class="it-code" data-lang="' + esc(q.codeLanguage || 'code') + '"><code>' + esc(q.code) + '</code></pre>' : '') +
               '<p><a href="/interview/q/' + esc(q.slug || q.id) + '/">Open the question page with a worked example →</a></p></div></details>';

    var h = '<div class="tool-panel fc-panel">' +
      '<div class="panel-label"><span>Card ' + Math.min(done + 1, s.total) + ' of ' + s.total + '</span>' +
        '<button type="button" class="it-link it-btn-sm" id="fcQuit">end deck</button></div>' +
      '<div class="it-progress"><div style="width:' + Math.round(done / s.total * 100) + '%"></div></div>' +
      '<div class="it-pad">' +
        '<div class="fc-card' + (s.flipped ? ' is-flipped' : '') + '" id="fcCard" tabindex="-1">' +
          '<div class="fc-inner">' +
            '<div class="fc-face fc-front"' + (s.flipped ? ' aria-hidden="true"' : '') + '>' + meta +
              '<h2 class="it-question">' + rich(q.question) + '</h2>' +
              '<p class="muted-inline fc-hint">Answer it in your head, then flip.</p>' +
            '</div>' +
            '<div class="fc-face fc-back"' + (s.flipped ? '' : ' aria-hidden="true"') + '>' +
              '<p class="fc-back-q">' + rich(q.question) + '</p>' + back +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="fc-controls">' +
          (s.flipped
            ? '<button type="button" class="btn fc-miss" id="fcMiss">Review again <kbd>1</kbd></button>' +
              '<button type="button" class="btn fc-got" id="fcGot">Got it <kbd>2</kbd></button>'
            : '<button type="button" class="btn primary fc-flip" id="fcFlip">Show answer <kbd>Space</kbd></button>') +
        '</div>' +
      '</div></div>';
    app.innerHTML = h;
    if (s.flipped){
      var inner = app.querySelector('.fc-front');
      if (inner) inner.setAttribute('inert', '');
    } else {
      var b = app.querySelector('.fc-back');
      if (b) b.setAttribute('inert', '');
    }
  }

  function flip(){
    if (!session || session.flipped) return;
    session.flipped = true;
    renderCard();
    var btn = document.getElementById('fcGot');
    if (btn) btn.focus({preventScroll:true});
  }

  function answer(got){
    var s = session;
    if (!s || !s.flipped) return;
    var id = s.queue[s.pos];
    rate(id, got);
    if (!(id in s.results)) s.results[id] = got ? 'got' : 'miss';
    if (!got && (s.repeats[id] || 0) < MAX_REPEATS){
      s.repeats[id] = (s.repeats[id] || 0) + 1;
      s.queue.splice(Math.min(s.pos + 1 + REQUEUE_GAP, s.queue.length), 0, id);
    }
    s.pos++;
    s.flipped = false;
    if (s.pos >= s.queue.length) renderSummary();
    else { renderCard(); focusCard(); }
  }

  function renderSummary(){
    var s = session;
    var ids = Object.keys(s.results).map(Number);
    var got = ids.filter(function(id){ return s.results[id] === 'got'; });
    var missed = ids.filter(function(id){ return s.results[id] === 'miss'; });
    var c = counts(selection());
    var h = '<div class="tool-panel"><div class="panel-label"><span>Deck finished</span><span>' + plural(ids.length, 'card') + '</span></div><div class="it-pad">' +
      '<h2 class="it-question">' + (missed.length ? 'You knew ' + got.length + ' of ' + ids.length + ' first time.' : 'Clean sweep: all ' + plural(ids.length, 'card') + ' first time.') + '</h2>' +
      '<div class="fc-stats">' + stat(got.length, 'got it', 'got') + stat(missed.length, 'to review', 'miss') + stat(c.mastered + ' / ' + c.total, 'mastered in selection') + '</div>';
    if (missed.length){
      h += '<h3 class="it-answer-head">Review these</h3><ul class="fc-missed">' + missed.map(function(id){
        var q = byId(id);
        return '<li><a href="/interview/q/' + esc(q.slug || q.id) + '/">' + rich(q.question) + '</a></li>';
      }).join('') + '</ul>';
    }
    h += '<div class="fc-actions">' +
      (missed.length ? '<button type="button" class="btn primary" id="fcRetryMissed">Go over the ' + plural(missed.length, 'missed card') + ' →</button>' : '') +
      (c.ready ? '<button type="button" class="btn' + (missed.length ? '' : ' primary') + '" id="fcNext">Next deck</button>' : '') +
      '<button type="button" class="btn" id="fcSetup">Change filters</button>' +
      '<a class="btn" href="/interview/">Try a mock interview</a>' +
      '</div></div></div>';
    session = {done:true, missed:missed};
    app.innerHTML = h;
    focusCard();
  }

  // ---------- events ----------
  app.addEventListener('change', function(e){
    var t = e.target;
    if (t.hasAttribute('data-level')){
      var l = t.getAttribute('data-level');
      prefs.levels = t.checked ? prefs.levels.concat(l) : prefs.levels.filter(function(x){ return x !== l; });
      if (!prefs.levels.length) prefs.levels = LEVELS.slice();
      prefs.levels = LEVELS.filter(function(x){ return prefs.levels.indexOf(x) >= 0; });
    } else if (t.hasAttribute('data-tag')){
      var g = t.getAttribute('data-tag');
      prefs.tags = t.checked ? prefs.tags.concat(g) : prefs.tags.filter(function(x){ return x !== g; });
    } else if (t.hasAttribute('data-size')){
      prefs.size = Number(t.getAttribute('data-size'));
    } else return;
    savePrefs();
    renderSetup();
  });

  app.addEventListener('click', function(e){
    var t = e.target.closest('button, .fc-card');
    if (!t) return;
    switch (t.id){
      case 'fcStart': start(buildDeck(selection(), false)); break;
      case 'fcAnyway': start(buildDeck(selection(), true)); break;
      case 'fcFlip': case 'fcCard': flip(); break;
      case 'fcGot': answer(true); break;
      case 'fcMiss': answer(false); break;
      case 'fcQuit':
        if (session && Object.keys(session.results).length) renderSummary(); else renderSetup();
        break;
      case 'fcRetryMissed': start(shuffle(session.missed)); break;
      case 'fcNext': start(buildDeck(selection(), false)); break;
      case 'fcSetup': renderSetup(); break;
      case 'fcClearTags': prefs.tags = []; savePrefs(); renderSetup(); break;
      case 'fcReset': confirmReset = true; renderSetup(); break;
      case 'fcResetNo': confirmReset = false; renderSetup(); break;
      case 'fcResetYes': confirmReset = false; store.cards = {}; save(); renderSetup(); break;
    }
  });

  document.addEventListener('keydown', function(e){
    if (!session || session.done || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (!session.flipped && (e.key === ' ' || e.key === 'Enter')){
      if (tag === 'a' || (tag === 'button' && e.target.id !== 'fcFlip')) return;
      e.preventDefault(); flip();
    } else if (session.flipped && (e.key === '1' || e.key === 'ArrowLeft')){
      e.preventDefault(); answer(false);
    } else if (session.flipped && (e.key === '2' || e.key === 'ArrowRight')){
      e.preventDefault(); answer(true);
    }
  });

  // ---------- data ----------
  function getJson(url){
    return fetch(url).then(function(res){
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }
  /** Every published question from the API, 50 at a time. */
  function loadFromApi(cursor, acc){
    return getJson(API_URL + '?limit=50' + (cursor ? '&cursor=' + cursor : '')).then(function(data){
      acc = acc.concat(data.items);
      return data.nextCursor ? loadFromApi(data.nextCursor, acc) : acc;
    });
  }
  function normalise(list){
    return list.filter(function(q){ return q && q.question && Array.isArray(q.keyPoints) && q.keyPoints.length; }).map(function(q){
      q.level = OLD_LEVELS[q.level] || q.level;
      q.tags = Array.isArray(q.tags) ? q.tags : [];
      return q;
    });
  }

  Promise.all([
    loadFromApi(0, []).then(function(list){
      if (!list.length) throw new Error('empty');
      return list;
    }).catch(function(){ return getJson(DATA_URL); }),
    getJson(TAGS_URL).catch(function(){ return []; })
  ]).then(function(res){
    cards = normalise(res[0]);
    res[1].forEach(function(t){ tagLabels[t.slug] = t.label; tagOrder.push(t.slug); });
    cards.forEach(function(q){ q.tags.forEach(function(t){ if (tagOrder.indexOf(t) < 0) tagOrder.push(t); }); });
    prefs.tags = prefs.tags.filter(function(t){ return tagOrder.indexOf(t) >= 0; });
    renderSetup();
  }).catch(function(){
    app.innerHTML = '<div class="tool-panel"><div class="panel-label">Flashcards</div><p class="it-pad it-muted">The cards could not be loaded. ' +
      'Check your connection and refresh, or browse the <a href="/interview/#question-bank">question bank</a>.</p></div>';
  });
})();
