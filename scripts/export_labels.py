"""Save your hand labels to a CSV file so they can be committed to git.

Usage:
  python scripts/export_labels.py

Writes data/labels/reference_labels.csv. Each row includes the note's
source_id (its row number in the MTSamples CSV), which never changes, so the
labels can be matched back to the right notes even if the database is rebuilt.
The file holds only ids and codes, no note text.
"""
import csv
from pathlib import Path

from db import connect, display_code

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "data/labels/reference_labels.csv"
COLUMNS = ["source_id", "note_id", "specialty", "code_type", "code", "display_code",
           "comment", "labeled_by", "created_at"]


def main():
    with connect() as conn, conn.cursor() as cur:
        cur.execute("""select n.source_id, n.id, n.specialty, r.code_type, r.code,
                              r.comment, r.labeled_by, r.created_at
                       from reference_labels r join notes n on n.id = r.note_id
                       order by n.id, r.code_type desc, r.code""")
        rows = cur.fetchall()

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUT_PATH.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(COLUMNS)
        for source_id, note_id, spec, code_type, code, comment, by, created in rows:
            shown = display_code(code) if code_type == "ICD10" else code
            writer.writerow([source_id, note_id, spec, code_type, code, shown,
                             comment or "", by, created.isoformat(timespec="seconds")])

    notes = len({r[1] for r in rows})
    print(f"Wrote {len(rows)} labels for {notes} notes to {OUT_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
