#!/usr/bin/env python3
"""Regenerates the static question bank in interview/index.html.

The interview page has two views of the same data:
  * the interactive runner (assets/js/interview/interview.js), which fetches
    assets/data/interview-questions.json at runtime, and
  * a static, crawlable list of every question with its model answer, written
    between the QUESTION-BANK markers in interview/index.html.

After editing assets/data/interview-questions.json, run from the repo root:

    python3 scripts/build_interview_bank.py

It also rewrites the topic cards on the home page (between the HOME-TOPICS
markers in index.html) and the question total shown there.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "assets" / "data" / "interview-questions.json"
PAGE = ROOT / "interview" / "index.html"
START = re.compile(r"<!-- QUESTION-BANK:START[^>]*-->")
END = "<!-- QUESTION-BANK:END -->"
TAGS = ROOT / "assets" / "data" / "question-tags.json"
LEVELS = ["Junior", "Mid", "Senior"]
HOME = ROOT / "index.html"
TOPICS = ROOT / "assets" / "data" / "knowledge-topics.json"
HOME_START = re.compile(r"<!-- HOME-TOPICS:START[^>]*-->")
HOME_END = "<!-- HOME-TOPICS:END -->"
CORE = {"csharp-dotnet", "aspnet-core", "react", "typescript"}
RING = ('<svg class="dash-ring" width="46" height="46" viewBox="0 0 36 36" aria-hidden="true">'
        '<circle class="ring-bg" cx="18" cy="18" r="15" fill="none" stroke-width="4"/>'
        '<circle class="ring-fg" cx="18" cy="18" r="15" fill="none" stroke-width="4" stroke-linecap="round" '
        'stroke-dasharray="0 94.25" transform="rotate(-90 18 18)"/></svg>')


def rich(text: str) -> str:
    """Escape HTML, then render `inline code` and **bold** (same rules as interview.js)."""
    out = []
    for part in re.split(r"(`[^`]+`|\*\*[^*]+\*\*)", text):
        if not part:
            continue
        if part.startswith("`") and part.endswith("`") and len(part) > 1:
            out.append(f"<code>{html.escape(part[1:-1])}</code>")
        elif part.startswith("**") and part.endswith("**") and len(part) > 3:
            out.append(f"<b>{html.escape(part[2:-2])}</b>")
        else:
            out.append(html.escape(part))
    return "".join(out)


def plain(text: str) -> str:
    return text.replace("`", "").replace("**", "")


def tag_labels() -> dict:
    return {t["slug"]: t["label"] for t in json.loads(TAGS.read_text(encoding="utf-8"))}


def tag_chips(tags: list, labels: dict) -> str:
    """Same markup as tagChips() in worker/interview.ts."""
    return "".join(f'<a class="it-tag" href="/interview/?tag={t}#question-bank">{html.escape(labels[t])}</a>' for t in tags)


def render(q: dict, labels: dict) -> str:
    level = q["level"]
    tags = q.get("tags", [])
    meta = (f'<a href="/knowledge/{q["topicSlug"]}/">{html.escape(q["topic"])}</a>'
            + (" · Scenario" if q["isScenario"] else "")
            + (f' <span class="it-tag-row">{tag_chips(tags, labels)}</span>' if tags else ""))
    search = " ".join([q["topic"], level, *(labels[t] for t in tags), plain(q["question"]), plain(q["answer"]),
                       *map(plain, q["answerSteps"]), *map(plain, q["keyPoints"])]).lower()
    lines = [
        f'      <details class="it-q" id="q{q["id"]}" data-topic="{html.escape(q["topic"])}" data-topic-slug="{q["topicSlug"]}" data-level="{level}" data-tags="{" ".join(tags)}" data-search="{html.escape(search)}">',
        "        <summary>",
        f'          <span class="it-badge level-{level.lower()}">{level}</span>',
        f'          <span class="it-q-title"><span class="it-q-num">Q{q["id"]}.</span> {rich(q["question"])}</span>',
        f'          <span class="it-q-meta">{meta}</span>',
        "        </summary>",
        '        <div class="it-answer">',
        '          <h4 class="it-answer-head">Model answer</h4>',
        f"          <p>{rich(q['answer'])}</p>",
    ]
    if q["answerSteps"]:
        tag = "ol" if q["answerStepsOrdered"] else "ul"
        lines.append(f'          <{tag} class="it-steps">')
        lines += [f"            <li>{rich(s)}</li>" for s in q["answerSteps"]]
        lines.append(f"          </{tag}>")
    if q.get("code"):
        lang = html.escape(q.get("codeLanguage") or "code")
        lines.append(f'          <pre class="it-code" data-lang="{lang}"><code>{html.escape(q["code"])}</code></pre>')
    lines.append('          <h4 class="it-answer-head">Key points</h4>')
    lines.append('          <ul class="it-keypoints">')
    lines += [f"            <li>{rich(p)}</li>" for p in q["keyPoints"]]
    lines += ["          </ul>", "        </div>", "      </details>"]
    return "\n".join(lines)


def main() -> None:
    questions = json.loads(DATA.read_text(encoding="utf-8"))
    labels = tag_labels()
    for q in questions:
        if q["level"] not in LEVELS:
            raise SystemExit(f"question {q['id']}: level must be one of {LEVELS}")
        unknown = [t for t in q.get("tags", []) if t not in labels]
        if unknown:
            raise SystemExit(f"question {q['id']}: unknown tags {unknown} (add them to {TAGS.relative_to(ROOT)})")
    page = PAGE.read_text(encoding="utf-8")
    start = START.search(page)
    end = page.index(END)
    if not start or end < start.end():
        raise SystemExit("QUESTION-BANK markers not found in interview/index.html")

    bank = '\n      <div class="it-bank-list" id="itBankList">\n' + \
           "\n".join(render(q, labels) for q in questions) + \
           '\n      </div>\n      <p class="it-muted it-bank-empty" id="itBankEmpty" hidden>No questions match.</p>\n'
    page = page[: start.end()] + bank + page[end:]
    page = re.sub(r'(<span class="muted-inline" id="itBankCount">)\(\d+ questions\)',
                  rf"\1({len(questions)} questions)", page)
    tag_options = '<option value="">All tags</option>' + "".join(
        f'<option value="{slug}">{html.escape(label)}</option>' for slug, label in labels.items())
    page = re.sub(r'(<select id="itBankTag"[^>]*>)[\s\S]*?(</select>)', lambda m: m.group(1) + tag_options + m.group(2), page)
    PAGE.write_text(page, encoding="utf-8", newline="\n")
    print(f"Wrote {len(questions)} questions into {PAGE.relative_to(ROOT)}")

    write_home(questions)


def write_home(questions: list) -> None:
    """Topic cards on the home page: one per knowledge topic, with its question count."""
    topics = json.loads(TOPICS.read_text(encoding="utf-8"))
    counts: dict = {}
    for q in questions:
        counts[q["topicSlug"]] = counts.get(q["topicSlug"], 0) + 1
    cards = []
    for t in topics:
        n = counts.get(t["slug"], 0)
        cls = "dash-topic core" if t["slug"] in CORE else "dash-topic"
        cards.append(
            f'        <a class="{cls}" href="/knowledge/{t["slug"]}/" data-slug="{t["slug"]}">\n'
            f"          {RING}\n"
            f'          <span><b>{html.escape(t["topic"])}</b><small class="dash-topic-meta">'
            f'{n} question{"" if n == 1 else "s"} · not started</small></span>\n'
            "        </a>")
    page = HOME.read_text(encoding="utf-8")
    start = HOME_START.search(page)
    end = page.index(HOME_END)
    if not start or end < start.end():
        raise SystemExit("HOME-TOPICS markers not found in index.html")
    page = page[: start.end()] + "\n" + "\n".join(cards) + "\n      " + page[end:]
    page = re.sub(r'(<span id="dashQuestionTotal">)\d+', rf"\g<1>{len(questions)}", page)
    HOME.write_text(page, encoding="utf-8", newline="\n")
    print(f"Wrote {len(topics)} topic cards into {HOME.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
