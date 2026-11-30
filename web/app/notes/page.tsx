// Notes list ("/notes"): every labeled note and how one run did on it,
// grouped by specialty. The run is chosen with ?run=, as a plain link.
import Link from "next/link";
import { getNotes, getRuns, type NoteSummary } from "@/lib/api";
import { beforeAfter } from "@/lib/summary";
import RunSwitch from "../RunSwitch";

export const dynamic = "force-dynamic";

type Search = Promise<{ run?: string }>;

export default async function NotesPage({ searchParams }: { searchParams: Search }) {
  const { run } = await searchParams; // in Next.js 15, searchParams is a Promise
  const runs = await getRuns();
  const { before, after } = beforeAfter(runs);
  const data = await getNotes(run ? Number(run) : after?.id);

  const specialties = [...new Set(data.notes.map((n) => n.specialty))].sort();
  const hits = data.notes.reduce((s, n) => s + n.hits, 0);
  const codes = data.notes.reduce((s, n) => s + n.n_icd_labels, 0);
  const wrong = data.notes.reduce((s, n) => s + n.wrong, 0);

  return (
    <article>
      <h1>Notes</h1>
      <p>
        The {data.notes.length} notes I labeled. Open one to see the model&apos;s codes next to mine, with the line of
        the note it quoted as evidence.
      </p>
      <RunSwitch runs={runs} current={data.run_id} before={before} after={after}
                 href={(id) => `/notes?run=${id}`} />
      <p className="small">
        In this run it got {hits} of my {codes} diagnosis codes, and suggested {wrong} that I didn&apos;t.
      </p>

      {specialties.map((s) => (
        <section key={s}>
          <h2>{s}</h2>
          <ul className="plain note-list">
            {data.notes.filter((n) => n.specialty === s).map((n) => (
              <li key={n.id}>
                <span className="id">{n.id}</span>
                <Link href={`/notes/${n.id}?run=${data.run_id}`}>{n.sample_name}</Link>
                <span className="result"><Result n={n} /></span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}

/** One short phrase per note. Green check only when everything matched. */
function Result({ n }: { n: NoteSummary }) {
  if (n.n_icd_labels === 0) {
    return n.wrong === 0
      ? <><span className="good" aria-hidden="true">✓ </span>no diagnosis, none guessed</>
      : <><span className="bad" aria-hidden="true">✗ </span>guessed a diagnosis</>;
  }
  const perfect = n.missed === 0 && n.wrong === 0;
  return (
    <>
      {perfect && <span className="good" aria-hidden="true">✓ </span>}
      {n.hits} of {n.n_icd_labels}
      {n.wrong > 0 && <span className="muted">, {n.wrong} wrong</span>}
      {n.made_up > 0 && <span className="bad">, invented code</span>}
    </>
  );
}
