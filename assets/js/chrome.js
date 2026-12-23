(function(){
  // AdSense — only pushes into ad slots that actually have a rendered width,
  // avoiding "No slot size for availableWidth=0" when .ad-rail is display:none
  // (below the 1100px breakpoint where the sidebar rail is hidden).
  var adsLoader = document.createElement('script');
  adsLoader.src = '/assets/js/ads.js';
  document.head.appendChild(adsLoader);

  // Left navigation rail (a top bar with a menu button on small screens).
  // Icons are inline stroke SVGs so they follow the text colour.
  var ICONS = {
    home:'<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
    interview:'<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
    knowledge:'<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M9 7h6"/>',
    flashcards:'<rect x="3" y="7" width="14" height="12" rx="2"/><path d="M7 7V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2"/>',
    top:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 5l1-1v4M4 11h2l-2 3h2M4 17h2v3H4"/>',
    practical:'<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m13 5-2 14"/>',
    challenges:'<path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1"/><path d="M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1"/><path d="M12 8v5M12 16.5v.5"/>',
    compare:'<path d="M12 3v18"/><path d="M4 7h5v10H4z"/><path d="M15 7h5v10h-5z"/>',
    tools:'<path d="M14 6a4 4 0 0 0 5 5l-8 8a2 2 0 0 1-3-3z"/>',
    guides:'<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>',
    errors:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>'
  };
  var SECTIONS = [
    {label:'Home',            href:'/',                    icon:'home'},
    {label:'Interview',       href:'/interview/',          icon:'interview'},
    {label:'Top questions',   href:'/interview/top-questions/', icon:'top'},
    {label:'Flashcards',      href:'/interview/flashcards/', icon:'flashcards'},
    {label:'Knowledge',       href:'/knowledge/',          icon:'knowledge'},
    {label:'Practical tests', href:'/interview/practical/', icon:'practical'},
    {label:'Code challenges', href:'/challenges/',         icon:'challenges'},
    {label:'Comparisons',     href:'/compare/',            icon:'compare'}
  ];
  var MORE = [
    {label:'Tools',  href:'/tools/',  icon:'tools'},
    {label:'Guides', href:'/guides/', icon:'guides'},
    {label:'Errors', href:'/errors/', icon:'errors'}
  ];

  // Technical lists sit under Top questions: /interview/technical-questions/ and /interview/<name>-interview-questions/.
  var TOP_LIST = /^\/interview\/(technical-questions|[a-z0-9-]+-interview-questions)\//;

  function isActive(path, href){
    if (href === '/interview/top-questions/' && TOP_LIST.test(path)) return true;
    if (href === '/') return path === '/' || path === '/index.html';
    if (href === '/interview/' && (path.indexOf('/interview/practical/') === 0 || path.indexOf('/interview/flashcards/') === 0 || path.indexOf('/interview/top-questions/') === 0 || TOP_LIST.test(path))) return false;
    return path.indexOf(href) === 0;
  }

  function icon(name){
    return '<svg class="rail-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  function links(list, path){
    return list.map(function(s){
      var on = isActive(path, s.href);
      return '<a href="' + s.href + '"' + (on ? ' class="active" aria-current="page"' : '') + '>' + icon(s.icon) + '<span>' + s.label + '</span></a>';
    }).join('');
  }

  function buildHeader(){
    var path = window.location.pathname;
    return (
      '<header class="app-rail" id="appRail">' +
        '<div class="rail-top">' +
          '<a class="rail-brand" href="/"><img src="/assets/img/logo-mark.svg" width="36" height="36" alt=""><span><b>Kaden\'s</b>DevPrep Hub</span></a>' +
          '<button type="button" class="rail-toggle" id="railToggle" aria-expanded="false" aria-controls="railDrawer" aria-label="Menu">' +
            '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="rail-drawer" id="railDrawer">' +
          '<div class="rail-search grepbar">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>' +
            '<label for="siteSearch" class="sr-only">Search the site</label>' +
            '<input type="text" id="siteSearch" placeholder="Search  /" autocomplete="off">' +
            '<div class="search-results hidden" id="siteSearchResults"></div>' +
          '</div>' +
          '<nav class="rail-nav" aria-label="Main">' + links(SECTIONS, path) + '</nav>' +
          '<div class="rail-label">Resources</div>' +
          '<nav class="rail-nav rail-nav-more" aria-label="Resources">' + links(MORE, path) + '</nav>' +
          '<button type="button" class="theme-toggle" id="themeToggle">' +
            '<svg class="rail-icon icon-moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>' +
            '<svg class="rail-icon icon-sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
            '<span id="themeToggleLabel">Theme</span>' +
          '</button>' +
        '</div>' +
      '</header>'
    );
  }

  function buildFooter(){
    return (
      '<footer class="site-footer">' +
        '<span>Kaden\'s DevPrep Hub &mdash; interview practice &amp; knowledge points for developers</span>' +
        '<span class="foot-links">' +
          '<a href="/about/">about</a>' +
          '<a href="/contact/">contact</a>' +
          '<a href="/privacy/">privacy</a>' +
          '<a href="/terms/">terms</a>' +
          '<a href="/cookie-policy/">cookies</a>' +
        '</span>' +
      '</footer>'
    );
  }

  function mount(id, html){
    var el = document.getElementById(id);
    if (el) el.outerHTML = html;
  }

  mount('site-header', buildHeader());
  mount('site-footer', buildFooter());

  // ---- dark / light theme: an explicit choice is saved; otherwise the system setting wins ----
  // (The <head> of every page applies a saved choice before first paint, so there is no flash.)
  var THEME_KEY = 'devprep.theme';
  var systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function currentTheme(){
    return document.documentElement.getAttribute('data-theme') || (systemLight && systemLight.matches ? 'light' : 'dark');
  }
  function labelTheme(){
    var label = document.getElementById('themeToggleLabel');
    var btn = document.getElementById('themeToggle');
    if (!label || !btn) return;
    var next = currentTheme() === 'light' ? 'dark' : 'light';
    label.textContent = next === 'light' ? 'Light mode' : 'Dark mode';
    btn.setAttribute('aria-label', 'Switch to ' + next + ' mode');
  }
  var themeToggle = document.getElementById('themeToggle');
  if (themeToggle) themeToggle.addEventListener('click', function(){
    var next = currentTheme() === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode: applies to this page only */ }
    labelTheme();
  });
  if (systemLight && systemLight.addEventListener) systemLight.addEventListener('change', labelTheme);
  labelTheme();

  var railToggle = document.getElementById('railToggle');
  if (railToggle) railToggle.addEventListener('click', function(){
    var open = document.body.classList.toggle('rail-open');
    railToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  // ---- sitewide search dropdown (uses SITE_INDEX from site-search.js) ----
  var input = document.getElementById('siteSearch');
  var results = document.getElementById('siteSearchResults');
  if (input && results && window.SITE_INDEX){
    var activeIdx = -1;
    var currentMatches = [];
    // Suggestions shown when the search box is focused but still empty, so a
    // developer sees useful shortcuts immediately instead of a blank dropdown.
    // Interview prep comes first, then the most-used tools.
    var FIRST = {interview:0, knowledge:1};
    var POPULAR = window.SITE_INDEX.filter(function(item){ return item.popular; })
      .map(function(item, i){ return {item:item, rank:(item.category in FIRST ? FIRST[item.category] : 2), i:i}; })
      .sort(function(a, b){ return a.rank - b.rank || a.i - b.i; })
      .map(function(x){ return x.item; })
      .slice(0, 6);

    function renderMatches(matches, label, emptyMessage){
      currentMatches = matches;
      if (!matches.length){
        results.innerHTML = '<div class="r-empty">' + emptyMessage + '</div>';
      } else {
        var head = label ? '<div class="r-section-label">' + label + '</div>' : '';
        results.innerHTML = head + matches.map(function(item, i){
          return '<a href="' + item.url + '" data-idx="' + i + '"><span class="r-cat">' + item.category + '</span><span>' + item.title + '</span></a>';
        }).join('');
      }
      activeIdx = -1;
      results.classList.remove('hidden');
    }

    function render(term){
      if (!term){
        if (!POPULAR.length){
          results.classList.add('hidden');
          results.innerHTML = '';
          activeIdx = -1;
          return;
        }
        renderMatches(POPULAR, 'Popular', 'no matches');
        return;
      }
      var t = term.toLowerCase();
      var matches = window.SITE_INDEX.filter(function(item){
        return (item.title + ' ' + item.keywords + ' ' + item.category).toLowerCase().indexOf(t) !== -1;
      }).slice(0, 8);
      renderMatches(matches, null, 'no matches for "' + term + '"');
    }

    input.addEventListener('input', function(){ render(input.value.trim()); });
    input.addEventListener('focus', function(){ render(input.value.trim()); });

    input.addEventListener('keydown', function(e){
      var links = results.querySelectorAll('a');
      if (!links.length) return;
      if (e.key === 'ArrowDown'){
        e.preventDefault();
        activeIdx = Math.min(activeIdx + 1, links.length - 1);
      } else if (e.key === 'ArrowUp'){
        e.preventDefault();
        activeIdx = Math.max(activeIdx - 1, 0);
      } else if (e.key === 'Enter'){
        if (activeIdx >= 0 && links[activeIdx]){
          window.location.href = links[activeIdx].getAttribute('href');
        }
        return;
      } else {
        return;
      }
      links.forEach(function(l, i){ l.classList.toggle('active-result', i === activeIdx); });
    });

    document.addEventListener('click', function(e){
      if (e.target !== input && !results.contains(e.target)){
        results.classList.add('hidden');
      }
    });

    document.addEventListener('keydown', function(e){
      var el = document.activeElement;
      var typing = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      if (e.key === '/' && !typing){
        e.preventDefault();
        input.focus();
      }
    });
  }
})();
