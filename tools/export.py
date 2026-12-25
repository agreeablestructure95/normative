"""Exports the fine-tuned model to 8-bit ONNX.  Usage: export.py MODEL_DIR OUT_DIR"""
import os, shutil, sys, tempfile
import numpy as np, onnxruntime as ort, torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoModel, AutoTokenizer

src, out = sys.argv[1:]; os.makedirs(out, exist_ok=True)
tok, m = AutoTokenizer.from_pretrained(src), AutoModel.from_pretrained(src, add_pooling_layer=False, attn_implementation="eager").eval()
class Net(torch.nn.Module):
    def __init__(s): super().__init__(); s.m = m
    def forward(s, input_ids, attention_mask): return s.m(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state[:, 0]
b = tok(["can a GET request have a body", "how long can an email address be, including the domain?"], padding=True, return_tensors="pt")
with tempfile.TemporaryDirectory() as t:
    torch.onnx.export(Net(), (b["input_ids"], b["attention_mask"]), f"{t}/m.onnx", input_names=["input_ids", "attention_mask"], output_names=["vector"], dynamic_axes={"input_ids": {0: "n", 1: "len"}, "attention_mask": {0: "n", 1: "len"}}, opset_version=17, dynamo=False)
    quantize_dynamic(f"{t}/m.onnx", f"{out}/int8.onnx", weight_type=QuantType.QInt8, per_channel=True)
shutil.copy(f"{src}/tokenizer.json", out)
v = ort.InferenceSession(f"{out}/int8.onnx").run(None, {k: b[k].numpy() for k in ("input_ids", "attention_mask")})[0]
with torch.no_grad(): u = Net()(b["input_ids"], b["attention_mask"]).numpy()
print(os.path.getsize(f"{out}/int8.onnx") // 1_000_000, "MB; cosine with the full model", [round(float(a @ c / np.linalg.norm(a) / np.linalg.norm(c)), 4) for a, c in zip(u, v)])
