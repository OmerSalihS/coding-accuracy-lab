// Method page ("/method"): how the numbers were produced and how far to trust them.
// Mostly fixed text; the counts come from the data so they stay current.
import Link from "next/link";
import { getNotes, getRuns } from "@/lib/api";
import { scoredRuns } from "@/lib/summary";

export const dynamic = "force-dynamic";

const RULES: [string, string][] = [
  ["Only what's documented", "I never guessed a side, cause or type. A missing detail gets the \"unspecified\" code."],
  ["The final diagnosis", "The post-op diagnosis or the impression, not the pre-op guess or the reason for referral."],
  ["Uncertainty, outpatient", "\"Rule out\", \"possible\", \"probable\" and \"suggestive of\" aren't coded; the certain symptoms are."],
  ["Uncertainty, inpatient", "In a discharge summary, an uncertain diagnosis still listed at discharge is coded as confirmed."],
  ["Symptoms", "Symptoms explained by a coded diagnosis aren't coded separately."],
  ["Current vs history", "I coded conditions the visit treats or manages. A cancer treated in the past gets a \"personal history\" code."],
  ["Conventions", "Billable codes only, combination codes, both sides when there's no bilateral code, 7th characters, fracture defaults."],
  ["No diagnosis", "A note that only describes a procedure gets no diagnosis code."],
];

const EDGE_CASES: [string, string][] = [
  ["17", "A knee replacement with no stated diagnosis or side."],
  ["98", "A pregnant patient. The pregnancy changes the coding; I labeled the fracture only."],
  ["104", "A stray \"prosthesis\" line contradicts the rest of the note."],
  ["115", "A months-long case summary rather than one visit."],
  ["209", "A \"probable\" pathological fracture. The right code depends on a bone scan that hadn't been done."],
  ["387", "An inpatient discharge summary, where the opposite uncertainty rule applies."],
  ["600", "\"Suggestive of\" endocarditis, and a code that covers two heart valves at once."],
];

export default async function MethodPage() {
  const [notes, runs] = await Promise.all([getNotes(), getRuns()]);
  const nNotes = notes.notes.length;
  const nCodes = notes.notes.reduce((s, n) => s + n.n_icd_labels, 0);
  const nScored = scoredRuns(runs).length;

  return (
    <article className="prose">
      <h1>How this was done</h1>
      <p>
        An AI that suggests billing codes is only useful if someone can say how often it&apos;s right. This page
        explains how I measured it, and how far to trust the numbers.
      </p>

      <h2>The notes</h2>
      <p>
        The notes come from MTSamples, a public collection of de-identified medical transcriptions, so no patient
        data was used. From three specialties (orthopedics, cardiology and pulmonology, gastroenterology) I loaded
        947 notes and picked 42 for testing at random, with a fixed seed so the choice can be reproduced. I excluded
        one because its text is cut off mid-report.
      </p>
      <p>
        Every code is checked against the official CDC ICD-10-CM code list for 2027 (98,403 codes). I also loaded
        the official Index, the lookup coders use to get from a doctor&apos;s words to a code (75,884 entries).
      </p>

      <h2>The answer key</h2>
      <p>
        I labeled {nNotes} notes by hand ({nCodes} diagnosis codes), following the official coding guidelines, before
        looking at any model output for them. My labeling tool rejected any code that isn&apos;t in the official
        list. I&apos;m not a certified coder, so these are reference labels assigned from public guidelines, not
        professional ground truth. The rules I applied:
      </p>
      <dl className="rules">
        {RULES.map(([rule, text]) => (
          <div key={rule}><dt>{rule}</dt><dd>{text}</dd></div>
        ))}
      </dl>
      <p className="small" style={{ marginTop: 16 }}>
        Procedure (CPT) codes are a side track: there&apos;s no free official CPT list to check them against, and I
        looked some of them up with AI help.
      </p>

      <h2>How the model was tested</h2>
      <ol>
        <li>Each note went to Gemini with a versioned prompt and a fixed answer format: code, confidence, and the line
          of the note that supports it.</li>
        <li>Every suggested code was looked up in the official list. Codes that don&apos;t exist were kept and marked,
          so I could count how often the model invents them.</li>
        <li>I compared its codes with mine, note by note, and added up the hits, wrong guesses and misses into
          precision, recall and F1. I scored two ways: the exact code, and the right disease (the first three
          characters).</li>
      </ol>
      <p>
        I compared three versions on the same model and notes. <strong>v1</strong> asks for codes directly.{" "}
        <strong>v2</strong> adds eight general coding rules. <strong>v3</strong> has the model list the conditions in
        words, searches the official list and Index for matching codes, and lets the model choose only from those;
        anything else is dropped in code. I tested v3 on notes outside the test set before running it.
      </p>
      <p>
        All {nScored} scored runs use <span className="mono">gemini-3.5-flash-lite</span>. The larger Gemini models
        returned &ldquo;high demand&rdquo; errors on the free tier, and keeping one model means only the method
        changes between runs.
      </p>

      <h2>Limits</h2>
      <ul>
        <li><strong>It&apos;s a small sample:</strong> {nNotes} notes, 5 to 13 per specialty.</li>
        <li><strong>Scores move between runs.</strong> The same prompt run twice moved by up to 5 points, so smaller
          differences don&apos;t mean anything.</li>
        <li><strong>The method was shaped by these notes.</strong> I designed v2 and v3 after reading earlier mistakes
          on them, so their scores are somewhat optimistic. Seventeen test notes are still unlabeled and unseen, kept
          back to confirm v3 on notes that never influenced it.</li>
        <li><strong>One labeler:</strong> there&apos;s no second coder to measure how much we&apos;d agree.</li>
        <li><strong>Transcriptions, not billing records.</strong> These notes weren&apos;t written for billing, and
          some are incomplete.</li>
      </ul>

      <h2>Notes worth a look</h2>
      <ul>
        {EDGE_CASES.map(([id, text]) => (
          <li key={id}><Link href={`/notes/${id}`}>Note {id}</Link>: {text}</li>
        ))}
      </ul>

      <h2>What I&apos;d do next</h2>
      <ul>
        <li>Label a few of the unseen notes and confirm v3 on them.</li>
        <li>Handle uncertainty, which retrieval can&apos;t fix: for example, a check step that asks whether each
          diagnosis is stated as certain.</li>
        <li>Make the first step list every condition in long notes.</li>
        <li>Have a certified coder label a subset, to measure how much coders themselves agree.</li>
      </ul>
    </article>
  );
}
