# Format for module docs in this folder

Template distilled from [`HERBASCAN.md`](HERBASCAN.md) (the most complete one) and
[`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md) (the original). Follow this for
every new/rewritten module doc so the series stays consistent and actually useful to
someone who has never opened the module before. Mirrors
[`../pages/PAGES_FORMAT.md`](../pages/PAGES_FORMAT.md)'s role for the per-page series.

## File

One file per module/service, named in SCREAMING_SNAKE_CASE after the module
(`HERBASCAN.md`, `IMAGE_QUALITY_CHECK.md`), in this folder. Register it in
[`README.md`](README.md)'s module table.

## Structure

1. **Title + intro**: `# <Module Name>` (parenthetical for what it does if the name
   alone isn't obvious, e.g. "HerbaScan (Segmentation & Measurement)"). 1-2 line intro:
   where the code lives (sibling repo vs. this monorepo — give the real path if it's
   external), which companion docs this sits next to
   ([`../DATAFLOW.md`](../DATAFLOW.md) section, [`README.md`](README.md)).

2. **`## Overview`** — one paragraph: input → output in concrete terms (not "processes
   images", say what goes in and what comes out), the entry points (CLI/API/queue
   worker/etc.) and what backs them, and — if the module vendors or wraps a large
   external dependency (a full framework copy, a big ML model) — name it and say
   explicitly that it's safe to skip reading in depth, so the reader doesn't waste time
   on code that isn't this module's own.

3. **`## How it's built`** — bulleted breakdown by subsystem/file-group. This is where
   you call out structural patterns that apply across multiple stages/routes, so later
   sections don't have to repeat them:
   - Any place the module does the *same kind of thing* in **two different
     implementations** (two parsers, two geometry functions, two auth checks) — name
     both, where each is used, and why a reader should care (numbers/behaviour can
     differ depending on which path ran).
   - Resilience/failure-handling patterns (soft-fails on missing optional deps, runs in
     a child process to survive OOM-kills, retries with backoff) — and whether the
     pattern is local to one stage or applies broadly.
   - How models/weights/config get loaded (eagerly vs. lazily, cached vs. per-call,
     auto-downloaded vs. vendored).

4. **`## Pipeline flow`** (or `## Processing flow` / `## Request flow` if the module
   isn't stage-based) — **the drill-down section; this is the part worth the most
   effort.** For a staged pipeline: a numbered list, one entry per stage, each covering:
   - The exact trigger/config flag that gates it (or "always runs, not gated").
   - The real mechanism: which function, which file (`file.py:line` when it matters),
     not just the stage's name.
   - What it reads from earlier stages and what it hands to later ones — call out when
     a later stage *finalizes* or *overwrites* something an earlier stage produced,
     and when two stages independently compute something similar (cross-reference back
     to "How it's built" rather than re-explaining).
   - The model/library used, if any, and its default enabled/disabled state and why.
   The standard here: name the mechanism, not just the concept. "Falls back to X" is
   not enough — which function, under what exact condition, with what consequence for
   the data. For a non-staged module (a single request/response service), do the same
   thing per endpoint or per request lifecycle instead of per stage.

5. **`## Data ingested`** — per entry point (route, queued job, CLI arg): the exact
   request shape (field names, not just "an image"), validation/limits, and what
   happens to the data on the way in. Then what's **produced**: trace which code path
   writes each output and which downstream consumer actually reads it. If there are
   **two parallel outputs** consumed by two different downstream paths (seen in
   `HERBASCAN.md`: a leaf-only CSV vs. an all-components JSON, each read by a different
   Laravel service) — say so explicitly and don't assume the more prominent one is the
   only one a downstream caller uses. Verify this by reading the consumer's code, not
   by assuming the producer's docstring is the whole story.

6. **`## Routes offered`** — full route table: method, path, auth, purpose. For any
   **outbound callback contract** (a service calling back into Laravel, or into another
   service), give the exact JSON payload shape(s) with field names, not a paraphrase —
   this is usually the least-documented, most load-bearing part of the integration, and
   the place most likely to have a stale doc disagree with the real code. Cite the
   schema/model file and the call site.

7. **`## Config / env`** — table of env vars: required/default/notes. Call out:
   anything that **must be manually kept in sync across two services' env files**
   (not auto-wired by `docker-compose.yml`), resource requirements (GPU/CPU, memory),
   and OS/hardware-specific failure modes if known (an OOM that produces no exception,
   a driver timeout that looks identical to a crash, etc.).

8. **`## Key files`** — table: file → responsibility, cross-referencing which stage/
   route each belongs to. Split a file's row if it has two distinct responsibilities
   worth telling apart (seen in `HERBASCAN.md`: `exporter.py`'s two output paths).

9. **`## Limitations / caveats`** — required for any module whose output is a
   prediction, measurement, or correction rather than a deterministic transform (a
   model, a fitted matrix, a heuristic threshold against real-world variation).
   Distinct from "Known gaps/gotchas" below: this section is about what the
   **approach itself** structurally cannot guarantee, not what the code gets wrong or
   a doc gets stale about. Ask: what does this technique assume that might not hold,
   and what would make its output untrustworthy even with every line of code working
   exactly as intended? Typical content:
   - What ground truth or reference data the method depends on, and what happens when
     it's thin, absent, or itself just an assumption (e.g. only one reference-card
     profile has verified values; a species with 40 training images is scored with
     the same confidence mechanism as one with 4,000, with no uncertainty adjustment
     for that difference).
   - What the model/method was validated against vs. what population it's actually
     deployed on (training distribution vs. real input).
   - Any output that *looks* like a calibrated probability or an error bound but isn't
     one (a softmax over a similarity score is a ranking, not a validated accuracy; a
     diagnostic metric that's computed but never gated on, see `COLOUR_CORRECTION.md`'s
     ΔE2000 note — that's also a limitations-adjacent gotcha, cross-link rather than
     duplicate).
   - Scope boundaries that are there by design, not by bug (a card/class profile that
     doesn't exist yet, a label set frozen to one dataset snapshot, an index-based
     mapping between two files that must stay in lockstep).
   Cite the module's own acknowledgment of a limitation where one exists (a code
   comment, a script name referenced but not shipped) rather than asserting it from
   first principles alone.

10. **`## Known gaps / gotchas`** — stale docs you found (name the file and what's
    wrong), dual implementations worth remembering, manual setup steps, anything that
    would surprise a reader who trusted the module's own documentation instead of its
    code. If the module's own docs disagree with its code, say which one to trust.

## Verification standard

- **Read the actual source, not just the module's own README/docs/comments.** Treat
  those as a hypothesis to check, not a fact to report. State explicitly when you find
  a mismatch (which file, what it claims, what the code actually does) — don't quietly
  trust whichever one sounds more authoritative.
- **When an integration has two sides** (this module calling another service, or
  another service calling this one), verify *both* sides against each other's actual
  code — not one side's comment describing what it assumes the other side does. A
  claim like "Laravel has no path for X" is a claim about Laravel's code; go read
  Laravel's code before writing it down. (A real example: an earlier draft of
  `HERBASCAN.md` claimed Laravel never consumes a particular output file — reading
  `ComponentIngestService.php` directly showed the opposite was true.)
- **Cite `file:line`** for anything load-bearing — callback/request payload shapes,
  the specific line a fallback triggers on, a default value. A reader should be able
  to jump straight to the proof.
- **Name the mechanism, not the concept.** "It validates the input" tells a reader
  nothing they can verify or act on; "`require_api_key` rejects both a mismatched
  token and an unset key via `hmac.compare_digest`, `auth.py:15-26`" does.
- **Don't include an unverified guess framed as fact.** If you can't confirm a claim
  by reading code, either go verify it or leave it out — never hedge it into the doc
  as a soft-sounding assertion that reads like a fact anyway.
- **Don't duplicate what a companion doc already covers in depth** — link to it
  (`../DATAFLOW.md` for chronological cross-module flow, another module doc for a
  shared dependency) instead of re-explaining.
