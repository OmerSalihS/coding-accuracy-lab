"""Save everything the website shows into one JSON file, for the live site.

Usage (database running, from the project root):
  python scripts/export_site_data.py

Writes web/data/snapshot.json. The deployed site reads that file instead of
calling the API, so it needs no database or Python server online. The data
only changes when you run predict.py / evaluate.py, so rerun this script and
redeploy after a new run.

It calls the API's own functions, so the snapshot holds exactly what the live
API would return.
"""
import json
import sys
from pathlib import Path

from fastapi.encoders import jsonable_encoder

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from api import main as api  # noqa: E402

OUT_PATH = ROOT / "web/data/snapshot.json"


def main():
    runs = api.runs()
    scored = [r["id"] for r in runs if r["f1"] is not None]
    latest = max(scored)

    snapshot = {
        "latest_run": latest,
        "runs": runs,
        "metrics": {},   # run id -> per-specialty scores
        "notes": {},     # run id -> notes list for that run
        "note": {},      # "noteId-runId" -> one note's detail
    }
    for run_id in scored:
        snapshot["metrics"][run_id] = api.run_metrics(run_id)
        listing = api.notes(run_id)
        snapshot["notes"][run_id] = listing
        for n in listing["notes"]:
            snapshot["note"][f"{n['id']}-{run_id}"] = api.note_detail(n["id"], run_id)

    # jsonable_encoder turns dates and other Python types into plain JSON values,
    # the same way FastAPI does when it answers a request.
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(jsonable_encoder(snapshot), ensure_ascii=False), encoding="utf-8")

    size_kb = OUT_PATH.stat().st_size // 1024
    print(f"Wrote {OUT_PATH.relative_to(ROOT)}: {len(scored)} scored runs, "
          f"{len(snapshot['note'])} note pages, {size_kb} KB")


if __name__ == "__main__":
    main()
