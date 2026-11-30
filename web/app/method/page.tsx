// Method page ("/method"): how the numbers were produced and how far to trust them.
// Mostly fixed text; the note and code counts come from the API so they stay current.
import { getNotes, getRuns } from "@/lib/api";

export const dynamic = "force-dynamic";

const RULES: [string, string][] = [
  ["Only what's documented", "Never guess side, cause or type. A missing detail gets the \"unspecified\" code."],
  ["Final diagnosis", "Post-op diagnosis or impression, not the pre-op guess or the reason for referral."],
  ["Outpatient uncertainty", "\"Rule out\", \"possible\", \"probable\", \"suggestive of\" are not coded; the certain symptoms are."],
  ["Inpatient uncertainty", "In a discharge summary, an uncertain diagnosis still listed at discharge is coded as confirmed."],
  ["Integral symptoms", "Symptoms explained by a coded diagnosis are not coded separately."],
  ["Current vs history", "Code conditions the encounter treats or manages; a past, treated cancer is a \"personal history\" code."],
  ["Conventions", "Billable codes only, combination codes, laterality (both sides when no bilateral code), 7th characters, fracture defaults."],
  ["No diagnosis", "A note that documents only a procedure gets no diagnosis code."],
];

const EDGE_CASES: [string, string][] = [
  ["17", "Knee replacement with no stated diagnosis or side."],
  ["98", "Pregnant patient: the pregnancy changes coding; labeled as the fracture only."],
  ["104", "A stray \"prosthesis\" line contradicts the rest of the note."],
  ["115", "A months-long case summary rather than one encounter."],
  ["209", "\"Probable\" pathological fracture: the right code depends on a bone scan not yet done."],
  ["252", "Source text cut off mid-report; excluded from the eval, with the reason recorded in code."],
  ["387", "Inpatient discharge summary: the opposite uncertainty rule applies."],
  ["600", "\"Suggestive of\" endocarditis, and a multiple-valve combination code."],
];

export default async function MethodPage() {
  const [notes, runs] = await Promise.all([getNotes(), getRuns()]);
  const nNotes = notes.notes.length;
  const nCodes = notes.notes.reduce((s, n) => s + n.n_icd_labels, 0);
  const nScored = runs.filter((r) => r.f1 != null).length;

  return (
    <article className="prose">
      <h1>Method</h1>
      <p className="lead">
        An AI that suggests billing codes is only useful if someone can say how often it&apos;s right.
        This page explains how the numbers were produced, and how far to trust them.
      </p>

      <h2>Data</h2>
      <p>
        Notes come from <strong>MTSamples</strong>, a public collection of de-identified medical transcriptions.
        <strong> No real patient data was used.</strong> From three specialties (Orthopedic,
        Cardiovascular / Pulmonary, Gastroenterology) I loaded 947 unique notes and picked 42 for evaluation at random
        with a fixed seed, so the choice is reproducible and not hand-picked. One was later excluded because its
        source text is cut off mid-report.
      </p>
      <p>
        Codes are checked against the official <strong>CDC ICD-10-CM FY2027</strong> code list (98,403 codes),
        and searched with the official Index and inclusion terms (75,884 entries).
      </p>

      <h2>The answer key</h2>
      <p>
        I labeled <strong>{nNotes} notes ({nCodes} ICD-10-CM codes)</strong> by hand, following the official coding
        guidelines, with every code validated against the official list as I entered it. I&apos;m not a certified coder,
        so these are <em>reference labels assigned using public guidelines</em>, not professional ground truth.
        I labeled each note before seeing any model output for it. The rules I applied:
      </p>
      <div className="tablewrap">
        <table>
          <tbody>
            {RULES.map(([rule, text]) => (
              <tr key={rule}><td><strong>{rule}</strong></td><td>{text}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: 8 }}>
        CPT procedure codes are a secondary track: there is no free official CPT list to validate against, and some
        CPT labels were looked up with AI help. ICD-10-CM is the main result.
      </p>

      <h2>Pipeline</h2>
      <ol>
        <li><strong>Predict.</strong> Each note goes to Gemini with a versioned prompt and a fixed JSON schema
          (code, type, confidence, quoted justification), at temperature 0.</li>
        <li><strong>Validate.</strong> Every suggested ICD-10-CM code is looked up in the official list and marked
          valid, header (real but not billable), or <em>not found</em> (made up). Nothing is thrown away, so the
          made-up rate can be measured.</li>
        <li><strong>Score.</strong> Suggestions are compared with the answer key per note, then hits, wrong guesses and
          misses are added up across notes (micro-averaged precision, recall and F1). Two levels: <em>exact</em> (every
          character) and <em>category</em> (first three characters: the right disease).</li>
      </ol>
      <p>
        Three prompt versions were compared on the same model and notes. <strong>v1</strong> asks for codes directly.
        <strong> v2</strong> adds eight general coding-guideline rules. <strong>v3</strong> uses retrieval: the model
        first lists the documented conditions in words, my search finds the real candidate codes in the official
        list and Index, and the model then chooses only from those candidates (off-list codes are dropped in code).
        v3 was debugged on notes outside the eval set before it was run.
      </p>
      <p>
        Model: <code>gemini-3.5-flash-lite</code>. The larger Gemini 3.8 and 3.7 Flash models returned
        &ldquo;high demand&rdquo; errors on the free tier, so all {nScored} scored runs use the same Lite model. Every
        run records its model, prompt version and settings.
      </p>

      <h2>Limitations</h2>
      <ul>
        <li><strong>Small sample.</strong> {nNotes} notes, 5 to 13 per specialty. Specialty numbers are rough signals only.</li>
        <li><strong>Run-to-run noise.</strong> The same prompt run twice moved exact F1 by about 5 points, so smaller
          differences between prompts can&apos;t be told apart from chance yet.</li>
        <li><strong>Method tuned on the test set.</strong> v2 and v3 were designed after reading earlier mistakes on these
          same notes, so their scores here are somewhat optimistic. The unlabeled eval notes are kept unseen as a
          held-out set for confirming v3 on notes that never influenced it.</li>
        <li><strong>One labeler.</strong> No second coder to measure agreement between labelers.</li>
        <li><strong>Transcriptions, not billing records.</strong> MTSamples notes were not written for billing and are
          sometimes incomplete.</li>
      </ul>

      <h2>Edge cases worth a look</h2>
      <div className="tablewrap">
        <table>
          <tbody>
            {EDGE_CASES.map(([id, text]) => (
              <tr key={id}>
                <td className="mono">{id === "252" ? id : <a href={`/notes/${id}`}>{id}</a>}</td>
                <td>{text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>What I&apos;d do next</h2>
      <ul>
        <li><strong>Confirm v3 on held-out notes</strong> labeled after the method was frozen.</li>
        <li><strong>Fix what retrieval can&apos;t.</strong> v3&apos;s remaining errors are judgment errors (coding
          &ldquo;probable&rdquo; diagnoses in outpatient notes), codes found only through the Index rather than by
          title, and secondary conditions missed in long notes.</li>
        <li><strong>Repeated runs, averaged</strong>, to separate real improvements from noise.</li>
        <li><strong>A second labeler</strong> on a subset, to measure how much coders themselves agree.</li>
      </ul>
    </article>
  );
}
