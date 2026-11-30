"""Load extra search terms for ICD-10-CM codes into the icd10_terms table.

Code titles often don't use the words a doctor writes. The CDC publishes two
files that fill the gap, and this script loads both:

- The Index ("Pain, sacroiliac -> M53.3"): the alphabetical lookup coders use.
  Each entry is a main term plus nested sub-terms; we join them into one phrase.
- Inclusion terms from the Tabular list ("Rotator cuff syndrome" is listed
  under M75.1): other names for the condition a code covers.

Safe to re-run: it empties the table first.
"""
import xml.etree.ElementTree as ET
from pathlib import Path

from db import connect, normalize_code

ROOT = Path(__file__).resolve().parent.parent
XML_DIR = ROOT / "data/raw/icd10/extracted/icd10cm-table-and-index-2027"
INDEX_XML = XML_DIR / "icd10cm-index-2027.xml"
TABULAR_XML = XML_DIR / "icd10cm-tabular_-2027.xml"   # the CDC's file name has the stray "_"

CREATE_TABLE = """
create table if not exists icd10_terms (
  id      serial primary key,
  code    text not null,      -- normalized; may be a category like 'M7510' (index entries ending in '-')
  term    text not null,
  source  text not null check (source in ('index', 'inclusion'))
)"""


def text_of(element):
    """All the text inside a tag, including nested tags like <nemod>, tidied up."""
    return " ".join("".join(element.itertext()).split())


def index_entries():
    """Yield (code, phrase) for every Index entry that points to a code."""
    def walk(term, path):
        title = term.find("title")
        if title is None:
            return
        phrase = path + [text_of(title)]
        code = term.find("code")
        if code is not None and code.text:
            yield normalize_code(code.text.rstrip("-")), ", ".join(phrase)
        for child in term.findall("term"):
            yield from walk(child, phrase)

    root = ET.parse(INDEX_XML).getroot()
    for main_term in root.iter("mainTerm"):
        yield from walk(main_term, [])


def inclusion_entries():
    """Yield (code, term) for every inclusion term in the Tabular list."""
    root = ET.parse(TABULAR_XML).getroot()
    for diag in root.iter("diag"):
        name = diag.find("name")
        inclusions = diag.find("inclusionTerm")
        if name is None or inclusions is None:
            continue
        for note in inclusions.findall("note"):
            yield normalize_code(name.text), text_of(note)


def main():
    rows = [(c, t, "index") for c, t in index_entries()]
    rows += [(c, t, "inclusion") for c, t in inclusion_entries()]
    rows = list(dict.fromkeys(rows))   # drop exact duplicates, keep order

    with connect() as conn, conn.cursor() as cur:
        cur.execute(CREATE_TABLE)
        cur.execute("delete from icd10_terms")
        with cur.copy("copy icd10_terms (code, term, source) from stdin") as copy:
            for row in rows:
                copy.write_row(row)
        cur.execute("""select count(*) filter (where c.code is null)
                       from icd10_terms t left join icd10_codes c on c.code = t.code""")
        unmatched = cur.fetchone()[0]

    n_index = sum(r[2] == "index" for r in rows)
    print(f"Loaded {len(rows)} terms ({n_index} index, {len(rows) - n_index} inclusion); "
          f"{unmatched} point to codes not in icd10_codes")


if __name__ == "__main__":
    main()
