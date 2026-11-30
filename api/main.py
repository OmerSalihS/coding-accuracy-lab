"""Read-only web API for the dashboard. It serves the data already in Postgres as JSON.

Run it (from the project root):
  uvicorn api.main:app --reload --port 8000

Then open http://localhost:8000/docs to try every endpoint in the browser.

Only notes you have labeled are served, so the unlabeled eval notes stay
unseen and can still be used as a held-out test.
"""
import re
import sys
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from psycopg.rows import dict_row

# Reuse the scripts' helpers instead of copying them: one database connection,
# one code format, one scoring method for the command line and the website.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from db import connect, display_code  # noqa: E402
from evaluate import count_matches, metrics  # noqa: E402

app = FastAPI(title="Coding Accuracy Lab API")

# The Next.js site runs on port 3000 and calls this API on port 8000. Browsers
# block that by default (different "origin"), so we allow it explicitly.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


def query(sql, params=()):
    """Run a SELECT and return a list of dicts, e.g. [{"id": 2, "model_name": ...}]."""
    with connect() as conn, conn.cursor(row_factory=dict_row) as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def split_paragraphs(text):
    """MTSamples lost its line breaks. Put them back where the leftovers show:
    ",  " (comma + two spaces), before SECTION HEADERS:, after a header's
    colon, and before numbered items like ".,2."."""
    text = text.replace(",  ", "\n")
    text = re.sub(r",\s*(?=[A-Z][A-Z /&()-]{2,}:)", "\n", text)   # ...,FINDINGS:
    text = re.sub(r":\s*,\s*", ":\n", text)                         # FINDINGS:,1.
    text = re.sub(r"\.,\s*(?=\d+\.)", ".\n", text)                  # ...normal.,2.
    return [p.strip(" ,") for p in text.split("\n") if p.strip(" ,")]


def show(code, code_type):
    return display_code(code) if code_type == "ICD10" else code


def latest_scored_run():
    rows = query("select max(run_id) as id from eval_results")
    if rows[0]["id"] is None:
        raise HTTPException(404, "No scored runs yet. Run scripts/evaluate.py first.")
    return rows[0]["id"]


def labeled_note_ids():
    rows = query("""select distinct n.id from notes n
                    join reference_labels r on r.note_id = n.id where n.in_eval_set""")
    return {r["id"] for r in rows}


@app.get("/api/health")
def health():
    """Quick check that the API and the database are both up."""
    query("select 1")
    return {"ok": True}


@app.get("/api/runs")
def runs():
    """Every run, newest first, with its overall scores (null if never scored)."""
    return query("""
        select r.id, r.model_name, r.prompt_version, r.comment, r.created_at,
               ex.precision, ex.recall, ex.f1, ex.hallucination_rate, ex.notes_evaluated,
               cat.f1 as category_f1,
               (select count(*) from predictions p where p.run_id = r.id) as n_predictions
        from runs r
        left join eval_results ex
          on ex.run_id = r.id and ex.specialty is null and ex.match_level = 'exact'
        left join eval_results cat
          on cat.run_id = r.id and cat.specialty is null and cat.match_level = 'category'
        order by r.id desc""")


@app.get("/api/runs/{run_id}/metrics")
def run_metrics(run_id: int):
    """All saved scores for one run: overall and per specialty, exact and category."""
    rows = query("""select specialty, match_level, precision, recall, f1,
                           hallucination_rate, notes_evaluated
                    from eval_results where run_id = %s
                    order by specialty nulls first, match_level desc""", (run_id,))
    if not rows:
        raise HTTPException(404, f"Run {run_id} has no scores. Run scripts/evaluate.py --run {run_id}.")
    return rows


def codes_by_note(sql, params):
    """{note_id: set of ICD-10 codes} from a query returning note_id, code."""
    out = {}
    for r in query(sql, params):
        out.setdefault(r["note_id"], set()).add(r["code"])
    return out


@app.get("/api/notes")
def notes(run_id: int | None = None):
    """Labeled notes with how one run did on each (ICD-10, exact match)."""
    run_id = run_id or latest_scored_run()
    rows = query("""select n.id, n.specialty, n.sample_name,
                           count(r.id) filter (where r.code_type = 'ICD10') as n_icd_labels,
                           count(r.id) filter (where r.code_type = 'CPT') as n_cpt_labels
                    from notes n join reference_labels r on r.note_id = n.id
                    where n.in_eval_set
                    group by n.id order by n.id""")
    gold = codes_by_note("select note_id, code from reference_labels where code_type = 'ICD10'", ())
    guess = codes_by_note("""select note_id, code from predictions
                             where run_id = %s and code_type = 'ICD10'""", (run_id,))
    made_up = codes_by_note("""select note_id, code from predictions where run_id = %s
                               and validation_status = 'not_found'""", (run_id,))
    for row in rows:
        tp, fp, fn = count_matches(gold, guess, [row["id"]], "exact")
        row.update(hits=tp, wrong=fp, missed=fn, made_up=len(made_up.get(row["id"], ())))
    return {"run_id": run_id, "notes": rows}


@app.get("/api/notes/{note_id}")
def note_detail(note_id: int, run_id: int | None = None):
    """One note: its text, your labels, the run's predictions, and how they compare."""
    if note_id not in labeled_note_ids():
        raise HTTPException(404, "Only labeled eval notes are shown.")
    run_id = run_id or latest_scored_run()

    note = query("""select id, specialty, sample_name, description, raw_text
                    from notes where id = %s""", (note_id,))[0]
    note["paragraphs"] = split_paragraphs(note.pop("raw_text"))

    labels = query("""select r.code, r.code_type, coalesce(c.long_desc, '') as description
                      from reference_labels r left join icd10_codes c on c.code = r.code
                      where r.note_id = %s order by r.code_type desc, r.code""", (note_id,))
    preds = query("""select p.code, p.code_type, p.confidence, p.justification,
                            p.validation_status, coalesce(c.long_desc, '') as description
                     from predictions p left join icd10_codes c on c.code = p.code
                     where p.run_id = %s and p.note_id = %s
                     order by p.code_type desc, p.confidence desc""", (run_id, note_id))

    # Sort every code into one of three groups, per code type.
    gold = {(l["code"], l["code_type"]) for l in labels}
    guessed = {(p["code"], p["code_type"]) for p in preds}
    for item in labels + preds:
        item["display"] = show(item["code"], item["code_type"])
    for p in preds:
        p["result"] = "match" if (p["code"], p["code_type"]) in gold else "model_only"
    missed = [l | {"result": "missed"} for l in labels
              if (l["code"], l["code_type"]) not in guessed]

    tp, fp, fn = count_matches({note_id: {c for c, t in gold if t == "ICD10"}},
                               {note_id: {c for c, t in guessed if t == "ICD10"}},
                               [note_id], "exact")
    precision, recall, f1 = metrics(tp, fp, fn)
    return {
        "run_id": run_id,
        "note": note,
        "labels": labels,
        "predictions": preds,
        "missed": missed,
        "icd10_score": {"hits": tp, "wrong": fp, "missed": fn,
                        "precision": precision, "recall": recall, "f1": f1},
    }
