"""Per-task memory and retrieval for the executor's briefing (config: retrieval.enabled).

Built fresh for every task inside run_score() and dropped when the task ends. It reads no files
and writes nothing to disk, so nothing learned on one task (or one run) can reach another.

Two stores:

  variables  The data. Every result from the apps lives in a REPL variable: one a model named, or
             `stepN_output`, which the orchestrator saves automatically when a step only printed
             its result. Each variable has a description: the model's own end-of-line comment on
             the assignment if it wrote one (`msgs = ...  # texts with the payer`), otherwise one
             built from the code that created it. If a variable's value changes and nobody
             re-describes it, its description is marked as possibly outdated.

  text       What the models wrote: visible thoughts (never reasoning traces), the planner's
             instruction blocks, the executor's hand-back reasons, each step's code, and errors.

Before every executor window the planner's latest instructions are the query. Sent to the
executor:
  - variables the instructions name, plus any whose name/description matches the query;
  - text chunks that contain an exact identifier from the query (an ID, email, number or variable
    name), or match it by keywords, or by embedding similarity at or above a low threshold;
  - the most recent errors (so mistakes aren't repeated);
best first, within a character budget. There is no top-k: everything that passes is sent.
The executor can ask for more with the search_context(query) tool.

Embeddings are optional: without an embedder (or if the embedding API fails) selection falls back
to exact and keyword matching only, and the run carries on.
"""

from __future__ import annotations

import ast
import hashlib
import io
import json
import math
import re
import time
import tokenize
from dataclasses import dataclass, field
from typing import Any, Callable

import httpx

from . import clock
from .llm import Usage

# --------------------------------------------------------------------------- text matching
_WORD = re.compile(r"[A-Za-z0-9_@.\-$]+")
_STOP = {
    "the", "and", "for", "with", "that", "this", "from", "into", "your", "you", "its", "are", "was", "were",
    "will", "can", "all", "any", "each", "use", "using", "used", "then", "than", "not", "but", "have", "has",
    "had", "step", "steps", "print", "printed", "result", "results", "store", "stored", "variable", "variables",
    "apis", "api", "app", "call", "code", "value", "values", "list", "dict", "str", "int", "none", "true",
    "false", "subgoal", "known", "success", "check", "hand", "back", "executor", "planner", "if", "of", "to",
    "in", "on", "it", "is", "be", "as", "an", "or", "by", "at", "a", "do", "so", "no",
}


def _tokens(text: str) -> set[str]:
    out: set[str] = set()
    for raw in _WORD.findall(text.lower()):
        w = raw.strip(".-$")
        if len(w) < 2:
            continue
        if w not in _STOP:
            out.add(w)
        for part in re.split(r"[_.@\-]", w):
            if len(part) >= 3 and part not in _STOP:
                out.add(part)
    return out


def _identifiers(text: str) -> set[str]:
    """Exact things worth matching literally: IDs, numbers, emails, snake_case names, quoted strings."""
    ids = set()
    for raw in _WORD.findall(text):
        w = raw.strip(".-")
        if len(w) < 3:
            continue
        if "@" in w or "_" in w or any(c.isdigit() for c in w):
            ids.add(w.lower())
    for q in re.findall(r"""['"]([^'"\n]{3,60})['"]""", text):
        ids.add(q.lower())
    return ids


def _lexical(q: set[str], c: set[str]) -> float:
    if not q or not c:
        return 0.0
    return len(q & c) / math.sqrt(len(q) * len(c))


def _cos(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def _unit(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


# --------------------------------------------------------------------------- embeddings
class Embedder:
    """Calls an OpenAI-compatible /embeddings endpoint (NVIDIA's free API by default).

    Returns None instead of raising, so a failing embedding API never stops a run."""

    def __init__(self, base_url: str, api_key: str | None, model: str, rpm: int = 10, timeout_s: float = 60,
                 on_usage: Callable[[Usage], None] | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.min_interval = 60.0 / rpm if rpm else 0.0
        self.on_usage = on_usage
        self._last = 0.0
        self._http = httpx.Client(timeout=timeout_s)
        self.failures = 0

    def embed(self, texts: list[str], input_type: str) -> list[list[float]] | None:
        out: list[list[float]] = []
        for i in range(0, len(texts), 32):
            part = self._embed_batch([t[:2000] for t in texts[i:i + 32]], input_type)
            if part is None:
                return None
            out.extend(part)
        return out

    def _embed_batch(self, texts: list[str], input_type: str) -> list[list[float]] | None:
        body = {"model": self.model, "input": texts, "input_type": input_type, "encoding_format": "float"}
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        for attempt in range(3):
            wait = self._last + self.min_interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            t0 = clock.now()
            try:
                r = self._http.post(f"{self.base_url}/embeddings", json=body, headers=headers)
            except httpx.HTTPError:
                time.sleep(2 * (attempt + 1))
                continue
            if r.status_code == 200:
                try:
                    data = r.json()["data"]
                    vecs = [_unit(d["embedding"]) for d in sorted(data, key=lambda d: d.get("index", 0))]
                except (ValueError, KeyError, TypeError):
                    break
                if self.on_usage:
                    u = (r.json().get("usage") or {})
                    self.on_usage(Usage(prompt_tokens=int(u.get("prompt_tokens") or 0), calls=1, latency_s=clock.now() - t0))
                return vecs
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(3 * (attempt + 1))
                continue
            break
        self.failures += 1
        return None


# --------------------------------------------------------------------------- stores
@dataclass
class Chunk:
    id: int
    kind: str          # thought | instructions | handback | code | error
    step: int | None
    window: int | None
    actor: str
    text: str

    def label(self) -> str:
        where = f"step {self.step}" if self.step else f"window {self.window}"
        return f"[{where}, {self.actor}, {self.kind}]"


@dataclass
class VarInfo:
    name: str
    description: str
    origin: str        # "model" (its own comment) | "auto" (from the code) | "capture" (stepN_output)
    step: int
    actor: str
    fingerprint: str = ""
    stale: bool = False


@dataclass
class Packet:
    """What one executor window was given."""
    var_names: list[str] = field(default_factory=list)
    var_text: str = ""
    chunks: list[Chunk] = field(default_factory=list)
    chunk_text: str = ""
    scores: dict[str, float] = field(default_factory=dict)
    embeddings_used: bool = False

    def log(self) -> dict[str, Any]:
        return {
            "vars_sent": self.var_names,
            "chunks_sent": [{"id": c.id, "kind": c.kind, "step": c.step, "actor": c.actor,
                             "score": round(self.scores.get(f"c{c.id}", 0.0), 3)} for c in self.chunks],
            "embeddings_used": self.embeddings_used,
        }


def _assignment_comments(code: str) -> dict[str, tuple[str, str]]:
    """{name: (comment or "", source line)} for names assigned at the top level of the code."""
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return {}
    comments: dict[int, str] = {}
    try:
        for tok in tokenize.generate_tokens(io.StringIO(code).readline):
            if tok.type == tokenize.COMMENT:
                comments[tok.start[0]] = tok.string.lstrip("#").strip()
    except (tokenize.TokenError, IndentationError):
        pass
    lines = code.splitlines()
    out: dict[str, tuple[str, str]] = {}
    for node in tree.body:
        targets: list[ast.expr] = []
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, (ast.AugAssign, ast.AnnAssign)):
            targets = [node.target]
        else:
            continue
        names = []
        for t in targets:
            names += [n.id for n in ast.walk(t) if isinstance(n, ast.Name)]
        end = getattr(node, "end_lineno", node.lineno) or node.lineno
        comment = comments.get(end) or comments.get(node.lineno) or ""
        src = lines[node.lineno - 1].strip() if 0 < node.lineno <= len(lines) else ""
        for n in names:
            out[n] = (comment, src)
    return out


def names_loaded(code: str) -> set[str]:
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return set()
    return {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}


def _only_doc_lookups(code: str) -> bool:
    calls = re.findall(r"apis\s*\.\s*(\w+)\s*\.", code)
    return bool(calls) and all(c == "api_docs" for c in calls)


def _parse_output(output: str) -> Any:
    text = output.strip()
    for parse in (json.loads, ast.literal_eval):
        try:
            return parse(text)
        except Exception:
            continue
    return text


def _fingerprint(value: Any) -> str:
    try:
        r = repr(value)
    except Exception:
        r = f"<{type(value).__name__}>"
    return hashlib.md5(r[:20000].encode("utf-8", "replace")).hexdigest()


def _preview(value: Any, n: int = 100) -> str:
    try:
        r = repr(value)
    except Exception:
        r = "<unprintable>"
    r = r.replace("\n", " ")
    return r if len(r) <= n else r[: n - 1] + "…"


# --------------------------------------------------------------------------- the memory
class TaskMemory:
    def __init__(self, embedder: Embedder | None = None, min_similarity: float = 0.10, lexical_min: float = 0.12,
                 relative_cutoff: float = 0.6, context_chunks: bool = False, search_tool: bool = False,
                 max_context_chars: int = 6000, max_vars: int = 25, max_errors: int = 4, auto_capture: bool = True,
                 capture_min_chars: int = 30) -> None:
        self.embedder = embedder
        self.min_similarity = min_similarity
        self.lexical_min = lexical_min
        # Text chunks from one task all look alike to an embedding model (same apps, same code style),
        # so an absolute threshold lets nearly everything through. A chunk must also score at least
        # this fraction of the best match. Still no top-k: every chunk above the line is sent.
        self.relative_cutoff = relative_cutoff
        # Default (variables only): the executor's briefing stays exactly as in v7 except that it lists
        # the selected variables instead of all of them. context_chunks / search_tool switch on the
        # experimental extras (earlier context from what the models wrote, and a search tool).
        self.context_chunks = context_chunks
        self.search_tool = search_tool
        self.max_context_chars = max_context_chars
        self.max_vars = max_vars
        self.max_errors = max_errors
        self.auto_capture = auto_capture
        self.capture_min_chars = capture_min_chars
        self.chunks: list[Chunk] = []
        self.vars: dict[str, VarInfo] = {}
        self._vecs: dict[str, list[float]] = {}      # passage text -> unit vector (this task only)
        self._embed_ok = embedder is not None

    # ---- recording
    def _add_chunk(self, kind: str, text: str, step: int | None, window: int | None, actor: str) -> None:
        if not self.context_chunks:
            return
        text = text.strip()
        if text:
            self.chunks.append(Chunk(len(self.chunks) + 1, kind, step, window, actor, text))

    def record_text(self, kind: str, text: str | None, window: int | None, actor: str) -> None:
        if text:
            self._add_chunk(kind, text[:3000], None, window, actor)

    def record_step(self, env: Any, step: int, actor: str, window: int | None, thought: str, code: str,
                    output: str, error: bool) -> str | None:
        """Store what a step wrote and keep the variable descriptions current.
        Returns the name of an auto-captured output variable, if one was created."""
        for para in re.split(r"\n\s*\n", thought or ""):
            if len(para.strip()) >= 20:
                self._add_chunk("thought", para[:1500], step, window, actor)
        if not error and not _only_doc_lookups(code):   # doc lookups are covered by the API reference
            self._add_chunk("code", code[:1500], step, window, actor)
        if error:                                        # an error chunk carries its own code
            tail = output.strip()[-600:]
            self._add_chunk("error", f"{code.strip()[:600]}\n-> {tail}", step, window, actor)

        state = _state(env)
        assigned = _assignment_comments(code)
        for name, (comment, src) in assigned.items():
            if name not in state:
                continue
            fp = _fingerprint(state[name])
            if comment:
                self.vars[name] = VarInfo(name, comment, "model", step, actor, fp)
            elif name in self.vars and self.vars[name].origin == "model":
                info = self.vars[name]
                if info.fingerprint != fp:
                    info.stale, info.fingerprint = True, fp
            else:
                self.vars[name] = VarInfo(name, f"set by `{src[:150]}`", "auto", step, actor, fp)
        # names created some other way (loops, imports of data, ...) and changes nobody described
        for name, value in state.items():
            info = self.vars.get(name)
            if info is None:
                self.vars[name] = VarInfo(name, f"created in step {step}", "auto", step, actor, _fingerprint(value))
            elif name not in assigned and info.origin != "capture":
                fp = _fingerprint(value)
                if fp != info.fingerprint:
                    info.fingerprint = fp
                    info.stale = info.origin == "model"

        if (self.auto_capture and not error and not assigned and len(output.strip()) >= self.capture_min_chars
                and not _only_doc_lookups(code) and hasattr(env, "capture_output")):
            name = f"step{step}_output"
            value = _parse_output(output)
            try:
                env.capture_output(name, value)
            except Exception:
                return None
            first = (code.strip().splitlines() or [""])[0][:150]
            self.vars[name] = VarInfo(name, f"what step {step} ({actor}) printed, from `{first}`", "capture", step, actor,
                                      _fingerprint(value))
            return name
        return None

    # ---- embeddings
    def _embed_passages(self, texts: list[str]) -> bool:
        if not self._embed_ok or self.embedder is None:
            return False
        todo = [t for t in dict.fromkeys(texts) if t not in self._vecs]
        if todo:
            vecs = self.embedder.embed(todo, "passage")
            if vecs is None or len(vecs) != len(todo):
                self._embed_ok = False
                return False
            self._vecs.update(zip(todo, vecs))
        return True

    def _embed_query(self, query: str) -> list[float] | None:
        if not self._embed_ok or self.embedder is None:
            return None
        v = self.embedder.embed([query], "query")
        if not v:
            self._embed_ok = False
            return None
        return v[0]

    # ---- selection
    def select(self, query: str, env: Any, exclude_text: str = "") -> Packet:
        state = _state(env)
        q_tok, q_ids = _tokens(query), _identifiers(query)
        var_texts = {n: f"{n}: {self.vars[n].description if n in self.vars else ''}" for n in state}
        chunks = [c for c in self.chunks if c.text != exclude_text.strip()]
        qv = self._embed_query(query) if (var_texts or chunks) else None
        embedded = qv is not None and self._embed_passages(list(var_texts.values()) + [c.text for c in chunks])
        pk = Packet(embeddings_used=embedded)

        # variables
        scored_vars: list[tuple[float, str]] = []
        for name, text in var_texts.items():
            named = re.search(rf"\b{re.escape(name)}\b", query) is not None
            exact = any(i in _preview(state[name], 20000).lower() for i in q_ids if len(i) >= 5)
            lex = _lexical(q_tok, _tokens(text))
            emb = _cos(qv, self._vecs[text]) if embedded and text in self._vecs else 0.0
            if named or exact or lex >= self.lexical_min or emb >= self.min_similarity:
                scored_vars.append(((2.0 if named else 0.0) + (1.0 if exact else 0.0) + max(lex, emb), name))
                pk.scores[f"v:{name}"] = max(lex, emb)
        scored_vars.sort(reverse=True)
        pk.var_names = [n for _, n in scored_vars[: self.max_vars]]

        # text chunks: exact identifiers, keywords or meaning, plus the most recent errors
        errors = [c for c in chunks if c.kind == "error"][-self.max_errors:]
        scored_chunks: list[tuple[float, Chunk]] = []
        sims = {c.id: (_cos(qv, self._vecs[c.text]) if embedded and c.text in self._vecs else 0.0) for c in chunks}
        lexs = {c.id: _lexical(q_tok, _tokens(c.text)) for c in chunks}
        emb_line = max(self.min_similarity, self.relative_cutoff * max(sims.values(), default=0.0))
        lex_line = max(self.lexical_min, self.relative_cutoff * max(lexs.values(), default=0.0))
        for c in chunks:
            low = c.text.lower()
            exact = any(i in low for i in q_ids)
            lex, emb = lexs[c.id], sims[c.id]
            is_recent_error = c in errors
            if exact or (lex >= lex_line) or (embedded and emb >= emb_line) or is_recent_error:
                score = (1.0 if exact else 0.0) + max(lex, emb) + (0.5 if is_recent_error else 0.0)
                scored_chunks.append((score, c))
                pk.scores[f"c{c.id}"] = max(lex, emb)
        scored_chunks.sort(key=lambda sc: (-sc[0], -sc[1].id))

        budget = self.max_context_chars
        pk.var_text = self.render_vars(pk.var_names, state)
        budget -= len(pk.var_text)
        lines = []
        for _, c in scored_chunks:
            line = f"{c.label()}\n{c.text}"
            if len(line) > budget:
                continue
            pk.chunks.append(c)
            lines.append(line)
            budget -= len(line) + 2
        pk.chunks.sort(key=lambda c: c.id)
        pk.chunk_text = "\n\n".join(f"{c.label()}\n{c.text}" for c in pk.chunks) or "(nothing relevant yet)"
        return pk

    def render_vars(self, names: list[str], state: dict[str, Any] | None = None) -> str:
        if not names:
            return "(none selected)"
        out = []
        for n in names:
            if state is not None and n not in state:
                continue
            v = state[n] if state is not None else None
            info = self.vars.get(n)
            size = f" (len {len(v)})" if isinstance(v, (list, dict, tuple, set)) else ""
            desc = info.description if info else ""
            if info and info.stale:
                desc += " (may be outdated: value changed since this description)"
            src = f" [step {info.step}, {info.actor}]" if info else ""
            out.append(f"{n}: {type(v).__name__}{size} = {_preview(v)}  # {desc}{src}")
        return "\n".join(out)

    def search(self, query: str, env: Any) -> str:
        pk = self.select(query, env)
        return ("Variables:\n" + pk.var_text + "\n\nEarlier context:\n" + pk.chunk_text)[: self.max_context_chars]

    def all_var_names(self, env: Any) -> list[str]:
        return list(_state(env))


def _state(env: Any) -> dict[str, Any]:
    hook = getattr(env, "state_items", None)
    if hook is None:
        return {}
    try:
        return dict(hook() or {})
    except Exception:
        return {}


def build_memory(cfg: dict[str, Any], on_usage: Callable[[Usage], None] | None = None) -> TaskMemory | None:
    """A fresh memory for one task, or None if retrieval is off."""
    import os

    rcfg = cfg.get("retrieval") or {}
    if not rcfg.get("enabled"):
        return None
    embedder = None
    model = rcfg.get("embed_model")
    if model:
        pcfg = (cfg.get("providers") or {}).get(rcfg.get("embed_provider", "nvidia"), {})
        key = os.environ.get(pcfg.get("api_key_env", "")) if pcfg.get("api_key_env") else None
        if pcfg.get("base_url"):
            embedder = Embedder(pcfg["base_url"], key, model, rpm=int(rcfg.get("embed_rpm", 10)), on_usage=on_usage)
    return TaskMemory(
        embedder=embedder,
        min_similarity=float(rcfg.get("min_similarity", 0.10)),
        lexical_min=float(rcfg.get("lexical_min", 0.12)),
        relative_cutoff=float(rcfg.get("relative_cutoff", 0.6)),
        context_chunks=bool(rcfg.get("context_chunks", False)),
        search_tool=bool(rcfg.get("search_tool", False)),
        max_context_chars=int(rcfg.get("max_context_chars", 6000)),
        max_vars=int(rcfg.get("max_vars", 25)),
        max_errors=int(rcfg.get("max_errors", 4)),
        auto_capture=bool(rcfg.get("auto_capture", True)),
    )
