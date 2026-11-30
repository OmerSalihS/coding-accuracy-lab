// Overview page ("/"). This is a server component: it runs inside Next.js,
// asks the API for data, and sends finished HTML to the browser.
import { getNotes, getRunMetrics, getRuns, pct, pctRange, type Run } from "@/lib/api";

// Render on every request (never cache), so new runs appear immediately.
export const dynamic = "force-dynamic";

export default async function Overview() {
  let runs: Run[];
  try {
    runs = await getRuns();
  } catch {
    return <ApiDown />;
  }

  // Only runs that evaluate.py has scored have numbers to show.
  const scored = runs.filter((r) => r.f1 != null);
  if (scored.length === 0) return <p>No scored runs yet. Run <code>scripts/evaluate.py</code>.</p>;

  const latest = scored[0]; // runs arrive newest first
  const [metrics, notes] = await Promise.all([getRunMetrics(latest.id), getNotes(latest.id)]);
  const nCodes = notes.notes.reduce((sum, n) => sum + n.n_icd_labels, 0);
  const bySpecialty = metrics.filter((m) => m.specialty != null && m.match_level === "exact");

  // Noise check: the same model + prompt run more than once.
  const repeats = groupRepeats(scored);

  return (
    <>
      <h1>How often does an LLM pick the right billing code?</h1>
      <p className="lead">
        Gemini suggests ICD-10-CM codes for public, de-identified clinical notes (MTSamples).
        Every suggestion is checked against the official FY2027 code list, then scored against
        an answer key I labeled by hand using official coding guidelines.
      </p>

      {/* The stable findings: ranges across all scored runs, not one lucky run. */}
      <div className="cards">
        <Card label="Exact code correct (F1)" value={pctRange(scored.map((r) => r.f1))}
              note="Same code, every character" />
        <Card label="Right disease (F1)" value={pctRange(scored.map((r) => r.category_f1))}
              note="First 3 characters match" />
        <Card label="Made-up codes" value={pctRange(scored.map((r) => r.hallucination_rate))}
              note="Not in the official list, all caught by validation" />
        <Card label="Answer key" value={`${notes.notes.length} notes`}
              note={`${nCodes} ICD-10 codes across 3 specialties`} />
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        Ranges cover all {scored.length} scored runs. The gap between the first two numbers is the main
        finding: the model usually knows the disease, but not the exact billable code.
      </p>

      <h2>Exact vs right-disease, per run</h2>
      <div className="legend">
        <span><i className="swatch" style={{ background: "var(--accent)" }} />Exact code F1</span>
        <span><i className="swatch" style={{ background: "var(--accent-soft)", outline: "1px solid var(--accent)" }} />Right disease F1</span>
      </div>
      <div className="bars">
        {[...scored].reverse().map((r) => (
          <div className="bar-row" key={r.id}>
            <div className="bar-label">Run {r.id} · prompt {r.prompt_version}</div>
            <div className="bar-track">
              <div className="bar exact" style={{ width: `${(r.f1 ?? 0) * 85}%` }}><span>{pct(r.f1)}</span></div>
              <div className="bar category" style={{ width: `${(r.category_f1 ?? 0) * 85}%` }}><span>{pct(r.category_f1)}</span></div>
            </div>
          </div>
        ))}
      </div>

      {repeats.map((g) => (
        <div className="callout" key={g.key}>
          <strong>Noise check.</strong> Prompt {g.prompt} on {g.model} was run {g.runs.length} times
          with identical settings. Exact F1 ranged {pctRange(g.runs.map((r) => r.f1))}, a swing of{" "}
          {Math.round((g.spread) * 1000) / 10} points. Differences between prompts smaller than that
          can&apos;t be told apart from chance with {latest.notes_evaluated} labeled notes.
        </div>
      ))}

      <h2>All runs</h2>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Run</th><th>Model</th><th>Prompt</th><th>Note</th>
              <th className="num">Precision</th><th className="num">Recall</th>
              <th className="num">F1</th><th className="num">Disease F1</th><th className="num">Made up</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className={r.f1 == null ? "dim" : undefined}>
                <td>{r.id}</td>
                <td className="mono">{r.model_name}</td>
                <td>{r.prompt_version}</td>
                <td className="small">{r.comment}</td>
                <td className="num">{pct(r.precision)}</td>
                <td className="num">{pct(r.recall)}</td>
                <td className="num"><strong>{pct(r.f1)}</strong></td>
                <td className="num">{pct(r.category_f1)}</td>
                <td className="num">{pct(r.hallucination_rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        Exact-match scores on ICD-10-CM codes. Run 1 failed (Google&apos;s servers timed out) and has no score.
      </p>

      <h2>By specialty, run {latest.id}</h2>
      <div className="tablewrap">
        <table>
          <thead>
            <tr><th>Specialty</th><th className="num">Notes</th><th className="num">Precision</th>
                <th className="num">Recall</th><th className="num">F1</th></tr>
          </thead>
          <tbody>
            {bySpecialty.map((m) => (
              <tr key={m.specialty}>
                <td>{m.specialty}</td>
                <td className="num">{m.notes_evaluated}</td>
                <td className="num">{pct(m.precision)}</td>
                <td className="num">{pct(m.recall)}</td>
                <td className="num">{pct(m.f1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        Only 5 to 13 notes per specialty: treat these as rough signals, not conclusions.
      </p>
    </>
  );
}

function Card({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="card">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="note">{note}</div>
    </div>
  );
}

/** Groups scored runs that used the same model and prompt, keeping groups of 2 or more. */
function groupRepeats(runs: Run[]) {
  const groups = new Map<string, Run[]>();
  for (const r of runs) {
    const key = `${r.model_name}|${r.prompt_version}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()]
    .filter(([, rs]) => rs.length > 1)
    .map(([key, rs]) => {
      const f1s = rs.map((r) => r.f1 ?? 0);
      return { key, model: rs[0].model_name, prompt: rs[0].prompt_version, runs: rs,
               spread: Math.max(...f1s) - Math.min(...f1s) };
    });
}

function ApiDown() {
  return (
    <div className="callout">
      <strong>Can&apos;t reach the API.</strong> Start it from the project folder with{" "}
      <code>uvicorn api.main:app --reload --port 8000</code>, and make sure Docker (the database) is running.
    </div>
  );
}
