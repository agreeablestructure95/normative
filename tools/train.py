"""Fine-tunes the question side of the embedding model. Passages keep their vectors, so every
question can be scored against the whole corpus at every step: no sampled negatives, and an
epoch takes seconds of passage work instead of an hour.
Usage: train.py WORK_DIR BASE_MODEL VECTORS.npy OUT_DIR"""
import json, math, random, sys, time
import numpy as np, torch
from transformers import AutoModel, AutoTokenizer

work, base, npy, out = sys.argv[1:]
random.seed(0); torch.manual_seed(0); torch.set_num_threads(2)
load = lambda f: json.load(open(f"{work}/{f}.json"))
C, Q, R, ctx = load("chunks"), load("questions"), load("rank"), load("contexts")
D = torch.tensor(np.load(npy)); N = len(C)
where = {}
for i, c in enumerate(C): where.setdefault((c["rfc"], c["sec"]), []).append(i)
def gold(gs):
    ids = [i for r, s in gs for (a, b), v in where.items() if a == r and (b == s or b.startswith(s + ".")) for i in v]
    return torch.tensor(sorted(set(ids)))
feat = torch.tensor([[math.log(R["rfc"].get(str(c["rfc"]), 1e-4)), math.log1p(R["section"].get(f"{c['rfc']} {c['sec']}", 0)), float(c["part"] == 0)] for c in C])
mean, std = feat.mean(0), feat.std(0); feat = (feat - mean) / std

PRE = "Represent this sentence for searching relevant passages: "
tok, model = AutoTokenizer.from_pretrained(base), AutoModel.from_pretrained(base, add_pooling_layer=False)
def enc(texts):
    b = tok([PRE + t for t in texts], padding=True, truncation=True, max_length=96, return_tensors="pt")
    return torch.nn.functional.normalize(model(**b).last_hidden_state[:, 0], dim=1)

G = [gold(q["gold"]) for q in Q]
idx = {s: [i for i, q in enumerate(Q) if q["split"] == s and len(G[i])] for s in ("train", "dev")}
items = [(Q[i]["title"], G[i], 1.0) for i in idx["train"]]
for i in idx["train"]:  # the start of the question's own text is a second way of asking it
    b = Q[i]["body"][:260].rsplit(" ", 1)[0]
    if len(b) > 60: items.append((b, G[i], 0.5))
items += [(q, gold([g]), 0.25) for q, g in ctx if tuple(g) in where]
print(len(items), "training pairs", {k: len(v) for k, v in idx.items()}, flush=True)

w, tau = torch.nn.Parameter(torch.tensor([0.3, 0.2, 0.0])), torch.nn.Parameter(torch.tensor(math.log(25.0)))
groups = [{"params": [p for n, p in model.named_parameters() if "embeddings" not in n], "lr": 3e-5}, {"params": [w, tau], "lr": 1e-2, "weight_decay": 0}]
opt = torch.optim.AdamW(groups, weight_decay=0.05)
B, E = 24, 7; total = E * math.ceil(len(items) / B); step = 0
def score(v): return v @ D.T * tau.exp() + feat @ w

@torch.inference_mode()
def test():
    model.eval(); hit = {1: 0, 5: 0, 10: 0}; mrr = 0; ids = idx["dev"]
    for k in range(0, len(ids), 32):
        part = ids[k:k + 32]; S = score(enc([Q[i]["title"] for i in part]))
        for i, s in zip(part, S):
            seen, rank = [], 0
            for j in s.topk(200).indices.tolist():
                key = (C[j]["rfc"], C[j]["sec"])
                if key not in seen: seen.append(key)
                if (G[i] == j).any(): rank = len(seen); break
            mrr += 1 / rank if 0 < rank <= 10 else 0
            for h in hit: hit[h] += 0 < rank <= h
    model.train(); return {**{f"at{h}": round(v / len(ids), 3) for h, v in hit.items()}, "mrr": round(mrr / len(ids), 3)}

print("before", test(), flush=True); best = 0
for e in range(E):
    random.shuffle(items); t, run = time.time(), 0
    for k in range(0, len(items), B):
        step += 1; f = min(1, step / 40) * max(0.05, 1 - step / total)
        for g, lr in zip(opt.param_groups, (3e-5, 1e-2)): g["lr"] = lr * f
        part = items[k:k + B]; S = score(enc([p[0] for p in part])); lp = S - S.logsumexp(1, keepdim=True)
        loss = sum(-p[2] * torch.logsumexp(lp[r][p[1]], 0) for r, p in enumerate(part)) / sum(p[2] for p in part)
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0); opt.step(); run += loss.item()
    m = test(); print(e + 1, "loss", round(run / math.ceil(len(items) / B), 3), m, "w", [round(x, 2) for x in w.tolist()], "tau", round(tau.exp().item(), 1), round(time.time() - t), "s", flush=True)
    if m["mrr"] + m["at5"] > best: best = m["mrr"] + m["at5"]; model.save_pretrained(out); tok.save_pretrained(out); json.dump({"w": w.tolist(), "tau": tau.exp().item(), "mean": mean.tolist(), "std": std.tolist()}, open(f"{out}/scales.json", "w"))
