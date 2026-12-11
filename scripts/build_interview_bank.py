#!/usr/bin/env python3
"""Regenerates the static question bank in interview/index.html.

The interview page has two views of the same data:
  * the interactive runner (assets/js/interview/interview.js), which fetches
    assets/data/interview-questions.json at runtime, and
  * a static, crawlable list of every question with its model answer, written
    between the QUESTION-BANK markers in interview/index.html.

After editing assets/data/interview-questions.json, run from the repo root:

    python3 scripts/build_interview_bank.py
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


def render(q: dict) -> str:
    level = q["level"]
    meta = (f'<a href="/knowledge/{q["topicSlug"]}/">{html.escape(q["topic"])}</a>'
            + (" · Scenario" if q["isScenario"] else ""))
    search = " ".join([q["topic"], level, plain(q["question"]), plain(q["answer"]),
                       *map(plain, q["answerSteps"]), *map(plain, q["keyPoints"])]).lower()
    lines = [
        f'      <details class="it-q" id="q{q["id"]}" data-topic="{html.escape(q["topic"])}" data-topic-slug="{q["topicSlug"]}" data-level="{level}" data-search="{html.escape(search)}">',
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
    page = PAGE.read_text(encoding="utf-8")
    start = START.search(page)
    end = page.index(END)
    if not start or end < start.end():
        raise SystemExit("QUESTION-BANK markers not found in interview/index.html")

    bank = '\n      <div class="it-bank-list" id="itBankList">\n' + \
           "\n".join(render(q) for q in questions) + \
           '\n      </div>\n      <p class="it-muted it-bank-empty" id="itBankEmpty" hidden>No questions match.</p>\n'
    page = page[: start.end()] + bank + page[end:]
    page = re.sub(r'(<span class="muted-inline" id="itBankCount">)\(\d+ questions\)',
                  rf"\1({len(questions)} questions)", page)
    PAGE.write_text(page, encoding="utf-8", newline="\n")
    print(f"Wrote {len(questions)} questions into {PAGE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
