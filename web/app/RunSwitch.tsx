// "Before (v1) · After (v3)" links, plus the other runs in small text.
// Used by the notes list and the note page. Plain links: no JavaScript needed.
import Link from "next/link";
import type { Run } from "@/lib/api";
import { runName } from "@/lib/summary";

type Props = { runs: Run[]; current: number; before?: Run; after?: Run; href: (runId: number) => string };

export default function RunSwitch({ runs, current, before, after, href }: Props) {
  const main = [before, after].filter((r): r is Run => r != null);
  const others = runs.filter((r) => r.f1 != null && !main.some((m) => m.id === r.id));
  const item = (r: Run) =>
    r.id === current
      ? <strong key={r.id} aria-current="true">{runName(r, before, after)}</strong>
      : <Link key={r.id} href={href(r.id)}>{runName(r, before, after)}</Link>;

  return (
    <nav className="switch" aria-label="Which run to show">
      {main.map((r, i) => [i > 0 && <span key={`s${i}`} className="sep">·</span>, item(r)])}
      {others.length > 0 && <span className="sep">· other runs:</span>}
      {others.map((r) => item(r))}
    </nav>
  );
}
