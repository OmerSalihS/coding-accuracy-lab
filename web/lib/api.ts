// Talks to the FastAPI service (api/main.py). Every page gets its data through
// these functions, so the API address and the data shapes live in one place.

// The pages fetch on the server (inside Next.js), not in the browser.
// API_URL can be set in the environment; locally it's the uvicorn server.
const API_URL = process.env.API_URL ?? "http://localhost:8000";

async function get<T>(path: string): Promise<T> {
  // cache: "no-store" = always ask the API, so new runs show up right away.
  const res = await fetch(`${API_URL}${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API ${path} returned ${res.status}`);
  return res.json() as Promise<T>;
}

// ---- Data shapes: what each endpoint returns (TypeScript "types") ----

export type Run = {
  id: number;
  model_name: string;
  prompt_version: string;
  comment: string | null;
  created_at: string;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  hallucination_rate: number | null;
  notes_evaluated: number | null;
  category_f1: number | null;
  n_predictions: number;
};

export type Metric = {
  specialty: string | null; // null = all notes together
  match_level: "exact" | "category";
  precision: number | null;
  recall: number | null;
  f1: number | null;
  hallucination_rate: number | null;
  notes_evaluated: number;
};

export type NoteSummary = {
  id: number;
  specialty: string;
  sample_name: string;
  n_icd_labels: number;
  n_cpt_labels: number;
  hits: number;
  wrong: number;
  missed: number;
  made_up: number;
};

export type Code = {
  code: string;
  display: string;
  code_type: "ICD10" | "CPT";
  description: string;
  confidence?: number;
  justification?: string;
  validation_status?: "unchecked" | "valid_billable" | "not_billable" | "not_found";
  result?: "match" | "model_only" | "missed";
};

export type NoteDetail = {
  run_id: number;
  note: { id: number; specialty: string; sample_name: string; description: string; paragraphs: string[] };
  labels: Code[];
  predictions: Code[];
  missed: Code[];
  icd10_score: { hits: number; wrong: number; missed: number; precision: number | null; recall: number | null; f1: number | null };
};

// ---- One function per endpoint ----

export const getRuns = () => get<Run[]>("/api/runs");
export const getRunMetrics = (runId: number) => get<Metric[]>(`/api/runs/${runId}/metrics`);
export const getNotes = (runId?: number) =>
  get<{ run_id: number; notes: NoteSummary[] }>(`/api/notes${runId ? `?run_id=${runId}` : ""}`);
export const getNote = (id: number, runId?: number) =>
  get<NoteDetail>(`/api/notes/${id}${runId ? `?run_id=${runId}` : ""}`);

// ---- Formatting helpers ----

/** 0.3421 -> "34.2%"; missing values show as a dash. */
export function pct(x: number | null | undefined, digits = 1): string {
  return x == null ? "—" : `${(x * 100).toFixed(digits)}%`;
}

/** A range across runs, e.g. "28–34%", or one value if they're equal. */
export function pctRange(values: (number | null)[]): string {
  const xs = values.filter((v): v is number => v != null);
  if (xs.length === 0) return "—";
  const lo = Math.round(Math.min(...xs) * 100);
  const hi = Math.round(Math.max(...xs) * 100);
  return lo === hi ? `${lo}%` : `${lo}–${hi}%`;
}
