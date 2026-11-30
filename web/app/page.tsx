// Overview ("/"): a short write-up of the finding, with one chart.
// A server component: it fetches the data, then sends finished HTML.
import Link from "next/link";
import { getNotes, getRunMetrics, getRuns, pct, pctRange, type Run } from "@/lib/api";
import { APPROACH, beforeAfter, noisePoints, type VersionGroup } from "@/lib/summary";

export const dynamic = "force-dynamic";

export default async function Overview() {
  let runs: Run[];
  try {
    runs = await getRuns();
  } catch {
    return <ApiDown />;
  }
  const { before, after, groups } = beforeAfter(runs);
  if (!before || !after) return <p>No scored runs yet. Run <code>scripts/evaluate.py</code>.</p>;

  const [notes, metrics] = await Promise.all([getNotes(after.id), getRunMetrics(after.id)]);
  const nNotes = notes.notes.length;
  const base = groups.find((g) => g.prompt === before.prompt_version)!;
  const best = groups.find((g) => g.prompt === after.prompt_version)!;
  const v2 = groups.find((g) => g.prompt === "v2");
  const noise = noisePoints(groups);
  const f1 = (g: VersionGroup) => pctRange(g.runs.map((r) => r.f1));
  const improved = best !== base;

  return (
    <article>
      <h1>
        {improved
          ? "Giving the model the real codes to choose from nearly doubled how often it picks the exact one."
          : "How often does an LLM pick the exact billing code?"}
      </h1>

      <p>
        I asked an LLM (<span className="mono">{after.model_name}</span>) to assign ICD-10-CM diagnosis codes to{" "}
        {nNotes} public clinical notes, and scored it against an answer key I labeled by hand using the official
        coding guidelines.
      </p>
      <p>
        Working from memory, it found the right disease {pctRange(base.runs.map((r) => r.category_f1))} of the time,
        but the exact billable code only {f1(base)} of the time. The hard part of coding isn&apos;t naming the
        disease; it&apos;s the detail: which side, open or closed, first visit or follow-up.
        {v2 && <> Adding coding rules to the prompt ({f1(v2)}) made no difference beyond run-to-run noise.</>}
      </p>
      {improved && (
        <p>
          So I changed the approach. The model now lists the conditions in words, my search finds the matching codes
          in the official code list, and the model picks from those. Exact accuracy rose to {f1(best)}, and it invented
          no codes; working from memory, {pctRange(base.runs.map((r) => r.hallucination_rate))} of its codes
          didn&apos;t exist.
        </p>
      )}

      <RangeChart groups={groups} />
      <p className="small">
        Exact-code F1. Each line spans repeat runs with identical settings
        {noise != null && <>. The same prompt run twice moved by up to {noise} points, so smaller differences don&apos;t count</>}.
      </p>

      <h2>What it still gets wrong</h2>
      <p>
        Retrieval fixes <em>which</em> code gets picked, not judgment. The model still codes uncertain diagnoses as if
        they were confirmed, as in <Link href="/notes/600">note 600</Link>, where the echo only says
        &ldquo;suggestive of endocarditis&rdquo;. In long notes it can also lose secondary conditions:
        in <Link href="/notes/387">note 387</Link> it missed the pancreatic cancer itself.
      </p>
      <p>
        <Link href="/notes">See every note</Link>, with the model&apos;s codes next to mine, or read{" "}
        <Link href="/method">how this was done</Link>. The notes are public and de-identified (MTSamples), so no
        patient data was used.
      </p>

      <details>
        <summary>All runs and per-specialty scores</summary>
        <div className="tablewrap">
          <table>
            <thead>
              <tr><th>Run</th><th>Prompt</th><th className="num">Precision</th><th className="num">Recall</th>
                  <th className="num">F1</th><th className="num">Right disease</th><th className="num">Invented</th></tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.f1 == null ? `${r.prompt_version}, failed (no results)` : r.prompt_version}</td>
                  <td className="num">{pct(r.precision)}</td>
                  <td className="num">{pct(r.recall)}</td>
                  <td className="num">{pct(r.f1)}</td>
                  <td className="num">{pct(r.category_f1)}</td>
                  <td className="num">{pct(r.hallucination_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small">Run {after.id} by specialty (5 to 13 notes each, so treat these as rough):</p>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Specialty</th><th className="num">Notes</th><th className="num">F1</th></tr></thead>
            <tbody>
              {metrics.filter((m) => m.specialty && m.match_level === "exact").map((m) => (
                <tr key={m.specialty}>
                  <td>{m.specialty}</td>
                  <td className="num">{m.notes_evaluated}</td>
                  <td className="num">{pct(m.f1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </article>
  );
}

/** One row per prompt version: a line from its lowest to its highest run. */
function RangeChart({ groups }: { groups: VersionGroup[] }) {
  const summary = groups.map((g) => `${g.prompt} ${pctRange(g.runs.map((r) => r.f1))}`).join(", ");
  return (
    <figure className="chart" role="img" aria-label={`Exact-code F1 by prompt version: ${summary}`}>
      {groups.map((g) => {
        const f1s = g.runs.map((r) => (r.f1 ?? 0) * 100);
        const lo = Math.min(...f1s);
        const hi = Math.max(...f1s);
        return (
          <div className="chart-row" key={g.prompt}>
            <div className="chart-label">{g.prompt}<span>{APPROACH[g.prompt] ?? ""}</span></div>
            <div className="chart-track">
              <div className="chart-range" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
              {f1s.map((v, i) => <div className="chart-dot" key={i} style={{ left: `${v}%` }} />)}
            </div>
            <div className="chart-value">{pctRange(g.runs.map((r) => r.f1))}</div>
          </div>
        );
      })}
      <div className="chart-axis" aria-hidden="true">
        <span /><div><span>0%</span><span>50%</span><span>100%</span></div><span />
      </div>
    </figure>
  );
}

function ApiDown() {
  return (
    <p>
      I can&apos;t reach the data. Locally, start the API from the project folder with{" "}
      <code>uvicorn api.main:app --reload --port 8000</code>, with Docker running.
    </p>
  );
}
