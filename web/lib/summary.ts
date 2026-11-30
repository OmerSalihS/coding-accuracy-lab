// Small helpers that turn the list of runs into the story the pages tell:
// which prompt versions exist, which run is "before" and which is "after".
import type { Run } from "./api";

export type VersionGroup = { prompt: string; runs: Run[] };

/** Plain-language name for each prompt version. */
export const APPROACH: Record<string, string> = {
  v1: "from memory",
  v2: "plus coding rules",
  v3: "with retrieval",
};

export const scoredRuns = (runs: Run[]) => runs.filter((r) => r.f1 != null);

export function mean(xs: (number | null)[]) {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}

/** Scored runs grouped by prompt version, in order v1, v2, v3. */
export function byVersion(runs: Run[]): VersionGroup[] {
  const groups = new Map<string, Run[]>();
  for (const r of scoredRuns(runs)) groups.set(r.prompt_version, [...(groups.get(r.prompt_version) ?? []), r]);
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([prompt, rs]) => ({ prompt, runs: rs.sort((a, b) => a.id - b.id) }));
}

/** The version with the highest average exact-match F1. */
export function bestVersion(groups: VersionGroup[]) {
  return groups.reduce((a, b) => (mean(b.runs.map((r) => r.f1)) > mean(a.runs.map((r) => r.f1)) ? b : a));
}

/** "Before" = the first v1 run; "after" = the latest run of the best version. */
export function beforeAfter(runs: Run[]) {
  const groups = byVersion(runs);
  if (groups.length === 0) return { before: undefined, after: undefined, groups };
  const base = groups.find((g) => g.prompt === "v1") ?? groups[0];
  const best = bestVersion(groups);
  return { before: base.runs[0], after: best.runs[best.runs.length - 1], groups };
}

/** Largest gap in exact F1 between repeat runs of the same version, in points. */
export function noisePoints(groups: VersionGroup[]) {
  const spreads = groups
    .filter((g) => g.runs.length > 1)
    .map((g) => {
      const f1s = g.runs.map((r) => r.f1 ?? 0);
      return Math.max(...f1s) - Math.min(...f1s);
    });
  return spreads.length ? Math.round(Math.max(...spreads) * 100) : null;
}

/** "Before (v1)" / "After (v3)" / "Run 4 (v1)" */
export function runName(run: Run, before?: Run, after?: Run) {
  if (run.id === before?.id) return `Before (${run.prompt_version})`;
  if (run.id === after?.id) return `After (${run.prompt_version})`;
  return `Run ${run.id} (${run.prompt_version})`;
}
