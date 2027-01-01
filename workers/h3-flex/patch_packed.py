"""Build-time insertion point for the opt-in packed DiT path."""
import ast
import hashlib
import sys
from pathlib import Path


EXPECTED = "06ebf5f2475e3d3d15d4f8227bc1ceb5b107afd451ef197c873e1217a009040b"


def patch(source: str) -> str:
    attention, = [n for n in ast.parse(source).body
                  if isinstance(n, ast.ClassDef) and n.name == "Attention"]
    forward, = [n for n in attention.body if isinstance(n, ast.FunctionDef) and n.name == "forward"]
    if hashlib.sha256(ast.unparse(forward).encode()).hexdigest() != EXPECTED:
        raise ValueError("unreviewed H3 attention implementation")
    lines = source.splitlines(keepends=True)
    index, = [i for i in range(forward.lineno - 1, forward.end_lineno)
              if lines[i].rstrip() == "        v = v.clone()"]
    lines.insert(index, """        if _h3_packed is not None and rope_freqs is not None and not self.training:
            out = _h3_packed(q, k, v, self.heads, transformer_options)
            if out is not None:
                del q, k, v
                return self.out_proj(out.squeeze(0))
""")
    return "".join(lines) + "\n_h3_packed = None\n"


if __name__ == "__main__":
    path = Path(sys.argv[1])
    path.write_text(patch(path.read_text()))
