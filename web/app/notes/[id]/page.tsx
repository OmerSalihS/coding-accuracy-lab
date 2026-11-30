// Note page ("/notes/600"). The folder name [id] makes this a dynamic route:
// whatever is in the URL after /notes/ arrives as params.id.
// Top: the model's codes against mine, for the chosen run and (if different)
// the "before" run. Below: the note itself.
import Link from "next/link";
import { notFound } from "next/navigation";
import { getNote, getNotes, getRuns, type Code, type NoteDetail } from "@/lib/api";
import { beforeAfter, runName } from "@/lib/summary";
import RunSwitch from "../../RunSwitch";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;
type Search = Promise<{ run?: string }>;

export default async function NotePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const { run } = await searchParams;
  const runs = await getRuns();
  const { before, after } = beforeAfter(runs);
  const runId = run ? Number(run) : after?.id;

  let detail: NoteDetail;
  try {
    detail = await getNote(Number(id), runId);
  } catch {
    notFound(); // shows the 404 page (unlabeled notes are not served)
  }
  // Also show the "before" run underneath, so the change is visible on one page.
  const compare = before && before.id !== detail.run_id
    ? await getNote(Number(id), before.id).catch(() => null)
    : null;

  const { note } = detail;
  const shown = runs.find((r) => r.id === detail.run_id)!;
  const ids = (await getNotes(detail.run_id)).notes.map((n) => n.id);
  const i = ids.indexOf(note.id);

  return (
    <article>
      <p className="small" style={{ marginTop: 32 }}><Link href={`/notes?run=${detail.run_id}`}>All notes</Link></p>
      <h1 style={{ marginTop: 8 }}>{note.sample_name}</h1>
      <p className="muted">Note {note.id} · {note.specialty}</p>

      <RunSwitch runs={runs} current={detail.run_id} before={before} after={after}
                 href={(r) => `/notes/${note.id}?run=${r}`} />

      <h2>{runName(shown, before, after)}: <Score detail={detail} /></h2>
      <CodeList detail={detail} />

      {compare && (
        <>
          <h3>{runName(before!, before, after)}: <Score detail={compare} /></h3>
          <CodeList detail={compare} quotes={false} />
        </>
      )}

      <hr />
      <h2>The note</h2>
      <div className="notetext">
        {note.paragraphs.map((p, k) =>
          /^[A-Z][A-Z0-9 /&(),-]+:$/.test(p)
            ? <p key={k} className="heading">{p.slice(0, -1)}</p>  // a section header like "FINDINGS:"
            : <p key={k}>{p}</p>,
        )}
      </div>

      <nav className="pager" aria-label="Other notes">
        {i > 0 ? <Link href={`/notes/${ids[i - 1]}?run=${detail.run_id}`}>← Note {ids[i - 1]}</Link> : <span />}
        {i < ids.length - 1 && <Link href={`/notes/${ids[i + 1]}?run=${detail.run_id}`}>Note {ids[i + 1]} →</Link>}
      </nav>
    </article>
  );
}

/** "2 of 3 codes right, 1 wrong" for the diagnosis (ICD-10) codes. */
function Score({ detail }: { detail: NoteDetail }) {
  const { hits, wrong, missed } = detail.icd10_score;
  const total = hits + missed;
  if (total === 0) {
    return <>{wrong === 0 ? "no diagnosis documented, none guessed" : `no diagnosis documented, but it guessed ${wrong}`}</>;
  }
  return <>{hits} of {total} right{wrong > 0 && `, ${wrong} wrong`}</>;
}

/** ✓ matched, ✗ suggested but wrong, ○ missed. Diagnosis codes first, then CPT. */
function CodeList({ detail, quotes = true }: { detail: NoteDetail; quotes?: boolean }) {
  const all = [
    ...detail.predictions.filter((p) => p.result === "match"),
    ...detail.predictions.filter((p) => p.result === "model_only"),
    ...detail.missed,
  ];
  const icd = all.filter((c) => c.code_type === "ICD10");
  // CPT is only scored where I labeled CPT, so only show it there.
  const hasCptLabels = detail.labels.some((l) => l.code_type === "CPT");
  const cpt = hasCptLabels ? all.filter((c) => c.code_type === "CPT") : [];
  return (
    <>
      {icd.length > 0 && <ul className="plain codes">{icd.map((c) => <CodeItem key={c.code + c.result} c={c} quote={quotes} />)}</ul>}
      {cpt.length > 0 && (
        <>
          <p className="small" style={{ marginTop: 16 }}>Procedure codes (CPT, a secondary track, not validated):</p>
          <ul className="plain codes">{cpt.map((c) => <CodeItem key={c.code + c.result} c={c} quote={quotes} />)}</ul>
        </>
      )}
    </>
  );
}

function CodeItem({ c, quote }: { c: Code; quote: boolean }) {
  const mark = {
    match: ["✓", "good", "Right, matches my label:"],
    model_only: ["✗", "bad", "Wrong, not in my labels:"],
    missed: ["○", "muted", "Missed:"],
  }[c.result ?? "missed"];
  return (
    <li>
      <span className={`mark ${mark[1]}`}><span aria-hidden="true">{mark[0]}</span><span className="sr-only">{mark[2]}</span></span>
      <span className="code">{c.display}</span>
      <span className="detail">
        {c.description || <span className="muted">{c.code_type === "CPT" ? "procedure code" : ""}</span>}
        {c.result === "missed" && <span className="muted"> (missed)</span>}
      </span>
      {c.validation_status === "not_found" && <span className="flag bad">Not a real ICD-10-CM code: invented by the model.</span>}
      {c.validation_status === "not_billable" && <span className="flag muted">A category heading, not a billable code.</span>}
      {quote && c.justification && <span className="quote">&ldquo;{c.justification}&rdquo;</span>}
    </li>
  );
}
