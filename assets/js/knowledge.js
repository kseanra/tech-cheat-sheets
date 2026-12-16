/* Knowledge points — /knowledge/ and /knowledge/<topic>/
 *
 * Topic pages: filter box, level and tag menus, "I know this" checklist with per-card and overall
 * progress, hide-known toggle and reset. Index page: shows progress per topic.
 * Ticks are kept in localStorage only; the pages work without JS.
 */
(function(){
  'use strict';

  var STORAGE_KEY = 'devfixtools.knowledge.v1';

  function load(){
    try {
      var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {known: s.known || {}, topics: s.topics || {}};
    } catch (e) { return {known:{}, topics:{}}; }
  }
  function save(store){
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (e) { /* storage unavailable */ }
  }

  var store = load();
  var main = document.querySelector('main.kp-main');

  // ---------- index page: progress per topic ----------
  if (!main){
    document.querySelectorAll('.kp-grid .grid-card').forEach(function(card){
      var slug = card.getAttribute('href').split('/')[2];
      var t = store.topics[slug];
      if (t && t.known){
        var meta = card.querySelector('.kp-card-meta');
        meta.innerHTML += ' · <span class="kp-known-inline">' + t.known + '/' + t.total + ' known</span>';
      }
    });
    return;
  }

  // ---------- topic page ----------
  var slug = main.getAttribute('data-topic');
  var boxes = Array.prototype.slice.call(main.querySelectorAll('input[data-kp]'));
  var cards = Array.prototype.slice.call(main.querySelectorAll('.kp-card'));
  var search = document.getElementById('kpSearch');
  var hideBtn = document.getElementById('kpHideKnown');
  var resetBtn = document.getElementById('kpReset');
  var knownLabel = document.getElementById('kpKnown');
  var empty = document.getElementById('kpEmpty');
  var levelSel = document.getElementById('kpLevel');
  var tagSel = document.getElementById('kpTag');
  var hideKnown = false;

  // Paginated topic pages only hold some of the topic's checkboxes, so topic-wide progress
  // counts stored ticks for every key in the topic (essentials + all its questions).
  var qids = (main.getAttribute('data-qids') || '').split(',').filter(Boolean);
  var topicTotal = Number(main.getAttribute('data-total')) || boxes.length;
  function inTopic(key){
    if (key.indexOf(slug + ':e') === 0) return true;
    var m = /^q(\d+):/.exec(key);
    return !!m && qids.indexOf(m[1]) !== -1;
  }
  function topicKnown(){
    if (!qids.length) return null;
    var n = 0;
    for (var key in store.known) if (store.known[key] && inTopic(key)) n++;
    return n;
  }

  boxes.forEach(function(cb){
    cb.checked = !!store.known[cb.getAttribute('data-kp')];
    cb.closest('.kp-item').classList.toggle('is-known', cb.checked);
    cb.addEventListener('change', function(){
      var key = cb.getAttribute('data-kp');
      if (cb.checked) store.known[key] = true; else delete store.known[key];
      cb.closest('.kp-item').classList.toggle('is-known', cb.checked);
      update();
    });
  });

  function update(){
    var known = 0;
    cards.forEach(function(card){
      var items = card.querySelectorAll('input[data-kp]');
      var k = 0;
      items.forEach(function(cb){ if (cb.checked) k++; });
      known += k;
      var badge = card.querySelector('.kp-progress');
      if (badge){
        badge.textContent = k + '/' + items.length;
        badge.classList.toggle('is-done', k === items.length);
      }
    });
    var all = topicKnown();
    if (all === null) all = known; else topicTotal = Math.max(topicTotal, all);
    knownLabel.textContent = all ? all + ' of ' + topicTotal + ' known' : '';
    store.topics[slug] = {known: all, total: topicTotal};
    save(store);
    filter();
  }

  function filter(){
    var term = search.value.trim().toLowerCase();
    var level = levelSel ? levelSel.value : '', tag = tagSel ? tagSel.value : '';
    var anyVisible = false;
    cards.forEach(function(card){
      // Level and tag menus apply to question cards; the essentials card has neither, so it hides.
      if ((level && card.getAttribute('data-level') !== level) ||
          (tag && (' ' + (card.getAttribute('data-tags') || '') + ' ').indexOf(' ' + tag + ' ') === -1)){
        card.hidden = true;
        return;
      }
      var cardMatch = term && (card.getAttribute('data-search') || '').indexOf(term) !== -1;
      var visible = 0;
      card.querySelectorAll('.kp-item').forEach(function(li){
        var match = !term || cardMatch || li.getAttribute('data-search').indexOf(term) !== -1;
        var hide = !match || (hideKnown && li.classList.contains('is-known'));
        li.hidden = hide;
        if (!hide) visible++;
      });
      card.hidden = visible === 0;
      if (visible) anyVisible = true;
    });
    // Hide level headings with no visible cards under them.
    main.querySelectorAll('.kp-level-head').forEach(function(head){
      var el = head.nextElementSibling, shown = false;
      while (el && el.classList.contains('kp-card')){ if (!el.hidden) shown = true; el = el.nextElementSibling; }
      head.hidden = !shown;
    });
    empty.hidden = anyVisible;
  }

  search.addEventListener('input', filter);
  if (levelSel) levelSel.addEventListener('change', filter);
  if (tagSel) tagSel.addEventListener('change', filter);

  hideBtn.addEventListener('click', function(){
    hideKnown = !hideKnown;
    hideBtn.setAttribute('aria-pressed', String(hideKnown));
    hideBtn.textContent = hideKnown ? 'Show known' : 'Hide known';
    filter();
  });

  // Two-step reset so a stray click can't wipe progress.
  var resetArmed = false, resetTimer = null;
  resetBtn.addEventListener('click', function(){
    if (!resetArmed){
      resetArmed = true;
      resetBtn.textContent = 'Click again to reset';
      resetTimer = setTimeout(function(){ resetArmed = false; resetBtn.textContent = 'Reset ticks'; }, 3000);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    resetBtn.textContent = 'Reset ticks';
    // Clears the whole topic, including ticks on its other pages.
    Object.keys(store.known).forEach(function(key){ if (inTopic(key)) delete store.known[key]; });
    boxes.forEach(function(cb){
      cb.checked = false;
      delete store.known[cb.getAttribute('data-kp')];
      cb.closest('.kp-item').classList.remove('is-known');
    });
    update();
  });

  update();
})();
