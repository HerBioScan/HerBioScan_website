# Format for per-page audits in this folder

Template distilled from [`dashboard.md`](dashboard.md) (the first one) and
[`species-distribution.md`](species-distribution.md). Follow this for every new page
doc so the series stays consistent and skimmable.

## File

One file per page, named after its route (`species-distribution.md` for
`/species-distribution`), in this folder.

## Structure

1. **Title**: `# Page audit: <Human Name> (`<route path>`)`
2. **Intro (1-2 lines)**: For the first page doc, explain the series' purpose and its
   relationship to [`../DATAFLOW.md`](../DATAFLOW.md) (cross-page flows) and
   [`../MODULE_ARCHITECTURE/`](../MODULE_ARCHITECTURE/README.md) (module responsibilities).
   For every later page, just say `Same format as [dashboard.md](dashboard.md)` plus
   which specific section of `DATAFLOW.md`/which `MODULE_ARCHITECTURE/` file is relevant
   to *this* page — don't restate the general explanation.
3. **Metadata bullets**:
   - **Route**: the exact route definition, with a `file:line` markdown link, and which
     middleware group it's in.
   - **Component**: markdown link to the `.tsx` file, with a one-clause note on its
     data model (e.g. "no server-side props, everything client-fetched after mount").
4. **`## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")`** — a
   fenced text block (not real code) tracing every trigger on the page:
   ```
   [Trigger event, e.g. "on mount" or "User clicks X"]
     --> HTTP call
     --> Controller::method()
     --> Model/query  [DB or storage backend in brackets]
           -- inline comment: caveat, perf note, dead code, etc.
     --> JSON shape
     --> frontend state setter
     --> rendered component
   ```
   One `[Trigger]` block per independent flow, blank line between blocks. Use `--` for
   inline annotations and `|--` for branches within one step. Name the storage backend
   in brackets the first time it's touched (`[Postgres]`, `[SeaweedFS, presigned]`).
5. **`## Section-by-section data sources` table** — required on every page, right
   after the dataflow graph. Columns: `Section | Source | Notes`. One row per
   distinct UI region (not per fetch — a region fed by multiple calls gets one row
   summarizing all of them, with specifics left to the dataflow graph). Covers
   static content too (hardcoded copy, i18n strings, asset images), not just fetches
   — the point is a reader can tell at a glance which parts of the page are real
   data dependencies and which aren't, without re-deriving it from the graph.
6. **Optional — a named deep-dive subsection** (e.g. `## The one real fetch: GET
   /home-data`) when one endpoint deserves more detail than the graph can hold:
   route link, handler link, exact query/logic, storage mechanics, any dead code found.
7. **`## Failure cases (verified, not hypothetical)`** — numbered list. Each entry:
   the exact trigger condition, the code-level mechanism (cite file/line), and the
   observable outcome (error code, silent degradation, etc.). If a failure was reasoned
   from code rather than actually reproduced, say so explicitly (e.g. "wasn't run live
   to confirm the HTTP response, but the dependency chain is unambiguous from the
   code"). Never list a purely speculative "could maybe happen" case.
8. **`## Shared chrome`** — one line noting sidebar/notifications/service-status are
   shared across all pages, linking back to `dashboard.md` instead of re-describing.
   Don't re-trace shared chrome per page.

## Style rules

- Link every code reference as `[`label`](relative/path#L<N>)` — exact file and line,
  not just a filename.
- Backtick all identifiers (routes, functions, env vars, columns).
- Bold the handful of load-bearing facts per page (status codes, "not run live",
  "dead code"), not everything.
- Be terse. A reader should be able to skim the dataflow graph alone and understand
  the page's entire backend dependency chain.
- State what's verified vs. inferred from code — never blur the two.
