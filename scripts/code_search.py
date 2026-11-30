"""Search ICD-10-CM codes by words: code titles plus the official Index and
inclusion terms (the icd10_terms table).

Used in two places, so they always search the same way:
- label.py, for the `? words` command while you label
- predict.py's retrieval pipeline (prompt v3), to find candidate codes
"""
import re

# Abbreviations doctors write, and the words the code titles use instead.
ABBREVIATIONS = {
    "afib": "atrial fibrillation", "a-fib": "atrial fibrillation",
    "cad": "atherosclerotic heart disease", "chf": "heart failure",
    "ckd": "chronic kidney disease", "copd": "chronic obstructive pulmonary",
    "dm": "diabetes", "dvt": "deep vein thrombosis", "gerd": "gastro-esophageal reflux",
    "htn": "hypertension", "mi": "myocardial infarction", "oa": "osteoarthritis",
    "pvd": "peripheral vascular disease", "sob": "shortness of breath",
    "uti": "urinary tract infection", "cva": "cerebral infarction", "aaa": "abdominal aortic aneurysm",
}


def expand_words(query):
    """Split a query into words and replace abbreviations: 'CHF' -> ['heart', 'failure']."""
    words = []
    for w in query.split():
        words += ABBREVIATIONS.get(w.lower(), w).split()
    return words


def find_codes(cur, words, limit=20):
    """Codes whose title, or whose index/inclusion terms, contain every word.

    Returns (rows, total): rows are (code, is_billable, long_desc, via), where
    'via' is the shortest index/inclusion term that matched, or None when only
    the code's own title matched. total = all matches before the limit.
    """
    if not words:
        return [], 0
    # '\m' = start of a word, so "chf" can't match inside "pitchfork".
    # re.escape stops characters like '(' being read as regex syntax.
    patterns = [r"\m" + re.escape(w) for w in words]
    title_match = " and ".join(["long_desc ~* %s"] * len(words))
    term_match = " and ".join(["term ~* %s"] * len(words))
    # Ranking: billable codes first, then the shortest matching text, since a
    # short match like "Obstruction of bile duct" is usually closer than a long
    # index path.
    cur.execute(f"""
        with hits as (
            select code, null::text as via from icd10_codes where {title_match}
            union all
            select code, term from icd10_terms where {term_match}
        ), one_per_code as (
            select distinct on (code) code, via from hits
            order by code, via is null, length(via)
        )
        select o.code, coalesce(c.is_billable, false), coalesce(c.long_desc, ''), o.via,
               count(*) over ()
        from one_per_code o left join icd10_codes c on c.code = o.code
        order by coalesce(c.is_billable, false) desc,
                 least(length(c.long_desc), coalesce(length(o.via), 9999)), o.code
        limit {int(limit)}""", patterns + patterns)
    rows = cur.fetchall()
    total = rows[0][4] if rows else 0
    return [r[:4] for r in rows], total


def family(cur, prefix, limit=400):
    """All billable codes starting with `prefix`, as [(code, description)]."""
    cur.execute("""select code, long_desc from icd10_codes
                   where code like %s and is_billable order by code limit %s""",
                (prefix + "%", limit))
    return cur.fetchall()


def compress_7th(codes):
    """Group 7-character codes that differ only in their 7th character.

    [("S22080A", "Wedge ... T11-T12 vertebra, initial encounter for closed fracture"),
     ("S22080D", "Wedge ... T11-T12 vertebra, subsequent encounter for ..."), ...]
    becomes one line, ("S22080", "Wedge ... T11-T12 vertebra", ["A", "D", ...]), plus a
    key {"A": "initial encounter for closed fracture", ...}. Shorter lists let a
    whole category fit, and the model picks the row first, then the letter.
    """
    rows, key = {}, {}
    for code, desc in codes:
        if len(code) == 7 and code[6].isalpha() and ", " in desc:
            base, suffix = desc.rsplit(", ", 1)
            stem, letter = code[:6], code[6]
            key.setdefault(letter, suffix)
            rows.setdefault(stem, [base, []])[1].append(letter)
        else:
            rows.setdefault(code, [desc, []])
    return [(stem, base, letters) for stem, (base, letters) in rows.items()], key


def hits_for(cur, lookup, top_hits=8):
    """Best-matching codes for one lookup. If nothing matches, drop the last
    word and retry, so an over-specific lookup still finds its family."""
    words = expand_words(lookup)
    while words:
        rows, _ = find_codes(cur, words, limit=top_hits)
        if rows:
            return [code for code, *_ in rows]
        words = words[:-1]
    return []


def candidates_for(cur, lookups, max_lines=120):
    """Candidate codes for one condition, grouped by category.

    Each lookup's best hits point to categories (the first 4 characters, e.g.
    'S220' = fractures of thoracic vertebrae). Categories are taken in turns
    across the lookups, best hit first, and added whole, with 7th-character
    variants folded into one line, so one category can't crowd out the others.

    Returns [{"category", "rows": [(stem, description, letters)], "key", "codes"}],
    where "codes" is every full billable code the rows stand for.
    """
    ranked = [hits_for(cur, lookup) for lookup in lookups]
    prefixes = []
    for rank in range(max((len(r) for r in ranked), default=0)):
        for hits in ranked:
            if rank < len(hits) and hits[rank][:4] not in prefixes:
                prefixes.append(hits[rank][:4])

    groups, lines = [], 0
    for prefix in prefixes:
        codes = family(cur, prefix)
        rows, key = compress_7th(codes)
        if groups and lines + len(rows) > max_lines:
            continue   # doesn't fit; a smaller category later might
        groups.append({"category": prefix, "rows": rows, "key": key, "codes": [c for c, _ in codes]})
        lines += len(rows)
    return groups
