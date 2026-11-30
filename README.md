# Coding Accuracy Lab

**How often does an LLM assign the right ICD-10-CM billing code?** This project measures it against a hand-labeled
answer key, catches invented codes against the official code list, and compares three approaches.

An AI that suggests billing codes is only useful if someone can say how often it's right, so the measurement was
built alongside the model, not after it.

**Live dashboard: [coding-accuracy-lab.vercel.app](https://coding-accuracy-lab.vercel.app)**: every labeled note,
with the model's codes next to the answer key, for each run.

## Results

Gemini (`gemini-3.5-flash-lite`) on 24 hand-labeled clinical notes, 35 ICD-10-CM codes, across Orthopedic,
Cardiovascular / Pulmonary and Gastroenterology.

| Prompt | Approach | Runs | Exact-code F1 | Right-disease F1 | Made-up codes |
|---|---|---|---|---|---|
| v1 | One call, codes from memory | 2 | 28–33% | 62–67% | 3–5% |
| v2 | + eight general coding-guideline rules | 1 | 34% | 66% | 2% |
| **v3** | **Retrieval: list conditions → search official codes → choose** | 2 | **59–60%** | **69–72%** | **0%** |

*Exact* means every character matches. *Right disease* means the first three characters match (the category).
Ranges span repeat runs with identical settings.

**What the numbers say**

- **The model knows the disease, not the code.** With codes from memory it found the right category about 65% of
  the time but the exact billable code only about 30%. The hard part of coding is specificity: side, type,
  open or closed, the 7th character.
- **Prompt rules alone barely helped.** v2's gain (+1.3 points) is smaller than the run-to-run noise: the same v1
  prompt run twice moved 4.7 points.
- **Retrieval nearly doubled exact accuracy.** Showing the model the real candidate codes, instead of asking it to
  recall them, took exact F1 from ~30% to ~59% and precision from ~31% to ~61%. The two v3 runs agree within
  0.9 points, so the gain is far outside the noise.
- **Invented codes went to zero.** v1 suggested non-existent codes 3–5% of the time; every one was caught by
  checking against the official list. v3 can only choose codes from the candidates, enforced in code.
- **What retrieval doesn't fix:** coding "probable" or "suggestive of" diagnoses in outpatient notes, codes that
  are only reachable through the official Index, and secondary conditions missed in long notes.

## How it works

```
MTSamples notes ──► Postgres ◄── CDC ICD-10-CM FY2027 code list + Index
                       │
        hand labels ───┤ (label.py: every code validated as it's entered)
                       │
     Gemini ──► predictions, each code marked valid / header / not found (predict.py)
                       │
                       ▼
     precision, recall, F1 per run and specialty, exact and category (evaluate.py)
                       │
                       ▼
          FastAPI (api/) ──► Next.js dashboard (web/)
```

v3's retrieval (`scripts/code_search.py`): the model lists each documented condition in words with 1–3 Index
lookups; the search finds matching code categories in the official titles and Index; codes that differ only by
7th character are folded into one row with a letter key, so whole categories fit; the model then chooses from
those candidates only.

## Data and labels

- **Notes:** [MTSamples](https://huggingface.co/datasets/smoh/medical-transcriptions), public de-identified
  medical transcriptions. **No real patient data.** 42 eval notes were picked at random with a fixed seed; one was
  excluded because its text is cut off (recorded in `scripts/load_notes.py`).
- **Codes:** CDC ICD-10-CM FY2027 code list (98,403 codes) and Index (75,884 search terms).
- **Answer key:** 24 notes labeled by hand following the official coding guidelines, before seeing model output.
  I'm not a certified coder, so these are reference labels assigned using public guidelines, not professional
  ground truth. Saved in `data/labels/reference_labels.csv`.
- **CPT** procedure codes are a secondary track: there's no free CPT list to validate against, and some CPT
  labels were looked up with AI help.

## Limitations

- **Small sample:** 24 notes, 5–13 per specialty.
- **Method tuned on the test set:** v2 and v3 were designed after seeing earlier mistakes on these notes, so their
  scores are somewhat optimistic. v3 was debugged on notes outside the eval set, and 17 eval notes are kept
  unseen as a held-out set.
- **One labeler**, so there's no measure of agreement between coders.
- **Free-tier model:** the larger Gemini models returned "high demand" errors, so every run uses the Lite model.

## Running it

Requires Docker, Python 3.12 and Node 20+.

```bash
# 1. Database
docker compose up -d                      # Postgres on port 5433, tables from db/schema.sql

# 2. Python environment
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 3. Data (not in git): put the files here
#    data/raw/mtsamples/medical-transcriptions.csv
#    data/raw/icd10/extracted/icd10cm-code-descriptions-2027/    (CDC icd10cm-code-descriptions-2027.zip)
#    data/raw/icd10/extracted/icd10cm-table-and-index-2027/      (CDC icd10cm-table-and-index-2027.zip)
#    CDC files: https://ftp.cdc.gov/pub/Health_Statistics/NCHS/Publications/ICD10CM/2027/
python scripts/load_icd10.py
python scripts/load_icd10_terms.py
python scripts/load_notes.py

# 4. Label, predict, score
python scripts/label.py --specialty cardio          # interactive hand labeling
cp .env.example .env                                 # add your GEMINI_API_KEY
python scripts/predict.py --prompt v1 --model gemini-3.5-flash-lite
python scripts/predict.py --pipeline retrieval --model gemini-3.5-flash-lite   # v3
python scripts/evaluate.py --run 6 --details
python scripts/evaluate.py --compare
python scripts/export_labels.py                     # back up labels to CSV

# 5. Dashboard
uvicorn api.main:app --reload --port 8000            # API, docs at localhost:8000/docs
cd web && npm install && npm run dev                 # site at localhost:3000

# 6. Update the live site after a new run (it reads web/data/snapshot.json)
python scripts/export_site_data.py && git add web/data/snapshot.json && git commit -m "Update snapshot" && git push
```

## Project layout

```
db/schema.sql            tables: notes, icd10_codes, icd10_terms, reference_labels, runs, predictions, eval_results
scripts/                 loaders, label.py, code_search.py, predict.py, evaluate.py, export_labels.py
prompts/                 v1.txt, v2.txt, v3_extract.txt, v3_choose.txt
data/labels/             the answer key (CSV)
api/main.py              read-only FastAPI service
web/                     Next.js dashboard: Overview, Notes, Note detail, Method
```
