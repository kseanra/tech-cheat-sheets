#!/usr/bin/env python3
"""Generates the /challenges/ section: an index page plus one page per code challenge.

Source: assets/data/code-challenges.json. Each challenge is either
  kind "output"  "What does this code print?"
  kind "bug"     "Find the bug"
with a code snippet, a short answer, an explanation (HTML), an optional fixed version,
a one-line takeaway and related links. The answer is in the page's HTML inside a
<details> element, so it is crawlable and works without JavaScript; the reader opens it
with a click. assets/js/challenges.js adds the index filters and remembers which answers
you have opened (localStorage).

It also writes worker/challenge-links.ts, which maps interview question ids to the
challenges that link to them, so question pages can link back.

After editing the JSON, run from the repo root:

    python3 scripts/build_challenges.py

New challenges also need a line in sitemap.xml and assets/js/site-search.js
(the script prints the lines that are missing).
"""
import html
import json
import re
from pathlib import Path

from seo_meta import apply as apply_seo

ROOT = Path(__file__).resolve().parent.parent
CHALLENGES = json.loads((ROOT / "assets/data/code-challenges.json").read_text(encoding="utf-8"))
TAG_LIST = json.loads((ROOT / "assets/data/question-tags.json").read_text(encoding="utf-8"))
TAG_LABELS = {t["slug"]: t["label"] for t in TAG_LIST}
OUT = ROOT / "challenges"
SITE = "https://www.kaden.co.nz"
LEVELS = ["Junior", "Mid", "Senior"]

# Topic slug -> (label, page that has the topic's questions or reference). Order = display order.
TOPICS = {
    "csharp-dotnet": ("C# / .NET", "/interview/?topic=csharp-dotnet#question-bank"),
    "aspnet-core": ("ASP.NET Core", "/interview/?topic=aspnet-core#question-bank"),
    "ef-core": ("EF Core", "/interview/?topic=ef-core#question-bank"),
    "sql-server": ("SQL Server", "/interview/?topic=sql-server#question-bank"),
    "javascript": ("JavaScript", "/guides/javascript/"),
    "typescript": ("TypeScript", "/interview/?topic=typescript#question-bank"),
    "react": ("React", "/interview/?topic=react#question-bank"),
}
KINDS = {"output": "What does it print?", "bug": "Find the bug"}
LANG_LABEL = {"csharp": "C#", "sql": "SQL", "javascript": "JavaScript", "typescript": "TypeScript", "jsx": "React (JSX)"}

esc = lambda s: html.escape(s, quote=True)  # noqa: E731


def check() -> None:
    seen = set()
    for c in CHALLENGES:
        s = c["slug"]
        assert re.fullmatch(r"[a-z0-9-]+", s), s
        assert s not in seen, f"duplicate slug {s}"
        seen.add(s)
        assert c["kind"] in KINDS, f"{s}: kind"
        assert c["topic"] in TOPICS, f"{s}: unknown topic {c['topic']}"
        assert c["level"] in LEVELS, f"{s}: level"
        assert c["lang"] in LANG_LABEL, f"{s}: lang"
        for t in c["tags"]:
            assert t in TAG_LABELS, f"{s}: unknown tag {t} (see assets/data/question-tags.json)"
        words = len(re.sub(r"<[^>]+>", " ", c["explanation"]).split())
        assert words >= 150, f"{s}: explanation is only {words} words (keep them substantive)"


def ordered() -> list:
    topic_order = list(TOPICS)
    return sorted(CHALLENGES, key=lambda c: (topic_order.index(c["topic"]), LEVELS.index(c["level"])))


HEAD = """<!DOCTYPE html>
<html lang="en">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-HBXSY1GFYT"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){{dataLayer.push(arguments);}}
  gtag('js', new Date());
  gtag('config', 'G-HBXSY1GFYT');
</script>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3830116872007511"
     crossorigin="anonymous"></script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title}</title>
<meta name="description" content="{description}">
<link rel="canonical" href="{canonical}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/main.css">
<script>try{{var t=localStorage.getItem('devprep.theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
</head>
<body>

<div id="site-header"></div>

<div class="shell">
"""

FOOT = """  <aside class="ad-rail">
    <span class="ad-label">Advertisement</span>
    <ins class="adsbygoogle"
         style="display:block"
         data-ad-client="ca-pub-3830116872007511"
         data-ad-slot="1171484549"
         data-ad-format="auto"
         data-full-width-responsive="true"></ins>
  </aside>
</div>

<div id="site-footer"></div>

<script src="/assets/js/site-search.js"></script>
<script src="/assets/js/chrome.js"></script>
<script src="/assets/js/challenges.js"></script>
</body>
</html>
"""


def sidebar(active: str | None) -> str:
    lines = ['  <nav class="sidebar" id="tabs">', '    <div class="eyebrow">Code challenges</div>',
             f'    <a class="tab-btn{" active" if active is None else ""}" href="/challenges/">all challenges</a>']
    by_topic = {}
    for c in ordered():
        by_topic.setdefault(c["topic"], []).append(c)
    for topic, items in by_topic.items():
        lines.append(f'    <div class="eyebrow cc-side-head">{esc(TOPICS[topic][0])}</div>')
        for c in items:
            on = " active" if c["slug"] == active else ""
            lines.append(f'    <a class="tab-btn{on}" href="/challenges/{c["slug"]}/" data-cc-slug="{c["slug"]}">{esc(c["title"])}</a>')
    lines.append("  </nav>")
    return "\n".join(lines)


def tag_chips(tags: list) -> str:
    return "".join(f'<a class="it-tag" href="/interview/?tag={t}#question-bank">{esc(TAG_LABELS[t])}</a>' for t in tags)


def code_block(code: str, lang: str) -> str:
    return f'<pre class="it-code cc-code" data-lang="{esc(LANG_LABEL[lang])}"><code>{esc(code)}</code></pre>'


def page_title(c: dict) -> str:
    """<= 70 characters, no brand suffix (same rule as the compare pages)."""
    label = TOPICS[c["topic"]][0]
    for title in (f"{c['title']}: {label} Code Challenge", f"{c['title']} ({label} challenge)", f"{c['title']} ({label})", c["title"]):
        if len(title) <= 70:
            return title
    return c["title"][:70]


def challenge_page(c: dict, prev: dict | None, nxt: dict | None) -> str:
    topic_label, topic_href = TOPICS[c["topic"]]
    kind_label = KINDS[c["kind"]]
    desc = f"{c['level']}-level {topic_label} code challenge ({kind_label.lower().rstrip('?')}). {c['summary']} Answer and explanation included."
    if len(desc) > 160:
        desc = f"{topic_label} code challenge: {c['summary']}"
    head = HEAD.format(title=esc(page_title(c)), description=esc(desc), canonical=f"{SITE}/challenges/{c['slug']}/")
    fix_head = "The fix" if c["kind"] == "bug" else "How to get the result you might have expected"
    fix = f"""
        <h2>{fix_head}</h2>
        {code_block(c['fix'], c['lang'])}""" if c.get("fix") else ""
    related = "".join(f'<li><a href="{esc(h)}">{esc(t)}</a></li>' for t, h in c.get("related", []))
    related_block = f"""
    <div class="prose cc-related">
      <h2>Related reading</h2>
      <ul>{related}</ul>
    </div>""" if related else ""
    pager_prev = f'<a href="/challenges/{prev["slug"]}/">← {esc(prev["title"])}</a>' if prev else "<span></span>"
    pager_next = f'<a href="/challenges/{nxt["slug"]}/">{esc(nxt["title"])} →</a>' if nxt else "<span></span>"
    body = f"""{head}{sidebar(c['slug'])}

  <main>
    <div class="eyebrow-crumb"><a href="/">home</a> / <a href="/challenges/">challenges</a> / {c['slug']}</div>
    <p class="section-sub cc-meta"><span class="it-badge level-{c['level'].lower()}">{c['level']}</span> <span class="cc-kind cc-kind-{c['kind']}">{kind_label}</span> <span class="it-q-meta"><a href="{topic_href}">{esc(topic_label)}</a></span> <span class="it-tag-row">{tag_chips(c['tags'])}</span></p>
    <h1 class="section-head">{esc(c['title'])}</h1>
    <p class="section-sub">{esc(c['summary'])}</p>

    <article class="cc-challenge" data-cc-slug="{c['slug']}">
      <p class="cc-prompt">{esc(c['prompt'])}</p>
      {code_block(c['code'], c['lang'])}
      <p class="cc-hint it-muted">Decide on your answer before you open it. Saying it out loud, as you would in an interview, is good practice.</p>

      <details class="cc-reveal" id="answer">
        <summary><span class="cc-reveal-closed">Show the answer</span><span class="cc-reveal-open">Hide the answer</span></summary>
        <div class="cc-answer-short"><span class="cc-answer-label">Answer</span> {c['answer']}</div>
        <div class="prose cc-explain">
        <h2>Why</h2>
{c['explanation'].strip()}{fix}
        <p class="cc-takeaway"><b>Remember:</b> {esc(c['takeaway'])}</p>
        </div>
      </details>
    </article>
{related_block}
    <div class="kp-actions">
      {f'<a class="btn primary" href="/challenges/{nxt["slug"]}/">Next challenge →</a>' if nxt else '<a class="btn primary" href="/challenges/">All challenges</a>'}
      <a class="btn" href="/challenges/?topic={c['topic']}">More {esc(topic_label)} challenges</a>
      <a class="btn" href="{topic_href}">{"JavaScript guide" if c['topic'] == 'javascript' else f"Practise {esc(topic_label)} questions"}</a>
    </div>
    <nav class="kp-pager" aria-label="Other challenges">{pager_prev}{pager_next}</nav>
  </main>

{FOOT}"""
    return body


def index_page() -> str:
    items = ordered()
    head = HEAD.format(
        title="Code Challenges: What Does It Print? Find the Bug | Kaden&#x27;s DevPrep Hub",
        description=esc("Short C#, ASP.NET Core, EF Core, SQL, JavaScript, TypeScript and React code challenges: predict the output or find the bug, then reveal a full explanation."),
        canonical=f"{SITE}/challenges/",
    )
    kinds = "".join(
        f'<button type="button" class="it-chip{" is-on" if k == "" else ""}" data-cc-kind="{k}" aria-pressed="{"true" if k == "" else "false"}">{esc(v)} <span class="it-chip-count">{sum(1 for c in items if not k or c["kind"] == k)}</span></button>'
        for k, v in [("", "All"), *KINDS.items()])
    topics = "".join(f'<option value="{t}">{esc(lbl)}</option>' for t, (lbl, _) in TOPICS.items() if any(c["topic"] == t for c in items))
    levels = "".join(f"<option>{l}</option>" for l in LEVELS)
    used_tags = [t for t in TAG_LIST if any(t["slug"] in c["tags"] for c in items)]
    tags = "".join(f'<option value="{t["slug"]}">{esc(t["label"])}</option>' for t in used_tags)
    cards = []
    for c in items:
        cards.append(f"""      <a class="grid-card cc-card" href="/challenges/{c['slug']}/" data-cc-slug="{c['slug']}" data-kind="{c['kind']}" data-topic="{c['topic']}" data-level="{c['level']}" data-tags="{' '.join(c['tags'])}">
        <span class="g-badge live level-{c['level'].lower()}">{c['level'].lower()}</span>
        <div class="g-title">{esc(c['title'])}</div>
        <div class="g-desc">{esc(c['summary'])}</div>
        <div class="kp-card-meta">{esc(TOPICS[c['topic']][0])} · <span class="cc-kind-text cc-kind-{c['kind']}">{KINDS[c['kind']]}</span><span class="cc-seen" hidden> · answer seen ✓</span></div>
      </a>""")
    n_out = sum(1 for c in items if c["kind"] == "output")
    n_bug = len(items) - n_out
    return f"""{head}{sidebar(None)}

  <main>
    <div class="eyebrow-crumb"><a href="/">home</a> / challenges</div>
    <h1 class="section-head">Code challenges: what does it print? Find the bug.</h1>
    <p class="section-sub">{len(items)} short snippets from real interviews and real production bugs: {n_out} where you predict the output and {n_bug} where you spot what is wrong. Each answer is hidden until you click, with an explanation and a fix.</p>

    <div class="prose kp-index-prose">
      <p>Interviewers love small code snippets because they show quickly whether you understand how a language actually behaves, not just
      what its keywords are called. A closure that captures the wrong variable, a LINQ query that runs later than you think, middleware in
      the wrong order or a React state update that reads a stale value: each one fits in a dozen lines, and each one has caused real outages.</p>
      <p>Read the code, decide on your answer, then open it. Every explanation walks through <b>why</b> the code behaves the way it does,
      shows the corrected version, and links to the related questions in the <a href="/interview/">interview question bank</a> and the
      <a href="/compare/">comparison pages</a>, so you can turn a puzzle into a full interview answer.</p>
    </div>

    <section class="cc-filters" aria-label="Filter challenges">
      <div class="it-chips" role="group" aria-label="Challenge type">{kinds}</div>
      <div class="cc-selects">
        <label for="ccTopic" class="sr-only">Filter by topic</label>
        <select id="ccTopic" class="it-select"><option value="">All topics</option>{topics}</select>
        <label for="ccLevel" class="sr-only">Filter by level</label>
        <select id="ccLevel" class="it-select"><option value="">All levels</option>{levels}</select>
        <label for="ccTag" class="sr-only">Filter by tag</label>
        <select id="ccTag" class="it-select"><option value="">All tags</option>{tags}</select>
      </div>
      <p class="it-muted cc-status" id="ccStatus" aria-live="polite"></p>
    </section>

    <div class="grid kp-grid" id="ccGrid">
{chr(10).join(cards)}
    </div>
    <p class="it-muted" id="ccEmpty" hidden>No challenges match these filters yet. <button type="button" class="it-link" id="ccClear">Clear the filters</button></p>

    <div class="prose">
      <h2>How to practise with code challenges</h2>
      <p>Treat each snippet like a whiteboard question. Before you open the answer, say what the code does line by line and commit to an
      answer. In an interview, explaining your reasoning out loud matters more than getting the exact output right: "a lambda captures the
      variable, not its value, so by the time it runs the loop has finished" earns credit even if you miscount.</p>
      <p>For the <b>find the bug</b> challenges, describe the symptom a user or an on-call engineer would see, not only the line that is wrong.
      "Under load the API throws socket errors" or "users sometimes see the previous profile" is how these bugs arrive in real life, and
      interviewers often start from the symptom and ask you to work backwards.</p>
      <p>Your browser remembers which answers you have opened, so you can see at a glance which challenges are left. Nothing is uploaded.
      When you get one wrong, read the linked interview question and try the <a href="/interview/flashcards/">flashcards</a> for that topic.</p>
    </div>
  </main>

{FOOT}"""


def worker_links() -> str:
    links: dict[int, list] = {}
    for c in ordered():
        for _, href in c.get("related", []):
            m = re.fullmatch(r"/interview/q/(\d+)/", href)
            if m:
                links.setdefault(int(m.group(1)), []).append([c["slug"], c["title"]])
    rows = "\n".join(f"  {k}: {json.dumps(v, ensure_ascii=False)}," for k, v in sorted(links.items()))
    return ("// Generated by scripts/build_challenges.py from assets/data/code-challenges.json. Do not edit by hand.\n"
            "/** Interview question id -> code challenges that cover it: [slug, title]. */\n"
            f"export const CHALLENGE_LINKS: Record<number, [string, string][]> = {{\n{rows}\n}};\n")


def main() -> None:
    check()
    items = ordered()
    OUT.mkdir(exist_ok=True)
    (OUT / "index.html").write_text(apply_seo(index_page(), "challenges"), encoding="utf-8")
    for i, c in enumerate(items):
        d = OUT / c["slug"]
        d.mkdir(exist_ok=True)
        page = challenge_page(c, items[i - 1] if i else None, items[i + 1] if i + 1 < len(items) else None)
        (d / "index.html").write_text(apply_seo(page, f"challenges/{c['slug']}"), encoding="utf-8")
    keep = {c["slug"] for c in items}
    for d in OUT.iterdir():
        if d.is_dir() and d.name not in keep:
            print(f"note: challenges/{d.name}/ is not in the JSON any more; delete it if that is intended")
    (ROOT / "worker" / "challenge-links.ts").write_text(worker_links(), encoding="utf-8")

    sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    search = (ROOT / "assets/js/site-search.js").read_text(encoding="utf-8")
    for url in ["/challenges/"] + [f"/challenges/{c['slug']}/" for c in items]:
        if f"<loc>{SITE}{url}</loc>" not in sitemap:
            print(f"sitemap.xml is missing: <url><loc>{SITE}{url}</loc></url>")
        if f"url:'{url}'" not in search:
            print(f"site-search.js is missing {url}")
    print(f"wrote {len(items)} challenge pages + index")


if __name__ == "__main__":
    main()
