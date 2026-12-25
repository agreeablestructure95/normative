import test from "../../eval/search-test.json";

type Row = { at1: number; at5: number; at10: number; mrr: number; rfc5: number; ci5: number[]; ms: number };
const rows = (Object.entries(test) as [string, unknown][]).filter((r): r is [string, Row] => typeof r[1] === "object" && r[0] !== "Everything");
const pc = (x: number) => `${Math.round(x * 100)}%`;

export function Results() {
  const best = rows.at(-1)![1], base = rows[1][1];
  return (
    <main className="results">
      <h1>How accurate is it?</h1>
      <p className="big">For {pc(best.at5)} of real questions, the exact section cited in an answer is among the first five found. An off-the-shelf embedding model manages {pc(base.at5)}, and keyword search {pc(rows[0][1].at5)}.</p>
      <p>For {pc(best.rfc5)}, the right RFC is in the first five.</p>

      <h2>The test</h2>
      <p>People on Stack Overflow and its sister sites often answer a question by pointing at a section: "see RFC 7231, section 4.3.1". That makes 1,853 real questions with a known right place to look. The search was trained on 988 of them, plus 1,028 places where one RFC cites a section of another, and tuned on 288. These figures come from the other {test.questions}, which it had never seen.</p>
      <p>The test is hard on purpose. The search sees only the title of the question, which is often vague, and only the cited section counts, even when another says the same thing.</p>

      <h2>What each part adds</h2>
      <div className="printout" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Cited section found in</th><th scope="col">First</th><th scope="col">Top 5</th><th scope="col">Top 10</th><th scope="col" className="bar">Top 5, one X per 1%</th></tr></thead>
          <tbody>{rows.map(([name, r], i) => <tr key={name} className={i === rows.length - 1 ? "best" : undefined}><th scope="row">{name.replace(/^and/, "+")}</th><td>{pc(r.at1)}</td><td>{pc(r.at5)}</td><td>{pc(r.at10)}</td><td className="bar" aria-hidden="true">{"X".repeat(Math.round(r.at5 * 100))}</td></tr>)}</tbody>
        </table>
      </div>
      <p style={{ paddingTop: "var(--l)" }}>The 95% interval on that {pc(best.at5)} is {pc(best.ci5[0])} to {pc(best.ci5[1])}. The last step, word search, is within the noise.</p>

      <h2>Replaced RFCs</h2>
      <p>45% of the citations point to an RFC that has since been replaced. Those were carried forward to the section in force, matched by title and wording: RFC 2616, section 14.9 becomes RFC 9111, section 5.2. A citation with no clear successor was left out.</p>

      <h2>Written answers</h2>
      <p>Each claim has to come with words copied from an RFC. The server looks those words up in the text and drops any claim whose quote isn't there. That rules out invented quotes. It doesn't prove that the quote supports the claim, so the quote is always shown beside it.</p>
      <p>How often the written answers are right hasn't been measured yet.</p>
    </main>
  );
}
