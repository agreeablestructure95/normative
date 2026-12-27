import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Answer, Claim, Source } from "../../lib/answer.ts";
import { Results } from "./Results.tsx";

type Doc = { title: string; year: number; month: string; status: string; replaces: number[] };
type Found = { sources: Source[]; docs: Record<number, Doc>; replaced: { old: number; now: number[] }[]; weak: boolean; ms: number };
type Entry = { id: number; q: string; found?: Found; answer?: Answer; off?: "busy" | "off"; error?: string };

const EXAMPLES = [
  "Can a GET request have a body?",
  "What's the difference between no-cache and no-store?",
  "Is the plus sign allowed in an email address?",
  "Should I return 401 or 403?",
  "Is the path in a URL case sensitive?",
  "What does RFC 2616 section 14.9 say today?",
];

const ask = async (path: string, q: string) => {
  const r = await fetch(`/api/${path}?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(65_000) }).catch((e) => (e?.name === "TimeoutError" ? "late" : null));
  if (r === "late") return { error: "The server is taking too long. Try again in a minute." };
  if (!r) return { error: "Can't reach the server. Check your connection and try again." };
  const d = await r.json().catch(() => ({ error: "The server sent something unreadable. Try again." }));
  return r.ok ? { data: d } : { error: String(d.error), status: r.status };
};
const wanted = () => new URLSearchParams(location.search).get("q")?.trim().slice(0, 300) ?? "";

export function App() {
  const [entries, setEntries] = useState<Entry[]>([]), [text, setText] = useState(wanted), [page, setPage] = useState(location.pathname);
  const next = useRef(1), box = useRef<HTMLTextAreaElement>(null);
  const patch = useCallback((id: number, p: Partial<Entry>) => setEntries((l) => l.map((e) => (e.id === id ? { ...e, ...p } : e))), []);

  const run = useCallback(async (q: string, push = true) => {
    q = q.replace(/\s+/g, " ").trim();
    if (q.length < 3) return;
    const id = next.current++;
    setText(q);
    if (push) history.pushState(null, "", `/?q=${encodeURIComponent(q)}`);
    setPage("/");
    setEntries((l) => [{ id, q }, ...l.filter((e) => e.q !== q)].slice(0, 12));
    // both at once: the answer doesn't need to wait for the sections to reach the browser and come back
    const later = ask("answer", q), s = await ask("search", q);
    if (s.error) return patch(id, { error: s.error });
    patch(id, { found: s.data });
    const a = await later;
    if (a.data) patch(id, { answer: a.data });
    else patch(id, a.error === "busy" || a.error === "off" ? { off: a.error } : { off: "busy" });
  }, [patch]);

  useEffect(() => {
    if (wanted() && location.pathname === "/") void run(wanted(), false);
    else void fetch("/api/ready").catch(() => null); // wakes a sleeping server while the question is being typed
    const back = () => { setPage(location.pathname); setText(wanted()); if (wanted()) void run(wanted(), false); };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [run]);
  useEffect(() => { document.title = entries[0] && page === "/" ? `${entries[0].q} | Normative` : "Normative: ask the RFCs"; }, [entries, page]);

  const go = (to: string) => (e: React.MouseEvent) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); history.pushState(null, "", to); setPage(to); if (to === "/") { setText(""); box.current?.focus(); } scrollTo(0, 0); };
  const submit = () => { box.current?.blur(); void run(text); };

  return (
    <div className="form">
      <header className="mast">
        <a className="name" href="/" onClick={go("/")}>Normative</a>
        <nav><a href="/results" aria-current={page === "/results" ? "page" : undefined} onClick={go("/results")}>How accurate is it?</a><a href="https://github.com/agreeablestructure95/normative">Code</a></nav>
      </header>
      {page === "/results" ? <Results /> : (
        <main>
          <form className="ask" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {!entries.length && <h1>Ask the documents that define the internet.</h1>}
            <div className="line">
              <label htmlFor="q">Question</label>
              <textarea id="q" ref={box} rows={1} maxLength={300} value={text} autoFocus={!wanted()} enterKeyHint="search" placeholder={EXAMPLES[0]}
                onChange={(e) => setText(e.target.value.replace(/\n/g, " "))} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
              <button disabled={text.trim().length < 3}>Ask</button>
            </div>
            {!entries.length && (
              <>
                <p className="about">772 RFCs in force today, from HTTP and TLS to DNS and email. Each claim in an answer is quoted from the section that says so, and if the RFCs don't cover something, you'll be told.</p>
                <ul className="examples">{EXAMPLES.map((q) => <li key={q}><a href={`/?q=${encodeURIComponent(q)}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); void run(q); }}>{q}</a></li>)}</ul>
              </>
            )}
          </form>
          {entries.map((e, i) => <Item key={e.id} entry={e} open={i === 0} onAsk={run} onRetry={() => void run(e.q, false)} />)}
        </main>
      )}
      <footer>
        <p>RFC text © IETF Trust and its authors, quoted unchanged. This isn't an IETF service. Read the full section before you build on an answer.</p>
        <p>What happens to your question: it goes to Groq, which runs the language model, and the answer is kept for up to 30 days so asking again is instant. Your network address is used only to limit how many questions one visitor can ask. There are no accounts, cookies or trackers. Leave out anything private.</p>
      </footer>
    </div>
  );
}

const link = (s: { rfc: number; sec: string }) => `https://www.rfc-editor.org/rfc/rfc${s.rfc}.html#${s.sec === "abstract" ? "abstract" : /^[A-Z]/.test(s.sec) ? `appendix-${s.sec}` : `section-${s.sec}`}`;
const name = (s: { rfc: number; sec: string }) => `RFC ${s.rfc}, ${s.sec === "abstract" ? "Abstract" : /^[A-Z]/.test(s.sec) ? `Appendix ${s.sec}` : `Section ${s.sec}`}`;

function Item({ entry: { q, found, answer, off, error }, open, onAsk, onRetry }: { entry: Entry; open: boolean; onAsk: (q: string) => void; onRetry: () => void }) {
  const [shown, setShown] = useState<number | null>(null), sheet = useRef<HTMLElement>(null), at = useId();
  const claims = answer?.claims ?? [], cited = new Set(claims.map((c) => c.source));
  const active = found?.sources.find((s) => s.n === (shown ?? claims[0]?.source ?? 1));
  const show = (n: number) => {
    setShown(n);
    requestAnimationFrame(() => {
      const el = sheet.current;
      el?.querySelector("mark")?.scrollIntoView({ block: "nearest" });
      if (el && matchMedia("(max-width: 1020px)").matches) el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  };
  if (!open) return <article className="old"><a href={`/?q=${encodeURIComponent(q)}`} onClick={(e) => { e.preventDefault(); onAsk(q); scrollTo(0, 0); }}>{q}</a></article>;

  return (
    <article aria-busy={!answer && !off && !error} aria-labelledby={at}>
      <div className="answer">
        <h2 id={at} className="sr">{q}</h2>
        {found?.replaced.map((r) => <p className="replaced" key={r.old}>RFC {r.old} has been replaced{r.now.length ? <> by {list(r.now.map((n) => `RFC ${n}`))}{found.docs[r.now[0]] && <> in {found.docs[r.now[0]].month} {found.docs[r.now[0]].year}</>}. This answer uses the current text.</> : "."}</p>)}
        {error && <div role="alert"><p>{error}</p><button onClick={onRetry}>Try again</button></div>}
        {!error && !found && <p className="wait" role="status">Searching 41,721 passages</p>}
        {found && !answer && !off && <p className="wait" role="status">Reading {found.sources.length} sections</p>}
        {answer?.covered && (
          <ol className="claims">
            {claims.map((c, i) => <Line key={i} claim={c} src={found!.sources.find((s) => s.n === c.source)!} on={active?.n === c.source} onShow={() => show(c.source)} />)}
          </ol>
        )}
        {answer && !answer.covered && <p className="none">The RFCs I found don't answer this. {found!.sources.length > 0 && "These are the closest sections, in case one of them helps."}</p>}
        {off && found?.weak && <p className="none">Nothing in these RFCs matches your question closely, so they may not cover it.</p>}
        {off && !found?.weak && <p className="none">{off === "busy" ? "The answer writer has used up its free quota for now, so here are the sections that best match your question. The first is usually the one you need." : "Written answers are switched off right now. These are the sections that best match your question."}</p>}
        {answer?.covered && <p className="proof">{answer.dropped ? `${answer.dropped} ${answer.dropped === 1 ? "claim was" : "claims were"} left out because the quote behind ${answer.dropped === 1 ? "it wasn't" : "them wasn't"} in the RFC. ` : ""}Every quote was checked against the RFC text.</p>}
        {found && (
          <nav className="found" aria-label="Sections found">
            <h3>{answer?.covered ? "Sections found" : "Best matches"}</h3>
            <ul>{found.sources.map((s) => (
              <li key={s.n}><button aria-current={active?.n === s.n || undefined} onClick={() => show(s.n)}><b>{name(s)}</b> {s.title}{cited.has(s.n) && <i>cited</i>}</button></li>
            ))}</ul>
          </nav>
        )}
      </div>
      {found && active && <Sheet ref={sheet} src={active} doc={found.docs[active.rfc]} claims={claims.filter((c) => c.source === active.n)} />}
    </article>
  );
}

const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);

function Line({ claim, src, on, onShow }: { claim: Claim; src: Source; on: boolean; onShow: () => void }) {
  return (
    <li>
      <p>{claim.text} <button className="cite" aria-pressed={on} onClick={onShow}>{name(src)}</button></p>
      <blockquote>{strong(claim.quote.replace(/\s+/g, " "))}</blockquote>
    </li>
  );
}

// the words RFC 2119 gives a fixed meaning
const strong = (t: string) => t.split(/\b((?:MUST|SHALL|SHOULD|MAY|REQUIRED|RECOMMENDED|OPTIONAL)(?: NOT)?)\b/).map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : p));

function Sheet({ src, doc, claims, ref }: { src: Source; doc?: Doc; claims: Claim[]; ref: React.Ref<HTMLElement> }) {
  // overlapping quotes become one highlight
  const spans = claims.map((c) => c.at).sort((a, b) => a[0] - b[0]).reduce<[number, number][]>((l, s) => { const p = l.at(-1); if (p && s[0] <= p[1]) p[1] = Math.max(p[1], s[1]); else l.push([...s]); return l; }, []);
  // paragraph by paragraph, so that prose can wrap on a phone while diagrams and grammar stay put
  const blocks: React.ReactNode[] = [];
  for (const m of src.text.matchAll(/(?:.+\n?)+/g)) {
    const from = m.index, to = from + m[0].length, out: React.ReactNode[] = [];
    let i = from;
    for (const [a, b] of spans) {
      const s = Math.max(a, from), e = Math.min(b, to);
      if (s >= e) continue;
      out.push(<span key={i}>{strong(src.text.slice(i, s))}</span>, <mark key={`m${s}`}>{strong(src.text.slice(s, e))}</mark>); i = e;
    }
    out.push(<span key="end">{strong(src.text.slice(i, to).trimEnd())}</span>);
    const lines = m[0].trimEnd().split("\n"), prose = lines.every((l) => !/\S {3,}\S|[|=<>+]{2}|^ {6}|::=/.test(l)) && lines.slice(0, -1).every((l) => l.length > 44);
    blocks.push(<p key={from} className={prose ? "prose" : undefined}>{out}</p>);
  }
  return (
    <section className="sheet" ref={ref} aria-label={name(src)} key={src.n}>
      <header><span>RFC {src.rfc}</span><span>{doc?.title}</span><span>{doc && `${doc.month} ${doc.year}`}</span></header>
      <h3>{src.sec === "abstract" ? "Abstract" : `${src.sec}.  ${src.title}`}</h3>
      <div className="text" tabIndex={0}>{blocks}</div>
      <footer><a href={link(src)} target="_blank" rel="noreferrer">Open this section at rfc-editor.org</a>{doc && doc.replaces.length > 0 && <span>Replaces RFC {doc.replaces.slice(0, 6).join(", ")}</span>}</footer>
    </section>
  );
}
