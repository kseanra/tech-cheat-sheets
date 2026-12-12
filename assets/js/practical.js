/* Practical test pages: copy the clone command, and a countdown timer kept in localStorage
   so a page reload doesn't reset it. */
(function () {
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var source = document.querySelector(btn.getAttribute('data-copy'));
      if (!source || !navigator.clipboard) return;
      navigator.clipboard.writeText(source.textContent.trim()).then(function () {
        btn.textContent = 'copied';
        btn.classList.add('copied');
        setTimeout(function () { btn.textContent = 'copy'; btn.classList.remove('copied'); }, 1500);
      });
    });
  });

  var box = document.querySelector('.pt-timer');
  if (!box) return;
  var total = Number(box.getAttribute('data-minutes') || 60) * 60 * 1000;
  var key = 'devfix-practical-timer:' + box.getAttribute('data-key');
  var display = box.querySelector('.pt-time');
  var startBtn = box.querySelector('[data-timer="start"]');
  var resetBtn = box.querySelector('[data-timer="reset"]');
  var tick = null;

  // Stored state: { endsAt } while running, { left } while paused.
  function load() {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; }
  }
  function save(state) {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }
  function remaining(state) {
    if (state.endsAt) return Math.max(0, state.endsAt - Date.now());
    return state.left !== undefined ? state.left : total;
  }
  function format(ms) {
    var s = Math.ceil(ms / 1000);
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function render() {
    var state = load();
    var left = remaining(state);
    display.textContent = left === 0 ? "time's up" : format(left);
    box.classList.toggle('done', left === 0);
    startBtn.textContent = state.endsAt ? 'pause' : (left < total ? 'resume' : 'start timer');
    if (state.endsAt && left > 0 && !tick) tick = setInterval(render, 250);
    if ((!state.endsAt || left === 0) && tick) { clearInterval(tick); tick = null; }
  }

  startBtn.addEventListener('click', function () {
    var state = load();
    var left = remaining(state);
    if (state.endsAt) save({ left: left });
    else if (left > 0) save({ endsAt: Date.now() + left });
    render();
  });
  resetBtn.addEventListener('click', function () {
    try { localStorage.removeItem(key); } catch (e) { /* private mode */ }
    render();
  });
  render();
})();
