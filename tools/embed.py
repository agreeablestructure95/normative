"""Embeds every passage as unit vectors (float32).  Usage: embed.py CHUNKS.json MODEL_DIR OUT.npy"""
import json, sys, time
import numpy as np, onnxruntime as ort
from tokenizers import Tokenizer

def text_of(c):
    # the heading carries the words people search for; the body often doesn't repeat them
    return f"RFC {c['rfc']} {c['doc']}: {' > '.join([*c['path'], c['title']])}\n" + " ".join(c["text"].split())

def session(folder, threads=2):
    o = ort.SessionOptions(); o.intra_op_num_threads = threads
    s = ort.InferenceSession(f"{folder}/int8.onnx", o, providers=["CPUExecutionProvider"])
    t = Tokenizer.from_file(f"{folder}/tokenizer.json"); t.enable_truncation(384); t.enable_padding()
    return s, t

def encode(s, t, texts, batch=8):
    order, out = sorted(range(len(texts)), key=lambda i: len(texts[i])), None
    names, start = {i.name for i in s.get_inputs()}, time.time()
    for k in range(0, len(order), batch):
        ids = order[k:k + batch]
        e = t.encode_batch([texts[i] for i in ids])
        f = {"input_ids": np.array([x.ids for x in e]), "attention_mask": np.array([x.attention_mask for x in e])}
        if "token_type_ids" in names: f["token_type_ids"] = np.zeros_like(f["input_ids"])
        v = s.run(None, f)[0][:, 0]
        v = v / np.linalg.norm(v, axis=1, keepdims=True)
        if out is None: out = np.zeros((len(texts), v.shape[1]), np.float32)
        out[ids] = v
        if k % 4000 == 0: print(k, round(time.time() - start), "s", flush=True)
    return out

if __name__ == "__main__":
    chunks, folder, dest = sys.argv[1:]
    names = json.load(open(chunks.replace("chunks", "rfcs")))
    C = json.load(open(chunks))
    for c in C: c["doc"] = names[str(c["rfc"])]["title"]
    texts = [text_of(c) for c in C]
    # passages that haven't changed since the last run keep their vectors
    try: old = dict(zip(json.load(open(dest + ".texts")), np.load(dest)))
    except FileNotFoundError: old = {}
    new = [t for t in dict.fromkeys(texts) if t not in old]
    print(len(new), "to embed", flush=True)
    if new: old.update(zip(new, encode(*session(folder), new)))
    np.save(dest, np.stack([old[t] for t in texts])); json.dump(texts, open(dest + ".texts", "w"))
