// Note detail ("/notes/600"). The folder name [id] makes this a dynamic route:
// whatever is in the URL after /notes/ arrives as params.id.
// Left: the note itself. Right: the model's codes sorted against my labels.
import Link from "next/link";
import { notFound } from "next/navigation";
import { getNote, getNotes, pct, type Code } from "@/lib/api";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;
type Search = Promise<{ run?: string }>;

export default async function NotePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const { run } = await searchParams;
  const runId = run ? Number(run) : undefined;

  let detail;
  try {
    detail = await getNote(Number(id), runId);
  } catch {
    notFound(); // shows Next.js's 404 page (unlabeled notes are not served)
  }
  const { note, predictions, missed, icd10_score: score } = detail;

  // Previous / next labeled note, in the same order as the Notes list.
  const ids = (await getNotes(detail.run_id)).notes.map((n) => n.id);
  const i = ids.indexOf(note.id);
  const prev = i > 0 ? ids[i - 1] : null;
  const next = i < ids.length - 1 ? ids[i + 1] : null;

  const groups = (type: "ICD10" | "CPT") => ({
    match: predictions.filter((p) => p.code_type === type && p.result === "match"),
    wrong: predictions.filter((p) => p.code_type === type && p.result === "model_only"),
    missed: missed.filter((m) => m.code_type === type),
  });
  const icd = groups("ICD10");
  const cpt = groups("CPT");

  return (
    <>
      <div className="crumbs">
        <Link href={`/notes?run=${detail.run_id}`}>← All notes</Link>
        <span className="small">Run {detail.run_id}</span>
        <span className="spacer" />
        {prev && <Link href={`/notes/${prev}?run=${detail.run_id}`}>← Note {prev}</Link>}
        {next && <Link href={`/notes/${next}?run=${detail.run_id}`}>Note {next} →</Link>}
      </div>

      <h1>Note {note.id} · {note.sample_name}</h1>
      <p className="lead">{note.specialty}</p>

      <div className="split">
        <section className="notetext">
          {note.paragraphs.map((p, k) =>
            /^[A-Z][A-Z0-9 /&(),-]+:$/.test(p)
              ? <h3 key={k}>{p}</h3>  // a section header like "FINDINGS:"
              : <p key={k}>{p}</p>,
          )}
        </section>

        <aside className="codes">
          <div className="score">
            <div><strong>{score.hits}</strong> hit{score.hits === 1 ? "" : "s"}</div>
            <div><strong>{score.wrong}</strong> wrong</div>
            <div><strong>{score.missed}</strong> missed</div>
            <div className="small">Precision {pct(score.precision)} · Recall {pct(score.recall)}</div>
          </div>

          <h2>ICD-10-CM</h2>
          {icd.match.length + icd.wrong.length + icd.missed.length === 0 && (
            <p className="small">No diagnosis documented, and the model suggested none. Correct.</p>
          )}
          <CodeGroup title="Both agree" tone="good" codes={icd.match} />
          <CodeGroup title="Model only (wrong)" tone="bad" codes={icd.wrong} />
          <CodeGroup title="Missed by the model" tone="neutral" codes={icd.missed} />

          {cpt.match.length + cpt.wrong.length + cpt.missed.length > 0 && (
            <>
              <h2>CPT <span className="small">(secondary, not validated)</span></h2>
              <CodeGroup title="Both agree" tone="good" codes={cpt.match} />
              <CodeGroup title="Model only" tone="bad" codes={cpt.wrong} />
              <CodeGroup title="Missed by the model" tone="neutral" codes={cpt.missed} />
            </>
          )}
        </aside>
      </div>
    </>
  );
}

function CodeGroup({ title, tone, codes }: { title: string; tone: "good" | "bad" | "neutral"; codes: Code[] }) {
  if (codes.length === 0) return null;
  return (
    <div className={`group ${tone}`}>
      <div className="group-title">{title}</div>
      {codes.map((c) => (
        <div className="code" key={`${c.code_type}-${c.code}`}>
          <div className="code-head">
            <span className="mono code-id">{c.display}</span>
            <StatusBadge status={c.validation_status} />
            {c.confidence != null && <span className="small">confidence {c.confidence.toFixed(2)}</span>}
          </div>
          {c.description && <div className="code-desc">{c.description}</div>}
          {c.justification && <div className="quote">“{c.justification}”</div>}
        </div>
      ))}
    </div>
  );
}

/** What the official-code-list check said about a model's code. */
function StatusBadge({ status }: { status?: Code["validation_status"] }) {
  if (status === "not_found") return <span className="badge bad">Made up: not a real code</span>;
  if (status === "not_billable") return <span className="badge warn">Header: not billable</span>;
  return null;
}
