# Changelog

## 0.22.1

- Fix dark-mode contrast in the Memory UI: primary buttons, selected dock controls, and Jev submit now use the theme's `label-primary-foreground` token instead of hardcoded white text.
- Switch knobs now contrast against both checked and unchecked tracks in light and dark themes.
- Add placeholder color token for settings inputs.

## 0.23.0

- Extraction limits now apply to **both** completion routes: the configured OpenAI-compatible endpoint and the agent-default-model fallback share `capture.llm.maxOutputTokens` (default raised 1600 → 4096; it is a cap, not a cost) and `capture.llm.timeoutMs` (default 80000 — the fallback used to hardcode 30 s).
- New optional `capture.llm.reasoningEffort`: forwarded to the harness `llm.stream` fallback, and sent to the configured endpoint as `reasoning_effort` only when set (providers that reject the field are unaffected). Thinking models can be reined in with `off`/`low` instead of silently spending the whole output budget on reasoning.
- Empty-content failures now report the effective model, `maxOutputTokens`, `reasoningEffort` and timeout; the fallback route throws on an empty answer instead of returning `''`, so extraction logs show the real cause.
- Extracted the completion wiring into `lib/extract-llm.js` with unit tests (105 tests total).
- Settings page: new “Reasoning effort” input; the output-limit labels now state they apply to both routes.

## 0.22.1

- Fix the rule-layer capture feedback loop: harness-injected user-role context (memory recall, runtime context, agent instructions, skill catalogue, policy notices) was scanned as if the user had typed it, so a recalled pitfall that mentioned "pitfall/坑/教训" could be captured back as a new candidate, and an admitted echo would be recalled and re-captured again. Only messages whose `source.kind` is `user` are inspected now.
- Strip `<dsh-memory-core/recall>` and `<system-reminder>` blocks and redact secrets before rule matching; the stored evidence quote is taken from the cleaned text.
- Extraction transcripts skip injected user-role messages entirely, so recall and workspace instructions no longer consume the extraction token budget or get summarized as user statements.

## 0.22.0

- Memory panel: remove row-level History/More; keep only high-frequency actions and move history/version comparison into the detail drawer.
- Detail drawer: Overview/History tabs, inline multi-version comparison, per-version rollback, archive/restore/delete actions with confirmation.
- P1: KPI strip, kind accent cards, importance dots, quality bars, hover/motion, skeleton loading, sort control, list/timeline views.
- P2: read-only graph snapshot RPC + SVG Memory Graph tab; Jev-vs-manual agreement diagnostics.
- Remove dead HistoryPanel/DiffModal UI and stale CSS.

## 0.21.4

- Move the manual annotation switch next to the Jev controls so the automatic/manual choice is visible in one place.
- Keep the recall tray default-rating selector beside it.
- Jev fields populate from the effective config after the host reloads.

## 0.21.3

- Add Jev configuration to the Memory settings page: enable switch, endpoint, model, shadow/authoritative mode, per-assessment count, timeout and write-only API key.
- Store the Jev API key in the Harness credential record (`dsh-memory/jev-api-key`), never in settings or the memory database.
- Add an explicit "Manual annotation (recall tray)" switch; it can be turned off when Jev is authoritative.
- Replace native setting checkboxes with animated slider switches and fix the two-column settings grid alignment around advanced sections.

## 0.21.2

- Add `jev.mode: authoritative`: Jev scores are written as context feedback, so future similar queries use the automatic relevance judgement for bounded reranking.
- Keep `memory_auto_relevance` as the raw audit trail; manual relevance ratings remain an independent optional signal.
- Shadow mode remains the default.

## 0.21.1

- Raise the default Jev assessment timeout from 10s to 30s; a local 4B Kev/Jev endpoint can take ~10s for five candidates and was timing out before writing scores.
- Document the timeout requirement for local Jev endpoints.

## 0.21.0

- Add optional Jev (TypeSafe System One) recall relevance assessment.
- After a recall group is recorded, the plugin asynchronously asks a Jev-compatible `/v1/systemone` endpoint one `noul` question per recalled memory and stores probabilities in `memory_auto_relevance`.
- Shadow-only: auto scores never change ranking, content quality, or review state.
- Configure `jev.enabled`, `jev.baseURL`, `jev.model`, `jev.apiKey`, `jev.topK` and `jev.timeoutMs` in the loader/profile config.
- Jev failures are isolated and logged; retrieval is never blocked.

## 0.20.4

- Redesign revision comparison as a multi-version selector: choose up to four historical revisions of the same memory and compare them side-by-side with the current record.
- Each historical pane has its own "Roll back to this revision" button; the current pane is read-only.
- Deduplicate repeated revision rows in the selector and remount the modal when a different initial revision is chosen.

## 0.20.3

- Render revision comparisons as two side-by-side memories (old revision vs current), not just a field/line diff.
- Add "Roll back to this revision" and "Close" buttons directly to the comparison modal.
- Close the comparison after a successful rollback.

## 0.20.2

- Show memory revision diffs in a centered modal overlay instead of appending them below the history list, where they could be off-screen and look like the button did nothing.
- Add a dedicated diff title, source revision metadata and close button; backdrop click closes the modal.

## 0.20.1

- Strip `<dsh-memory-core>` / `<dsh-memory-recall>` plugin-injection blocks from the extraction transcript so they can never be saved as memories.
- Add regression coverage for injected-block filtering.

## 0.20.0

- Add time-aware memories: every record now carries `observedAt` (when the fact was observed) alongside `createdAt`/`updatedAt`.
- Extraction reads ISO timestamps from the transcript and derives `observedAt` from the evidence line; it does not trust an invented date when the transcript line carries one.
- `memory` save/update accepts `observedAt`; search/list accept `since`/`until` and filter on observed time.
- Recency scoring, core-memory injection, conflict prompts, exports, revisions and backups use the observed time.
- Schema v8 adds `observed_at` plus an index; existing v7 databases migrate in one transaction with the usual pre-migration backup.

## 0.19.2

- Remove the credential-reading manual RPC verifier from the public repository so the plugin-market security scan has no credential-access surface.
- Keep browser verification as a documented manual GUI step only.

## 0.19.1

- Fix vector index invalidation after embedding settings changes: re-index persisted vectors when they still match the configured model/dimensions, and only mark mismatched records as pending.
- Add a “Rebuild vector index” action in diagnostics; no embedding calls are made when stored vectors are usable.
- Clarify that pending vectors do not mean data loss.

## 0.19.0

Release preparation.

- Add CI workflow for syntax checks, tests and `npm pack --dry-run`.
- Add npm scripts (`test`, `pack:check`), `engines.dsh`, changelog and release checklist.
- Update README to schema v7, LLM conflict judgment, proactive recall, data/privacy notes and known limitations.
- Add repository `.gitignore` rules so local databases, backups and tarballs are never committed.
- Add npm repository/homepage/bugs/author metadata for `yeweimei/dsh-memory-harness`.

## 0.18.1

- Add a collapsible “Advanced / conflict judge” settings section for review confidence, candidate count, timeout and contradiction policy.

## 0.18.0

- Replace similarity-only conflict detection with an LLM judge: similarity shortlists candidates, the model returns `supersede` / `update` / `contradict` / `duplicate` / `compatible` / `unrelated` with confidence and evidence.
- High-confidence `supersede`/`update`/`duplicate` actions apply automatically and remain rollbackable via revisions; contradictions default to human review.
- LLM failures fall back to the heuristic similarity check.
- Conflict review cards show relation, confidence, reason and evidence.

## 0.17.1

- Add possible-conflict detection and a review UI for old/new versions of the same fact.
- Add optional `validUntil` on memories; expired memories enter human review instead of disappearing.
- Add `keep`/replace/ignore conflict actions.

## 0.17.0

- Add expiry sweep and conflict review cards.
- Persist effective `validUntil` through the tool and panel add form.

## 0.16.0

- Add first-turn proactive recall: after the first user message, inject only memories above the configured similarity threshold and record them for rating.
- Add proactive recall settings.

## 0.15.0

- Split recall feedback into relevance (contextual) and content (outdated/incorrect/duplicate) axes.
- Store query embeddings for context-conditioned reranking; do not globally penalize a memory for being irrelevant in one conversation.
- Content-quality review queue and `qualityScore`.

## 0.14.0

- Feedback-driven memory review: repeated content issues queue memories for human review.
- Add review tab with edit/keep/archive actions.

## 0.13.x

- Recall review tray with five-level ratings.
- Reviewed recall groups are temporary and do not reappear after submit.
- Undo window, submit animation, floating panel and local cleanup.
- Recall quality charts and daily snapshots.

## Earlier

- 0.12.0 and earlier: on-demand capture, rule/LLM extraction and automatic admission, hybrid retrieval, SQLite/FTS5/graph, session-start injection, failure hints, panel, diagnostics, backups, import/export, history/rollback.
