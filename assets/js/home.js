/* Home page dashboard — fills in progress that is saved in this browser:
 *   - the unfinished (or last) mock interview, from interview.js
 *   - questions ever scored in a mock interview, from interview.js
 *   - knowledge points ticked per topic, from knowledge.js
 * Without JS (or with no saved progress) the page shows its "start here" content.
 */
(function(){
  'use strict';

  var RING = 94.25;   // circumference of the r=15 progress rings

  function read(key){
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }
  function $(id){ return document.getElementById(id); }
  function plain(text){ return String(text).replace(/`/g, '').replace(/\*\*/g, ''); }

  var session = read('devfixtools.interview.session.v1');
  var practised = read('devprep.practised.v1') || {};
  var knowledge = read('devfixtools.knowledge.v1') || {};
  var known = knowledge.known || {};
  var topicProgress = knowledge.topics || {};

  var practisedCount = Object.keys(practised).length;
  var knownCount = Object.keys(known).filter(function(k){ return known[k]; }).length;
  var startedTopics = Object.keys(topicProgress).filter(function(s){ return topicProgress[s] && topicProgress[s].known; });

  $('dashPractised').textContent = practisedCount;
  $('dashKnown').textContent = knownCount;
  $('dashKnownTopics').textContent = 'in ' + startedTopics.length + ' topic' + (startedTopics.length === 1 ? '' : 's');

  if (practisedCount || knownCount || session){
    $('dashKicker').textContent = 'Welcome back';
    $('dashTitle').textContent = 'Ready for today’s practice?';
  }

  // ---- continue card ----
  if (session && session.ids && session.ids.length){
    var total = session.ids.length;
    var results = session.results || {};
    var scored = session.ids.filter(function(id){ return results[id] && results[id].score !== null; });
    var bar = $('dashContinueBar');
    bar.hidden = false;
    bar.firstChild.style.width = Math.round(scored.length / total * 100) + '%';
    var topics = [];
    (session.questions || []).forEach(function(q){ if (topics.indexOf(q.topic) === -1) topics.push(q.topic); });
    var topicText = topics.length > 2 ? topics.length + ' topics' : topics.join(' and ');

    if (!session.finishedAt){
      var current = (session.questions || [])[session.index];
      $('dashContinueLabel').textContent = 'Continue where you left off';
      $('dashContinueTitle').textContent = 'Mock interview' + (topicText ? ': ' + topicText : '');
      $('dashContinueText').textContent = 'Question ' + (session.index + 1) + ' of ' + total +
        (current ? ' · ' + plain(current.question) : '');
      $('dashContinueMain').textContent = 'Resume →';
      $('dashContinueMain').href = '/interview/?resume=1';
      $('dashContinueAlt').textContent = 'Start a new one';
      $('dashContinueAlt').href = '/interview/#itApp';
    } else {
      var points = scored.reduce(function(s, id){ return s + results[id].score; }, 0);
      var pct = scored.length ? Math.round(points / (scored.length * 2) * 100) : 0;
      $('dashContinueLabel').textContent = 'Your last mock interview';
      $('dashContinueTitle').textContent = pct + '% on ' + (topicText || 'your last session');
      $('dashContinueText').textContent = scored.length + ' of ' + total + ' questions scored. Review the answers you missed, or start a new session.';
      $('dashContinueMain').textContent = 'Start a new session →';
      $('dashContinueMain').href = '/interview/#itApp';
      $('dashContinueAlt').textContent = 'View results';
      $('dashContinueAlt').href = '/interview/?resume=1';
    }
  }

  // ---- topic rings: knowledge points known per topic ----
  document.querySelectorAll('.dash-topic[data-slug]').forEach(function(card){
    var t = topicProgress[card.getAttribute('data-slug')];
    if (!t || !t.total) return;
    var share = Math.min(1, (t.known || 0) / t.total);
    card.querySelector('.ring-fg').setAttribute('stroke-dasharray', (share * RING).toFixed(2) + ' ' + RING);
    card.querySelector('.dash-topic-meta').textContent = t.known + ' of ' + t.total + ' points known';
  });
})();
