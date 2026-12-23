/* Technical Interview Practice — /interview/
 *
 * Runs a mock technical interview. Questions come from the D1 API: /api/v1/practice/stats for the
 * setup screen and /api/v1/questions/practice for a random set, which also draws practice-only
 * questions that are never listed on the site. Falls back to /assets/data/interview-questions.json.
 *   setup  -> pick topics, levels and number of questions
 *   session-> one question at a time, timer, reveal model answer, tick key points, score, notes
 *   summary-> overall score, breakdown by topic and level, review, retry, copy report
 * Also wires the filters for the static question bank further down the page.
 * Everything stays in the browser; an unfinished session is kept in localStorage.
 */
(function(){
  'use strict';

  var STATS_URL = '/api/v1/practice/stats';
  var PRACTICE_URL = '/api/v1/questions/practice';
  var DATA_URL = '/assets/data/interview-questions.json';   // fallback if the API is unavailable
  var useApi = true;           // false once we fall back to the static JSON
  var STORAGE_KEY = 'devfixtools.interview.session.v1';
  var HISTORY_KEY = 'devprep.practised.v1';     // every question ever scored, read by the home page
  var LEVELS = ['Junior', 'Mid', 'Senior'];
  var OLD_LEVELS = {Beginner:'Junior', Intermediate:'Mid', Advanced:'Senior'};   // names used before Dec 2026
  var SUGGESTED_SECONDS = {Junior:120, Mid:240, Senior:360};
  var SCORE_LABELS = {2:'Strong', 1:'Partial', 0:'Missed'};

  var app = document.getElementById('itApp');
  if (!app) return;

  var questions = [];          // questions loaded so far (the whole bank only in fallback mode)
  var topics = [];             // [{topic, slug, important, count, levels:{Junior:{count, scenarios}, ...}}]
  var view = 'setup';          // setup | session | summary
  var state = null;            // active session (see newSession)
  var timerId = null;
  var revealed = false;
  var setupPrefs = {topics:null, levels:LEVELS.slice(), count:10, shuffle:true, scenariosOnly:false, candidate:''};

  // ---------- helpers ----------
  function esc(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  /** Escape, then render `inline code` and **bold** (same rules as scripts/build_interview_bank.py). */
  function rich(text){
    return String(text).split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map(function(part){
      if (!part) return '';
      if (part.length > 1 && part[0] === '`' && part[part.length-1] === '`') return '<code>' + esc(part.slice(1,-1)) + '</code>';
      if (part.length > 3 && part.indexOf('**') === 0 && part.lastIndexOf('**') === part.length-2) return '<b>' + esc(part.slice(2,-2)) + '</b>';
      return esc(part);
    }).join('');
  }
  function plain(text){ return String(text).replace(/`/g, '').replace(/\*\*/g, ''); }
  function fmt(sec){ var m = Math.floor(sec/60), s = sec%60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function pct(points, max){ return max ? Math.round(points / max * 100) : 0; }
  function shuffle(arr){
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--){ var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function remember(q){
    if (OLD_LEVELS[q.level]) q.level = OLD_LEVELS[q.level];
    if (!byId(q.id)) questions.push(q);
  }
  function byId(id){ for (var i = 0; i < questions.length; i++) if (questions[i].id === id) return questions[i]; return null; }

  function save(){
    try {
      if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      else localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* storage unavailable: the session still works in memory */ }
  }
  function loadSaved(){
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      // A session keeps its own copy of its questions, so it survives without the whole bank.
      if (s && s.questions) s.questions.forEach(remember);
      if (!s || !s.ids || !s.ids.every(byId)) return null;
      return s;
    } catch (e) { return null; }
  }

  function result(id){
    if (!state.results[id]) state.results[id] = {score:null, covered:[], notes:'', seconds:0};
    return state.results[id];
  }

  // ---------- model answer markup ----------
  function answerHtml(q, checklist, covered){
    var h = '<div class="it-answer">';
    h += '<h4 class="it-answer-head">Model answer</h4><p>' + rich(q.answer) + '</p>';
    if (q.answerSteps.length){
      var tag = q.answerStepsOrdered ? 'ol' : 'ul';
      h += '<' + tag + ' class="it-steps">' + q.answerSteps.map(function(s){ return '<li>' + rich(s) + '</li>'; }).join('') + '</' + tag + '>';
    }
    if (q.code) h += '<pre class="it-code" data-lang="' + esc(q.codeLanguage || 'code') + '"><code>' + esc(q.code) + '</code></pre>';
    h += '<h4 class="it-answer-head">Key points' + (checklist ? ' <span class="muted-inline">— tick what was covered</span>' : '') + '</h4>';
    h += '<ul class="it-keypoints' + (checklist ? ' is-checklist' : '') + '">';
    q.keyPoints.forEach(function(p, i){
      if (checklist){
        var on = covered.indexOf(i) !== -1;
        h += '<li><label class="it-check"><input type="checkbox" data-kp="' + i + '"' + (on ? ' checked' : '') + '><span>' + rich(p) + '</span></label></li>';
      } else {
        h += '<li>' + rich(p) + '</li>';
      }
    });
    return h + '</ul></div>';
  }

  // ---------- setup ----------
  function available(){
    var n = 0;
    topics.forEach(function(t){
      if (setupPrefs.topics.indexOf(t.topic) === -1) return;
      setupPrefs.levels.forEach(function(l){
        var c = t.levels[l];
        if (c) n += setupPrefs.scenariosOnly ? c.scenarios : c.count;
      });
    });
    return n;
  }

  function renderSetup(){
    stopTimer();
    view = 'setup';
    var saved = loadSaved();
    var avail = available();
    var maxCount = Math.min(avail, 50);            // one session asks at most 50
    var count = Math.max(1, Math.min(setupPrefs.count, maxCount || 1));

    var h = '<div class="tool-panel"><div class="panel-label">Set up a technical test';
    if (saved){
      var label = saved.finishedAt ? 'View last results' : 'Resume session (' + (saved.index + 1) + '/' + saved.ids.length + ')';
      h += '<button class="btn it-btn-sm" id="itResume">' + label + '</button>';
    }
    h += '</div><div class="it-pad">';

    h += '<div class="it-field"><label class="it-label" for="itCandidate">Candidate name <span class="muted-inline">(optional)</span></label>' +
         '<input class="it-input" id="itCandidate" maxlength="80" placeholder="e.g. Practice run" value="' + esc(setupPrefs.candidate) + '"></div>';

    h += '<fieldset class="it-field"><legend class="it-label">Topics</legend>' +
         '<div class="it-quick"><button type="button" class="it-link" data-quick="core">core topics</button>' +
         '<button type="button" class="it-link" data-quick="all">all</button>' +
         '<button type="button" class="it-link" data-quick="none">none</button></div><div class="it-chips">';
    topics.forEach(function(t){
      var on = setupPrefs.topics.indexOf(t.topic) !== -1;
      h += '<label class="it-chip' + (on ? ' is-on' : '') + '"><input type="checkbox" class="sr-only" data-topic="' + esc(t.topic) + '"' + (on ? ' checked' : '') + '>' +
           esc(t.topic) + ' <span class="it-chip-count">' + t.count + '</span>' + (t.important ? '<span class="it-star" title="Core topic">★</span>' : '') + '</label>';
    });
    h += '</div></fieldset>';

    h += '<fieldset class="it-field"><legend class="it-label">Levels</legend><div class="it-chips">';
    LEVELS.forEach(function(l){
      var on = setupPrefs.levels.indexOf(l) !== -1;
      h += '<label class="it-chip level-' + l.toLowerCase() + (on ? ' is-on' : '') + '"><input type="checkbox" class="sr-only" data-level="' + l + '"' + (on ? ' checked' : '') + '>' + l + '</label>';
    });
    h += '</div></fieldset>';

    h += '<div class="it-field"><label class="it-label" for="itCount">Number of questions: <b class="it-amber">' + count + '</b> <span class="muted-inline">(' + avail + ' available)</span></label>' +
         '<input type="range" id="itCount" class="it-range" min="1" max="' + Math.max(maxCount, 1) + '" value="' + count + '"' + (avail ? '' : ' disabled') + '></div>';

    h += '<div class="it-field it-row">' +
         '<label class="it-check"><input type="checkbox" id="itShuffle"' + (setupPrefs.shuffle ? ' checked' : '') + '><span>Random selection</span></label>' +
         '<label class="it-check"><input type="checkbox" id="itScenarios"' + (setupPrefs.scenariosOnly ? ' checked' : '') + '><span>Scenario questions only</span></label></div>';

    h += '<div class="tool-error" id="itSetupError" role="alert"></div>';
    h += '<div class="tool-actions it-no-margin"><button class="btn primary" id="itStart"' + (avail ? '' : ' disabled') + '>Start interview</button>' +
         '<a class="btn" href="#question-bank">Browse question bank</a></div>';
    h += '</div></div>';
    app.innerHTML = h;

    function rerender(){ setupPrefs.candidate = document.getElementById('itCandidate').value; renderSetup(); }

    app.querySelectorAll('[data-topic]').forEach(function(cb){
      cb.addEventListener('change', function(){
        var t = cb.getAttribute('data-topic');
        setupPrefs.topics = cb.checked ? setupPrefs.topics.concat(t) : setupPrefs.topics.filter(function(x){ return x !== t; });
        rerender();
      });
    });
    app.querySelectorAll('[data-level]').forEach(function(cb){
      cb.addEventListener('change', function(){
        var l = cb.getAttribute('data-level');
        setupPrefs.levels = cb.checked ? setupPrefs.levels.concat(l) : setupPrefs.levels.filter(function(x){ return x !== l; });
        rerender();
      });
    });
    app.querySelectorAll('[data-quick]').forEach(function(b){
      b.addEventListener('click', function(){
        var k = b.getAttribute('data-quick');
        setupPrefs.topics = k === 'all' ? topics.map(function(t){ return t.topic; })
          : k === 'none' ? [] : topics.filter(function(t){ return t.important; }).map(function(t){ return t.topic; });
        rerender();
      });
    });
    document.getElementById('itCount').addEventListener('input', function(e){
      setupPrefs.count = Number(e.target.value);
      app.querySelector('label[for="itCount"] b').textContent = e.target.value;
    });
    document.getElementById('itShuffle').addEventListener('change', function(e){ setupPrefs.shuffle = e.target.checked; });
    document.getElementById('itScenarios').addEventListener('change', function(e){ setupPrefs.scenariosOnly = e.target.checked; rerender(); });
    document.getElementById('itCandidate').addEventListener('input', function(e){ setupPrefs.candidate = e.target.value; });
    document.getElementById('itStart').addEventListener('click', startSession);
    var resume = document.getElementById('itResume');
    if (resume) resume.addEventListener('click', function(){
      state = saved;
      if (state.finishedAt) renderSummary(); else renderSession();
    });
  }

  function setupError(msg){
    var err = document.getElementById('itSetupError');
    err.textContent = msg;
    err.classList.add('visible');
  }

  /** Picks the session's questions: from the API (random, server-side) or the local bank. */
  function pickQuestions(){
    if (!useApi){
      var pool = questions.filter(function(q){
        return setupPrefs.topics.indexOf(q.topic) !== -1 && setupPrefs.levels.indexOf(q.level) !== -1 && (!setupPrefs.scenariosOnly || q.isScenario);
      });
      if (setupPrefs.shuffle) pool = shuffle(pool);
      return Promise.resolve(pool.slice(0, Math.min(setupPrefs.count, pool.length)));
    }
    var slugs = topics.filter(function(t){ return setupPrefs.topics.indexOf(t.topic) !== -1; }).map(function(t){ return t.slug; });
    var qs = '?topic=' + encodeURIComponent(slugs.join(',')) + '&level=' + encodeURIComponent(setupPrefs.levels.join(',')) +
             '&count=' + Math.min(setupPrefs.count, 50) + (setupPrefs.scenariosOnly ? '&scenario=1' : '') + (setupPrefs.shuffle ? '' : '&order=id');
    return getJson(PRACTICE_URL + qs).then(function(page){ return page.items; });
  }

  function startSession(){
    if (!available()){ setupError('No questions match the selected topics and levels.'); return; }
    var btn = document.getElementById('itStart');
    if (btn) btn.disabled = true;
    pickQuestions().then(function(picked){
      if (!picked.length){ setupError('No questions match the selected topics and levels.'); if (btn) btn.disabled = false; return; }
      picked.forEach(remember);
      runPicked(picked);
    }, function(err){
      setupError('Could not load questions (' + err.message + '). Please try again.');
      if (btn) btn.disabled = false;
    });
  }

  function runPicked(picked){
    // Always run from easier to harder; keep bank order inside a level unless shuffling.
    picked.sort(function(a, b){
      return LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || (setupPrefs.shuffle ? 0 : a.id - b.id);
    });
    newSession(picked, setupPrefs.candidate.trim());
  }

  function newSession(picked, candidate){
    var ids = picked.map(function(q){ return q.id; });
    state = {ids:ids, questions:picked, candidate:candidate, index:0, results:{}, startedAt:new Date().toISOString(), finishedAt:null};
    save();
    renderSession();
    app.scrollIntoView({behavior:'smooth', block:'start'});
  }

  // ---------- session ----------
  function stopTimer(){ if (timerId){ clearInterval(timerId); timerId = null; } }

  function suggestScore(covered, total){
    if (!total) return null;
    if (!covered) return 0;
    var r = covered / total;
    return r >= 0.75 ? 2 : r >= 0.35 ? 1 : 0;
  }

  function renderSession(keepReveal){
    stopTimer();
    view = 'session';
    var q = byId(state.ids[state.index]);
    var r = result(q.id);
    if (!keepReveal) revealed = r.score !== null;
    var total = state.ids.length;
    var scored = state.ids.filter(function(id){ return state.results[id] && state.results[id].score !== null; }).length;
    var target = SUGGESTED_SECONDS[q.level];
    var isLast = state.index === total - 1;

    var h = '<div class="it-session">';
    h += '<div class="it-session-top">' +
         '<span class="it-session-title">' + (state.candidate ? esc(state.candidate) + ' · ' : '') + 'Mock interview</span>' +
         '<div class="it-progress" role="progressbar" aria-label="Questions scored" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + scored + '"><div style="width:' + (scored / total * 100) + '%"></div></div>' +
         '<span class="it-session-count">' + (state.index + 1) + ' / ' + total + '</span>' +
         '<span class="it-timer" id="itTimer"><span id="itElapsed">' + fmt(r.seconds) + '</span> <span class="muted-inline">/ ' + fmt(target) + '</span>' +
         '<button type="button" class="it-link" id="itPause">pause</button></span></div>';

    h += '<div class="it-session-grid"><div class="it-session-main">';
    h += '<article class="it-card">';
    h += '<div class="it-tags"><span class="it-pill">' + esc(q.topic) + '</span><span class="it-badge level-' + q.level.toLowerCase() + '">' + q.level + '</span>' +
         (q.isScenario ? '<span class="it-badge it-scenario">Scenario</span>' : '') +
         (q.tags || []).map(function(t){ return '<span class="it-tag">' + esc(t.replace(/-/g, ' ')) + '</span>'; }).join('') +
         '<span class="muted-inline it-qid">Q' + q.id + '</span></div>';
    h += '<h2 class="it-question">' + rich(q.question) + '</h2>';
    if (!revealed) h += '<p class="it-hint">Answer out loud first, then reveal the model answer and score yourself.</p>';

    h += revealed ? answerHtml(q, true, r.covered)
                  : '<button type="button" class="btn it-reveal" id="itReveal">Reveal model answer <kbd>R</kbd></button>';
    h += '</article>';

    h += '<div class="it-scoring"><span class="it-label">How did you do?</span><div class="it-score-row" role="radiogroup" aria-label="Score">';
    [2, 1, 0].forEach(function(s){
      h += '<button type="button" role="radio" aria-checked="' + (r.score === s) + '" class="btn it-score score-' + s + (r.score === s ? ' is-on' : '') + '" data-score="' + s + '">' +
           SCORE_LABELS[s] + ' <kbd>' + (s + 1) + '</kbd></button>';
    });
    h += '</div>';
    var sug = suggestScore(r.covered.length, q.keyPoints.length);
    if (revealed && r.score === null && sug !== null){
      h += '<p class="muted-inline it-suggest">Suggested from key points (' + r.covered.length + '/' + q.keyPoints.length + '): ' +
           '<button type="button" class="it-link" data-score="' + sug + '">' + SCORE_LABELS[sug] + '</button></p>';
    }
    h += '</div>';

    h += '<div class="it-field"><label class="it-label" for="itNotes">Notes</label>' +
         '<textarea class="it-input it-notes" id="itNotes" rows="3" placeholder="What did you say well? What was missing?">' + esc(r.notes) + '</textarea></div>';

    h += '<div class="it-nav"><button class="btn" id="itQuit">Exit session</button><span class="it-nav-right">' +
         '<button class="btn" id="itPrev"' + (state.index === 0 ? ' disabled' : '') + '>← Previous</button>' +
         (isLast ? '<button class="btn primary" id="itFinish">Finish &amp; see results</button>'
                 : '<button class="btn primary" id="itNext">Next question →</button>') + '</span></div>';
    if (!isLast && scored > 0) h += '<p class="muted-inline it-center"><button type="button" class="it-link" id="itFinishEarly">finish early</button> — unscored questions are left out of the score.</p>';
    h += '</div>';

    h += '<aside class="it-queue" aria-label="Questions in this session"><div class="it-queue-head">This session</div><ol class="it-queue-list">';
    state.ids.forEach(function(id, i){
      var s = state.results[id] ? state.results[id].score : null;
      var qq = byId(id);
      h += '<li><button type="button" class="it-queue-item' + (i === state.index ? ' is-current' : '') + (s === null ? '' : ' score-' + s) + '" data-go="' + i + '"' +
           (i === state.index ? ' aria-current="step"' : '') + '><span class="it-queue-dot" aria-hidden="true"></span>' +
           '<span class="it-queue-text">' + (i + 1) + '. ' + esc(plain(qq ? qq.question : 'Question')) + '</span>' +
           (s === null ? '' : '<span class="sr-only">, ' + SCORE_LABELS[s] + '</span>') + '</button></li>';
    });
    h += '</ol></aside></div></div>';
    app.innerHTML = h;

    // timer
    var paused = false;
    timerId = setInterval(function(){
      if (paused) return;
      r.seconds += 1;
      var el = document.getElementById('itElapsed');
      if (el){
        el.textContent = fmt(r.seconds);
        document.getElementById('itTimer').classList.toggle('is-over', r.seconds > target);
      }
      if (r.seconds % 5 === 0) save();
    }, 1000);
    document.getElementById('itTimer').classList.toggle('is-over', r.seconds > target);
    document.getElementById('itPause').addEventListener('click', function(e){
      paused = !paused; e.target.textContent = paused ? 'resume' : 'pause';
    });

    var reveal = document.getElementById('itReveal');
    if (reveal) reveal.addEventListener('click', doReveal);
    app.querySelectorAll('[data-kp]').forEach(function(cb){
      cb.addEventListener('change', function(){
        var i = Number(cb.getAttribute('data-kp'));
        r.covered = cb.checked ? r.covered.concat(i) : r.covered.filter(function(x){ return x !== i; });
        save();
        renderSession(true);
      });
    });
    app.querySelectorAll('[data-score]').forEach(function(b){
      b.addEventListener('click', function(){ setScore(Number(b.getAttribute('data-score'))); });
    });
    app.querySelectorAll('[data-go]').forEach(function(b){
      b.addEventListener('click', function(){ go(Number(b.getAttribute('data-go'))); });
    });
    document.getElementById('itNotes').addEventListener('input', function(e){ r.notes = e.target.value; save(); });
    document.getElementById('itQuit').addEventListener('click', function(){ save(); renderSetup(); });
    document.getElementById('itPrev').addEventListener('click', function(){ go(state.index - 1); });
    var next = document.getElementById('itNext');
    if (next) next.addEventListener('click', function(){ go(state.index + 1); });
    var fin = document.getElementById('itFinish');
    if (fin) fin.addEventListener('click', finish);
    var early = document.getElementById('itFinishEarly');
    if (early) early.addEventListener('click', finish);
  }

  function doReveal(){ if (!revealed){ revealed = true; renderSession(true); } }
  function setScore(s){
    var id = state.ids[state.index];
    result(id).score = s; revealed = true; save(); rememberPractised(id, s); renderSession(true);
  }
  /** Keeps every question ever scored (id -> last score) for the home page dashboard. */
  function rememberPractised(id, s){
    try {
      var h = JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}');
      h[id] = {s:s, t:Date.now()};
      localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
    } catch (e) { /* storage unavailable */ }
  }
  function go(i){
    if (i < 0 || i >= state.ids.length) return;
    state.index = i; save(); renderSession();
  }
  function finish(){ state.finishedAt = new Date().toISOString(); save(); renderSummary(); }

  // Shortcuts: R reveal, 1/2/3 score, arrows navigate (ignored while typing).
  document.addEventListener('keydown', function(e){
    if (view !== 'session' || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'r' || e.key === 'R') doReveal();
    else if (e.key === '1') setScore(0);
    else if (e.key === '2') setScore(1);
    else if (e.key === '3') setScore(2);
    else if (e.key === 'ArrowRight') go(state.index + 1);
    else if (e.key === 'ArrowLeft') go(state.index - 1);
  });

  // ---------- summary ----------
  function verdict(p){
    return p >= 80 ? 'Strong — ready for this level'
         : p >= 60 ? 'Good — a few gaps to tighten'
         : p >= 40 ? 'Developing — review the missed key points'
         : 'Needs practice — revisit the fundamentals';
  }

  function breakdown(scored, key, order){
    var map = {};
    scored.forEach(function(q){
      var k = q[key];
      map[k] = map[k] || {name:k, slug:key === 'topic' ? q.topicSlug : null, asked:0, points:0, max:0};
      map[k].asked++; map[k].points += state.results[q.id].score; map[k].max += 2;
    });
    var rows = Object.keys(map).map(function(k){ return map[k]; });
    return order ? rows.sort(function(a, b){ return order.indexOf(a.name) - order.indexOf(b.name); })
                 : rows.sort(function(a, b){ return pct(a.points, a.max) - pct(b.points, b.max); });
  }

  function renderSummary(){
    stopTimer();
    view = 'summary';
    var qs = state.ids.map(byId);
    var scored = qs.filter(function(q){ return state.results[q.id] && state.results[q.id].score !== null; });
    var points = scored.reduce(function(s, q){ return s + state.results[q.id].score; }, 0);
    var max = scored.length * 2, p = pct(points, max);
    var seconds = qs.reduce(function(s, q){ return s + (state.results[q.id] ? state.results[q.id].seconds : 0); }, 0);
    var byTopic = breakdown(scored, 'topic'), byLevel = breakdown(scored, 'level', LEVELS);
    var retry = scored.filter(function(q){ return state.results[q.id].score < 2; });

    var h = '<div class="tool-panel"><div class="panel-label">Results</div><div class="it-pad">';
    h += '<div class="it-hero"><div class="it-ring" style="--pct:' + p + '"><span>' + p + '%</span></div><div>' +
         '<h2 class="it-question">' + verdict(p) + '</h2><p class="muted-inline">' + (state.candidate ? esc(state.candidate) + ' · ' : '') +
         scored.length + ' of ' + qs.length + ' questions scored · ' + points + '/' + max + ' points · ' + fmt(seconds) + ' total</p></div></div>';

    h += '<div class="it-breakdowns">';
    [['By topic (weakest first)', byTopic], ['By level', byLevel]].forEach(function(t){
      h += '<table class="it-table"><caption>' + t[0] + '</caption><thead><tr><th scope="col">Area</th><th scope="col">Asked</th><th scope="col">Score</th></tr></thead><tbody>';
      t[1].forEach(function(row){
        var rp = pct(row.points, row.max);
        var name = row.slug ? '<a href="/knowledge/' + esc(row.slug) + '/" title="Study the knowledge points">' + esc(row.name) + '</a>' : esc(row.name);
        h += '<tr><th scope="row">' + name + '</th><td>' + row.asked + '</td><td><div class="it-bar-cell"><div class="it-bar"><div style="width:' + rp + '%"></div></div><span>' + rp + '%</span></div></td></tr>';
      });
      if (!t[1].length) h += '<tr><td colspan="3" class="muted-inline">Nothing scored yet.</td></tr>';
      h += '</tbody></table>';
    });
    h += '</div>';

    h += '<h3 class="it-answer-head">Question review</h3><div class="it-bank-list">';
    qs.forEach(function(q){
      var r = state.results[q.id] || {score:null, covered:[], notes:'', seconds:0};
      var s = r.score;
      h += '<details class="it-q"><summary><span class="it-badge ' + (s === null ? 'is-none' : 'score-' + s) + '">' + (s === null ? 'Not scored' : SCORE_LABELS[s]) + '</span>' +
           '<span class="it-q-title">' + rich(q.question) + '</span><span class="it-q-meta">' + esc(q.topic) + ' · ' + q.level + ' · ' +
           r.covered.length + '/' + q.keyPoints.length + ' key points · ' + fmt(r.seconds) + '</span></summary>' +
           (r.notes ? '<p class="it-notes-view"><b>Notes:</b> ' + esc(r.notes) + '</p>' : '') + answerHtml(q, false) + '</details>';
    });
    h += '</div>';

    h += '<div class="tool-actions it-no-margin">' +
         (retry.length ? '<button class="btn primary" id="itRetry">Retry ' + retry.length + ' missed / partial</button>' : '') +
         '<button class="btn" id="itCopy">Copy report</button><button class="btn" id="itPrint">Print</button>' +
         '<button class="btn" id="itNew">New session</button></div>';
    h += '</div></div>';
    app.innerHTML = h;

    if (retry.length) document.getElementById('itRetry').addEventListener('click', function(){
      newSession(retry, state.candidate);
    });
    document.getElementById('itPrint').addEventListener('click', function(){ window.print(); });
    document.getElementById('itNew').addEventListener('click', function(){ state = null; save(); renderSetup(); });
    document.getElementById('itCopy').addEventListener('click', function(e){
      var btn = e.target;
      var lines = [
        'Technical interview results' + (state.candidate ? ' — ' + state.candidate : ''),
        'Date: ' + new Date(state.finishedAt || state.startedAt).toLocaleString(),
        'Overall: ' + p + '% (' + points + '/' + max + ' points, ' + scored.length + ' of ' + qs.length + ' questions scored, ' + fmt(seconds) + ')',
        'Verdict: ' + verdict(p), '', 'By topic:'
      ].concat(byTopic.map(function(r){ return '- ' + r.name + ': ' + pct(r.points, r.max) + '% (' + r.asked + ' asked)'; }), ['', 'Questions:'],
        qs.map(function(q, i){
          var r = state.results[q.id];
          var s = r && r.score !== null ? SCORE_LABELS[r.score] : 'Not scored';
          return (i + 1) + '. [' + q.topic + ' · ' + q.level + '] ' + plain(q.question) + ' — ' + s +
                 (r ? ' (' + r.covered.length + '/' + q.keyPoints.length + ' key points)' : '') + (r && r.notes ? '\n   Notes: ' + r.notes : '');
        }));
      navigator.clipboard.writeText(lines.join('\n')).then(function(){
        btn.textContent = 'Copied ✓'; setTimeout(function(){ btn.textContent = 'Copy report'; }, 2000);
      }, function(){ btn.textContent = 'Copy failed'; });
    });
  }

  // ---------- static question bank filters ----------
  function wireBank(){
    var list = document.getElementById('itBankList');
    if (!list) return;
    var items = Array.prototype.slice.call(list.querySelectorAll('.it-q'));
    var search = document.getElementById('itBankSearch');
    var topicSel = document.getElementById('itBankTopic');
    var levelSel = document.getElementById('itBankLevel');
    var tagSel = document.getElementById('itBankTag');
    var count = document.getElementById('itBankCount');
    var empty = document.getElementById('itBankEmpty');

    // Server-rendered pages (data-paged) arrive with the topic options filled in and only one
    // page of questions; there the topic and level menus reload the page with the filter.
    var paged = list.getAttribute('data-paged') === '1';
    var allCount = count.textContent;
    if (topicSel.options.length <= 1){
      var seen = {};
      items.forEach(function(el){
        var slug = el.getAttribute('data-topic-slug');
        if (!seen[slug]){
          seen[slug] = true;
          var o = document.createElement('option');
          o.value = slug; o.textContent = el.getAttribute('data-topic');
          topicSel.appendChild(o);
        }
      });
    }

    function apply(){
      var term = search.value.trim().toLowerCase(), t = topicSel.value, l = levelSel.value, g = tagSel ? tagSel.value : '', shown = 0;
      items.forEach(function(el){
        var ok = (!t || el.getAttribute('data-topic-slug') === t) && (!l || el.getAttribute('data-level') === l) &&
                 (!g || (' ' + (el.getAttribute('data-tags') || '') + ' ').indexOf(' ' + g + ' ') !== -1) &&
                 (!term || el.getAttribute('data-search').indexOf(term) !== -1);
        el.hidden = !ok;
        if (ok) shown++;
      });
      count.textContent = shown === items.length ? allCount : '(' + shown + ' of ' + items.length + ' on this page)';
      empty.hidden = shown !== 0;
    }
    var form = document.getElementById('itBankFilters');
    // Leave empty fields out of the URL: /interview/?topic=react, not ?q=&topic=react&level=
    function stripEmpty(){
      Array.prototype.forEach.call(form.elements, function(el){ if (el.name && !el.value) el.disabled = true; });
    }
    function submitFilters(){ stripEmpty(); form.submit(); }
    if (form) form.addEventListener('submit', stripEmpty);
    search.addEventListener('input', apply);
    topicSel.addEventListener('change', paged ? submitFilters : apply);
    levelSel.addEventListener('change', paged ? submitFilters : apply);
    if (tagSel) tagSel.addEventListener('change', paged ? submitFilters : apply);
    // Static fallback page: honour ?topic=&level=&tag= links (tag chips link to /interview/?tag=async).
    if (!paged){
      var params = new URLSearchParams(location.search);
      [[topicSel, 'topic'], [levelSel, 'level'], [tagSel, 'tag']].forEach(function(p){
        var v = params.get(p[1]);
        if (p[0] && v) p[0].value = OLD_LEVELS[v] || v;
      });
    }
    apply();

    // Open a question linked directly, e.g. /interview/#q27
    function openFromHash(){
      var target = location.hash && document.getElementById(location.hash.slice(1));
      if (target && target.classList.contains('it-q')){ target.hidden = false; target.open = true; target.scrollIntoView(); return; }
      // Old links like /interview/#q27 point at a question that may now be on another page.
      var m = /^#q(\d+)$/.exec(location.hash);
      if (m && paged) location.replace('/interview/q/' + m[1] + '/');
    }
    window.addEventListener('hashchange', openFromHash);
    openFromHash();
  }

  // ---------- data ----------
  function getJson(url){
    return fetch(url).then(function(res){
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }
  /** Topic and level counts from the D1 API; falls back to building them from the static JSON file. */
  function loadTopics(){
    return getJson(STATS_URL).then(function(data){
      return data.topics.map(function(t){
        var count = 0;
        Object.keys(t.levels).forEach(function(l){ count += t.levels[l].count; });
        return {topic:t.topic, slug:t.slug, important:t.important, count:count, levels:t.levels};
      });
    }).catch(function(){
      useApi = false;
      return getJson(DATA_URL).then(function(data){
        questions = data;
        var map = {};
        data.forEach(function(q){
          var t = map[q.topic] = map[q.topic] || {topic:q.topic, slug:q.topicSlug, important:false, count:0, levels:{}};
          t.important = t.important || q.isImportantTopic;
          t.count++;
          var c = t.levels[q.level] = t.levels[q.level] || {count:0, scenarios:0};
          c.count++;
          if (q.isScenario) c.scenarios++;
        });
        return Object.keys(map).map(function(k){ return map[k]; });
      });
    });
  }

  // ---------- boot ----------
  wireBank();

  loadTopics().then(function(list){
    topics = list.sort(function(a, b){
      return (b.important - a.important) || (b.count - a.count) || a.topic.localeCompare(b.topic);
    });
    setupPrefs.topics = topics.filter(function(t){ return t.important; }).map(function(t){ return t.topic; });
    // /interview/?topic=react preselects one topic (linked from the /knowledge/ pages).
    var wanted = new URLSearchParams(location.search).get('topic');
    var match = wanted && topics.filter(function(t){ return t.slug === wanted; })[0];
    if (match){
      setupPrefs.topics = [match.topic];
      setupPrefs.count = Math.min(match.count, 50);
    }
    var params = new URLSearchParams(location.search);
    // /interview/?topics=csharp-dotnet,ef-core&level=Senior preselects several topics and one level
    // (linked from the "top interview questions" pages).
    var many = (params.get('topics') || '').split(',');
    var several = topics.filter(function(t){ return many.indexOf(t.slug) !== -1; });
    if (several.length){
      setupPrefs.topics = several.map(function(t){ return t.topic; });
      setupPrefs.count = Math.min(several.reduce(function(n, t){ return n + t.count; }, 0), 50);
    }
    if (LEVELS.indexOf(params.get('level')) !== -1) setupPrefs.levels = [params.get('level')];
    renderSetup();
    // /interview/?resume=1 reopens the saved session (the home page's "Resume" button).
    if (params.get('resume')){
      var saved = loadSaved();
      if (saved){ state = saved; if (state.finishedAt) renderSummary(); else renderSession(); }
    }
    // /interview/?quick=5 starts a short random session across all topics (home page "Quick 5").
    var quick = Number(params.get('quick'));
    if (!state && quick > 0){
      setupPrefs.topics = topics.map(function(t){ return t.topic; });
      setupPrefs.levels = LEVELS.slice();
      setupPrefs.count = Math.min(quick, 50);
      setupPrefs.shuffle = true;
      startSession();
    }
  }).catch(function(err){
    app.innerHTML = '<div class="tool-error visible" role="alert">Could not load the question bank (' + esc(err.message) +
                    '). The full list of questions is still below.</div>';
  });
})();
