# ScoRe Orchestrator Replay

An animated replay of real ScoRe runs: what the planner, the orchestrator and the executor
say to each other, how big every prompt is, and how that compares with the frontier model
working alone.

```
python demo/run_demo.py
```

This reads every run folder in `runs/` (anything with a `results.jsonl`), writes
`demo/data.js`, and opens `demo/index.html` in your browser. No server and no installs. It
works offline (it falls back to system fonts). Run it again after new runs to include them.

Every message and number on screen comes from the run logs. The frontier-alone run of the
same task (`B_frontier`) is the baseline in the token strip, the prompt gauge and the results.

## Presenting

1. The page opens on **The problem**: frontier alone's prompt grows every call, next to
   ScoRe's planner prompt, which stays flat. Press Enter to start the replay.
2. Step through with → / ←. Each message says who sent it to whom and what it carried. A
   "Why it matters" line explains the moments that show ScoRe's advantage.
3. At the end, or with **Results** / End, the results screen compares all four runs.

| Action | Key |
|---|---|
| Next / previous | → / ← |
| Play / pause | Space |
| Restart / results | Home / End |
| Switch between the main runs | 1–4 |
| Close an overlay | Esc |

`demo/detailed/index.html` is the light, detailed view: it shows the code and output of
every step, with prompts drawn to scale.
