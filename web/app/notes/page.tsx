// Notes list ("/notes"). Shows every labeled note and how one run did on it.
// Filters are plain links that change the URL (?run=3&specialty=Orthopedic),
// so they work without any JavaScript in the browser.
import Link from "next/link";
import { getNotes, getRuns, type NoteSummary } from "@/lib/api";

export const dynamic = "force-dynamic";

type Search = Promise<{ run?: string; specialty?: string }>;

export default async function NotesPage({ searchParams }: { searchParams: Search }) {
  const { run, specialty } = await searchParams; // in Next.js 15, searchParams is a Promise
  const runs = (await getRuns()).filter((r) => r.f1 != null);
  const data = await getNotes(run ? Number(run) : undefined);

  const specialties = [...new Set(data.notes.map((n) => n.specialty))].sort();
  const shown = specialty ? data.notes.filter((n) => n.specialty === specialty) : data.notes;

  // Totals for the rows currently shown.
  const total = shown.reduce(
    (t, n) => ({ hits: t.hits + n.hits, wrong: t.wrong + n.wrong, missed: t.missed + n.missed, made_up: t.made_up + n.made_up }),
    { hits: 0, wrong: 0, missed: 0, made_up: 0 },
  );

  // Builds a link that keeps the other filter as it is.
  const href = (next: { run?: number | string; specialty?: string | null }) => {
    const params = new URLSearchParams();
    const r = next.run ?? data.run_id;
    params.set("run", String(r));
    const s = next.specialty === undefined ? specialty : next.specialty;
    if (s) params.set("specialty", s);
    return `/notes?${params}`;
  };

  return (
    <>
      <h1>Notes</h1>
      <p className="lead">
        The {data.notes.length} notes I labeled, and how one run did on each. ICD-10-CM codes, exact match.
        Open a note to see the model&apos;s codes next to mine.
      </p>

      <div className="filters">
        <span className="small">Run</span>
        {runs.map((r) => (
          <Link key={r.id} href={href({ run: r.id })} className={`chip ${r.id === data.run_id ? "on" : ""}`}>
            {r.id} · {r.prompt_version}
          </Link>
        ))}
      </div>
      <div className="filters">
        <span className="small">Specialty</span>
        <Link href={href({ specialty: null })} className={`chip ${!specialty ? "on" : ""}`}>All</Link>
        {specialties.map((s) => (
          <Link key={s} href={href({ specialty: s })} className={`chip ${s === specialty ? "on" : ""}`}>{s}</Link>
        ))}
      </div>

      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Note</th><th>Specialty</th>
              <th className="num">My codes</th><th className="num">Hits</th>
              <th className="num">Wrong</th><th className="num">Missed</th><th>Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((n) => (
              <tr key={n.id}>
                <td>
                  <Link href={`/notes/${n.id}?run=${data.run_id}`}>{n.id} · {n.sample_name}</Link>
                </td>
                <td className="small">{n.specialty}</td>
                <td className="num">{n.n_icd_labels}</td>
                <td className="num">{n.hits}</td>
                <td className="num">{n.wrong}</td>
                <td className="num">{n.missed}</td>
                <td><Outcome n={n} /></td>
              </tr>
            ))}
            <tr className="totals">
              <td colSpan={3}>Total ({shown.length} notes)</td>
              <td className="num">{total.hits}</td>
              <td className="num">{total.wrong}</td>
              <td className="num">{total.missed}</td>
              <td className="small">{total.made_up} made-up code{total.made_up === 1 ? "" : "s"}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

/** One label per note so problems stand out when scanning the list. */
function Outcome({ n }: { n: NoteSummary }) {
  const badges = [];
  if (n.n_icd_labels === 0) {
    badges.push(n.wrong === 0
      ? <span key="a" className="badge good">No diagnosis, none guessed</span>
      : <span key="a" className="badge bad">Guessed a diagnosis</span>);
  } else if (n.missed === 0 && n.wrong === 0) {
    badges.push(<span key="a" className="badge good">All correct</span>);
  } else if (n.hits === 0) {
    badges.push(<span key="a" className="badge bad">None correct</span>);
  } else {
    badges.push(<span key="a" className="badge warn">Partly correct</span>);
  }
  if (n.made_up > 0) badges.push(<span key="b" className="badge bad">Made-up code</span>);
  return <span className="badges">{badges}</span>;
}
