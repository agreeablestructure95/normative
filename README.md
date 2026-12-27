# Normative

Ask how the internet works and get an answer from the documents that define it. It searches 772 RFCs in force today (HTTP, TLS, DNS, email and the rest), and every claim is quoted from the section that says so.

**[Ask it something](https://request-for-answers-six.vercel.app/)**

![Normative, on green-bar printer paper](docs/home.jpg)

- **Quotes are checked.** A claim whose quote isn't in the RFC is dropped before you see it.
- **It knows what has been replaced.** Ask about RFC 2616, section 14.9 and you get RFC 9111, section 5.2, and a note saying so.
- **It says when it doesn't know.** If the RFCs don't cover a question, you get the closest sections and no made-up answer.

## Does the search work?

People on Stack Overflow often answer by pointing at a section: "see RFC 7231, section 4.3.1". I collected 1,853 such questions from seven Stack Exchange sites. Each one is a real question with a known right place to look.

Results on the 577 questions kept out of training and tuning:

| | First result | Top 5 | Top 10 | Right RFC in top 5 |
|---|---|---|---|---|
| Word search (BM25) | 7.5% | 18.5% | 25.5% | 40.2% |
| Off-the-shelf embeddings | 9.5% | 22.9% | 30.0% | 50.4% |
| Fine-tuned embeddings | 19.9% | 40.4% | 48.9% | 71.8% |
| + how much other RFCs cite it | 23.6% | 46.6% | 55.5% | 76.9% |
| **+ word search** | **23.4%** | **48.0%** | **57.7%** | **76.8%** |

The 95% interval on 48.0% is 43.8% to 52.0%. A search takes about 25 ms on two CPU cores.

It's a hard test: the search sees only the question's title, which is often vague, and only the cited section counts as right, even when another says the same thing. `npm run eval` reproduces the table's last four steps from the files in this repository.

## How it works

1. **Splitting.** 27,466 numbered sections become 41,721 passages of about 200 words. The splitter finds 98% of the sections that people cited.
2. **Following replacements.** 45% of the citations point at an RFC that has since been replaced. Each is carried forward to the section in force, by title and wording.
3. **Fine-tuning only the question side.** Passages keep their vectors, so every training step scores each question against all 41,721 passages instead of a few sampled ones. It trained on two CPU cores, and nothing had to be re-embedded. Training data: 988 questions and 1,028 places where one RFC cites a section of another.
4. **Ranking by reliance.** PageRank over the RFCs' own citations, plus how often each section is cited. This keeps obscure documents from outranking the core ones.
5. **Answering.** Groq runs an open model on the top sections. It must return each claim with an exact quote as JSON. The server finds that quote in the source text or drops the claim.

An off-the-shelf reranker (ms-marco-MiniLM) was tried and removed: it added two seconds and no accuracy.

## Limits

- **Whether the written answers are right hasn't been measured yet.** Quotes are checked to be real, not to support the claim, so each one is shown beside it. `eval/answers.ts` runs automatic checks against a deployed site.
- The RFCs were chosen because someone on Stack Exchange mentioned them, so all the test answers are in the collection. Questions about other RFCs will do worse.
- RFC errata aren't included. RFC 3696, for example, gives a maximum email length that was later corrected.
- The free language-model quota runs out. The site then shows the matching sections without a written answer.

## Run it

```sh
npm install
npm test
npm run build && GROQ_API_KEY=... npm run serve   # http://localhost:8787
```

To deploy, import the repository in Vercel and add `GROQ_API_KEY`. Without a key it still searches. `build.ts` writes Vercel's output format directly, so the deployed function is the one tested locally: 120 MB, with the index and the model inside.

To rebuild the index and the model from scratch, run the files in `tools/` in this order: `questions.py`, `citations.py`, `rfcs.py`, `build.py`, `embed.py`, `graph.py`, `train.py`, `export.py`, `pack.ts`.

## Licences

Code: MIT. RFC text belongs to the IETF Trust and the authors, and is quoted unchanged. Question titles in `eval/questions.json` come from Stack Exchange under CC BY-SA, with a link to each. The model is a fine-tuned [snowflake-arctic-embed-s](https://huggingface.co/Snowflake/snowflake-arctic-embed-s) (Apache 2.0). This isn't an IETF service.

Built by [Siddharth T. Selvan](https://agreeablestructure95.github.io/), with Claude as a coding assistant.
