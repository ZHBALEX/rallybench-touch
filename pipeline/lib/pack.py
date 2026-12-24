"""One file format for all binary data of the game ("VPK1"): a JSON header and aligned arrays. Works in plain Python and in Blender's Python (numpy only).

    write_pack("x.pack", meta={...}, arrays={"pos": a, "idx": b}, hints={"pos": "vertex", "idx": "index"})
    meta, arrays = read_pack("x.pack")

Arrays are stored raw or gzip. The hints are used by squeeze.mjs, which rewrites a pack with the mesh codecs of meshoptimizer: "vertex" = rows of a vertex buffer (row size must be a multiple of 4 bytes),
"index" = triangle list (u16 or u32). squeeze.mjs is the last step of every asset, the game reads both variants.
Layout: "VPK1", u32 length of the header, header (JSON, padded with spaces so that the data starts at a multiple of 8), data blobs at multiples of 8, offsets count from the start of the data."""
import gzip, json, os, struct
import numpy as np

DT = {"u1": "u8", "i1": "i8", "u2": "u16", "i2": "i16", "u4": "u32", "i4": "i32", "f4": "f32", "f2": "f16"}
ND = {v: k for k, v in DT.items()}


def write_pack(path, meta=None, arrays=None, hints=None, gz=False):
    hints, blobs, table, off = hints or {}, [], {}, 0
    for k, a in (arrays or {}).items():
        a = np.ascontiguousarray(a); code = a.dtype.kind + str(a.dtype.itemsize)
        if code not in DT: raise TypeError(f"{k}: {a.dtype} is not supported, convert it first")
        b = a.astype(a.dtype.newbyteorder("<"), copy=False).tobytes(); e = dict(dtype=DT[code], shape=list(a.shape), offset=off, rawBytes=len(b), codec="raw")
        if k in hints: e["hint"] = hints[k]
        if gz: b = gzip.compress(b, 6, mtime=0); e["codec"] = "gz"
        e["bytes"] = len(b); table[k] = e; blobs.append(b + b"\0" * (-len(b) % 8)); off += len(blobs[-1])
    h = json.dumps(dict(meta=meta or {}, arrays=table), separators=(",", ":")).encode(); h += b" " * (-(8 + len(h)) % 8); os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "wb") as f: f.write(b"VPK1" + struct.pack("<I", len(h)) + h); [f.write(b) for b in blobs]
    return 8 + len(h) + off


def read_pack(path):
    """Raw and gzip arrays only (not the output of squeeze.mjs)."""
    d = open(path, "rb").read(); n = struct.unpack("<I", d[4:8])[0]; h = json.loads(d[8:8 + n]); base, out = 8 + n, {}
    for k, e in h["arrays"].items():
        b = d[base + e["offset"]:base + e["offset"] + e["bytes"]]
        if e["codec"] == "gz": b = gzip.decompress(b)
        elif e["codec"] != "raw": raise ValueError(f"{k}: codec {e['codec']} can only be read by the game")
        out[k] = np.frombuffer(b, "<" + ND[e["dtype"]]).reshape(e["shape"])
    return h["meta"], out


# ---------------------------------------------------------------- helpers for vertex formats
def oct_encode(n):
    """Unit vectors (k, 3) -> octahedral (k, 2) in -1..1."""
    n = np.asarray(n, np.float64); n = n / (np.abs(n).sum(1, keepdims=True) + 1e-20); s = np.where(n[:, :2] >= 0, 1.0, -1.0); return np.where(n[:, 2:3] < 0, (1 - np.abs(n[:, 1::-1])) * s, n[:, :2])


def snorm(a, bits): m = (1 << (bits - 1)) - 1; return np.round(np.clip(a, -1, 1) * m).astype({8: np.int8, 16: np.int16}[bits])
def unorm(a, bits): m = (1 << bits) - 1; return np.round(np.clip(a, 0, 1) * m).astype({8: np.uint8, 16: np.uint16}[bits])


def interleave(*cols):
    """Columns (n, k) of any type -> one byte matrix (n, stride) for a vertex buffer."""
    n = len(cols[0]); return np.concatenate([np.ascontiguousarray(c).reshape(n, -1).view(np.uint8).reshape(n, -1) for c in cols], 1)
