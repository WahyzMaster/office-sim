# office-sim server contract (P1-P3, P5a-P5e, P5g)

The server tails Claude Code session transcripts under `~/.claude/projects`, turns records into UI events,
and streams them to the 3D office page (`public/`) over SSE. This file is the single source of truth for
module boundaries, the event schema and the parsing rules. The format rules come from a corpus study of
5,016 local transcript files (Claude Code 2.1.181 to 2.1.299, entrypoint `claude-desktop`).
Since P5e all four adapters are implemented: Claude Code (4.1-4.5), Grok (xAI Grok Build, 4.6), Codex (OpenAI Codex,
all clients, 4.7) and Antigravity (the CLI `agy`, the legacy IDE and the step transcripts of the 2.x desktop app, 4.8;
the desktop app's encrypted conversation store is never opened, D6). The
approved multi-agent design is `docs/ADAPTERS.md`; its shared groundwork (P5a) is in 4.0.1, the shared session core for
the new adapters (P5b) in 4.0.2, the Grok adapter (P5c) in 4.6, the Codex adapter (P5d) in 4.7 and the Antigravity
adapter (P5e) in 4.8.

## 0. Ground rules

- Node 22 or later is the supported floor (`package.json` engines `>=22`). CI runs Node 22 and 24, and both are
  tested; `.nvmrc` (24) is the development default, not the floor. A Node below 22 is not refused: the bin prints one
  warning line and continues (section 6). ESM (`.mjs`), **zero npm dependencies**.
  Tests use `node:test` + `node:assert/strict` and run as `node --test test/*.test.mjs` (fixture modules under
  `test/fixtures/` are not test files).
  Run all tests with `node --test test/`.
- Every source file stays under 500 lines. No `console.log` in `src/` (use the injected `log` callback); `bin/` and
  the CLI modules it runs (`src/cli-main.mjs`, section 6, and the setup commands of `src/cli-init.mjs`, 6.3) may
  print to stdout and stderr.
- Third-party files vendored under `public/vendor/` (section 6) are not project source and are exempt from the
  500-line cap (`scripts/verify-dom-invariants.mjs` skips that folder); they are never edited, only replaced
  together with their sha256 pins in `test/vendor-assets.test.mjs`.
- Comments may be Korean or English; identifiers are English.
- **Never read from or write to the real `~/.claude` in tests.** Tests build synthetic fixtures in a temp dir
  (`fs.mkdtemp(os.tmpdir() + '/office-sim-')`). Fixture text must be invented, never copied from real transcripts.
  The same holds for the other adapter roots `~/.grok`, `~/.codex` and `~/.gemini`: tests pass temp roots only.
- The server binds `127.0.0.1` only and serves only to the local browser. It still sends **summaries, not content**
  (see section 5). Loopback is not per-user: without `--auth` any local process or other OS user can read `/state`
  and `/events`. `--auth` (section 6) closes that for other OS users and for web pages; it does not protect against
  processes of the same user, which can read the transcripts directly anyway.

## 1. Layout

```
bin/office-sim.mjs      CLI stub: no static project import; the Node floor warning, then main() of src/cli-main.mjs
src/cli-main.mjs        CLI body: parse args, start server, print URL, open the browser, the no-session line, reuse on a busy default port;
                        hands `init` and `hooks` to src/cli-init.mjs before any server option is parsed
src/cli-init.mjs        the setup commands (6.3): `office-sim init`, `office-sim hooks install|uninstall|status`; print the
                        change, ask or --yes, then write (init) a copy of the skill and, last, the settings file
src/port-reuse.mjs      the busy default port: one bounded GET /healthz, is the listener an office-sim, may this run reuse it? (section 6)
src/cli-args.mjs        argv -> start() options (pure), USAGE text
src/open-url.mjs        --open: platform opener command and a detached, never-awaited spawn (injectable, P4)
src/open-policy.mjs     first-run decisions (pure): open the browser or not (--open, --no-open, the terminal default), --demo URL and line, the no-session line
skills/office/SKILL.md  the /office Claude Code skill (P4): start or reuse, open, status, stop; one text for the clone
                        symlink, the plugin copy and the `office-sim init` copy (section 6)
scripts/install-skill.mjs links <home>/.claude/skills/office to skills/office (P4; npm run skill:install / skill:uninstall)
.claude-plugin/marketplace.json the Claude Code plugin marketplace file; its one plugin is the folder plugin/ (6.3)
plugin/                 the Claude Code plugin (6.3): .claude-plugin/plugin.json, hooks/hooks.json (the two http hooks of
                        7.2) and skills/office/SKILL.md (a byte-identical copy of skills/office/SKILL.md)
src/summarize.mjs       tool_use -> { summary, room? } (pure); cleanText, the one section 5 text scrub
src/secret-mask.mjs     the secret mask of section 5 (pure, no imports): a fixed list of shapes -> `(secret)`; called
                        only by the scrub of summarize.mjs, on text that scrub has already cut
src/summarize-shell.mjs Bash/Monitor command -> program name (+ allow-listed subcommand) (pure)
src/plan.mjs            update_plan / task list / ExitPlanMode plan reconstruction (pure)
src/records.mjs         one parsed jsonl record -> normalized items (pure)
src/session.mjs         SessionState: ordered items -> UI events (stateful, per transcript file)
src/session-util.mjs    tool_result status + error line, ask fields, public tool name, project key (pure)
src/session-identity.mjs titles, branch/worktree/agentType labels, the `session` event with its `agent` id (pure)
src/session-plan.mjs    PlanBoard: plan/task whiteboard state for one SessionState
src/discover.mjs        find transcript files + read subagent meta / workflow journal labels
src/desktop-claude.mjs  the Claude Desktop activity scan and its mcp.log tail (5.1). The ChatGPT desktop and Grok Bot
                        scans of 5.1 are `src/adapters/codex/desktop-cloud.mjs` and `src/adapters/grok/desktop-bot.mjs`
src/tailer.mjs          per-file byte-offset tail with partial-line buffer; opt-in `noFollow` attach (Antigravity, 4.8)
src/store.mjs           registry of sessions and projects, entry agent, event ring buffer, snapshot, announce, patch,
                        since, endCharacter (4.0.1); calls store-claude.mjs only for entries whose agent is claude-code
src/store-claude.mjs    Claude subagent linking (4.5, R28/R29, R36 forwarding), split out of store.mjs in P5a:
                        observe, onResult, onNotification, subByToolUse, the Claude part of endAgent, task deltas,
                        buffered sub meta and journal labels
src/store-link.mjs      Store helpers: file identity, link facts, per-session index, ring lookup, the open tool ids
                        of a moved character (section 6 relocation) (pure)
src/hooks-bridge.mjs    POST /api/hooks/claude: a Claude Code permission prompt (hook) -> `tool_wait` for an open tool,
                        held waits, the snapshot copy (`HooksBridge`, section 7.2)
src/hooks-receiver.mjs  the settings.json hook installer and uninstaller (two http hooks, 7.2), their write-free plans
                        and the status listing that the setup commands print (6.3), and the event mapping for
                        sessions only hooks report (`parseClaudeHookPayload`)
src/adapters/index.mjs  adapter registry: KNOWN_AGENTS, AGENT_LABELS, ADAPTERS, enabled-adapter selection (4.0.1)
src/adapters/claude-code.mjs the claude-code descriptor; points at the Claude modules where they are (D8)
src/adapters/grok/      the Grok adapter (P5c, 4.6), every file under 500 lines: `discover.mjs` (allowlist discovery,
                        subagent linkage), `records.mjs` (one record -> item pieces, pure), `session.mjs`
                        (`GrokSession`: turn and tool state around SessionCore, the SessionLike API), the approval
                        wait of P5g: `events.mjs` (`EventsTail`, the incremental `events.jsonl` reader, and its pure
                        reducer), `approval.mjs` (`ApprovalPairing`, request -> call pairing, pure) and `meta.mjs`
                        (`GrokMeta`, the metadata watcher: summary.json plus the events facts), and the descriptor
                        `index.mjs` (id `grok`, default root `~/.grok`, `sidecars(ref)`, `worktreeFloor`)
src/adapters/codex/     the Codex adapter (P5d, 4.7), every file under 500 lines: `discover.mjs` (allowlist discovery,
                        date-folder walk, continuation pieces, guardian hiding, parent chain), `line0.mjs` (line-0
                        facts and their cache), `titles.mjs` (`CodexTitles`, the incremental `session_index.jsonl`
                        reader), `records.mjs` (one record -> item pieces, pure), `exec.mjs` (code-mode `exec`, pure),
                        `session.mjs` (`CodexSession`: turn, tool and inherited-context state around SessionCore) and
                        the descriptor `index.mjs` (id `codex`, default root `~/.codex`, `worktreeFloor`)
src/adapters/antigravity/ the Antigravity adapter (P5e, 4.8), every file under 500 lines: `discover.mjs` (allowlist
                        discovery in the three app folders, transcript file preference by line count), `meta.mjs`
                        (`AntigravityMeta`, the metadata watcher, and the summary / annotation / `task.md` parsers),
                        `proto.mjs` (a bounded, never-throwing protobuf wire-format reader), `records.mjs` (one step ->
                        item pieces, pure), `tools.mjs` (tool name table -> descriptors, pure), `session.mjs`
                        (`AntigravitySession`: line positions, position pairing and the cwd fallback around
                        SessionCore) and the descriptor `index.mjs` (id `antigravity`, default root `~/.gemini`,
                        a `noFollow` Tailer)
src/core/tool-summary.mjs normalized tool descriptor -> { tool, summary, room?, background? } (pure, 4.0.2)
src/core/session-core.mjs SessionCore: normalized items -> UI events, the SessionLike API for the new adapters;
                        used by the Grok, Codex and Antigravity adapters (4.0.2, 4.6, 4.7, 4.8)
src/core/session-items.mjs pure shaping of normalized items into event fields for SessionCore (caps, scrub, plan view)
src/core/sidecar.mjs    SidecarWatcher (P5c, ADAPTERS 3.3): at each rescan stats the small metadata files an adapter
                        declares (`sidecars(ref)`), re-reads one only when its mtime / size / inode changed (<= 1 MB,
                        parse errors ignored) and passes the result to the session's setInfo (4.6). The Codex title
                        index is not read by it (an incremental reader of its own, 4.7); the Antigravity metadata
                        watcher is built on two of them (4.8); the Grok `GrokMeta` extends it (P5g, 4.6)
src/server.mjs          start(): wires Store, RunnerGroup (one Runner per enabled adapter, defined here) and the
                        HTTP layer
src/server-runner.mjs   Runner: poll / rescan / idle loops, attach, relocation, backoff; runs the SidecarWatcher at
                        rescan only for an adapter that has the `sidecars(ref)` hook (Claude has none), or in its
                        place an adapter's own watcher `deps.sidecarWatcher` (`check(ref)` / `forget(path)`: the Grok
                        `GrokMeta`, 4.6 P5g, the Codex titles, 4.7, and the Antigravity metadata, 4.8); passes a ref's
                        scan-time `facts` to the session constructor (Codex, Antigravity); keeps the per-Runner
                        error counters and the last scan time that /healthz reports
src/server-health.mjs   the GET /healthz body builder (version, commit, start time, summed counters, one entry per
                        Runner; numbers and error codes only, no fs call per request) and the error text / code
                        helpers the Runner logs with
src/server-http.mjs     http: /, /js/*, /events (SSE), /state, /config, /observe (only with `observeDir`, 6.2), /healthz
src/observe/            live log observation ("기록 관찰", 6.2), every file under 500 lines, read-only on the adapter
                        roots: `records.mjs` (the categorical extractors, VALUE_RE with the id-like guard and the Grok
                        `method` allowlist, record times and lag, the `LineFrame` line framing, the active_sessions.json
                        shape; pure), `observer.mjs` (`Observer`: the file watcher, no timers; the caller drives `rescan()`
                        and `poll()`), `days.mjs` (the Codex day folder keys: today and yesterday, local time; pure),
                        `codex-walk.mjs` (the Codex day folder walk: start scan, hot days, the 30 s full walk),
                        `summary.mjs` (`Tally`, `summarize(records)`, `progress()` and the checklist; pure),
                        `control.mjs` (`ObserveControl`: start / stop, the poll and rescan timers, the output file,
                        the status object, change notices, the auto-stop limits) and `retention.mjs` (`pruneOutputs`:
                        keep the 20 newest observation files of the output folder after a start)
src/server-guard.mjs    page CSP (the CDN only with --cdn), Sec-Fetch-Site check, --auth token and cookie
src/page-shell.mjs      the document wrapper around the public/office.html fragment: `pageHead({ lang, extraHead })` and
                        `PAGE_TAIL` (pure); shared by `GET /` and the hosted demo build
scripts/build-demo.mjs  builds the hosted demo site (GitHub Pages, `.github/workflows/pages.yml`) into `--out <dir>`
                        (default `_site`); see the hosted demo rule in section 6
src/replay.mjs          ReplayRunner (extends Runner): --replay playback of one session (section 6.1)
src/replay-timeline.mjs replay timeline: line times, cross-file merge, speed + gap cap, approval look-ahead (pure)
test/*.test.mjs         unit + integration tests, synthetic fixtures under test/fixtures/ or generated
test/fixtures/conformance.mjs adapter conformance harness (ADAPTERS 10, 4.0.2), run by test/adapter-conformance.test.mjs
                        against the test-only core-fixture adapter (test/fixtures/core-adapter.mjs); the Grok,
                        Codex and Antigravity adapters run it too (4.6, 4.7, 4.8)
public/                 the browser app; owned by the browser module (public/js/*), server work does not edit it.
                        P3: js/detail.js (per-floor detail: hidden floors skip draw, matrices, labels, animation;
                        unfocused floors cast no shadows; CSS labels only for the focused floor), js/bench.js (#bench).
                        P5g: js/approval.js (live `tool_wait` -> the character's desk visit and back, pure; section 7)
                        기록 관찰: js/observe-panel.js (the top-bar button and panel of 6.2: DOM-free helpers for labels,
                        times, status reading, the view model and POST /observe, then the `ObservePanel` DOM class)
                        and js/observe-format.js (its pure text helpers: clock, sizes, spans, the limits line, the
                        end reason, the auto-stop countdown)
                        First run (section 9): js/empty-state.js (when live mode shows the demo and when it stops:
                        the pure `firstRunStep`, the banner text, the `createFirstRun` controller), js/labs.js (the
                        maintainer-tools switch, `?labs=1`), js/static-text.js (Korean and English for the
                        `aria-label`s of office.html, and `<html lang>`), js/needs-you.js (9.5: how many characters
                        wait on the human, in the tab title and one top-bar chip), js/pip.js (9.6: the page's frame
                        loop, and the mini window that holds the stage in a Document Picture-in-Picture window)
public/vendor/          third-party files, served as they are by `GET /vendor/<name>` (section 6): from the npm
                        package three@0.160.0 `three.module.min.js`, `OrbitControls.js`, `CSS2DRenderer.js` and its
                        licence as `LICENSE-three.txt`; byte-pinned by test/vendor-assets.test.mjs
.observe/               the observation output folder of the bin (6.2); in .gitignore, created 0700 at the first start
```

## 2. Event schema (server -> browser)

Every event is one JSON object `{ type, sessionId, ts, ...fields }`. `ts` is the record timestamp (ISO) when known,
else the server time; a record timestamp that does not parse as a time is not sent (section 5). `sessionId` is the character id: the main session uuid, or the subagent `agentId`
(`a` + 16 hex) for subagent files.

| type | fields |
|---|---|
| `session` | `agent` (stable source id of the adapter, see below), `project` (stable floor key, see 4.4), `projectLabel` (basename), `title` (<= 80), `branch` (<= 60, `HEAD` -> `detached`), `worktree` (name <= 60, or null), `isSubagent`, `parentSessionId` (null for main), `agentType` (subagent only, <= 60), `surface` (optional: `cli` \| `ide` \| `app`, where the session runs, when the adapter knows it: Claude Code from the record's `entrypoint` and for the desktop app of 5.1, Codex from its originator, Grok from its desktop reader, Antigravity from the app folder (4.8), Gemini CLI always `cli`; a subagent has its main session's) |
| `session_end` | `reason`: `done` \| `idle` |
| `prompt` | `text` (human prompt, <= 80 code points) |
| `tool_start` | `toolUseId`, `tool` (raw name, except a connector-uuid mcp server segment, see 5), `summary`, `room` (optional hint, see 5), `question`, `options` (ask tools only), `background` (bool, optional), `awaitsApproval` (`true` only in replay mode, when the call waited for a human answer to a permission prompt, see 7) |
| `tool_end` | `toolUseId`, `ok` (bool), `errorKind`: `failed` \| `denied` \| `interrupted` \| `abandoned` (absent when ok), `error` (<= 120 code points, absent when ok) |
| `tool_wait` | `toolUseId`, `waiting` (bool), exactly these two. Live Grok only (P5g, 4.6 Approval wait, section 7): `waiting: true` when a read finds a permission prompt for that open, visible, non-ask tool open 1 s or more (`ts` = the time the prompt opened), `waiting: false` when that prompt was allowed (`ts` = the answer's time), or when a caught-up read no longer lists a prompt that was shown and its answer was not seen (the events tail was rebuilt, 4.6; `ts` = that read's time). A deny sends no `false`: the tool's `tool_end` with `errorKind: 'denied'` closes the wait (only a deny whose answer was lost with a rebuilt tail gets the settle `false` first, before its `tool_end` `denied`). At most one `true` per `toolUseId` per announce (a re-announce of the character, after a same-path re-attach or a move to a new inode, repeats the open `tool_start` and its `tool_wait` copy), `false` only after it, both only between the tool's `tool_start` and its `tool_end`. Second source, Claude Code with its hooks installed (launch readiness D13, D25, section 7.2): `waiting: true` when a `PermissionRequest` hook (or the later `Notification` of type `permission_prompt`) is matched to an open, non-ask tool of that session (`ts` = the time the hook arrived); never a `false`, because no hook reports an allow, so the wait ends with that tool's `tool_end`; at most one `true` per `toolUseId`, only between the tool's `tool_start` and its `tool_end`. A re-announce of the character on the live stream repeats the open `tool_start` without a `tool_wait` copy (the tool keeps its one `true`; a page ignores a repeated `tool_start` of an id it already shows); only snapshots carry the copy (7.2 Snapshots). One exception, a session only hooks report (7.2, D14; never in a snapshot): its `Notification` about a permission sends `waiting: true` under the synthetic id `perm_<first 8 characters of the session id>`, which names no `tool_start` and may repeat (the office scene does nothing with it; the notifiers announce it) |
| `thinking` | `text` (first sentence <= 100 code points, or `null` when the block is signature-only), `durationMs` (number or null) |
| `say` | `text` (<= 100 code points) |
| `plan` | `items`: `[{ content, status }]` with status `pending` \| `in_progress` \| `completed`, `source`: `update_plan` \| `tasks` \| `exit_plan`. Every `content` is scrubbed (section 5) and capped at 80 code points. `exit_plan` carries at most 6 items (`planFromMarkdown`; a raw line longer than 1000 chars is scrubbed first, section 5, and then cut at 1000 before parsing; an item is scrubbed again after its emphasis markers are dropped and before its cap); `update_plan` and `tasks` carry the whole list (no count cap) |
| `turn_end` | `reason`: `stop_hook` \| `api_error` \| `interrupt` \| `wrap_up` \| `next_turn` \| `end_turn` |
| `system` | `kind`: `api_error` \| `compact` \| `refusal`, `text` |

`session.agent` names the tool whose transcript the character comes from, so every character (main sessions and
subagents alike) carries an agent id. It is on every `session` event, live and in snapshots. Ids: `claude-code`,
`grok`, `codex` and `antigravity`, all implemented (`grok` since P5c, 4.6, `codex` since P5d, 4.7, `antigravity` since
P5e, 4.8). The page shows the labels `Claude Code`, `Codex`, `Grok`, `Antigravity`, and an unknown id as-is. The id flows
from the file's `FileRef.agent` through its session object (`SessionState`, or the Grok, Codex or Antigravity session
around `SessionCore`) and its Store entry (4.0.1).

`tool_wait` order (P5g): in a snapshot and in `/state`, the `tool_wait { waiting: true }` of a tool that still waits
comes right after that tool's `tool_start`, as a JSON-identical copy of the live event; a wait that was allowed (or a
tool that ended) leaves no `tool_wait` there. The Store, `/state` and the ring keep `tool_wait` like any other event,
and a page that does not know the type ignores it. A Grok wait is part of its session's snapshot events (4.0.2). A
Claude Code hook wait (7.2) is kept by the hook bridge instead: the HTTP layer puts its copy into `/state` and every
`snapshot` message, so `Store.snapshot()` alone does not carry it. `awaitsApproval` stays replay-only (Claude,
section 7). No adapter but Grok sends `tool_wait`: the Claude Code, Codex and Antigravity transcripts never produce
one, and a Claude Code `tool_wait` comes only from the hook route.

Wire messages on `/events` (each SSE `data:` line is one JSON object, every message has an `id:` line = seq):
- `{ "type": "snapshot", "events": [ ...events ] }` first message on every connection (or replay, see 6).
- `{ "type": "config", "intervalMs": n, "activeMinutes": n }` after a config change and right after the snapshot.
  In replay mode it also carries `replay: { state, speed, loop, round, progress }` (`state`: `loading` | `playing` |
  `done` | `restart` | `error`; `progress` 0..1 by released lines) and is re-sent when the state changes and at most
  once a second while the progress moves (section 6.1).
- `{ "type": "observe", ...status }` only when the server runs with `observeDir` (live log observation, 6.2; without
  it this message never exists). `status` is `{ available, agents: { grok, codex }, running, startedAt, elapsedMs,
  checklist: [{ id, have, need, done, off }], ready, totals: { files, appends }, last, bytes, endsAt, limits }` with
  `last` = `{ file, endedAt, elapsedMs, ready, checklist, totals, bytes, reason }` of the latest ended observation or
  null (6.2 has every field). It is sent right after `config` on every connection (the snapshot path and the
  Last-Event-ID path alike, with the same `id:` line as that `config`), at once on start and stop (an auto-stop too),
  while running at most once a second when anything but
  `elapsedMs` changed, and when a grok or codex root switches on late (4.0.1 F1). Like `config` it is a control
  message: it is never in the Store, the ring, a snapshot or `/state`. LiveSource hands it to `onObserve` (the panel,
  `public/js/observe-panel.js`), never to the office or the tail counter.
- any event from the table above.

## 3. Pure module APIs

### 3.1 `src/summarize.mjs`
```js
export function summarize(tool, input) // -> { summary: string, room?: string, background?: boolean, ignore?: boolean }
export function truncate(text, maxCodePoints) // code-point safe, strips control chars, collapses whitespace
export function hostOf(url) // host only, '' on failure
export function cleanText(value, max) // section 5 scrub (secret mask first), then truncate; non-strings -> ''
export function looksLikeUuid(s)      // loose connector-uuid test (8-4-4-4-12 with one-char typos, or 24+ hex)
export const ZERO_UUID                // '00000000-0000-0000-0000-000000000000', the mask for connector uuids
```
- `ignore: true` for app plumbing: every `mcp__ccd_*`, `ToolSearch`, `ListAgents`, `ListMcpResourcesTool`,
  `mcp__visualize__read_me`, `mcp__serena__initial_instructions`, `mcp__firebase__firebase_get_environment`,
  `mcp__computer-use__request_access|request_full_control|release_full_control|app_release`,
  `mcp__claude-in-chrome__tabs_context_mcp|list_connected_browsers`, `mcp__Claude_Browser__tabs_context|preview_list`.
- Summaries (all truncated by code point, never raw content):
  Bash/Monitor: `description` (<= 60) else program name (+ subcommand) after stripping leading `cd <dir> &&`
  and `VAR=val` tokens and dropping tokens containing `/` or `=`; a subcommand after a bare option is dropped (rule
  below). Read/Edit/Write/NotebookEdit: basename of
  `file_path` (Read adds ` L<offset>-<offset+limit>` when both numeric). Grep: `pattern` (<= 40) + basename(path).
  Glob: `pattern`. WebFetch/`*navigate`/preview_start: host. WebSearch/tavily_search: `query` (<= 60).
  Agent: `description` (+ ` · <subagent_type>` for built-ins general-purpose/Explore/Plan). Workflow:
  `description` ?? basename(scriptPath) ?? `inline workflow`. Skill: skill name. SendMessage: `to <name>`.
  TaskCreate: `subject`. TaskUpdate: `#<id> -> <status>` (accept `taskId|id|task_id`). AskUserQuestion: headers
  joined. ExitPlanMode: `plan ready`. mcp tools: split on `__`, never show a server segment that looks like a
  uuid; use the most descriptive short key (`query`, `libraryName`/`libraryId`, `collection_path`/`collectionId`,
  `element`, `action_summary`/`action`, `title`), skipping a value that looks like a uuid, else the tool suffix with
  `_` -> space. Every summary piece goes through `cleanText` (section 5).
- `cleanText`, in this order: the input is cut to 1,024 characters and the word that cut splits is dropped; the text
  is made what the page will get (ANSI colour codes, control and zero-width characters and lone surrogates are taken
  out and white space becomes one space, as `truncate` would do at the end; section 5 says what stays as a boundary);
  the secret mask (`src/secret-mask.mjs`, section 5: a fixed list of shapes becomes `(secret)`, every other text
  stays as written); the rules 1 to 7 of section 5 (connector uuid, URLs, emails, paths); the truncation to `max`
  code points. The mask is called from this one place only. Every rule therefore reads the text as it is sent: a
  token, an address or a path with a colour code or a zero-width character inside it is still recognised.
- Bash/Monitor program name (`summarize-shell.mjs`), when there is no `description`: wrappers (`env sudo time nohup
  command exec nice timeout caffeinate builtin`) are skipped together with their options and option values
  (`sudo -u USER`, `env -C DIR`, `timeout -s SIG`, `--opt value`, `--` ends them); `$( ... )` and backtick
  substitutions stay inside one token; heredoc bodies (`<<WORD`, `<<-WORD`, quoted or escaped delimiters, not `<<<`)
  are dropped, and a missing terminator drops the rest (fail closed); `<<` inside `$(( ))` or before a digit or `=`
  is a shift; an unquoted `#` at the start of a word starts a comment up to the newline.
  Subcommand (only for the allow-listed CLIs): the first argument that is not a flag and holds no `/`, `\` or `=`.
  A bare option before it (starts with `-`, no `=`: `-n`, `-C`, `--project`, also an attached `-nVALUE`) drops the
  subcommand, because it may be that option's value (a project, account, profile, namespace, host or path):
  `gcloud --project p run` -> `gcloud`, `kubectl -n ns get` -> `kubectl`, `git -C repo status` -> `git`, `npm --prefix
  dir install` -> `npm`. Fail closed: `git --no-pager log` and `git -C /abs/repo log` also show only `git`. An option with
  `=` keeps it (`kubectl --context=prod get` -> `kubectl get`), and so do options after it (`kubectl get -n ns` ->
  `kubectl get`). Wrapper options are not in between (`sudo -u root git status` -> `git status`). This is the one shell
  rule: the core `tool-summary` (4.0.2) calls the same `programOf`.
  `__unparsedToolInput` -> `<tool> (unparsed input)`. Unknown tools -> tool name.
- `room` hint (only where the tool name alone is ambiguous): Bash/Monitor by program name: `grep rg ag find fd ls tree
  cat head tail less wc sed awk jq file stat du` -> `archive`; `curl wget http` -> `research`; anything else -> `server`.
  TaskOutput/TaskStop -> `server`. StructuredOutput/SubagentHandback -> `here`. ScheduleWakeup -> `lounge`.
- `background: true` when `run_in_background` is truthy (`true` or `'true'`).

### 3.2 `src/plan.mjs`
```js
export function emptyPlan()                         // { items: [] }
export function applyUpdatePlan(plan, input)        // returns a NEW plan; never mutates
export function reconcilePlanText(plan, resultText) // trust "Plan updated: step K of N is in progress." / "Plan shown (N steps)."
export function emptyTasks()                        // { tasks: [] }  task = { id, subject, status, activeForm? }
export function applyTaskReminder(tasks, content)   // replace with snapshot; [] clears
export function applyTaskCreate(tasks, input, toolUseResult, resultText) // id from toolUseResult.task.id or /Task #(\d+) created/
export function applyTaskUpdate(tasks, input)       // patch; status 'deleted' removes
export function tasksToItems(tasks)                 // -> [{ content: subject, status }]
export function planFromMarkdown(md, max = 6)       // ExitPlanMode plan -> pending items from headings / top-level list items
```
Rules: `{items}` replaces the list. `{advance:true}` completes the in_progress item and starts the first pending item
after it, else the next index; no in_progress -> no change. `{done:[...], start:n}` is 1-based: complete `done[i]-1`,
then mark `start-1` in_progress, leave the rest. Reconciliation: when the result text names step K of N and the
replayed in_progress index differs, move only the in_progress marker to K-1 and leave every other status as it is.
An `{items}` call always wins over reconciliation (the text `Plan shown (N steps)` only confirms the length).

### 3.3 `src/records.mjs`
```js
export function classifyRecord(rec) // -> { kind, ... } (one of the kinds below), pure, never throws
```
Kinds (classify by top-level `type`, then `subtype` / content):
- `meta`: uuid-less sidecars. Return `{ kind:'meta', field, value }` for `custom-title`->title, `agent-name`->agentName,
  `last-prompt`->lastPrompt, `worktree-state`->worktree (object or null), `relocated`->relocatedCwd, `summary`->summary.
  All other uuid-less types (`queue-operation`, `pr-link`, `atis-latch`, `mode`, `bridge-session`, `frame-link`,
  `file-history-*`, `artifact-*`, `cost-state`) -> `{ kind:'ignore' }`.
- `assistant`: `{ kind:'assistant', uuid, msgId, synthetic, apiError, stopReason, model, thinkingDurationMs, blocks }`
  where blocks are `{type:'thinking', text}`, `{type:'text', text}`, `{type:'tool_use', id, name, input}`
  (`server_tool_use` and `advisor_tool_result` are dropped). `synthetic` = model `<synthetic>`; `apiError` =
  `isApiErrorMessage === true`.
- `tool_result`: `{ kind:'tool_result', uuid, toolUseId, isError, text, toolUseResult, toolDenialKind, endTurn }`
  (`text` = content string or joined text blocks; `endTurn` = `mcpMeta._meta['claude/endTurn'] === true`
  or `toolEndsTurn === true`).
- `prompt`: real human prompt per rules R17-R19 below: `{ kind:'prompt', uuid, promptId, text }`.
- `interrupt`: text starting `[Request interrupted by user` -> `{ kind:'interrupt', uuid, promptId, forTool }`.
- `notification`: origin.kind `task-notification` (user record or queued_command attachment) ->
  `{ kind:'notification', uuid, promptId, toolUseId, taskId, status, summary }` parsed from the XML-ish tags.
- `turn_start`: any other user record that carries a `promptId` (peer, isMeta, command echoes, compact summary)
  -> `{ kind:'turn_start', uuid, promptId, isCompactSummary }`.
- `system`: `{ kind:'system', uuid, subtype, retryAttempt, maxRetries, status, text }` for `stop_hook_summary`,
  `api_error`, `compact_boundary`, `model_refusal_fallback`; other subtypes -> `ignore`.
- `task_reminder`: attachment `task_reminder` -> `{ kind:'task_reminder', uuid, content }`.
- `queued_prompt`: attachment `queued_command` with `commandMode:'prompt'`, not isMeta -> `{ kind:'prompt', ... }`.
- everything else -> `{ kind:'ignore', uuid }`.
Every non-meta kind also carries `ts` (the record `timestamp` in ISO form, only when it is a string of at most 64
characters that parses as a time), `cwd`, `gitBranch`, `sessionId`, `agentId` when present.

### 3.4 `src/session.mjs`
```js
export class SessionState {
  constructor({ id, file, kind /* 'main'|'sub'|'wf' */, stem, parentId = null, agentType = null, subMeta, journalLabel,
                agent = 'claude-code', now = Date.now })
  apply(rec, { replay = false } = {}) // -> events[] (empty when replay); updates state in both modes
  idle(nowMs)                        // -> events[] for timeouts (abandoned tools, idle subagent end)
  setInfo(info)                      // late meta.json / journal label / custom title / parent project -> events[]
  takeTaskDeltas()                   // sub/wf: TaskCreate/TaskUpdate deltas for the main's list (R36)
  applyExternalTask(delta)           // main: apply one of those deltas -> events[]
  sessionEvent()                     // -> current `session` event
  snapshotEvents()                   // -> events that recreate the current state: session, plan, open tool_starts, open ask
  get title(); get firstCwd(); get lastActivityMs(); get ended()
}
```
Responsibilities: dedupe by uuid (keep first copy; a replayed copy produces no events), skip records whose
`sessionId` differs from `stem` for main files (fork history; still collect uuids), track pending tools keyed by
tool_use id (store name, msgId), group assistant lines by `msgId`, plan + task state via `plan.mjs`, turn tracking
via promptId, title per 4.3. In replay mode the state is built exactly as live, but nothing is emitted.
`agent` is the adapter id of the `session` event: `buildSessionEvent` (`session-identity.mjs`) writes
`s.agent ?? 'claude-code'`.

### 3.5 `src/discover.mjs`
```js
export async function scan(root, { activeMs, nowMs }) // -> FileRef[] for files with mtime >= nowMs - activeMs
// FileRef = { path, kind:'main'|'sub'|'wf', stem, sessionId, agentId, runId, projectDir, mtimeMs, size, ino, agent }
// agent: adapter id (string). When a ref has none, the Runner sets it from deps.agent (4.0.1).
export async function readSubMeta(jsonlPath)        // agent-<id>.meta.json -> object | null (missing is normal)
export async function readJournalLabels(runDir)     // journal.jsonl 'started' -> Map(agentId -> label)
export async function sessionRefs(mainPath)         // replay: the main FileRef + its <stem>/subagents/** refs
```
Main = `<root>/<dir>/<uuid>.jsonl`. Sub = `<root>/<dir>/<sid>/subagents/agent-<id>.jsonl`. Wf =
`<root>/<dir>/<sid>/subagents/workflows/<runId>/agent-<id>.jsonl`. Never treat `journal.jsonl`, `*.meta.json`,
`*.prefix.json`, `workflows/<runId>.json`, `tool-results/`, `session-memory/`, `memory/` as transcripts.
Tolerate ENOENT anywhere (files move live). If the same main stem exists in several dirs, prefer the one with a
`<stem>/` subdir, then newest mtime, then largest size.
Only while `root` is the default `~/.claude/projects`, `scan` also returns one made-up main ref for the Claude desktop
app (`src/desktop-claude.mjs`). It is the one read of the Claude adapter outside the root; 5.1 has every path.

### 3.6 `src/tailer.mjs`
```js
export class Tailer {
  constructor({ maxLineBytes = 8 * 1024 * 1024, chunkBytes = 4 * 1024 * 1024, noFollow = false })
  async readAll(ref, onLine, { end }) // attach: stream the file from byte 0 (up to `end` when given), call onLine(line)
                              // per complete line, yield to the event loop between chunks; remembers offset + ino
  async poll(ref, onLine)     // read [offset, size); carry a trailing partial line; size < offset or ino change ->
                              // returns { reset: true, size } (caller re-attaches); returns { bytes }
  rename(from, to, { ino, size }) // carry offset + partial line to a moved path (same inode only, not shorter, idle)
  forget(path)
}
```
After a reset the runner re-attaches at once (no wait for the next rescan) and replays only up to the `size` seen at
the reset; lines appended after it come from the next `poll` as live events.
Lines longer than `maxLineBytes` are skipped (count them). JSON parsing happens in the caller.
`noFollow` (off by default; the Antigravity descriptor's `deps().Tailer` turns it on, 4.8): `readAll` opens the path
with `O_NOFOLLOW` and attaches it only when the opened file is a regular file whose inode is the ref's `ino` (when the
ref has one); a link (`ELOOP` / `EMLINK`), another kind of file or another inode at the path returns `{ gone: true }`
without a line, and the next rescan decides again. `poll` is unchanged: it only reads the inode `readAll` attached.
Both opens (`readAll` and `poll`) add `O_NONBLOCK`, in every mode. A FIFO at the path would otherwise block `open(2)`
with no writer and hang the read. A FIFO there at attach opens at once and reads nothing; with `noFollow` it is
`{ gone: true }` (not a regular file). A FIFO swapped in between `poll`'s `stat` and its `open` has another inode, so
the poll returns `{ reset: true }`. Reads of regular files do not change (`test/fifo-swap.test.mjs`).

### 3.7 `src/store.mjs`
```js
export class Store {
  constructor({ log, ringSize = 1000, seqStart = 0, now = Date.now }) // the server starts seq at Date.now()
  attachFile(ref, sessionState)            // registers, entry.agent = ref.agent ?? 'claude-code'; links Claude subagents (4.5);
                                           // null (not attached) for a non-Claude ref breaking D2 (4.0.1 F2)
  ingest(path, events)                     // assigns seq ids, pushes to ring, notifies listeners
  endCharacter(charId, reason = 'done', agent = null) // common end hint (4.0.1): one session_end for a live, not-ended
                                           // character; with `agent` only that adapter's character (F3), kept for a
                                           // character not announced yet (F4)
  stats()                                  // { rejectedRefs } (4.0.1 F2, a lower bound), merged into start().stats()
  subscribe(fn) / unsubscribe(fn)
  snapshot()                               // { seq, events } built from every live SessionState.snapshotEvents()
  since(seq)                               // events after seq if still in the ring, else null
  rekey(from, ref)                         // same-inode relocation: move the entry, no replay, no re-announce
}
```
Outgoing subagent `session` events are patched by the Store: `parentSessionId` is the linked owner (validated as an
id, `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`, else the main session), `agentType` is `meta.agentType` through the section 5
scrub capped at 60, `title` per 4.3. `meta.parentAgentId` is used for linking only when it looks like an agent id.
`agent` on a patched event is the event's own agent, else the entry's agent (else `claude-code`). The linking itself (4.5) runs in `store-claude.mjs`, and only for
entries whose agent is `claude-code`.

## 4. Parsing rules (from the corpus study; R-numbers are referenced by tests)

### 4.0 Adapter scope
- Everything in 4.1-4.5 (R6-R36), together with the file layout in 3.5 and the record kinds in 3.3, is the Claude Code
  adapter: how Claude Code transcripts are found and read. Its `session` events carry `agent: 'claude-code'`.
- Every other adapter (Grok since P5c, 4.6; Codex since P5d, 4.7; Antigravity since P5e, 4.8) brings its own log discovery
  and record mapping, but must emit the same event schema (section 2) with its own `agent` id, and must send every
  free-text field through the shared `cleanText` scrub and the privacy rules of section 5. The Store, the SSE wire
  format and the page stay shared.

### 4.0.1 Multi-agent groundwork (P5a)
The multi-agent design (`docs/ADAPTERS.md`) was approved on 2026-10-20 with every decision D1-D12 at its recommended
option. P5a is the shared groundwork from its section 9. `claude-code` is still the only registered adapter, and the
events built from Claude transcripts are byte-for-byte the same as before P5a (the store split changes no Claude
behaviour). What P5a adds at the server level is in section 6: `--agents`, the reserved roots, the printed agents
lines, `/healthz` `agents`, and a missing root that turns its adapter off until the root can be opened (F1 below).

Approved decisions (reasons and the alternatives not taken: ADAPTERS section 11):
- D1 Floors: every adapter uses the same `projectKey`, so the same cwd is the same floor whatever the tool. A tool-only
  worktree (`~/.codex/worktrees/<id>/<name>`, `~/.grok/worktrees/<repo>/<name>`) joins an existing floor whose basename
  is `<name>` / `<repo>`, else gets its own floor (a heuristic, so the HUD shows a worktree badge).
- D2 Character ids: Claude ids stay as they are; the other adapters prefix theirs with `codex-`, `grok-`,
  `antigravity-` (a `:` would break the id rule `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`).
- D3 Enabling: every implemented adapter whose root exists is on; `--agents` narrows the set; the bin prints the
  enabled ids at start.
- D4 Rooms: the server puts a `room` hint on every new-adapter `tool_start` and names MCP calls `mcp__<server>__<tool>`;
  the page does not change.
- D5 `plan.source`: no new values. Full lists (Codex `update_plan`, Grok `plan`) are `update_plan`, markdown plan
  proposals are `exit_plan`, the Antigravity `task.md` checklist is `tasks`.
- D6 Antigravity scope: step transcripts only. At P5e these were the CLI (`agy`) and old IDE transcripts; since
  2026-10-22 (commit `7199a02`) the desktop app's folder `antigravity/` is entered too, for the same transcript and
  metadata files (4.8). The desktop app's conversation files (`conversations/*.pb`) look encrypted and are never opened.
- D7 Grok live approval wait (`events.jsonl`): a separate, optional stage after the base Grok adapter; the contract
  change it needs is decided then. Done in P5g: a new event `tool_wait { toolUseId, waiting }` (section 2), not a
  field on `tool_start`; `awaitsApproval` stays replay-only (4.6 Approval wait, section 7).
- D8 No file moves: the Claude modules stay where they are; new code goes to `src/adapters/` (and later `src/core/`).
- D9 Claude keeps its `SessionState`; whether it moves onto the shared `SessionCore` is decided after P5.
- D10 Codex: guardian (auto-approval review) threads are hidden; code-mode `exec` shows a short visit per inner item;
  `update_plan` calls inside scripts are not shown in the first version; `/review` threads are ordinary subagents.
- D11 Order: Grok, then Codex, then Antigravity CLI.
- D12 Replay (`--replay`, 6.1) stays Claude-only in P5.

Adapter registry (`src/adapters/index.mjs`):
- `KNOWN_AGENTS = ['claude-code', 'codex', 'grok', 'antigravity']`: every id the CLI accepts.
- `AGENT_LABELS`: display labels, the same as `AGENT_LABEL` in `public/js/hud.js` (`Claude Code`, `Codex`, `Grok`,
  `Antigravity`).
- `ADAPTERS = { 'claude-code': claudeCode, codex, grok, antigravity }`: the implemented adapters (P5a registered
  `claude-code` only; P5c added `grok`, 4.6; P5d added `codex`, 4.7; P5e added `antigravity`, 4.8). Since P5e every id
  in `KNOWN_AGENTS` is implemented.
- Selection (D3): an implemented adapter whose root exists is enabled. A requested list (`--agents`) narrows the set.
  A requested id that is in `KNOWN_AGENTS` but not implemented is reported as `not implemented yet` and skipped; an id
  outside `KNOWN_AGENTS` is an error. (Since P5e no known id is unimplemented, so the `not implemented yet` list is
  empty in practice; the rule stays for a future id.) Every list (enabled, off, not implemented) follows `KNOWN_AGENTS` order without
  duplicates, in live and replay mode alike. A root check that has not answered within 2 s (`PROBE_TIMEOUT_MS`, a
  stalled network or FUSE mount) counts as unreadable with code `ETIMEDOUT`. Since P5c an implemented adapter other
  than `claude-code` whose root is not given in `roots` is skipped: not probed, not enabled, not reported. Default
  roots are the caller's choice: `defaultRoots()` (`src/adapters/index.mjs`) returns every non-Claude descriptor's
  `defaultRoot` (`~` not expanded), and the bin passes it under the `--<id>-root` values (section 6).
- Descriptor (`src/adapters/claude-code.mjs`): `id: 'claude-code'`, `defaultRoot: '~/.claude/projects'`, `deps()`
  returning the bundle the server injected before P5a (`SessionState`, `Tailer`, `scan`, `readSubMeta`,
  `readJournalLabels`), and replay support (6.1, D12). It points at the existing modules in place (D8). The Grok
  descriptor (`src/adapters/grok/index.mjs`, P5c) has its own `deps()` and the optional `sidecars(ref)` hook, and no
  replay support (4.6). The Codex descriptor (`src/adapters/codex/index.mjs`, P5d) has its own `deps()` (with the
  `sidecarWatcher` title reader, no `sidecars(ref)` hook) and `worktreeFloor`, and no replay support (4.7). The
  Antigravity descriptor (`src/adapters/antigravity/index.mjs`, P5e) has its own `deps()` (with the `sidecarWatcher`
  metadata reader, no `sidecars(ref)` hook), no `worktreeFloor`, and no replay support (4.8).

Agent id flow:
- `FileRef.agent` (string) is the adapter id. When a ref has none, the Runner sets `ref.agent = deps.agent`.
- `Store.attachFile` records `entry.agent = ref.agent ?? 'claude-code'`; `Store.patch` keeps the event's own `agent`
  and falls back to the entry's agent.
- `SessionState` takes an `agent` option (default `'claude-code'`); `buildSessionEvent` writes `s.agent ?? 'claude-code'`.
- `refIdentity(ref)` (`store-link.mjs`): when `ref.agent` is set and is not `claude-code`, the ref is trusted and the
  path is not parsed: `kind` = `ref.kind` (default `main`), `sid` = `ref.sid` (or `ref.sessionId`), `charId` =
  `ref.charId`, `parentId` = `ref.parentId`. Claude refs keep the path rules of 3.5.

Common end hint (ADAPTERS 3.4):
- `Store.endCharacter(charId, reason = 'done', agent = null)` emits `session_end` with that reason for a character that
  is live and not yet ended, once. It is idempotent: a repeated call or an already ended character is a no-op. Without
  `agent`, an unknown or not yet announced id is a no-op too; with `agent`, see F3 and F4 below.
- A session object may put internal items `{ hint: 'end', charId }` into the arrays it returns from `apply()` and
  `idle()` (a child whose end is written in its parent's file). The Runner strips them before ingesting the events and
  forwards each one to `store.endCharacter(charId, reason, <its adapter id>)` (F3). They are not events: nothing with
  a `hint` field ever reaches the ring, `/events`, `/state` or the browser.

Store split and Runner:
- The Claude-only subagent linking (4.5, R28/R29, R36 forwarding) lives in `src/store-claude.mjs`: `observe`,
  `onResult`, `onNotification`, `subByToolUse`, the Claude part of `endAgent`, `taskDeltas`, `applyBufferedTasks`,
  `setMeta`, `setLabel`, `pendingMeta`, `pendingLabels` and their helpers. `store.mjs` keeps the common parts
  (registration, ring buffer, snapshot, announce, patch, since) and calls the Claude linking only for entries whose
  agent is `claude-code`.
- Runner `prepare()` reads subagent meta and workflow journal labels only when the adapter's deps have
  `readSubMeta` / `readJournalLabels`.
- RunnerGroup: one Runner per enabled adapter (its own deps and root) sharing one Store and one HTTP layer
  (section 6).

Review fixes (F1-F4):
- F1 Late root: a selected implemented adapter whose root is missing or unreadable at start is probed again every
  rescan period (same probe, same 2 s limit; no new check while the previous one has not answered); once the root can
  be opened its Runner joins the running group (`KNOWN_AGENTS` order), the server logs `<id>: root found, adapter on`
  (no path), and `/healthz` `agents` and `start().agents` include it from then on. Replay (D12) is unchanged.
- F2 Ref guard (D2 ids, review gaps G1-G3): `Store.attachFile` (and `rekey`) refuse a non-Claude ref unless its
  `charId`, and its `parentId` and `sid` (`ref.sid ?? ref.sessionId`) when present (not null/undefined; `''` counts as
  present), match `[A-Za-z0-9][A-Za-z0-9_-]{0,63}` and start with `<agent>-`, and, for a main ref, its `sid` equals its
  `charId` (G2: `sid` is a sub's owner and floor fallback, so a non-Claude sub never gets a `parentSessionId` or a floor
  from another agent's character). A Runner whose `deps.agent` is set stamps every ref with that id; a ref that already
  carries a different non-empty `agent` is refused before its identity is parsed (G3), on rescan and in `prepare` alike.
  A Runner without `deps.agent` keeps the ref's own `agent` (else `claude-code`). The Runner checks first and builds no
  session object for a refused ref. One log line per refused path, `<agent>: rejected ref with invalid id` or, for G3,
  `<runner agent>: rejected ref with foreign agent` (no path, no id; the prefix is never the spoofed id). Refused paths
  are remembered and never evicted, up to 1000 (G1): a remembered path is never logged or counted again; once 1000 are
  remembered a new refused path is still refused but neither logged on its own nor remembered, and the first time that
  happens the Store logs `<agent>: too many rejected refs, further ones not logged` (once per Store).
  `stats().rejectedRefs` is the number of remembered paths: it stops at 1000, so it is a lower bound of the distinct
  refused paths. Repeat scans of the same paths add no log line and no count. Claude refs are not id-checked.
- F3 Agent-scoped end hints: the Runner forwards each hint with its adapter id (`deps.agent`), and `endCharacter`
  with an `agent` only ends a character whose entry agent is that id; a mismatch is a no-op. Direct calls without an
  agent behave as before.
- F4 Pending end hints: an agent-scoped hint for a character that is not announced yet (its file is not attached yet,
  or is attached later in the same rescan) is kept in a map keyed by agent + charId (only ids that fit that agent, at
  most 1000, oldest dropped, cleared when used). When that character is announced it starts ended (with the 5 s tail
  grace of R29) and is never shown, so a child that already finished in its parent's file does not appear at server
  start; a character that was shown before gets its `session_end` with the hint's reason. Hints for already ended
  characters stay no-ops and are not kept.
- Not in P5a: `SessionCore` and `tool-summary` (added in P5b, 4.0.2), `SidecarWatcher` (moved to P5c; its first
  consumer is Grok, 4.6) and any Codex, Grok or Antigravity parsing (Grok: P5c, 4.6; Codex: P5d, 4.7; Antigravity: P5e,
  4.8).

### 4.0.2 SessionCore (공통 세션 코어)
P5b is the shared core of ADAPTERS 3.2 for the three new adapters: `src/core/tool-summary.mjs`,
`src/core/session-core.mjs` and its pure helper `src/core/session-items.mjs`. When P5b landed no adapter used it; since
P5c the Grok adapter does (4.6), since P5d the Codex adapter (4.7), and since P5e the Antigravity adapter (4.8). `claude-code` keeps its `SessionState` (D9),
so the events built from Claude transcripts do not change. The Grok, Codex and Antigravity adapters (P5c-P5e) map
their records to the normalized items below and feed them to `SessionCore`. Reuse instead of copies: `tool-summary`
builds on `src/summarize.mjs` (`cleanText`, `truncate`, `hostOf`, `looksLikeUuid`, `ZERO_UUID`, and the newly exported
`baseName`, `toolLabel`, `shellRoom`) and
`src/summarize-shell.mjs` (`programOf`, and the newly exported `lex`). `session-items` uses `firstSentence`, `firstLine`,
`sanitizeLine`, `askFields` (`session-util.mjs`) and `applyUpdatePlan`, `emptyPlan`, `planFromMarkdown` (`plan.mjs`).
`SessionCore` uses `buildSessionEvent` / `agentScopedId` (`session-identity.mjs`, which applies `projectKey` and the
worktree rules) and imports the idle constants `END_TURN_IDLE_MS` and `SUB_IDLE_MS` from `session.mjs` (which is
otherwise untouched). The newly exported helpers keep their behaviour, and the Claude modules keep theirs.

Exports: `tool-summary.mjs`: `toolSummary`, `shellProgram`, `patchFiles`, `mcpToolName`, `TOOL_KINDS`.
`session-core.mjs`: `SessionCore`, `END_TURN_IDLE_MS`, `SUB_IDLE_MS`. `session-items.mjs` (pure shaping, used by the
core): `CAPS`, `TOOL_STATUSES`, `TURN_END_REASONS`, `SYSTEM_KINDS`, `isObj`, `isFlag`, `itemTs`, `itemId`, `itemKey`,
`promptOf`, `sayText`, `thinkingFields`, `errorText`, `endFields`, `waitFields` (P5g), `askOf`, `startFields`, `planViewOf`, `planFields`,
`systemFields`.

Tool descriptor (`tool-summary`):
- Input: a normalized, already-minimal descriptor that the adapter builds from the tool call, **never the raw tool
  input**: `{ tool, kind, path?, paths?, command?, argv?, url?, query?, mcpServer?, mcpTool?, patch?, description?,
  background? }` with `kind`: `read` | `edit` | `shell` | `web` | `search` | `plan` | `ask` | `agent` | `other` (an
  unknown kind is `other`). `command` is a shell string (an array is read as `argv`), `argv` an array. `patch` is patch
  text of which only the file names in its headers are used (`*** Update|Add|Delete File: x`, `*** Move to: x`,
  `diff --git a/x b/x`, `--- a/x` + `+++ b/x`); the body is discarded.
- Output: `{ tool, summary, room?, background? }`, the `tool_start` fields (`summary` <= 80).
- `tool` is the public tool name. MCP calls are normalized to `mcp__<server>__<tool>` (both segments to
  `[A-Za-z0-9_-]`); a server that looks like a uuid, or a uuid token inside it, is replaced by the existing ZERO_UUID
  rule (section 5, as for Claude `tool_start.tool`).
- `summary` follows the same privacy rules as `src/summarize.mjs` (3.1, section 5): files -> basename (`paths` -> the
  first + `(+N)`); shell -> program name (+ allow-listed subcommand) via `programOf`; an `argv` -> the basename of
  `argv[0]`; `bash|sh|zsh -lc "<string>"` is unwrapped to `programOf(<string>)` (at most twice); URLs -> host; `query`
  <= 60 (search: `query` <= 40 `·` basename, like Claude Grep); `description` <= 60 (it wins for shell, agent, ask and
  other); every piece goes through `cleanText`. Command arguments, file contents, full paths, full URLs and patch
  bodies never reach it.
- Shell rules: a subcommand that follows a bare option (`-n`, `--project`, no `=`) is dropped, because it may be that
  option's value (`kubectl -n prod-ns get` -> `kubectl`, `gcloud --project p run` -> `gcloud`, also `git --no-pager log`
  -> `git`). That rule lives in `programOf` (3.1), so Claude Bash and the core share one function. Stricter than Claude
  Bash (core only, for `argv`): `argv[0]` must be a program (a non-empty string without whitespace, a program-like
  basename, not a shell keyword), otherwise there is no program and the summary falls back to `description`, then the
  tool label, so an argument never takes its place; a one-element `argv` that holds a whole command line is read as a
  command string.
- `room` hint by `kind`: `read` / `search` -> `archive`, `edit` -> `dev`, `web` -> `research`, `ask` -> `desk`, `agent`
  -> `here`, `other` -> `here`. `shell` uses the program-name rule of Claude Bash (3.1): `grep`, `cat`, ... ->
  `archive`, `curl`, `wget`, `http` -> `research`, anything else -> `server`. MCP calls carry no room hint (the page
  classifies `mcp__<server>__<tool>`, ADAPTERS 6.2).

`SessionCore` (`src/core/session-core.mjs`) implements the SessionLike API that the Runner and Store use (ADAPTERS 3.2):
```js
export class SessionCore {
  constructor({ id /* charId, D2 */, agent, kind /* 'main'|'sub' */, parentId /* optional, same agent */,
    agentType /* optional */, now })
  apply(item, { replay } = {}) // one normalized item -> events[] (+ hint items)
  idle(nowMs)                  // time rules -> events[]
  setInfo(info)                // late meta: Store { parentProject, parentId, agentType } or sidecar { title, cwd, branch,
                               //   subagent? }
  sessionEvent()               // -> current `session` event
  snapshotEvents()             // -> session, current plan, open tool_starts, each waiting one followed by its tool_wait
  get title(); get firstCwd(); get lastActivityMs(); get ended()
  skipped                      // count of malformed items; debugState() for tests
}
```

Normalized items (adapter -> `SessionCore`, ADAPTERS 3.2):
```js
{ k: 'meta', cwd?, branch?, title?, model?, parentId?, agentType?, subagent? }
{ k: 'prompt', text }
{ k: 'tool_start', id, tool?, kind?, desc /* the tool descriptor above */, question?, options?, questions?, background?,
  items?, markdown?, source? /* the last three only on a kind 'plan' call */ }
{ k: 'tool_end', id, status?: 'ok'|'failed'|'denied'|'interrupted'|'abandoned', errorLine?, background? }
{ k: 'tool_wait', id, waiting /* boolean */ }   /* P5g: an open tool waits on a permission prompt (Grok) */
{ k: 'thinking', text /* string or null */, durationMs? }
{ k: 'say', text, final? }
{ k: 'plan', items?: [{ content /* or step */, status }], markdown?, source?: 'update_plan'|'tasks' }
{ k: 'turn_start', id? }
{ k: 'turn_end', reason }
{ k: 'system', kind: 'api_error'|'compact'|'refusal', text }
{ k: 'sub_end', childId, reason?: 'done'|'idle' }
```
Any item may carry an optional dedupe key `key` (an item whose key was seen before yields nothing, R9) and `ts` (ISO
string or epoch ms; a junk ts never reaches an event). The `desc` fields win over the item's own `tool` / `kind`, which
fill gaps. `id` is a non-empty string (<= 256) or a finite number; ids are opaque and go on the wire as `toolUseId`, so
an adapter uses the agent's call id, never text. Order rule: **a turn's `turn_start` comes before that turn's
`prompt`** (an adapter whose record carries both, such as Antigravity `USER_INPUT` or a new Grok `prompt_id`, sends
`turn_start` first). A proposal that is shown while a question waits (R34, `exit_plan_mode`) is a `plan` item with
`markdown`, sent before the ask's `tool_start` (Grok usually writes the plan text only when the question is answered;
then its plan follows the ask, 4.6).
- `tool_end` status `abandoned` lets an adapter close one tool mid-turn that will never get a result (Antigravity
  position pairing: the next planner line, input or checkpoint arrives first). It emits the R27 shape
  (`errorKind: 'abandoned'`, `error: 'no result'`, `errorLine` ignored) and does not end the turn.
- `meta.parentId` only feeds the core's own session event. For non-Claude refs the parent is a scan-time fact on the
  FileRef (`ref.kind`, `ref.parentId` = the immediate parent, `ref.sid` = the root main used for floor inheritance),
  and the Store's `parentSessionId` wins. An adapter that learns the parent from a log line (Codex `parent_thread_id`)
  reads that line during scan (ADAPTERS 3.4).

Semantics (they mirror the Claude rules of 4.2):
- Text: every free-text field goes through `cleanText` with the section 2 caps: `prompt.text` 80, `say.text` 100,
  `thinking.text` the first sentence <= 100 or `null` (R14), `question` 160, `options` at most 4 of <= 30 each (R33,
  `questions` -> `askFields`: the first question with text leads with its options, ` (+N)` only behind a lead, else
  `null`), plan item `content` 80. The `tool_end.error` (from `errorLine`) and the `system.text` are the first non-empty
  line, reduced by `sanitizeLine` (a structured payload is cut, uuid tokens are masked), <= 120, with a fallback (the
  status; `API error`, `Conversation compacted`, `응답 거절`). For `system` this is stricter than Claude R31, which keeps
  the first line only.
- Prompts (R17-R19, section 5): a prompt whose text starts with `<` is skipped, also when invisible or control
  characters (format, control, separator, combining and default-ignorable code points such as U+200B, U+00AD, U+FEFF,
  ANSI escapes) or a fullwidth `<` come first. The first emitted prompt is the title fallback. A sub's prompt is the
  parent's task: never emitted, never a title. A main that learns from `meta` / `setInfo` that it runs a parent's task
  (`subagent: true`, e.g. a Grok child attached as a main before its parent named it, 4.6) is treated the same from
  then on: no `prompt` is emitted, and the title fallback it already took is dropped (a corrected `session` event
  follows when the title changes).
- `tool_start` fields come from `tool-summary` on `desc`. `kind: 'plan'` gives no `tool_start` and no `tool_end`
  (R35); the plan it carries (`items` / `markdown`) shows only when it ends ok (see Plan). `kind: 'ask'` gives a
  `tool_start` with `question` / `options` (R33).
- Pairing (R16/R24, R9): a `tool_end` pairs with the open `tool_start` of the same `id`; unknown ids are ignored, and a
  second `tool_start` for an id that was ever opened is ignored. A missing `status` is `ok`, an unknown one `failed`;
  `ok` gives `ok: true`, the other statuses give `ok: false` with `errorKind` = the status (section 2).
- Background tools (R28): a background call ends with `tool_end` ok (no status, or `ok`); the `background` flag shows
  on its `tool_start`, never on the `tool_end`, and it never overrides an explicit `failed` / `denied` / `interrupted`.
- Turns (R30, R27): `turn_start` opens a turn. It first closes the previous turn when it is still open: its open tools
  get `tool_end` `abandoned`, then `turn_end` reason `next_turn` (a `turn_start` with the current turn id is the same
  turn and reopens it). `turn_end` closes the open tools as `abandoned` first, then emits `turn_end` with its reason (an
  unknown reason is `end_turn`; a closed turn emits nothing). A `prompt` never opens or reopens a turn. Work items
  (`thinking`, `say`, `tool_start`) reopen a closed turn only after a `turn_start` was seen (Claude: only when a
  promptId is known); work before the first `turn_start` opens no turn, so no `turn_end` is emitted for a turn that was
  never started, and a file without `turn_start` emits no turn events. A `say` with `final: true` arms the `end_turn`
  idle fallback (`END_TURN_IDLE_MS` from `src/session.mjs`), which `idle()` fires once; a later prompt or work item
  disarms it. Turn events are for mains only.
- Plan (R35, R36, D5): the source follows the shape, not the item's word for it. `markdown` goes through
  `planFromMarkdown` (<= 6 pending items) and is always `exit_plan` (a markdown plan proposal). An `items` list replaces
  the board with every item (`step` is accepted for `content`, an unknown status is `pending`) and is `tasks` when the
  item says `source: 'tasks'`, else `update_plan`, never `exit_plan`. A checklist such as Antigravity `task.md` is
  parsed by the adapter into `items` with statuses (`[ ]` pending, `[/]` in_progress, `[x]` completed) and source
  `tasks`, never sent as markdown. Every `update_plan` / `exit_plan` view is emitted, also when it equals the board
  (R34/R35); an identical `tasks` snapshot emits nothing (as `PlanBoard`). A `kind: 'plan'` call emits its view at a
  `tool_end` that resolves ok; a failed, denied, interrupted or abandoned call leaves the board as it was, and a pending
  call is not in the snapshot.
- `meta` updates title, cwd, branch, agentType and the sub's parent (an id of the same agent only, D2) through the
  existing `projectKey` / worktree rules (4.4; the floor stays on the first cwd) and re-emits the `session` event only
  when it changed. `model` is not a field.
- Session events go through the existing `buildSessionEvent` (3.4) with the core's `agent`, and keep the D2 ids
  (`<agent>-` prefix, 4.0.1 F2); the fallback title is 8 chars of the id after the prefix. The first item of a file
  emits the `session` event before any other event.
- `sub_end` returns the item `{ hint: 'end', charId: childId, reason? }` (the common end hint of 4.0.1; never an
  event); a child id of another agent or the core's own id is malformed.
- Subagents (`kind: 'sub'`) idle out like Claude (R29): `SUB_IDLE_MS` (`src/session.mjs`) with no growth and no open
  tools -> `session_end` reason `idle`; a main never idles out by itself. An ended sub comes back (re-announced, the
  `session` event first) only on accepted work: a `prompt` with string text, a `turn_start`, or a `tool_start` with a
  valid id. A malformed item is counted and skipped and never revives it.
- Growth: live items count at the server clock; replayed items at their `ts`. A replayed item without `ts` adds no
  growth (like Claude), so an old file with one untimed line still ends or closes its turn at the first `idle()` after
  attach; a replayed file without any timestamps counts from the first `idle()`; a sub with no items never idles out.
- Replay mode (`apply(item, { replay: true })`) builds the same state and returns only hint items.
- `snapshotEvents()`: the `session` event, the current plan, and the `tool_start` of every open tool (asks with
  `question` / `options`), each tool that waits on a permission prompt followed by a copy of its `tool_wait`
  (P5g, below); nothing that already ended (an ended sub gives `[]`).
- `tool_wait` (P5g; only the Grok adapter sends it, 4.6 Approval wait): `{ k: 'tool_wait', id, waiting }` ->
  `tool_wait { toolUseId, waiting }` (`waitFields`; a non-boolean `waiting` is malformed and counted in `skipped`). It
  is ignored, like R16, for an unknown or closed id, a kind `plan` call (no `tool_start`) and an ask (a `tool_start`
  with `question`). A latch per id: at most one `waiting: true` ever, `waiting: false` only after it while the tool is
  open (a second `true`, a `false` first, or a `true` after the `false` give nothing). It is not growth (no
  `lastActivityMs`, no last `ts`, no untimed-replay mark), does no turn work (never disarms the `end_turn` fallback or
  reopens a turn) and never wakes an ended sub; nothing is sent after the core ended. While the tool waits,
  `snapshotEvents()` puts a JSON-identical copy of the sent `waiting: true` event right after its `tool_start` (the
  `tool_start` copy itself is unchanged); `debugState().waiting` lists those ids. In replay mode the item builds the
  same state and returns nothing.
- It never throws on a malformed item: the item is counted in `skipped` and changes nothing.

Review fixes (P5b review, each with a regression test that failed first; the API changes for adapters are marked):
- R30 turns: work before the first `turn_start` no longer opens a phantom turn, and a `prompt` no longer reopens one
  (API: `turn_start` precedes its `prompt`).
- R31 `system.text` is the first line, `sanitizeLine`d (a multi-line error or a JSON tail no longer reaches the wire).
- D5 plan source from the shape (API: markdown is always `exit_plan`; checklists come as `items` + `source: 'tasks'`).
- R35 a `kind: 'plan'` call changes the board only at an ok `tool_end`; identical boards are deduped for `tasks` only.
- R29 replay: an untimed item adds no growth; a malformed work item no longer revives an ended sub.
- R28 `background` no longer turns an explicit failed / denied / interrupted `tool_end` into ok.
- Section 5: injected prompts behind invisible characters are skipped; shell option values and arguments behind a
  non-program `argv[0]` no longer become the summary (rules above). The option-value rule first lived only in the core;
  it now lives in `programOf` (3.1) and also covers Claude Bash/Monitor (`test/privacy-shell-options.test.mjs`).

Tests: `test/core-tool-summary.test.mjs` and `test/core-session.test.mjs` hold one unit test per rule above, named after
the rule; `test/core-session-fixes.test.mjs` holds the regression tests of the P5b review (turn order R30, system first
line R31, plan source D5, plan calls R35/R36, replay growth and revive R29, background R28, invisible-prefix prompts),
and the shell review tests are in `core-tool-summary.test.mjs` (option values, argv[0]). The conformance harness of
ADAPTERS 10 is `test/fixtures/conformance.mjs`: given an adapter descriptor and a fixture root it starts the real server
(`start()` with that adapter registered through the `adapters` test hook of section 6), collects SSE and `/state`, and
asserts the section 2 event types and per-type fields, the length caps, `session.agent` = the adapter id, `sessionId` /
`parentSessionId` that pass `publicSessionId` and carry the D2 prefix, an earlier `tool_start` for every `tool_end`, the
open tools in the snapshot, and that no privacy bait (fake home paths, fake emails, URLs with query strings, `rm -rf`
commands, shell option values, patch bodies, result bodies, multi-line system text, injected-instruction sentences
also behind invisible characters, uuid MCP server names, failed plan calls) appears anywhere in the concatenated JSON.
`test/adapter-conformance.test.mjs` runs it against a test-only `core-fixture` adapter (`test/fixtures/core-adapter.mjs`)
whose files are JSONL of normalized items read through `SessionCore`, with ids prefixed per D2 under a test agent id the
registry hook accepts. It is not registered in `src/adapters/`; each real adapter (P5c-P5e) runs the same harness.

### 4.1 Framing and dedupe
- R6 Read by byte offset, split on `\n`, buffer a trailing partial line, JSON.parse each line, skip blank or
  unparseable lines (count them, never throw). Lines can be up to ~2.7 MB.
- R7 On attach, scan the whole file once from byte 0 in replay mode to build the seen-uuid set and state. Resume
  re-appends hundreds of old records at the end of a file; without the set they would replay as new events.
- R9 Dedupe uuid-bearing records by uuid, keep the first copy. Also never open a tool twice for the same tool_use id.
- R10 In main files, records whose `sessionId` differs from the file stem are fork history: no events.
- R12 File order is authoritative; timestamps go backwards. Never sort or drop by timestamp.
- R13 One assistant API message is split across lines (one content block per line) sharing `message.id`, interleaved
  with tool_result and attachment lines. Iterate every block anyway (old builds put several blocks on one line).

### 4.2 Events
- R14 assistant `text` -> `say` (skip synthetic `No response requested.`); `thinking` -> `thinking` (empty text -> null,
  `durationMs` from the record-level `thinkingDurationMs`); `tool_use` -> `tool_start` using `message.content[].input`
  (never `wireToolInputs`) unless `summarize().ignore`.
- R16/R24 Pair `tool_result.tool_use_id` with the pending tool_use id. Results arrive out of order and before later
  tool_use lines of the same message. Unknown ids are ignored.
- R25 tool_end status: `interrupted` when the next record is the `[Request interrupted by user for tool use]` marker
  (emit the tool_end when the marker arrives; hold a user-rejected result for one record to decide). `denied` when
  `toolDenialKind` exists (`permission-rule`, `user-rejected`, `automode-blocked`) or the text starts with
  `The user doesn't want to proceed`, `Permission to use`, `Permission for this action was denied`, `PreToolUse:`,
  `<tool_use_error>Blocked:`. Else `isError === true` -> `failed` (strip a leading `<tool_use_error>` and the closing tag).
  Else ok. `error` text = first non-empty line, reduced to its category, then scrubbed (section 5) and truncated to
  120: `Permission to use X with command ...` -> `Permission to use X has been denied.`; `Permission for this
  action|command was denied by <who>. Reason: ...` -> `... denied by <who>.`; a structured payload (`{"`, `["`, `[{`,
  `[[`, Python `{'k':` / `['a',`, unquoted `{key:`, or a line ending in `{` / `[` at its start or after `:`) is cut
  with the separator before it (a payload at offset 0 gives the fallback `failed` / `denied`); a quoted brace such as
  `Unexpected token '{'` is not a payload; uuid-looking tokens become the zero uuid.
- R27 A pending tool is `abandoned` when an assistant line with a different `msgId` than the tool's own message appears
  in the same file while the tool still has no result (in 219,911 paired calls a result never arrived after a new
  msgId), on an interrupt marker without a result, or when a new turn starts. Otherwise it is still running, however long.
- R28 Async launches: Agent/Workflow `toolUseResult.status === 'async_launched'` -> tool_end ok; the subagent lives on.
  A `notification` whose `toolUseId` or `taskId` matches ends it (`session_end` reason `done` for that subagent).
- R29 Subagent end (`session_end` reason `done` unless noted), the first of:
  - its parent's sync Agent tool_result: `toolUseResult.status === 'completed'` (or the `agentId: a…` trailer of a
    nested sub's result), or any `is_error` result for that Agent call (interrupted, denied, failed: the parent stopped
    waiting). The sub is found by `toolUseResult.agentId`, the trailer, or `meta.toolUseId`. An errored result read
    before the sub is known (restart replay, `meta.json` written late) is remembered and ends the sub when it attaches
    or its meta arrives, unless a SendMessage resumed that agent since. Each result ends a sub once (replays are no-ops);
    an async launch never ends it;
  - a task notification for it (R28) or, for a workflow agent, for its run;
  - a tool_result with `endTurn` (StructuredOutput / SubagentHandback) in its own file;
  - a final assistant text (stop reason `end_turn` / `stop_sequence` / `refusal`, no tool_use in that API message, no
    open tools) followed by 15 s of no growth;
  - `idle`: 120 s of no growth with no pending tools, or 600 s while the current API message is still streaming (last
    line with stop reason null and no tool_use). Growth stamped ahead of the server clock counts from now.
  A sub that ended works again when its file gets new work (prompt, turn_start, notification, tool_use): it is
  re-announced and is back in `snapshot()` / `/state`, also when its workflow run is done. Events read within 5 s of a
  Store-side end (the first three cases) are dropped as late tail lines, except after an explicit SendMessage resume.
- R30 Turns (main files): a new `promptId` on a `prompt` / `notification` / `turn_start` record starts a turn (emit
  `turn_end` reason `next_turn` for the previous one if it never ended). `turn_end` fires on the first of:
  `stop_hook_summary` (`stop_hook`), synthetic `apiError` assistant (`api_error`), interrupt marker (`interrupt`),
  tool_result with `endTurn` from `mcp__ccd_turn__wrap_up` (`wrap_up`), or an assistant line with
  `stopReason === 'end_turn'` followed by 20 s of no growth (`end_turn`, via `idle()`). Never require
  stop_hook_summary (hook-free setups may not write it). Reused promptId = same turn: a prompt or notification with
  the current promptId reopens a closed turn, and so does any non-synthetic assistant line while the turn is closed and
  a promptId is known (compact-summary-first files, work after a reused-promptId `turn_start`). A reopened turn gets
  its `turn_end` by the same rules.
- R31 system `api_error` -> `system` kind `api_error`, text `API 재시도 <attempt>/<max> (<status>)`. Synthetic
  `apiError` assistant -> `system` kind `api_error` with the first line of its text, then `turn_end`.
- R32 `compact_boundary` -> `system` kind `compact`. A following compact summary record does not start a turn.
- R33 AskUserQuestion: `tool_start` with `question` = the lead question's text (<= 160) plus ` (+N)` when there are
  more questions (N = the other questions), `options` = the lead question's option labels (<= 4, each <= 30). The
  lead is the first question whose text is not empty after the section 5 scrub (`cleanText`); when none has text,
  `question` is `null` (never a bare ` (+N)`, section 2) and `options` are the first question's labels. This is the
  shared `askFields` (`src/session-util.mjs`), so the Grok, Codex and Antigravity ask tools follow the same rule
  (4.0.2). Ended by its tool_result (answered -> ok, rejected -> denied).
- R34 ExitPlanMode: `tool_start` with `question` = `이 계획대로 진행할까요?`, `options` = `['승인', '수정 요청']`, and a
  `plan` event with `source: 'exit_plan'` from `planFromMarkdown(input.plan)`, emitted before the `tool_start` (live
  and in `snapshotEvents()`), so the board fills while the question waits. Approved = object `toolUseResult`.
- R35 update_plan: every successful call -> `plan` event (`source: 'update_plan'`) with the full replayed list, after
  reconciling with the result text. The tool itself is plumbing (no tool_start).
- R36 Tasks: `task_reminder` snapshot, then TaskCreate/TaskUpdate deltas -> `plan` event (`source: 'tasks'`) only when
  the session has no update_plan items (update_plan wins on the whiteboard). When an update_plan call leaves no
  items, the task list is shown again right after that (empty) update_plan event. TaskCreate/TaskUpdate inside
  subagent files change the same session's main task list (the Store forwards them, buffered until the main attaches).
- `prompt` events: emit for human prompts, text truncated to 80, skip text that starts with `<` (tags).

### 4.3 Titles and identity
- Main title, first that exists: latest `custom-title`, latest `agent-name`, `<sid>/custom-title.json`, legacy
  `summary`, first human prompt (<= 40), latest `last-prompt` (<= 40), first 8 chars of the stem.
- Subagent title: meta `name`, meta `description`, workflow journal label, meta `workflowPhase`, meta `agentType`, agentId.
- Branch = latest `gitBranch` (`HEAD` -> `detached`). Branch, worktree name and agentType are labels: section 5
  scrub, capped at 60, null when empty. `parentSessionId` must match `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`, else the main
  session id is used.

### 4.4 Projects (floors)
- `projectKey(cwd, worktreeState)`: `worktreeState.originalCwd` if present; else if
  `/^(.*?)\/(\.claude\/worktrees|\.worktrees)\/([^/]+)(?:\/|$)/` matches, group 1; else cwd; strip trailing `/`.
  Use the session's FIRST cwd (cwd changes mid-session). Never decode the project dir name (lossy, collisions).
- `project` = projectKey, `projectLabel` = its basename. `worktree` = worktree name when the latest cwd is inside a
  worktree (or `worktree-state` is non-null), else null.
- Subagents inherit the parent's project (subagent cwd can be a worktree of the same repo).
- `project` goes on the wire as the full path, unhashed (decision 2026-10-21, see section 5).

### 4.5 Subagent linking
- Plain sub: `meta.toolUseId` is the Agent tool_use id in the main file (depth 1) or in a sibling
  `agent-<parentAgentId>.jsonl`; if `parentAgentId` is missing, search sibling agent files. `parentSessionId` =
  owner of that tool_use (main stem or parent agentId). Meta may appear > 1 s after the jsonl: retry on later scans
  and fall back to the main session as parent.
- Wf agent: parent = the main session of the enclosing `<sid>`; label from `journal.jsonl` `started` (`label`/`phase`).
- Every record in a sub/wf file has `isSidechain: true`, `agentId` = file id, `sessionId` = parent session.

### 4.6 Grok adapter (P5c)
The Grok adapter reads xAI Grok Build (`grok`) session transcripts. Format facts come from the structure-only study
`docs/research/grok-format.json` (105 transcripts, 127,645 lines, Grok Build 1.0.46-1.0.62, TUI sessions only); the
design is ADAPTERS 5.2, 6.1 and 6.2, and where this section differs from those proposals, this section wins. Agent id
`grok`, default root `~/.grok` (`--grok-root`, section 6). Code: `src/adapters/grok/` (the descriptor is
`src/adapters/grok/index.mjs`, registered in `src/adapters/index.mjs`) and `src/core/sidecar.mjs`. A Grok session is
`SessionCore` (4.0.2) behind a normalizer that maps each record to normalized items, so every cap, scrub, pairing, turn
and plan rule of 4.0.2 applies. Claude behaviour does not change (4.1-4.5 and section 5 are untouched; a synthetic
Claude SSE stream equals master's with `ts` stripped).

Discovery (allowlist, ADAPTERS 7.1):
- The only transcript path accepted is `<root>/sessions/<group>/<session>/updates.jsonl`. `<group>` is any directory
  directly under `sessions/` (one per cwd, URL-encoded by Grok). Every group is walked, because a subagent child often
  sits in another group than its parent (15/62, worktree cwds). Group names are never decoded (as 4.4; the cwd comes
  from `summary.json`). `<session>` is the session folder, a UUIDv7 that equals `params.sessionId` on every line.
- Read, and nothing else: directory listings (`sessions/`, the groups, the session folders, their `subagents/`),
  `stat`, `updates.jsonl` (Tailer, 3.6), `summary.json` (sidecar, below) and, after attach, the session folder's
  `events.jsonl` (`GrokMeta`, P5g: only `lstat` and an `O_NOFOLLOW` open, never listed by the scan or read by the
  Tailer; exactly four fields: `type`, `ts`, `tool_name` and `decision`, see Approval wait below). Never opened:
  `prompt_history.jsonl` and `chat_history.jsonl` (raw prompts, model input), `plan.json`, `plan_mode.json`,
  `plan.md`, `subagents/<child>/meta.json` and `output.json`, a group's
  `.cwd` file, `*.lock`, `active_sessions.json`, `session_search.sqlite`, `worktrees.db`, auth, config and permission
  files, `AGENTS.md`, `logs/`, `memory-v2/`, `memtrace/` and the spill folders (`terminal/`, `mcp/`, `compaction*/`,
  `web_fetch/`, `images/`, ...). One exception, only while the root is the default `~/.grok`: the Grok Bot scan (5.1)
  reads the tail of `logs/unified.jsonl` and looks at the desktop app's own files outside the root.
- Names: a group is any directory under `sessions/` whose name does not start with `.`; session and child folders must
  have UUID names (so `grok-<uuid>` fits the D2 id rule). Symlinks are never followed: directory entries are taken by
  type, a session folder's `subagents` entry is `lstat`ed and listed only when it is a real directory (a symlinked
  `subagents` names no children), and the transcript is `lstat`ed and must be a regular file. When the same session uuid exists in two groups, the
  copy with a transcript wins, then the newer mtime, then the larger size.
- Tolerant: ENOENT, ENOTDIR, EACCES, EPERM, ELOOP and ENAMETOOLONG on a group, a session folder or a `subagents/`
  folder skip that entry (folders appear, move and vanish live); a missing `sessions/` folder is an empty list. Only a
  `sessions/` entry that exists but cannot be read as a folder, or a cap (below), fails the scan, and the Runner skips
  that rescan (section 6, `scan failed`).
- Work per rescan is capped by `SCAN_LIMITS` in `src/adapters/grok/discover.mjs`: 10,000 groups, 50,000 session
  folders, 5,000 children per parent, a parent chain of depth 16 (a full walk of 5,000 folders takes about 0.15 s). A
  walk that would pass one of the first three caps is never cut and never classified: the scan throws `SCAN_CAPPED`, the
  Runner logs `scan failed: SCAN_CAPPED` once, keeps every attached session and skips that rescan until a whole walk
  fits again. (A cut by name order would drop the newest UUIDv7 folders and turn a child whose parent was cut into a
  main for good.)
- Active window (as 3.5 and section 6): a session is returned when its transcript's mtime is inside `--active`, and so
  is every ancestor of a returned sub, even outside the window (a parent waiting on its subagent writes nothing). Mains
  come first, then subs by depth.

Ids and subagent linkage (D2, 4.0.1 F2):
- Main: `kind: 'main'`, `charId` = `sid` = `grok-<session>`.
- Sub: a session whose folder name appears as a directory `subagents/<child>/` inside another session's folder (the
  names only; the child's own files carry no parent, 61/62). When two parents name the same child, the first in sorted
  order wins. `kind: 'sub'`, `charId` = `grok-<child>`, `parentId` = `grok-<parent>` (the immediate parent), `sid` =
  `grok-<root main>` (the top of the parent chain). A cycle or a chain deeper than 16 is not trusted and the session
  counts as a main. Through `sid` the sub inherits the root main's floor (4.4). The `subagent_spawned` record and
  `meta.json` are not used for linkage (the folder name is the same fact: child folder == child session id, 62/62).
- Every ref carries `agent: 'grok'` and passes the F2 guard (`stem` = `charId`, `sessionId` = the folder uuid).
- A child waits for its parent: a sub is returned only when every ancestor has a transcript; the Runner publishes it
  after its parent (`publishOrder`); and a child whose `subagent_finished` was read in the parent's file before the
  child is announced starts ended and is never shown (4.0.1 F4).
- Link grace (`LINK_GRACE_MS`, 1 s): a session folder that appears after the scanner's first scan and that no parent
  names yet is held for 1 s before it is returned as a main, because its parent may create `subagents/<id>/` a moment
  later; a main is never turned into a sub once attached. Folders that exist at the first scan are classified at once.
  The scanner keeps this state, so each Runner gets its own (`createGrokScanner`). When the parent names a folder only
  after that, the session stays a main, but its `summary.json` (`session_kind` `subagent`) marks it as running a
  parent's task: its human text never becomes a `prompt` or its title (sidecar below, 4.0.2 Prompts).

Sidecar (`SidecarWatcher`, `src/core/sidecar.mjs`, ADAPTERS 3.3):
- An adapter declares small metadata files per session with the optional descriptor hook `sidecars(ref)` ->
  `[{ path, parse }]`, which its `deps()` hands to the Runner. The Runner runs the watcher only for an adapter that has
  the hook (Claude has none and is untouched).
- The watcher `lstat`s the declared files of a session once when its transcript is attached, before the character is
  announced (so the first `session` event already has the title and cwd when the file exists), and then at each rescan
  for every attached session. Symlinks are not followed and only regular files count: the file is `lstat`ed, opened
  with `O_NOFOLLOW`, and read only when the opened file is that same regular file (inode and device), so a file swapped
  for a link or another file between the two is skipped until it changes again. It reads a file only when its inode,
  size or mtime changed since the last check, so a file is read once and then again only after a change. A file over
  1 MB (`SIDECAR_MAX_BYTES`) is not read; a file that fails to parse is not read again until it changes; a file that
  disappears is read again when it comes back; the values already passed on stay. The merged values of the files read go
  to the session's `setInfo()`, and the events it returns (a changed `session` event) are ingested as usual; for a
  character the Store has already ended only the state changes (a rewritten metadata file never revives an ended sub).
  The watcher never throws, and it forgets a file's signatures when the transcript is detached or moves.
- Grok declares `<session folder>/summary.json` (rewritten in place by Grok). A file whose `info.id` is not this
  session's folder uuid is ignored. It keeps string fields only: `title` = `generated_title`, `cwd` = `info.cwd` (an
  absolute path only), `branch` = `head_branch`, and for a subagent session (`session_kind` `subagent` or
  `subagent_resume`) `subagent: true` and `agentType` = `agent_name` (equal to the subagent type, 62/62; a main's
  `agent_name` is the agent profile and is not used). `subagent: true` matters only for a session attached as a main
  (its parent named it too late): from then on its prompts are not sent and its first human text is no longer the title
  fallback (4.0.2 Prompts). No other field of that file is kept (`session_summary`, `last_recap`, `git_remotes`,
  `git_root_dir`, `grok_home`, `parent_session_id`, ...).
- Title: `generated_title`, else the first human prompt (4.0.2), else 8 chars of the id after `grok-`. Branch:
  `head_branch` (`HEAD` -> `detached`, section 5 scrub, <= 60). `agentType`: section 5 scrub, <= 60. Cwd: `info.cwd`;
  the first cwd fixes the floor (4.4, D1 below). A session whose `summary.json` does not exist yet has no cwd, so its
  `session` event carries no project until the file appears (like a Claude file before its first record with a
  `cwd`).

Records (`src/adapters/grok/records.mjs` pure, `src/adapters/grok/session.mjs` `GrokSession` with the state):
- Envelope `{ method, params: { sessionId, update: { sessionUpdate, ... }, _meta }, timestamp }`, with `method`
  `session/update` (ACP kinds) or `_x.ai/session/update` (xAI kinds); both are read, anything else is skipped and
  counted. `timestamp` is unix **seconds**, so an item's `ts` is `timestamp * 1000` (a value already in ms is kept,
  `_meta.agentTimestampMs` is the fallback). File order wins (R12): `agentTimestampMs` steps backwards 1,075 times and
  is never used for order. A record whose `params.sessionId` is not the session folder's uuid is skipped (as R10).
  Every unknown `sessionUpdate` kind is ignored.
- Turn id = the turn's `promptId`: `params._meta.promptId` on ACP records, `update.prompt_id` on `hook_execution` and
  `turn_completed`. A `user_message_chunk` carries none. In most real turns the `user_prompt_submit` hook with the new
  id comes first (hook first); otherwise the id first shows on the records after the message (message first). Both
  orders give one turn per prompt (rows below; `src/adapters/grok/session.mjs` header).

| Grok record | normalized items (4.0.2) |
|---|---|
| `user_message_chunk` | Stays in the open turn when that turn has no work yet (no thought, say or tool: typically the turn its `user_prompt_submit` hook just opened, so hook first and message first give one turn), when it is an `interjection`, when it has no `_meta.promptIndex` (a human message typed mid-turn), when it comes before the open turn's id is known, or when it is hidden or synthetic (an injection mid-turn). Otherwise it starts a new turn: `turn_start` without an id before its prompt (4.0.2 order rule; the core closes a still-open previous turn as `next_turn`), and the next new `promptId` is adopted as that turn's id (no second `turn_start`). Both orders occur: hook first (the `user_prompt_submit` hook with the new id comes before the message in 1,214/1,238 real turns, and every subagent file starts with it) and message first. Human text (`_meta` without `hideFromScrollback` and without `syntheticPrompt`; `interjection` counts as human) -> `prompt { text }`; a hidden or synthetic chunk (`<system-reminder>`, `<monitor-event>`) gives no `prompt` but still starts a turn when none is open |
| a record with a new `promptId` while no turn waits for its id (the `user_prompt_submit` hook in the usual order) | `turn_start { id }` (prompt_id change; the core closes an open previous turn as `next_turn`) |
| a message, thought or `tool_call` record of a turn that already ended, or of an older turn | dropped (late records, 7 in the corpus): it never reopens a turn. One exception: when a message started a new turn while the previous turn was still running (no `turn_completed` yet) and records with that previous turn's id go on before any new id, the open turn adopts the previous turn's id and keeps that work instead of dropping it; a `turn_completed` for the previous id only ends that re-adoption. A late `tool_call_update` of a closed tool is ignored too; a late `plan` record still updates the board |
| `agent_thought_chunk` | its own `thinking { text, durationMs: null }` per record: each record is a whole reasoning-summary segment (never empty, 13,539 chunks in 13,534 runs), so back-to-back thoughts are separate events with their own first sentence, never joined or suppressed |
| `agent_message_chunk` | `say { text }`, one per record: each line is a whole text segment of one model response, not a token delta, so a record is never joined to the one before it and each is scrubbed on its own (section 5). A Grok `say` is never `final`: every turn ends with its `turn_completed` (1,234/1,234), so the core's 20 s `end_turn` idle fallback stays off and a turn never ends while the agent is still working (writing a long tool input, or after a hidden `todo_write` and a `plan`); a main that dies mid-turn ends when its file leaves the active window |
| `tool_call` | `tool_start` (Tools below); a `tool_call` that already carries a terminal status also ends at once. A second `tool_call` with an open id is read as an update (R9) |
| `tool_call_update` with `status` `completed` or `failed` | `tool_end` (Tools below). Other statuses (`pending`, `in_progress`) and updates without `status` change nothing |
| `plan` | `plan { items, source: 'update_plan' }` with every entry as `{ content, status }`: always the full list (D5). `priority` and `_meta` are dropped; an entry Grok stores as `completed` with `_meta.cancelled` stays `completed`, a `cancelled` status becomes `completed` |
| `subagent_spawned` | the child is launched: the oldest open `spawn_subagent` call of the same turn (`parent_prompt_id`) ends ok (async launch, R28). The spawn's own completion may come before or after it (10/62); whichever comes first ends the call |
| `subagent_finished` | `sub_end { childId: 'grok-<child_session_id>', reason: 'done' }` (`completed` and `cancelled` alike), the common end hint of 4.0.1 |
| `turn_completed` (the current turn; a turn whose id was never learned adopts it; an older id is ignored) | `cancelled` -> `tool_end { status: 'interrupted' }` for every tool still open, then `turn_end { reason: 'interrupt' }`; `error` -> `system { kind: 'api_error', text: 'API error' }` unless a `retry_state` already gave one in this turn, then `turn_end { reason: 'api_error' }`; any other `stop_reason` (`end_turn`) -> `turn_end { reason: 'end_turn' }` |
| `retry_state` | `system { kind: 'api_error' }`: `retrying` -> `API 재시도 <attempt>/<max_retries>` (as R31) plus ` (<error_type>)` when that is a short lowercase word; `failed` -> the first line of `message` (the core reduces it; fallback `API error`) |
| `auto_compact_started` | `system { kind: 'compact' }` |
| `hook_execution` | only its `prompt_id` (any hook that carries one), as a turn boundary: the `user_prompt_submit` hook's new `prompt_id` opens the turn (`turn_start { id }`) when no turn waits for an id (hook first), or becomes the id of the turn a message just started (message first); a hook with the current id changes nothing |
| ignored | `task_backgrounded`, `task_completed`, `background_tasks`, `current_mode_update`, `session_recap`, `compaction_checkpoint`, `auto_compact_completed`, `auto_compact_failed`, `memory_dream_*`, `hook_annotation`, `rewind_marker`, every unknown kind |

Tools:
- Name: `update._meta['x.ai/tool'].name` (`[A-Za-z0-9_.:-]{1,64}`), never `title` (a display string that can carry paths
  and commands). A `tool_call` without `x.ai/tool` whose `rawInput` has `backend` is the server-side web search: tool
  `web_search`. Pairing by `toolCallId` (opaque, the item `id`, R16): the first terminal update ends the call and later
  ones are ignored.
- The descriptor (4.0.2) is built from the `rawInput` fields in the table only. Every other field (`description`,
  `prompt`, `old_string`, `new_string`, `content`, `tool_input`, `todos`, `timeout`, option `description`s, `title`,
  `locations`, ...) is never read. Rooms are the ADAPTERS 6.2 Grok column, through the core's hints (D4):

| tool (`x.ai/tool.name`) | descriptor | room |
|---|---|---|
| `read_file` | `kind: 'read'`, `path: target_file` | archive |
| `list_dir` | `kind: 'read'`, `path: target_directory` | archive |
| `grep` | `kind: 'search'`, `query: pattern`, `path: path` | archive |
| `search_replace`, `write` | `kind: 'edit'`, `path: file_path` | dev |
| `run_terminal_command` | `kind: 'shell'`, `command` (a string, never argv), `background: rawInput.background` | program rule of 3.1 (archive / research / server) |
| `monitor` | `kind: 'shell'`, `command`, `background: true` (a monitor is always a background task, 259/259) | program rule of 3.1 |
| `get_command_or_subagent_output`, `kill_command_or_subagent` | `kind: 'shell'` without a command (task ids are not read); the summary is the tool name | server |
| `web_fetch` | `kind: 'web'`, `url` (host only) | research |
| `web_search` (server side, no `x.ai/tool`) | `kind: 'web'`; its query is known only at completion and is not read | research |
| `use_tool` | `tool_name` `<server>__<tool>` split at the first `__` -> `mcpServer`, `mcpTool`, so `tool` is `mcp__<server>__<tool>` (a uuid-looking server -> ZERO_UUID, section 5); a name without `__` is the server segment alone, so `tool` is `mcp__<server>`. `tool_input`, `file` and `tool_input_file` are never read. Without a `tool_name` (the `{file}` form) -> `kind: 'web'` | MCP names: none, the page classifies them (D4); without a name: research |
| `spawn_subagent` | `kind: 'agent'`, `description: subagent_type` (the agent type label; the model-written `description` and `prompt` are not read) | here |
| `ask_user_question` | `kind: 'ask'`, `questions` (`question` and at most 4 option `label`s each) -> `question` / `options` (R33, `askFields`) | desk |
| `exit_plan_mode` | `kind: 'ask'`, `question: '이 계획대로 진행할까요?'`, `options: ['승인', '수정 요청']` (R34) | desk |
| `todo_write`, `enter_plan_mode` | hidden: no `tool_start`, no `tool_end`; the board comes from the `plan` record | - |
| `search_tool` | hidden (tool lookup plumbing like Claude `ToolSearch`; provisional, ADAPTERS 6.2) | - |
| any other name (`scheduler_list`, new tools) | `kind` from `x.ai/tool.kind` (`read`, `list` -> read; `search` -> search; `edit`, `write` -> edit; `execute` -> shell without a command; `fetch`, `web_fetch` -> web; else other), no input read; `tool` = the name (`tool` when there is none) | by kind |

  ADAPTERS 6.2 puts `enter_plan_mode` in the meeting room. The core gives that room only to `kind: 'plan'` calls, which
  show no `tool_start`, and the page does not change (D4), so it is hidden like `todo_write`.
- End status (the terminal update). Error lines come only from structured fields or fixed phrases; result bodies
  (`content` text beyond the denial check, `output`, `stdout`, `stderr`, diffs) never reach an event:
  - `completed` -> ok, except: a `rawOutput` of type `Bash` whose `exit_code` is a non-zero integer -> `failed`, error
    `Exit code <n>` (the corpus has 602 such results written as `completed`); `rawOutput.type` `BackgroundTaskStarted`
    -> ok with `background` (R28; the task's later `task_completed` is ignored); `spawn_subagent` -> ok (async launch);
    an `exit_plan_mode` completed without `rawOutput` (the user chose to revise or abandon the plan) -> `denied`, error
    `User asked to revise the plan`, `User abandoned the plan` or `Plan not approved`.
  - `failed` without `rawOutput`: a first text line that starts with a fixed denial phrase (80 in the corpus) ->
    `denied` with a fixed error line, and the rest of the text (a hook's or classifier's reason) is dropped:
    `Tool <x> was not executed: Auto mode blocked this action` / `... Denied by permission policy` -> `Tool <name> was
    not executed: <that reason>` (any other reason -> `Tool <name> was not executed`; `<name>` is the call's own tool
    name, never text from the line), `Hook denied:` -> `Hook denied`, `User rejected the execution` -> the same,
    `Rejected: file edits are not allowed in plan` -> `Rejected: file edits are not allowed in plan mode`, any other
    `Rejected:` -> `Rejected`. Without such a phrase -> `failed` with no error line (the core's fallback `failed`).
  - `failed` with `rawOutput` -> `failed`, error from the first line of `error` or `message`, else `Exit code <n>`, else
    the result's variant name (`FileNotFound`, `NoMatchesFound`, ...), else `MCP tool error` for an MCP `is_error`.
  - The core reduces every error line (`sanitizeLine`, `cleanText`, <= 120).
  - `exit_plan_mode` (R34, adapted): Grok writes the plan text only at completion (`rawInput` is `{}` in the corpus;
    the text is `rawOutput` `PlanReady.plan_content`; `plan.md` is outside the allowlist). When the `tool_call` carries
    a plan (`rawInput.plan` or `plan_content`) it is sent as `plan { markdown }` before the ask's `tool_start` (the R34
    order). Otherwise the ask comes first, and at a completed update with `PlanReady` the adapter sends
    `plan { markdown: plan_content }` (`exit_plan`, at most 6 items via `planFromMarkdown`; skipped when it equals the
    plan already shown) and then `tool_end` ok. Revise or abandon gives `denied` and no plan.
  - A call still open at `turn_completed` `cancelled` -> `interrupted` (above); one still open when the next turn
    starts -> `abandoned` (core, R27).

Floors (D1):
- An ordinary cwd goes through the shared `projectKey` (4.4), the function the Claude adapter uses, so a Grok session
  and a Claude session in the same folder share a floor. A project-local worktree (`.worktrees/<name>`,
  `.claude/worktrees/<name>`; the form the corpus shows, 15/107) joins its repository's floor with a worktree badge, as
  for Claude.
- A Grok-managed worktree, project `<root>/worktrees/<repo>/<name>[/...]` with `<root>` the Grok root (documented by
  Grok, none in the corpus): the session joins an existing floor whose `projectLabel` equals `<repo>`, else one whose
  label equals `<name>`. Candidates are the floors of live (not ended) main sessions of any adapter, announced or still
  attaching, except other tool-worktree floors. When none matches it gets its own floor keyed by the checkout
  `<root>/worktrees/<repo>/<name>` (label `<name>`). `worktree` is `<name>` in every case (a heuristic, so the HUD shows
  the badge). The floor is chosen once, the first time the Store sees that project (the first cwd), and does not move
  afterwards (4.4), so snapshots and live events agree.
- Startup order: the choice must not depend on which adapter happens to attach first. At the group's first rescan a
  Runner that has a floor rule (Grok; Codex too since P5d, 4.7) waits until every Runner without a rule (Claude) has
  finished its first attach pass (scan, replay, announce) before it scans and announces (`RunnerGroup.rescan`, the
  Runner's `gate`); its own rescan
  timer waits for the same promise, so a slow first Claude walk cannot be overtaken. The wait ends after
  `FIRST_PASS_WAIT_MS` (10 s) at most, so a stalled first walk never keeps Grok off. Runners without a rule never wait,
  later rescans run together, and an adapter switched on later (4.0.1 F1) does not wait either.
- Mechanism: the descriptor's `worktreeFloor(project, root)` (passed in `deps`) returns `{ key, names: [repo, name],
  badge }` or null; the Runner registers it with `store.setFloorRule(agent, fn)`, and the Store applies it when it
  patches a `session` event of that agent (`pickFloor` in `store-link.mjs`). Adapters without a rule (Claude) are not
  patched, so Claude events do not change.
- Subs take the floor of their root main (`sid`), as patched.

Approval wait (P5g, `src/adapters/grok/events.mjs`, `approval.mjs`, `meta.mjs`; ADAPTERS 5.2, D7):
- Source: Grok Build writes every permission prompt to the session folder's `events.jsonl` (append-only runtime
  events) as `tool_started X` -> `phase_changed permission_prompt` -> `permission_requested X`, and later
  `permission_resolved X { decision }`. The records carry the tool name but no call id. Auto-approved prompts resolve
  at once (allow `wait_ms` p90 13 ms); 2,916 of the 28,977 real prompts stayed open 1 s or more. An open prompt means
  a permission prompt is open; the decider may be Grok's automatic review rather than a person (no field names it).
- File: only `dirname(<the updates.jsonl ref>)/events.jsonl` (`eventsPathOf`), opened after an `lstat` shows a
  regular file, with `O_NOFOLLOW`, `O_NONBLOCK` (a FIFO swapped in after the `lstat` opens at once and is rejected as not
  a regular file, so a read never blocks) and an inode/device check against that `lstat`; read by byte offset (appended bytes
  only, a partial last line waits, a line over 64 KB is skipped whole, at most 8 MB per check in 1 MB chunks with
  yields); a replaced (inode/device) or shrunk file starts over from byte 0 and voids every earlier fact. It never
  throws and is never logged. Before `JSON.parse` a line is dropped when it contains `"phase_changed"` (85% of the
  lines) or none of the quoted types `"tool_started"`, `"permission_requested"`, `"permission_resolved"`,
  `"turn_started"`, `"turn_ended"`; the type is then checked exactly.
- Fields read, exactly four: `type`, `ts`, `tool_name` (the `x.ai/tool` name rule of Tools above, used only for
  equality with the call's name, never on the wire) and `decision` (`permission_resolved` only). Never read:
  `session_id`, `model_id`, `cancellation_context`, `wait_ms`, the `mcp_*` strings, `tool_completed` and every other
  field or record type.
- Reducer (one per file, from byte 0): every `tool_started` counts (ordinal `e`, from 1). A `permission_requested`
  opens a request for `e` only when the last kept record is a `tool_started` of the same name (28,977/28,977 real
  prompts); any other request is never reported. `permission_resolved` closes the oldest open request of that name:
  `deny` for decision `deny`, else allow (an unknown decision clears the wait like an allow). `turn_started` and
  `turn_ended` close every open request as gone (a prompt cancelled with its turn). An unparsable or over-cap line
  breaks adjacency (fail closed). Facts are reported only by a read that caught up (every byte on disk at its
  bounding stat consumed, a trailing partial line excepted): every still-open request at every such read, and the
  closing of a request once, and only when an earlier read reported it open. A request opened and closed between two
  reads is never reported.
- Pairing (`ApprovalPairing`, pure): the session counts every `tool_call` record with `x.ai/tool` and a `toolCallId`
  not counted before (ordinal `u`, from 1), before the turn check, so hidden and late calls count; the `web_search`
  fallback (no `x.ai/tool`) and repeated ids do not. A request pairs with call `u = e + offset` (offset starts at 0)
  when the names are equal and `|agentTimestampMs - tool_started ts| <= 50 ms` (`PAIR_MS`). Otherwise it resyncs to
  the only open, visible call of that name within 50 ms that has no `tool_call_update` yet and comes after the last
  paired call (`offset = u' - e`); a tie or no candidate stays silent and counts as a miss. A request whose call is
  not counted yet is held (at most 64) and decided when that call arrives; its `tool_wait` then comes right after
  that call's `tool_start` in the same `apply()` output. When a later read still finds a held request open and its
  call has not come, the resync rule runs over the counted calls (a `tool_call` line that was never counted puts `e`
  ahead of `u`); with no unique candidate it stays held, neither decided nor a miss (`stats.dropped` counts a held
  request that closes before its call came). Each request is decided once, at the first read that finds it open. A
  turn boundary of the session drops held and shown requests. An `events.jsonl` reset voids the ordinals, decisions
  and the last paired call (the counted calls stay) but remembers the calls already shown: a still-open request that
  pairs with the same call again stays shown (the core latch drops the repeated `true`, so its allow still sends
  `false`); any other is closed at the next caught-up read.
- Settle: a caught-up read lists every open request. A shown request that it does not list has closed without this
  reader seeing the answer (the tail was rebuilt: the Runner forgets it on a same-inode move, a replaced file restarts
  it): it sends `tool_wait { waiting: false }` like an unknown decision (`ts` = the read's time; a deny still ends the
  tool `denied`), and a held or pending request that it does not list is dropped. In an unbroken tail every closing
  is reported first, so this never fires there.
- Showing: a paired request shows when a read finds it open `APPROVAL_SHOW_MS` (1000 ms) or more after its request
  time: `tool_wait { waiting: true }` with `ts` = the `permission_requested` ts (the time of the first read that found
  it open when that ts is missing or more than 5 s past the read). Only for an open, visible tool that is not
  `ask_user_question` / `exit_plan_mode`; hidden tools never reach the core, and the core checks again (4.0.2). An
  allow sends `tool_wait { waiting: false }` (`ts` = the `permission_resolved` ts) at the next read. A deny sends
  nothing: the transcript's failed update ends the tool `denied` with its fixed line. A cancelled turn ends the tool
  `interrupted`, the next turn `abandoned`; neither sends `false`. Subagent sessions are treated exactly like mains.
- Timing: `GrokMeta` is the Runner's `deps.sidecarWatcher` (`SidecarWatcher` for `summary.json`, plus one
  `EventsTail` per transcript; `forget(path)` drops it). Its result carries `approval: { facts, seenAt, reset,
  caughtUp }` when the read has facts, is a reset, or is the first caught-up read of its tail (even with no facts, so
  the settle rule runs for a rebuilt tail); otherwise no `approval` (null when the summary did not change either). It
  checks once after the attach replay (its events are
  dropped but the state stays, so the announce snapshot already carries a wait that is open) and then at every
  rescan (`--rescan`, 3 s). No new timer; the poll and idle loops are unchanged, and for a character the Store already
  ended only the state changes (the Store-ended guard of `syncSidecars`). A wait shows 1-4 s after the prompt opens
  and clears up to one rescan after an allow; a deny or the tool's end come with the 250 ms transcript poll.
- Cost per attached Grok session and rescan: one extra `lstat`, then only the appended bytes; `JSON.parse` runs on
  about 8% of the lines. The largest real `events.jsonl` is about 10 MB, so its attach read needs two checks (the first
  rescan after attach catches up).
- Real data (read-only recount with these modules over the local `~/.grok`, counts only, 12 random rescan phases;
  ADAPTERS 5.2): 0 wrong pairings in every run; of the 2,238 order-verified waits of 1 s or more, 99.7% paired right
  and about 2,222 shown; no path or `events.jsonl` text on the wire.

Descriptor and session end:
- `src/adapters/grok/index.mjs`: `id: 'grok'`, `defaultRoot: '~/.grok'`, `sidecars(ref)` (the session's
  `summary.json`), `worktreeFloor` (D1 above) and `deps()`: the Runner bundle `{ agent: 'grok', SessionState:
  GrokSession, Tailer, scan: a fresh createGrokScanner(), sidecars, sidecarWatcher: a fresh GrokMeta(sidecars),
  worktreeFloor }` (the scanner and the watcher are per Runner; `GrokMeta` is loaded on first use). No `readSubMeta` /
  `readJournalLabels` (Claude-only) and no replay support (D12). `GrokSession` (`session.mjs`) takes the Runner's
  constructor options (`id`, `kind`, `parentId`, `agentType`, `now`; the Claude-only ones are ignored) and wraps
  `SessionCore`.
- A main never idles out by itself (4.0.2); it ends when its file leaves the active window (section 6). A sub ends at
  its parent's `subagent_finished` (above) or by the core's idle rule (R29, `SUB_IDLE_MS`). `hook_execution`
  `session_end` and `active_sessions.json` are not used.

Tests: synthetic fixtures shaped from the research file (`test/fixtures/grok.mjs` record builder,
`test/fixtures/grok-tree.mjs` folder trees), under temp roots only (never the real `~/.grok` or `~/.claude`); tests that
spawn the bin set `HOME` to a temp folder, because the bin fills the default `~/.grok` root. The conformance harness
(4.0.2) runs against the Grok adapter. `test/grok-discover.test.mjs` covers linkage across groups, the active window
with ancestors, waiting children, the link grace, odd names, ENOENT, duplicates, cycles, caps and the allowlist (bait
files next to the transcripts are never opened, listed or `stat`ed, checked with an fs spy on a real server; since
P5g each session's `events.jsonl` is in the read set and is only `lstat`ed and opened, never listed);
`test/sidecar.test.mjs` covers re-reading only on change, the size cap, parse errors, symlinks (also one swapped in
between the `lstat` and the open), the Claude Runner without the hook, the first `session` event with the summary
values and a child attached as a main that never sends its task (also `test/grok-task-runner.test.mjs`);
`test/grok-floor.test.mjs` covers the D1 floors and
the startup order; `test/grok-records.test.mjs` and the session tests cover every mapping row above (hidden prompts and
turn order, one item per chunk with no idle fallback, late records, exit codes, denial lines, cancelled turns, plan
records, `exit_plan_mode`, MCP names); `test/grok-discover.test.mjs` also covers a symlinked `subagents/` and the
`SCAN_CAPPED` skip on a real server; `test/grok-docs.test.mjs` pins the 4.6 record rows, the P5g doc rows and the package description.
P5g: `test/grok-events.test.mjs` (the reader and reducer: prefilter, fields read, adjacency, caught-up facts, caps,
resets, symlinks and the `lstat`/open swap, `seenAt`), `test/grok-approval.test.mjs` (pairing at the session level:
auto-approval, the 1 s rule, allow, deny, held requests, ordinals, resync and ties, asks and hidden tools, cancelled
turns, attach parity), `test/grok-meta.test.mjs` (`GrokMeta`, and a real server: a wait open at attach in the first
snapshot and `/state`, `Last-Event-ID`, 100 auto-approved prompts, the Store-ended guard past the Store's own 5 s grace,
an allow right before a same-inode move), `test/core-tool-wait.test.mjs` (the core item and the shared harness, which
also rejects a `tool_wait` from any other agent), `test/page-approval.test.mjs` and `test/page-approval-office.test.mjs`
(the page), `test/fifo-swap.test.mjs` (a FIFO swapped in between `lstat` and open: the events, sidecar, Codex and
Antigravity readers settle at once), `test/fake-grok-append.test.mjs` (the dev helper's real-root guard and `--cancel`)
and the conformance run (a live
wait on a main, a wait open at attach on a grandchild, `BAIT_EV_` text in every never-read field). The only real-data
use is a read-only check against `~/.grok` that prints counts only (events, unpaired tools, apply errors, privacy hits;
for P5g the approval recount of ADAPTERS 5.2).

### 4.7 Codex adapter (P5d)
The Codex adapter reads OpenAI Codex rollouts. Every Codex client writes the same files, in the same folder and format:
the desktop app (`originator` `Codex Desktop`, `codex_work_desktop`), the CLI (`codex_cli_rs`, `codex-tui`,
`codex_exec`) and the IDE extension (`codex_vscode`), so one agent id covers them all. Format facts come from the
structure-only study `docs/research/codex-format.json` (5,233 rollouts, 4,070,420 lines, cli 0.40 to 0.163-alpha); the
design is ADAPTERS 5.1, 6.1-6.3 and D10, and where this section differs from those proposals, this section wins. Agent
id `codex`, default root `~/.codex` (`--codex-root`, section 6). Code: `src/adapters/codex/`: `discover.mjs` (allowlist
discovery, date-folder walk, continuation pieces, parent chain), `line0.mjs` (line-0 facts and their cache),
`titles.mjs` (the incremental `session_index.jsonl` reader), `records.mjs` (one record -> item pieces, pure),
`exec.mjs` (code-mode `exec`, pure), `session.mjs` (`CodexSession`: turn, tool and inherited-context state around
SessionCore, the SessionLike API) and the descriptor `index.mjs`, registered in `src/adapters/index.mjs`. Every cap,
scrub, pairing, turn and plan rule of 4.0.2 applies. Behaviour that depends on the version is keyed off each file's own
`session_meta.cli_version`, never off the installed CLI (a rollout is written by whichever client ran the thread).
Claude and Grok behaviour does not change (4.1-4.6 and section 5 keep their rules).

Discovery (allowlist, ADAPTERS 7.1):
- The only transcript paths accepted are `<root>/sessions/<YYYY>/<MM>/<DD>/rollout-<ts>-<uuid>.jsonl` and its rollback
  continuation pieces `<root>/sessions/<YYYY>/<MM>/<DD>/rollout-<ts>-<uuid>_<uuid2>.jsonl`: `<YYYY>` four digits,
  `<MM>` `01`-`12`, `<DD>` `01`-`31`, `<ts>` `YYYY-MM-DDTHH-MM-SS`, `<uuid>` (the thread id) and `<uuid2>` UUIDs in any
  case (lowercased). Folder dates and `<ts>` are local time; record timestamps are UTC.
- Read, and nothing else: listings of `sessions/` and its year, month and day folders, `lstat` of accepted names, line 0
  of an accepted file (below), an attached file through the Tailer (3.6), and `<root>/session_index.jsonl` through the
  title reader (Titles below). Every other name is passed over by its name, without a `stat`. Never opened: `*.jsonl.zst`
  (Codex compresses a rollout in place after 7 days; Node 20 has no zstd, and a file inside the active window is plain),
  `archived_sessions/`, `history.jsonl` (raw prompts), the auth and config files, the SQLite stores (`state_5.sqlite`,
  `thread_history_1.sqlite`, `logs_2.sqlite`, `sqlite/`), `.codex-global-state.json`, `thread-writer-locks/`,
  `external_agent_session_imports.json`, log files, and everything under `worktrees/` (a worktree path is only compared
  as a cwd string, Floors below). That list is about the root. Only while the root is the default `~/.codex`, the
  ChatGPT desktop scan (5.1) also reads the app's own log tails and lists its conversation folder, outside the root.
- Symlinks are never followed: directory entries are taken by type (a symlinked folder or file is no entry), and a
  `sessions/` that is a symlink counts as missing. A date folder that a scan lists or re-`lstat`s without a full walk
  (the hot folders and the cold ones, below) is used only when every folder of its path (`sessions/`, year, month,
  day) is a real folder by `lstat`, so the full and the hot walks treat a linked folder the same way and nothing
  outside `<root>` is listed, `stat`ed, opened or tailed. An accepted file is `lstat`ed and must be a regular file, and
  its line 0 is read through `O_NOFOLLOW` only when the opened file is the `lstat`ed one (inode and device).
- Tolerant: ENOENT, ENOTDIR, EACCES, EPERM, ELOOP and ENAMETOOLONG on a folder or a file skip that entry; a missing
  (or symlinked) `sessions/` is an empty list. Only a `sessions/` entry that exists but is not a folder or cannot be
  read, or a cap (below), fails the scan, and the Runner skips that rescan (section 6, `scan failed`).
- Caps (`SCAN_LIMITS` in `discover.mjs`): 20,000 date folders, 200,000 accepted names in one walk, a parent chain of
  depth 16, 256 KB of line 0. A walk that would pass one of the first two throws `SCAN_CAPPED` instead of returning a
  cut list: as for Grok (4.6) the Runner logs the code once, keeps every attached session and skips that rescan.
- Date-folder walk (ADAPTERS 8.1 #17): a rescan does not walk every year. Every scan lists the hot date folders: the
  local dates that can hold a file created inside the active window (one day of margin on both sides for time zones and
  clock skew), when the last full walk saw that folder or the date is within the last two days (`RECENT_MS`; such a
  folder may be newer than the walk), and only when its path is real folders (Symlinks above). Every date folder is listed (names only) at the first scan and then at most every
  30 s (`FULL_WALK_MS`), and once early when a needed parent is not among the names of the last full walk. The rollouts
  of the other folders keep their last `lstat`, except those inside the window, which are `lstat`ed again on every scan
  while their folder path is still real folders; a folder that leaves the hot set joins them at once. So a thread started on an earlier day that is still being written
  stays attached, and a thread that Codex decompressed back to `.jsonl` in its old date folder when it was resumed is
  found within 30 s.
- Active window (as 3.5 and section 6): a thread is returned when one of its pieces has an mtime inside `--active`, and
  so is every ancestor of a returned sub, even outside the window (a parent waiting for its subagent writes nothing; as
  Grok, 4.6). Order: by depth (mains first, then subs by depth); at the same depth a thread working in a Codex-managed
  worktree (cwd under `<root>/worktrees/`, Floors below) comes after the others, then by uuid. The Runner attaches one
  `sid` group at a time in this order, so a worktree main is attached after every plain main of the same scan.

Line-0 facts (`line0.mjs`):
- Of an accepted file only line 0 (`session_meta`, line 0 in 5,233/5,233 files) is read, at most 256 KB
  (`LINE0_MAX_BYTES`). The facts are cached by path (at most 100,000 entries, pruned to the files of the last full
  walk) and stay valid while the inode is the same and the file is not shorter than line 0 (rollouts only grow);
  otherwise line 0 is read again. A line 0 that has no newline yet is read again at the next scan, and its thread (and a
  sub whose ancestor is in that state) waits. A file whose line 0 is over the cap, is not valid JSON, is not a
  `session_meta`, or whose `payload.id` is not the file name's `<uuid>` (5,233/5,233 match) is never returned; a file
  that cannot be opened is tried again later.
- Facts kept: the thread id, the guardian flag, the `/review` mark, the immediate parent
  (`source.subagent.thread_spawn.parent_thread_id`, else `payload.parent_thread_id`, for a subagent source only),
  `cwd` (an absolute path), `git.branch`, `cli_version`, `subagent_history_start_ordinal`, the sub's `agent_role` and
  the line's ordinal (for continuation pieces). The session reads the same line again (Records below) and takes from it
  only these and, for a sub, `agent_nickname` and the last segment of `agent_path` (a title fallback). No other field is
  kept or sent: the account and user ids (`creator_user_id`, `creator_account_id`), `session_id`, `originator`,
  `model_provider`, `base_instructions`, `git.repository_url`, `git.commit_hash`, `runtime_workspace_roots`,
  `forked_from_id`, ... never reach an event.
- Guardian threads (`source.subagent.other` = `'guardian'`, the automatic approval reviewer; 2,171 of 5,233 files, 41%,
  D10a) and their descendants are hidden entirely: never returned, never tailed, no character; only line 0 was read.
  The test reads `source`, never `thread_source` (guardian files carry `guardian_review`, `subagent` or no
  `thread_source`).

Ids and subagent linkage (D2, 4.0.1 F2):
- Main: `kind: 'main'`, `charId` = `sid` = `stem` = `codex-<uuid>`, `sessionId` = the uuid. Every ref carries
  `agent: 'codex'`, passes the F2 guard, and carries the rest of its line-0 facts (`facts`: `cwd`, `branch`,
  `cliVersion`, `historyStart` and a sub's `agentType`), which the Runner passes to the session constructor as `facts`
  (sessions that do not use it ignore it; `CodexSession` reads its own line 0 from the transcript as well).
- Sub: a thread whose parent chain reaches at least one ancestor. `kind: 'sub'`, `charId` = `codex-<uuid>`, `parentId`
  = `codex-<immediate parent>`, `sid` = `codex-<top of the chain>`, the root main whose floor the sub takes (4.4). The
  chain is walked through each ancestor's line 0; an ancestor outside the window is found by its uuid among the rollout
  names (names only) and only its line 0 is read. The chain stops at an ancestor without a plain rollout (only a `.zst`
  is left, or it is archived) or with an unusable line 0: the last ancestor reached is the root main, and a thread whose
  immediate parent cannot be reached is a main. A cycle or a chain deeper than 16 is not trusted and the thread counts
  as a main. (`thread_spawn` children: 1,948 files, depth 1-3, every parent present in the study.)
- `/review` threads (`source.subagent` = `'review'`, 77 files) are not hidden: they are ordinary subagents (D10d), a
  sub under the parent that their line 0 names, with `agentType` `review`.
- A thread whose own line 0 says it runs a parent's task (`thread_spawn` or `/review`) but that is attached as a main
  (its parent cannot be reached) is marked `subagent: true` (4.0.2 Prompts): its human text is never a `prompt` or its
  title.
- The Store's `parentSessionId` is `parentId`. A child is published after its parent (`publishOrder`), and a child
  whose end was read in its parent's file before the child is announced starts ended and is never shown (4.0.1 F4).

Continuation pieces:
- A rollback writes `rollout-<ts>-<uuid>_<uuid2>.jsonl` next to the thread's file (6 in the study). It is the same
  thread (`<uuid>` = its `payload.id`), so the same character. Its line 0 is a `session_meta` whose ordinal is above 0,
  and its records supersede the previous file's tail. Discovery returns one ref per thread, the winning piece: the
  newest mtime, then the higher line-0 ordinal, then the continuation piece over the base file, then the later name. The
  first piece in that order whose line 0 is usable wins (one whose line 0 is not complete yet gives way to an older
  usable piece).
- When another piece wins, the Runner moves the character to it like a relocation to a copy (section 6: the old path is
  detached without a `session_end`, and the new piece is attached and replayed from its start). The state is rebuilt
  from that piece alone and the character keeps its id.

Titles and labels:
- Title: `thread_name` from `<root>/session_index.jsonl` (lines `{ id, thread_name, updated_at }`, append-only; the last
  line for an id wins), else for a main the first human prompt (<= 40, 4.0.2), for a sub its `agent_nickname`, else the
  last segment of its `agent_path`; else 8 chars of the id after `codex-`. Only `id` and `thread_name` of the index are
  used.
- The index can grow large and is shared by every thread, so it is not read by a `SidecarWatcher` (which re-reads a
  whole file of at most 1 MB per session, 4.6) but by `CodexTitles` (`titles.mjs`). The descriptor hands it to the
  Runner as `deps.sidecarWatcher` (any object with `check(ref)` and `forget(path)`), and the Runner uses it in the place
  of a `SidecarWatcher`: `check` runs when a transcript is attached, before the character is announced, and at each
  rescan for every attached session, and its `{ title }` goes to the session's `setInfo` (a changed `session` event
  follows; for a character the Store has already ended only the state changes).
- Reading: one index reader per root, and checks within 250 ms share one refresh (`TITLE_REFRESH_MS`, so one read per
  rescan). A refresh `lstat`s the file (a regular file only; opened with `O_NOFOLLOW` and read only when it is the
  `lstat`ed file), reads only the bytes appended since the offset it remembers, at most 1 MB (`INDEX_READ_BYTES`; the
  rest follows at the next refreshes), keeps a trailing partial line for the next read, and skips a line over 64 KB
  whole and a line that is not valid JSON. An entry needs a UUID `id` and a non-empty `thread_name` of at most 1,000
  chars; at most 100,000 ids are kept (the least recently updated is dropped first). A file with a new inode, or one
  that got shorter, is read again from the start (the titles known so far are dropped). A missing index changes
  nothing. A title is handed to a transcript only when it is new or changed for that path; the reader forgets a path
  when its transcript is detached or moves.
- Branch: `git.branch` (`HEAD` -> `detached`, section 5 scrub, <= 60; `git: null` -> no branch). Cwd: `payload.cwd`
  (an absolute path; it never changed within a thread, 0/5,233), else the first absolute `turn_context.cwd`; the first
  cwd fixes the floor (4.4, Floors below). A sub's `agentType` is its `agent_role` (`explorer`, `worker`, `default` or
  a user-defined role), `review` for a `/review` thread; section 5 scrub, <= 60.

Records (`src/adapters/codex/records.mjs` and `exec.mjs` pure, `src/adapters/codex/session.mjs` `CodexSession` with the
state):
- Envelope `{ timestamp, ordinal, type, payload, metadata? }`. `timestamp` (ISO, UTC, ms) is the item `ts`; `ordinal`
  (the 0-based line index; a continuation piece starts higher) is the dedupe key (R9; at least the last 65,536 ordinals
  are remembered and older ones fall below a floor: the set is rebuilt in one pass when it passes 131,072, keeping the
  newest 65,536, so a line costs O(1) however long the file). The one legacy-mode file has no ordinals and is not deduped. File order
  wins (R12): timestamps step backwards in 16 records. A line that is not an envelope is counted and skipped. Every
  unknown `type`, `payload.type` and item `type` is ignored.
- Text source: assistant text and reasoning summaries are written twice in most files (a `response_item` and an
  `item_completed` item, ADAPTERS 8.1 #5), so each file reads them from one source only, chosen by its `cli_version`:
  0.142.5 and newer (the code-mode era) read the `item_completed` items `AgentMessage` and `Reasoning` (which carry start
  and end times); older, missing or unparsable versions read `response_item` `message` and `reasoning` (every version
  writes them). One model message gives one `say`, one reasoning block one `thinking`.
- Inherited context (subagent files, `subagent_history_start_ordinal` H): records whose ordinal is below H copy the
  parent's context (another thread's `session_meta`, `compacted` records, messages). While the attach replay runs they
  are applied provisionally (state only, no end hints). The first record at or above H drops that state (a fresh core,
  with the file's own `meta` and the `setInfo` values applied again). When the replay ends (at the first `idle()`, which
  the Runner calls before it announces the file, or at the first live record) and no record at or above H came: a file
  whose `cli_version` is older than 0.154 (or missing or unparsable) keeps the provisional state as its own, because
  older migrated files set H to the file's line count and skipping would leave nothing (research: every spawn file
  without records after H is older than 0.154); a 0.154+ file drops that state and waits for its own records (a forked
  child writes line 0 and the inherited block in a burst at birth, so an attach in between must not show the parent's
  in-flight calls as the child's). Records below H that arrive after that are dropped.

| Codex record | normalized items (4.0.2) |
|---|---|
| `session_meta` (the file's own, line 0) | `meta { cwd, branch }`; for a sub also `agentType` and the title fallback; for a main whose line names a parent's task, `subagent: true`. It also fixes the text source and H. A `session_meta` of another thread (inherited context) or a repeat changes nothing |
| `turn_context` | `meta { cwd }` only when `session_meta` had no cwd (an absolute path); otherwise ignored |
| `event_msg` `task_started` | `turn_start { id: turn_id }`; the core first closes a still-open previous turn as `next_turn`, its open tools `abandoned` (787 starts without an end in the study) |
| `event_msg` `task_complete` | `turn_end { reason: 'end_turn' }`, the open tools `abandoned` (core). With `error`: `system { kind: 'api_error', text }` from the first line of `error.message` (fallback `API error`; the core reduces it), then `turn_end { reason: 'api_error' }`. One with an older turn id is ignored; one without an open turn (279 in the study) emits nothing (core) |
| `event_msg` `turn_aborted` | every call still open ends `interrupted`, then `turn_end { reason: 'interrupt' }` (whatever its `reason`); one with an older turn id is ignored |
| `event_msg` `item_completed` `UserMessage` | `prompt { text }` from the first text part (images are ignored). The desktop and IDE clients put context sections in front of the request (`# Context from my IDE setup:`, `# Files mentioned by the user:`, ...) and mark the request with `## My request:` (legacy and TUI: `## My request for Codex:`), a marker they write only after such a prefix: a text with the marker gives only the trimmed text after its last occurrence, and nothing after it gives no prompt (injected context is never a prompt, ADAPTERS 7). The core skips text that starts with `<` (R17-R19: heartbeats, browser context, question replies) and never sends a sub's prompt |
| `response_item` `message` with role `user` or `developer` | ignored: injected context (`AGENTS.md`, `<environment_context>`, `<subagent_notification>`, permissions, ...), never a prompt |
| assistant text: `item_completed` `AgentMessage` (text source `item`), or `response_item` `message` with role `assistant` (source `response`) | `say { text }` from the joined `Text` / `output_text` parts, with `final: true` when `phase` is `final_answer` (the turn's closing answer: the core's 20 s `end_turn` fallback closes a turn whose `task_complete` never comes) |
| reasoning: `item_completed` `Reasoning` (source `item`), or `response_item` `reasoning` (source `response`) | `thinking { text, durationMs }`: the first non-empty summary entry (the core keeps its first sentence), `null` when every entry is empty; `durationMs` = the item's `completed_at_ms - started_at_ms` when both are there, else null. `encrypted_content`, `content` and `raw_content` are never read |
| `response_item` `function_call`, `custom_tool_call` | `tool_start { id: call_id }` (Tools below). Hidden plumbing gives nothing, and neither does its output; a call whose id is already open is ignored (R9) |
| `response_item` `function_call_output`, `custom_tool_call_output` | `tool_end { id: call_id, status, errorLine?, background? }` for an open call (End status below); an unknown, hidden or closed `call_id` is ignored. Pairing is by `call_id` only (R16: calls are often written back to back before their outputs) |
| `event_msg` `item_completed` `CommandExecution`, `FileChange`, `McpToolCall`, `WebSearch`, `ImageView` | while a code-mode `exec` call is open: a visit (Code mode below). Otherwise ignored: before code mode the same work already has its own call line (`exec_command`, `apply_patch`, MCP calls), and a visit would show it twice |
| `response_item` `web_search_call` (0.91-0.142.5; it has no output record) | a visit: the `tool_start` (`web_search`, `kind: 'web'`, the host of `action.url`, else `action.query` or the first of `action.queries`) and its `tool_end` at once (`failed` when the call's `status` is `failed`), keyed by the call's `id` (else `ws-<ordinal>`) |
| `event_msg` `item_completed` `Plan` | `plan { markdown: text }` -> `exit_plan` (a plan-mode proposal, at most 6 items via `planFromMarkdown`) |
| `event_msg` `item_completed` `SubAgentActivity` with kind `completed` or `interrupted` | `sub_end { childId: 'codex-<agent_thread_id>', reason: 'done' }`, the common end hint of 4.0.1 (an `agent_thread_id` that does not fit the D2 id rule is counted and skipped). The kinds `started` and `interacted` give nothing. While the attach replay runs (also when a file is attached again: a continuation switch or a truncation) no end hint is given: each child's last kind in the file is kept (at most 1,000 children), and when the replay ends the children whose last kind is `completed` or `interrupted` get the hint, before the Runner announces anything (a finished child still starts ended, 4.0.1 F4). So a child that was completed and then re-tasked (v2 multi-agent writes `interacted`, often without a new `started`) is not ended. After the replay a `completed` / `interrupted` ends the child at once; the Store's revive covers a later re-task |
| `compacted` | `system { kind: 'compact' }` (its `message` is not read); inherited copies give nothing (above). `response_item` `compaction` and the `ContextCompaction` item describe the same compaction and are ignored |
| ignored | `token_count`, `token_usage_record`, `world_state`, `thread_settings_applied`, `thread_goal_updated`, `inter_agent_communication_metadata`, `response_item` `agent_message` (a task between agents), `compaction`, `additional_tools`, `tool_search_call`, `tool_search_output`, `image_generation_call`, `retained_context`, the legacy `event_msg` `user_message` and `agent_message`, the items `ContextCompaction`, `Extension`, `CollabAgentToolCall`, `HookPrompt`, `EnteredReviewMode`, `ExitedReviewMode`, `DynamicToolCall`, and every unknown type |

Tools:
- Name: `name` (`[A-Za-z0-9_.:-]{1,128}`, else `tool`). A namespace other than `mcp__<server>` gives `<namespace>.<name>`
  (`collaboration.spawn_agent`, `clock.sleep`, `web.run`), looked up by that full name, then by the bare name. Pairing
  by `call_id` (opaque, the item `id`, R16). `arguments` is a JSON string; one that does not parse gives an empty
  argument set (2 of 498,056 in the study).
- The descriptor (4.0.2) is built from the argument fields in the table only. Every other argument (`workdir`,
  `justification`, `sandbox_permissions`, `with_escalated_permissions`, `prefix_rule`, `message`, `task_name`,
  `fork_context`, `explanation`, option `description`s, ...) is never read. Rooms come from the core's hints (D4):

| tool (`name`) | descriptor | room |
|---|---|---|
| `exec_command` | `kind: 'shell'`, `command: cmd` (a string) | program rule of 3.1 (archive / research / server) |
| `shell_command` | `kind: 'shell'`, `command` (a string) | program rule of 3.1 |
| `shell` | `kind: 'shell'`, `command` (an argv array, as the study shows, or a string); a `[bash, -lc, <script>]` argv is unwrapped by the core | program rule of 3.1 |
| `apply_patch` (custom tool, `*** Begin Patch` grammar) | `kind: 'edit'`, `patch: input` (only the file names in its headers are used, the body is discarded) | dev |
| `view_image` | `kind: 'read'`, `path` | archive |
| `web.run` | `kind: 'web'`, no argument read | research |
| `request_user_input`, `request_user_input_async` | `kind: 'ask'`, `questions` (at most 50; `question` (the async form names it `title`) and at most 4 option `label`s each (the async form gives plain strings or null); `id`, `header` and option `description`s are not read) -> `question` / `options` (R33, `askFields`); its output ends it (`{ answers }`, or `{ accepted }` for the async form) | desk |
| `update_plan` (until 0.146) | `kind: 'plan'`: no `tool_start`, no `tool_end`; `plan[{ step, status }]` (at most 1,000) -> `items` with source `update_plan` (`step` -> content, the same status words, D5), shown when its output ends it ok (R35) | - |
| MCP: name `mcp__<server>__<tool>` (until 0.118), or namespace `mcp__<server>` with name `<tool>` (0.117 on) | `tool` `mcp__<server>__<tool>` through `tool-summary` (a uuid-looking server -> ZERO_UUID, section 5); arguments are never read | none, the page classifies MCP names (D4) |
| `spawn_agent` (bare or `collaboration.`) | `kind: 'agent'`, `description: agent_type` (the summary is the agent type, such as `explorer`); its output ends it (async launch, R28) | here |
| `wait_agent`, `close_agent`, `send_input`, `send_message`, `followup_task`, `list_agents`, `interrupt_agent` (bare or `collaboration.`) | `kind: 'agent'`, no argument read | here |
| `clock.sleep` | `kind: 'other'`, no argument read; `CodexSession` puts the `lounge` room hint on its `tool_start` (ADAPTERS 6.2; the core has no lounge kind) | lounge |
| `exec` (custom tool, code mode, 0.142.5 on) | Code mode below | from the first script tool |
| `write_stdin`, `wait`, `search_tool_bm25`, `list_mcp_resources`, `list_mcp_resource_templates`, `get_goal` | hidden plumbing: no `tool_start`, no `tool_end` (`write_stdin` and `wait` only poll a command or cell that is already running) | - |
| any other name (`codex_app.*`, other custom tools, new tools) | `kind: 'other'`, no argument read, `tool` = the name | here |

- End status (the output). Error lines are fixed text or an exit code; command echoes, file contents, stdout, stderr
  and every other part of an output never reach an event. The output text is the `output` string, or the first
  `input_text` part of an array; only its first line (within 4,096 chars), the result header lines before `Output:`
  (at most 12), or a JSON result's `metadata.exit_code` are read. In this order:
  1. An exit code: `metadata.exit_code` of an object or JSON-string output (`shell` until 0.58, `apply_patch`), a first
     line `Exit code: <n>` (`shell_command`, `apply_patch` text), or a header line `Process exited with code <n>`
     (`exec_command`, `write_stdin`). `0` -> ok, else `failed` with error `Exit code <n>`. Another JSON object (answers,
     MCP results) -> ok.
  2. A header line `Process running with session ID` -> ok with `background` (R28): the command lives on in the
     background, and the later `write_stdin` that reports its end is plumbing.
  3. Fixed phrases of the first line: starts with `aborted by user` -> `interrupted` (`Aborted by user`); contains
     `rejected by user`, `exec command rejected` or `patch rejected` -> `denied` (`Rejected by user`); contains
     `approval required by policy` -> `denied` (`Approval required by policy`); contains `sandbox denied` or `failed in
     sandbox` -> `denied` (`Sandbox denied`); starts with `command timed out` -> `failed` (`Command timed out`); starts
     with `Script failed` / `Script error` -> `failed` (that phrase); `<name> failed` at the start (such as `collab
     spawn failed`) -> `failed` with `<tool> failed`, where `<tool>` is the call's own name, never words of the output.
  4. Anything else -> ok.
- A call still open at `turn_aborted` ends `interrupted` (above); one still open at `task_complete` or at the next
  `task_started` ends `abandoned` (core, R27). A line over the Tailer's 8 MB cap (Codex lines reach about 10 MB, mostly
  large outputs) is skipped and counted (3.6); when it was an output, its call ends `abandoned` with its turn.

Code mode (D10, ADAPTERS 6.3; `exec.mjs`):
- From 0.142.5 Codex does almost everything through one custom tool `exec` whose input is a script that calls
  `tools.<name>(...)` (108,303 calls). The inner calls have no call line of their own: they appear only as
  `item_completed` items, written while the `exec` call is still open (78,579 of 101,051 `CommandExecution` items).
- The `exec` call -> `tool_start { tool: 'exec' }`. Its summary and room come from the first `tools.<name>` (or
  `tools?.<name>`) identifier in the first 64 KB of the script, read as an identifier only, by a small scanner that
  tells code from string literals, template text, regex literals and comments (the code inside a template's `${...}`
  is code; a `/` starts a regex after an operator, an opening bracket, `{`, `}`, `;`, the start of the script or a
  keyword such as `return` or `typeof`, and divides after a name, a number, `)` or `]`). A bracket form such as
  `tools["x"]` is a string and is not read; arguments and every other part of the script are never read. A script
  whose scan ends inside an unclosed string, regex, template or comment, or meets a line break inside a string or
  regex, is not JavaScript as far as the scanner can tell: it gives no name (a plain `exec`), except that a script cut
  at the 64 KB limit keeps the names read before the cut. The names `update_plan`, `write_stdin`, `wait`, `tool_search`, `search_tool_bm25`,
  `list_mcp_resources`, `list_mcp_resource_templates` and `get_goal` are passed over. The summary is that name (an MCP
  name `mcp__<server>__<tool>` normalized as above), and its kind gives the room: `exec_command`, `shell`,
  `shell_command` -> shell (no command, so server); `apply_patch` -> edit (dev); `view_image` -> read (archive);
  `web_search`, `web_fetch` or an MCP name -> web (research); the agent names of the table -> agent (here); any other
  name -> other (here). A script without such a name -> summary `exec`, kind other.
- While an `exec` call is open, each inner item becomes a visit: a `tool_start` and its `tool_end` at once, keyed by
  the item's own `id`:

| inner item | visit `tool_start` | visit `tool_end` |
|---|---|---|
| `CommandExecution` (`command` is always `[zsh\|bash, -lc, <script>]`) | `exec_command`, `kind: 'shell'`, `command` = `parsed_cmd[0].cmd`, else the argv (the core unwraps the `-lc` script). `cwd`, `aggregated_output`, `stdout`, `stderr` and `formatted_output` are never read | `declined` -> `denied` (`Command declined`); a non-zero `exit_code` -> `failed` (`Exit code <n>`); `failed` -> `failed` (`Command failed`); else ok |
| `FileChange` | `apply_patch`, `kind: 'edit'`, `paths` = the keys of `changes` (basenames; `content`, `unified_diff` and `move_path` are never read) | `failed` -> `failed` (`Patch failed`); `declined` -> `denied` (`Patch declined`); else ok |
| `McpToolCall` | `mcp__<server>__<tool>` from `server` / `tool` (arguments, results and `error` are never read) | `failed` -> `failed` (`MCP tool error`); `declined` -> `denied` (`MCP call declined`); else ok |
| `WebSearch` | `web_search`, `kind: 'web'`, the host of `action.url`, else `query` / `action.query` | `failed` -> `failed` (`Search failed`); `declined` -> `denied` (`Search declined`); else ok |
| `ImageView` | `view_image`, `kind: 'read'`, `path` | ok |

  The page's catch-up rule (the same room shows `외 N건`) absorbs a burst of visits.
- `tools.update_plan(...)` calls inside a script are not shown (D10c): reading their argument would mean parsing
  model-written JavaScript.
- The `exec` output closes the outer tool from the start of its first line only (an `exec` output carries no exit
  code): `Script failed` / `Script error` -> `failed`; `aborted by user` -> `interrupted`; `rejected by user`, `exec
  rejected`, `approval required by policy`, `sandbox denied` -> `denied`; anything else -> ok. The error lines are fixed
  text (`Script failed`, `Script error`, `Aborted by user`, `Rejected by user`, `Approval required by policy`, `Sandbox
  denied`).

Floors (D1):
- An ordinary cwd goes through the shared `projectKey` (4.4), so a Codex session and a Claude or Grok session in the
  same folder share a floor. A project-local worktree (`<repo>/.worktrees/<name>`, `<repo>/.claude/worktrees/<name>`;
  218 cwds in the study) joins its repository's floor with a worktree badge, as for Claude.
- A Codex-managed worktree, cwd `<root>/worktrees/<id>/<name>[/...]` with `<root>` the Codex root (152 cwds in the
  study; the path does not name the repository, `<id>` is opaque): the session joins an existing floor whose
  `projectLabel` equals `<name>`. Candidates are the floors of live (not ended) main sessions of any adapter, announced
  or still attaching, except other tool-worktree floors. When none matches it gets its own floor keyed by
  `<root>/worktrees/<id>/<name>` (label `<name>`). `worktree` is `<name>` in every case (a heuristic, so the HUD shows
  the badge). The floor is chosen once, the first time the Store sees that project, and does not move afterwards (4.4).
- Mechanism and startup order as for Grok (4.6): the descriptor's `worktreeFloor(project, root)` returns
  `{ key, names: [name], badge: name }` or null, the Runner registers it with `store.setFloorRule('codex', fn)`, and at
  the group's first rescan the Codex Runner waits for the Runners without a floor rule (Claude), at most
  `FIRST_PASS_WAIT_MS` (10 s). The Grok and Codex Runners both have a rule and do not wait for each other, so at
  startup a Codex worktree whose only match is a Grok floor (or the reverse) can depend on which attaches first.
  Within one Codex rescan a worktree main is attached after the plain mains (the scan order above), so it joins a
  plain Codex main of the same scan whatever their uuids.
- Subs take the floor of their root main (`sid`), as patched.

Descriptor and session end:
- `src/adapters/codex/index.mjs`: `id: 'codex'`, `defaultRoot: '~/.codex'`, `worktreeFloor` (Floors above) and
  `deps()`: the Runner bundle `{ agent: 'codex', SessionState: CodexSession, Tailer, scan: a fresh
  createCodexScanner(), sidecarWatcher: a fresh CodexTitles, worktreeFloor }`, one scanner (with its date-folder and
  line-0 caches) and one title reader (with its offset) per Runner. No `readSubMeta` / `readJournalLabels` (Claude-only),
  no `sidecars(ref)` hook and no replay support (D12). `CodexSession` takes the Runner's constructor options (`id`,
  `kind`, `parentId`, `agentType`, `now`; the Claude-only ones are ignored) and wraps `SessionCore`.
- A main never idles out by itself (4.0.2); it ends when its file leaves the active window (section 6). A sub ends at
  its parent's `SubAgentActivity` (above) or by the core's idle rule (R29, `SUB_IDLE_MS`). The writer lock files, the
  SQLite thread catalog and its spawn edges are not used.

Tests: synthetic fixtures shaped from the research file (`test/fixtures/codex.mjs` record builder,
`test/fixtures/codex-tree.mjs` folder trees and title index), under temp roots only (never the real `~/.codex`,
`~/.grok` or `~/.claude`); tests that spawn the bin set `HOME` to a temp folder, because the bin fills the default
`~/.codex` and `~/.grok` roots. The conformance harness (4.0.2) runs against the Codex adapter. Fixtures cover both
eras (ADAPTERS 9): files before code mode (`exec_command`, `shell`, `shell_command`, `apply_patch`, `update_plan`, MCP
names, `response_item` text) and code-mode files (`exec` with inner items, `item_completed` text).
`test/codex-discover.test.mjs` covers the allowlist (bait files such as `.zst`, `history.jsonl`, auth files, SQLite
files and `archived_sessions/` are never opened, checked with an fs spy on a real server), the line-0 cap and cache,
guardian hiding, `/review` threads, parent chains across date folders, continuation pieces, the hot and cold date
folders, symlinked `sessions/`, year, month and day folders in the full and the hot walk, and the scan order (worktree
mains after plain mains); `test/codex-titles.test.mjs` the incremental title index; `test/codex-records.test.mjs`,
`test/codex-session.test.mjs` and `test/codex-exec.test.mjs` every mapping row above (text source by version, the
inherited prefix with its reset, fallback and live drop, ordinal dedupe, the IDE request marker, failure, denial,
interrupt and background rules, plumbing, code-mode visits, regex literals and template expressions in scripts,
`update_plan` inside scripts, replay state equal to live state); `test/codex-session-attach.test.mjs` what the attach
replay decides (the `SubAgentActivity` lifecycle, the 0.154+ wait instead of the fallback, the dedupe cost past 65,536
ordinals); `test/codex-mixed.test.mjs` a re-tasked child on attach (real descriptor); `test/codex-floor.test.mjs` the D1 worktree floors, the startup order (also within one Codex scan) and the
bin's `office-sim: agents claude-code,codex,grok` line. The only real-data use is a read-only check against `~/.codex` that prints counts only
(events, unpaired tools, apply errors, privacy hits).

### 4.8 Antigravity adapter (P5e)
The Antigravity adapter reads the step transcripts of Google Antigravity's CLI (`agy`), of the legacy Antigravity IDE
and of the Antigravity desktop app (Antigravity.app 2.x, data root `<root>/antigravity/`). Scope (D6, widened on
2026-10-22 by commit `7199a02`; at P5e the desktop app was out of scope and nothing under `<root>/antigravity/` was
touched): step transcripts and the three metadata files below, in those three app folders and nowhere else. The desktop
app is read the same way as the other two: a conversation appears only when its brain folder holds a transcript under
`.system_generated/logs/`, and the metadata files of `<root>/antigravity/` (the summaries file, annotations, `task.md`)
are read for such a conversation only. The desktop app's own conversation store (`conversations/<uuid>.pb`) looks
encrypted (a distinct prefix per file, entropy 8.0 bits/byte, no protobuf parse from offset 0) and is rewritten whole: it
is never opened, listed or `stat`ed, like every other file of that folder that the lists below do not name.
Format facts come from the structure-only study `docs/research/antigravity-format.json` (34 CLI transcripts and 2
legacy IDE transcripts, about 16,800 lines, CLI language servers 1.3.5-1.4.2; the 64 desktop brain folders of the study
held no `logs/`, so the desktop folder is covered by synthetic fixtures only); the design is ADAPTERS 5.3, 6.1 and 6.2,
and where this section differs from those proposals, this section wins. Agent id `antigravity`, default root `~/.gemini`
(`--antigravity-root`, section 6). Code: `src/adapters/antigravity/`: `discover.mjs` (allowlist discovery, transcript
file preference), `meta.mjs` (`AntigravityMeta`, the metadata watcher, and the summary, annotation and `task.md`
parsers), `proto.mjs` (the protobuf wire-format reader), `records.mjs` (one step -> item pieces, pure), `tools.mjs` (the
tool name table -> descriptors, pure), `session.mjs` (`AntigravitySession`: line positions, position pairing and the cwd
fallback around SessionCore, the SessionLike API) and the descriptor `index.mjs`, registered in `src/adapters/index.mjs`;
every file stays under 500 lines. Every cap, scrub, pairing, turn and plan rule of 4.0.2 applies. Claude, Grok and
Codex behaviour does not change (4.1-4.7 and section 5 keep their rules).

Discovery (allowlist, ADAPTERS 7.1; `discover.mjs`):
- `<root>` (`~/.gemini`) is shared with the Gemini CLI and holds credentials and raw input history, so `<root>` itself
  is never listed; only three app folders under it are entered (`BASES`): `<root>/antigravity-cli/` (the CLI),
  `<root>/antigravity-ide/` (the legacy IDE) and `<root>/antigravity/` (the 2.x desktop app). A root whose own folder
  name is one of the three is read as that one app folder (`--antigravity-root ~/.gemini/antigravity-cli`). In each, the
  only transcript paths accepted are
  `<app>/brain/<uuid>/.system_generated/logs/transcript_full.jsonl` and
  `<app>/brain/<uuid>/.system_generated/logs/transcript.jsonl`, with `<uuid>` the conversation id (a UUID folder name; it
  equals the summary key and the `conversations/<uuid>.db` stem, 37/37). When the same uuid exists in more than one app
  folder, the copy with the newer transcript mtime wins, then the larger transcripts, then the order `antigravity-cli`,
  `antigravity-ide`, `antigravity`.
- File preference (one file per conversation): `transcript_full.jsonl` holds every step with untruncated values and
  native JSON arguments, and is preferred. `transcript.jsonl` holds the same steps with long `content`, `thinking` and
  `tool_calls` cut (listed in `truncated_fields`) and every argument JSON-encoded as a string; it is used when the full
  file is missing or holds fewer lines (one conversation's full file started at step 220: 44 lines against 118). The
  comparison counts lines (newlines), never bytes. The counts are kept per path and extended by the bytes appended since
  the last scan (from 0 again after an inode change or a shrink; opened with `O_NOFOLLOW`, read only when the opened file
  is the `lstat`ed regular file), at most 64 MB of counting per rescan (`SCAN_LIMITS.countBytes`; the rest is counted at
  the next rescans, and meanwhile a conversation keeps its previous file, else the full one). The two files are appended
  one after the other, so they can differ by a few lines for a moment: a conversation that reads the full file moves to
  `transcript.jsonl` only when that one has more than 16 lines more (`FULL_SLACK_LINES`), and any conversation reads the
  full file again once it has at least as many lines.
- The preferred file can change while a conversation runs (the full file appears late, or falls behind or catches up).
  Then the Runner moves the character to the other file as it does for a Codex continuation piece (4.7): the old path is
  detached without a `session_end`, the new file is attached and replayed from byte 0, the state is rebuilt from that
  file alone, and the character keeps its id. Tool ids carry the line position (Records below), and the positions differ
  between the two files (`transcript.jsonl` arguments are JSON-encoded), so a call still open at the switch gets a new
  id: the Store closes the old id with `tool_end` `abandoned` right after the re-announce (section 6, relocation), and
  the new id stays open until its result line.
- Read, and nothing else: `lstat` of `<app>`, `brain/`, each conversation's `.system_generated/` and `logs/` (each must be
  a real folder) and of the two transcript names (regular files only), the listing of `brain/` (UUID-named real
  directories only), the line counts above, an attached transcript through the Tailer (3.6) with `noFollow` (opened with
  `O_NOFOLLOW` and attached only when it is the regular file the scan `lstat`ed, its `ino`: a link or another file
  planted between the scan and the attach is not read), and the metadata files below. Never opened, listed or
  `stat`ed, in any of the three app folders: `conversations/` (`*.db` with
  `-wal` / `-shm`, `*.pb`, the desktop app's encrypted conversations among them), `conversation_summaries.db`,
  `implicit/`, the brain folders' `.system_generated/messages/`
  (`*.json`, `read.json`), `steps/*/output.txt`, `tasks/*.log` and `logs/chunks/`, the brain artifacts other than
  `task.md` (`walkthrough.md`, `implementation_plan.md`, `*.metadata.json`, `*.resolved*`, `scratch/`, `.git/`),
  `history.jsonl` and every `history` folder or file (raw input; they also hold workspace keys and are still never
  read), `cache/`, `log/`, `daemon/`, `presence/`, `browser_recordings/`, and the files of `<root>` itself:
  `oauth_creds.json`, `google_accounts.json`, `settings*.json`, `state.json`, `trustedFolders.json`, `projects.json`,
  `sandbox/`, `tmp/`, `config/`, and every other folder of `<root>` (a folder with a similar name and a valid-looking
  transcript, such as `antigravity-bait/`, is skipped by its path, not by its shape).
- Symlinks are never followed: a linked app folder, `.system_generated/` or `logs/` counts as missing, a linked `brain/`
  is an empty list, a linked conversation folder or transcript is no entry, and a linked `annotations/` folder counts as
  missing (Metadata files below). ENOENT, ENOTDIR, EACCES, EPERM, ELOOP and
  ENAMETOOLONG on a folder or a file skip that entry; a missing app folder or `brain/` is an empty list. A `brain/` that
  exists but is not a folder or cannot be listed, or more than 50,000 conversation folders in one walk
  (`SCAN_LIMITS.conversations`; the walk throws `SCAN_CAPPED` instead of returning a cut list), fails the scan, and the
  Runner skips that rescan as for Grok and Codex (section 6, `scan failed`).
- Active window (as 3.5 and section 6): a conversation is returned when the newer mtime of its two transcripts is inside
  `--active`. Refs are returned in uuid order.
- The root check of D3 (section 6) opens `<root>` itself, and `~/.gemini` exists for anyone who uses the Gemini CLI, so
  the adapter can be on without any Antigravity install; its scan then finds no app folder and returns an empty list.

Ids (D2, 4.0.1 F2):
- Every conversation is a main: no structural subagent link exists in these files (summary db `parent_conversation_id`
  null and `nesting_depth` 0 in 166/166 rows, `has_subtrajectory` 0 in every step). `kind: 'main'`, `charId` = `sid` =
  `stem` = `antigravity-<uuid>`, `sessionId` = the uuid, `agent: 'antigravity'`; every ref passes the F2 guard. A ref
  also carries `facts: { full, base }` (which file and which app folder), which the Runner passes to the session
  constructor: `full` tells the session how argument values are written (Tools below). From `base` the Store adds
  `surface` to the conversation's `session` event (`AGY_SURFACE` in `src/store.mjs`): `cli` for `antigravity-cli`, `ide`
  for `antigravity-ide`, `app` for `antigravity`; the page uses it for the character's badge and look.
  `manage_subagents` and `browser_subagent` calls are the conversation's own tools (Tools below).

Metadata files (`AntigravityMeta`, `meta.mjs`):
- Three small files describe a conversation, all in its own app folder: the summaries file
  (`antigravity-cli/jetbox_summaries_proto.pb` for a CLI conversation, `antigravity-ide/agyhub_summaries_proto.pb` for a
  legacy IDE conversation and `antigravity/agyhub_summaries_proto.pb` for a desktop-app conversation, `SUMMARY_FILES`,
  each read when present), `<app>/annotations/<uuid>.pbtxt` and `<app>/brain/<uuid>/task.md`.
- The summaries file lists every conversation of its app folder and is replaced whole on change (inode changed twice in
  240 s), so it is not a per-session sidecar: the descriptor has no `sidecars(ref)` hook and hands the Runner an
  `AntigravityMeta` as `deps.sidecarWatcher` (`check(ref)` / `forget(path)`, the slot the Codex titles use, 4.7). The
  Runner calls `check` when a transcript is attached (after its replay, before the character is announced) and at each
  rescan for every attached session, and passes what it returns to the session's `setInfo`; for a character the Store
  has already ended only the state changes. `AntigravityMeta` is built on two `SidecarWatcher`s (4.6), so every file is
  `lstat`ed, opened with `O_NOFOLLOW`, read only when it is the `lstat`ed regular file and only after its inode, size or
  mtime changed: the summaries file once per file, not once per conversation, and parsed once per change (at most
  8 MB, `SUMMARY_MAX_BYTES`), the annotation and `task.md` per conversation (at most 256 KB each,
  `META_FILE_MAX_BYTES`). The `lstat` of a file does not cover its folders, so every check also `lstat`s them: nothing
  is read when `<app>` is not a real folder, the annotation only when `<app>/annotations/` is a real folder, and
  `task.md` only when `<app>/brain/` and `brain/<uuid>/` are; a linked folder counts as missing, so no file outside
  the conversation's own `<app>/` is opened, not through a link into another app folder either (a CLI conversation
  whose `annotations/` links into `antigravity/` reads nothing there). A file that fails to parse is ignored until it
  changes.
  It never throws.
- `check` returns only the fields whose value changed since the last delivery to that transcript: `{ title?, cwd?,
  branch?, status?, tasks? }`. Values never go back to empty: a file that disappears or no longer names the conversation
  leaves what was delivered. `forget(path)` drops a transcript's state when it is detached or moves.
- The study found `agyhub_summaries_proto.pb` only under the desktop app root `antigravity/` and no summaries file
  under `antigravity-ide/`; a legacy IDE conversation therefore usually has no summary entry, and its title and cwd come
  from the fallbacks below. A desktop-app conversation reads the summaries file of its own folder, never the CLI's
  (`test/antigravity-meta.test.mjs`).

Summary protobuf (`proto.mjs`, `parseSummaries` in `meta.mjs`):
- `proto.mjs` reads the protobuf wire format without a schema: varint (at most 10 bytes), 64-bit, length-delimited and
  32-bit fields; a group or an unknown wire type stops the read. It reads one message flat and returns views into the
  input (never a copy, never past the end); nested messages are decoded only along the fixed paths below, never by
  guessing that a byte string looks like a message. It is bounded (`PROTO_LIMITS`: input 16 MB, 100,000 fields per
  message, path depth 16) and never throws: a cut-off or malformed field ends the read of that message and the fields
  before it stay. Text values must be strict UTF-8 without control characters other than tab and line breaks.
- Field numbers are **inferred**, not published: they come from cross-checks of the study against the summary SQLite
  columns and the repositories' git state (no schema exists; `unverified` in the research file). Of the entry whose key
  is the conversation's uuid (keys that are not UUIDs are skipped; for a repeated key the last entry wins) only these
  paths are kept:

| path (inferred) | kept as | cross-check in the study |
|---|---|---|
| `1` (repeated) | one entry per conversation | 35-37 CLI entries, 64 IDE entries |
| `1.1` | the entry key, the conversation uuid | equals the brain folder name |
| `1.2.1` | `title` (a generated title, <= 1,000 chars) | equals the db preview in 61/64 and 32/35; equals the first prompt in 0/30 |
| `1.2.5` | `status`: varint 1 = `idle`, 2 = `running` (other values are not used) | 1 with db IDLE (98), 2 with db RUNNING (1) |
| `1.2.9.1` | `cwd`: the workspace `file://` URI as an absolute path (`fileURLToPath`: percent-decoded, `file://localhost/x` = `file:///x`, no trailing `/`; another host or scheme, an encoded `/`, a NUL or a relative result is dropped) | equals the db `workspace_uris[0]` in 48/48 and 34/34 |
| `1.2.9.4` | `branch` (one line, <= 256 chars) | the repository's current branch in 35/41 and 26/29 checkable cases, never a sha |

- Nothing else of an entry is kept: the step count (`1.2.2`), times (`1.2.7`, `1.2.10`), the git root (`1.2.9.2`), the
  owner/repo and remote URL (`1.2.9.3`, never shown), the project id (`1.2.17.18`) and the unidentified fields (`1.2.3`,
  `1.2.15`, `1.2.16`, `1.2.17`, `1.2.22`, `1.2.28`).

Titles, cwd, branch, status:
- Title: the annotation `title`, else the summary `1.2.1`, else the first prompt (the inner `USER_REQUEST`, <= 40,
  4.0.2), else 8 chars of the id after `antigravity-`. Section 5 scrub, <= 80. The annotation is protobuf text format:
  only a top-level `title` key whose value is one or more adjacent quoted strings is read (C-style escapes, strict
  UTF-8); every other key (IDE annotations hold only `last_user_view_time`), nested block and comment is skipped.
- Cwd: the summary workspace. When no workspace is known, the first absolute `Cwd` argument of a `run_command` call is
  the cwd (it is read for this only and never shown). During the attach replay that `Cwd` is only remembered; when the
  replay ends (the first `idle()`, which comes after the Runner's first metadata check, or the first live line) it is
  applied if the metadata gave no workspace by then, so a conversation that has a summary entry gets the workspace as
  its first cwd. After the replay the first such `Cwd` is applied at once while no cwd is known. The first cwd fixes the
  floor (4.4): a new conversation whose summary entry appears only after a `run_command` gave its `Cwd` keeps the floor
  of that `Cwd`, which can be a subfolder of the workspace. `history.jsonl` also maps conversations to workspaces and is
  never read.
- Branch: the summary `1.2.9.4` (`HEAD` -> `detached`, section 5 scrub, <= 60); none when the workspace is not a git
  repository (absent in 6/35 CLI entries).
- Status: a delivered `status` of `idle` ends the open turn at once (`turn_end` reason `end_turn`, instead of waiting
  for the quiet time below) when that turn's last work was a closing answer (a final `say`) and no call waits for its
  result. The summaries file is read at rescan and the transcript at poll, so `idle` can arrive before the closing
  answer is read: it is then remembered, and the next closing answer ends the turn at once (after its `say`); a
  `USER_INPUT`, a `PLANNER_RESPONSE` with calls (or with `tool_calls` that cannot be read) or a delivered `running`
  forgets it. `running` changes nothing else. A turn that ends without a closing answer (interrupted, or given up after
  an `ERROR_MESSAGE`) has no end marker and used to stay open with its waiting calls (a read-only count of the real
  files, numbers only: 6 of 36 conversations; this rule closes 4, and the other 2 never got an `idle`, one summary says
  `running` and one conversation has no summary entry): when such a remembered `idle` has stood for 60 s
  (`IDLE_STATUS_QUIET_MS`, counted from the later of the last transcript line and the server time the `idle` was
  delivered, so also 60 s after an attach) and nothing forgot it, `idle()` closes the waiting calls `abandoned` and ends
  the turn `end_turn`, once. 60 s is longer than the closing answer's 20 s and than the longest gap before a planner
  line in the study (35 s), so an `idle` read while the model still writes its next step does not cut the turn; if it
  does (a wrong or late status), the next planner line reopens the turn (4.0.2) and a late result line of a closed call
  is ignored. The reason stays `end_turn`: the files hold no interrupt marker. A conversation without a summary entry
  (the legacy IDE, usually) gets no status, so such a turn still stays open until the next `USER_INPUT`. Status never
  ends a session: a main ends when its file leaves the active window.

Plan (`task.md`, D5):
- A checklist line, at any indent and with a `-`, `*`, `+` or numbered (`1.`, `1)`) bullet, gives an item
  `{ content, status }`: `[ ]` pending, `[/]` in_progress, `[x]` / `[X]` completed. Headings, plain bullets, other markers
  and fenced code blocks give nothing; HTML comments, link targets and backticks are dropped from the content (the core
  scrubs and caps the rest, 80 code points). A raw line longer than 1,000 chars is scrubbed first (`cleanText`,
  section 5: it reads the first 1,024 characters and drops the word that limit splits) and then cut at 1,000, so the
  cut leaves no piece of a listed secret shape, an address or a path for the dropped comments and link targets to bring to the
  front of the item; one unbroken word of that length gives no item. At most 1,000 items are kept. A file without a
  checklist item gives no list (the board stays as it was).
- The list reaches the session as `setInfo({ tasks })`, and `AntigravitySession` turns it into a
  `plan { items, source: 'tasks' }` item through the core (`SessionCore.setInfo` takes no plan), so the board shows the
  whole list with source `tasks` and an identical snapshot emits nothing (4.0.2). An empty list only clears a board that
  `task.md` filled. Before the attach replay has ended this builds state only (no events). The file is never sent as
  markdown.
  The study found no `task.md` in any CLI brain folder (and no checkbox in any CLI artifact), so in practice only legacy
  IDE conversations fill the board; `manage_task` is background-job control, not a plan.

Records (`records.mjs` and `tools.mjs` pure, `AntigravitySession` with the state):
- One line is one step: `{ step_index, type, source, status, created_at, content?, thinking?, tool_calls?, error?,
  exit_code?, ... }`. There is no message id, turn id, tool-call id or cwd in a record. A record without a string `type`
  (`[A-Za-z0-9_]{1,64}`) is counted and skipped. `created_at` (ISO, the step's start) is the item `ts`; file order wins
  (R12: a line is written when its step completes, so `created_at` is not monotonic with write order). `step_index` is
  never used: it repeats (43 indexes appear twice, each time as a different step) and steps backwards around
  compaction.
- Positions: a line is known by its position in the file, counted by the session over the lines it receives: each
  line's UTF-8 bytes plus its newline, from 0 at every attach (the attach replay starts at byte 0, and a re-attach or a
  file switch builds a fresh session that counts from 0 again). The count uses the raw line when the caller passes it
  (`apply(rec, { line })`); the Runner passes parsed records, so it is the byte length of the re-serialized record plus
  one, a pseudo offset that is the same for the same lines whether replayed or read live, not the file offset (blank
  and unparseable lines, which the Runner drops, are not counted). The position is the middle part of the line's tool
  ids, never `step_index`. A caller that knows the real offset passes `{ offset }`, and a line that starts before the
  position already reached is then a repeat and is skipped (the position is the dedupe key; the core's R9 rule also
  ignores a second `tool_start` for an id that was ever opened).
- Pairing is positional (the JSONL has no call id): the result lines that follow a `PLANNER_RESPONSE` with N calls, in
  file order, are the results of its calls 0..N-1. A result line is a line of any type other than those named in the
  table below (`GENERIC`, `RUN_COMMAND`, `VIEW_FILE`, `CODE_ACTION`, `GREP_SEARCH`, `LIST_DIRECTORY`, `MCP_TOOL`,
  `ASK_QUESTION`, `SEARCH_WEB`, `READ_URL_CONTENT`, `GENERATE_IMAGE`, `BROWSER_SUBAGENT`, `KNOWLEDGE_ARTIFACTS` and
  unknown future types). A `PLANNER_RESPONSE`, `USER_INPUT` or `ERROR_MESSAGE` line that arrives while calls are still
  waiting closes each of them first with `tool_end` status `abandoned` (4.0.2; at least 51 of about 8,990 calls in the
  study met a later step before a result). A `CHECKPOINT` (compaction marker) is not a closer: the result line of a
  waiting call can still come after it, and then keeps its real outcome. `SYSTEM_MESSAGE` and `CONVERSATION_HISTORY`
  lines are neither results nor closers. A result line with no waiting call is ignored (counted).
- `tool_calls`: an array is the call list (at most 256 calls per line; every entry keeps its slot, also one that cannot
  be read, which becomes a nameless `tool`). A string (a value cut in `transcript.jsonl`) is tried as a JSON array; when
  it cannot be read the number of calls is unknown: no `tool_start` is shown for that line, its `say` is not `final`
  (the line had calls), and the result lines after it are skipped until the next closer (a `CHECKPOINT` does not stop
  the skipping).

| Antigravity step (`type`) | normalized items (4.0.2) |
|---|---|
| `USER_INPUT` | the waiting calls end `abandoned`; `turn_start` (no id; the core closes a still-open previous turn: its open tools `abandoned`, then `turn_end { reason: 'next_turn' }`), then `prompt { text }` with the trimmed inner text of the first non-empty top-level `<USER_REQUEST>...</USER_REQUEST>` block only (a block cut by the truncation, without its closing tag, ends at the next tag). The opening tags are walked from the start and every other block (`ADDITIONAL_METADATA` environment context, `USER_SETTINGS_CHANGE`, `PLAN`) is jumped over to its own closing tag, so a `<USER_REQUEST>` written inside another block (a selection or a file excerpt in the environment context) is never read, as prompt or as title; another block that never closes holds the rest of the content (no prompt). A content without a top-level `USER_REQUEST` block, or with only empty ones (the legacy IDE template), gives no prompt (the turn still starts). The raw content always starts with `<` (201/201), so the block is taken out before the core's `<` skip of 4.0.2, which then applies to the extracted text |
| `PLANNER_RESPONSE` | the waiting calls of an earlier planner line end `abandoned`; then `thinking { text, durationMs: null }` when `thinking` is non-empty (there is no duration field); `say { text, final }` when `content` is non-empty, with `final: true` when the line has no `tool_calls` (the turn's closing answer: it arms the core's 20 s `end_turn` fallback); then one `tool_start` per `tool_calls[i]` (Tools below) with the id `<conversation uuid>:<position>:<i>`, and those calls wait for their results. A line with neither text nor calls only closes |
| a result line (above) while calls wait | `tool_end` for the oldest waiting call (End status below) |
| `CHECKPOINT` | `system { kind: 'compact' }` (`content`, a long template, is never read; the core's fallback text `Conversation compacted`). Not a closer: the waiting calls keep waiting, and a result line after it is still their result. The turn goes on |
| `ERROR_MESSAGE` | the waiting calls end `abandoned`; `system { kind: 'api_error' }` from the first line of `error`, else of `content` (the core reduces it: `sanitizeLine`, `cleanText`, <= 120; fallback `API error`). The turn is not ended: the agent retries (10 of 11 were followed by another `PLANNER_RESPONSE`) |
| `SYSTEM_MESSAGE`, `CONVERSATION_HISTORY` | ignored (boilerplate system text, always-empty history marker); they do not touch the pairing |

- Turns: a turn starts at `USER_INPUT`. There is no turn-end record: a `PLANNER_RESPONSE` with text and no calls is
  the closing answer (`say` `final`), and 20 s of quiet after it end the turn `end_turn` (`END_TURN_IDLE_MS`, 4.0.2), or
  earlier a summary `status` of `idle` (above); a turn without a closing answer ends `end_turn` when a delivered `idle`
  has stood for 60 s with no new line (above); a `USER_INPUT` that comes first ends it `next_turn`. Calls still open
  when a turn ends are `abandoned` (core, R27).
- Timing: a step's line is written when the step completes, so nothing appears while the model generates: a planner
  line lands 6-35 s after its start, a result line 0.25-2 s after its planner line. `tool_start` shows when the planner
  line lands and `tool_end` when the result line lands.
- A truncated last line (no newline yet) is kept by the Tailer for the next poll (3.6); a line over 8 MB is skipped and
  counted, and a call whose result line was skipped stays waiting until a closer above ends it `abandoned` (or a later
  result line takes its slot).

Tools (`tools.mjs`):
- Name: `tool_calls[i].name` (`[A-Za-z0-9_.:-]{1,128}`, else `tool`). The descriptor (4.0.2) is built from the argument
  fields in the table only. In `transcript_full.jsonl` arguments are native JSON values (a string is taken as is); in
  `transcript.jsonl` every argument value is a JSON-encoded string, and each allowed field is decoded on its own
  (`JSON.parse` of that one value); a value that does not decode to a string (cut by the truncation) is dropped, and the
  summary falls back to the tool name. The session knows the format from the ref's `facts.full`; without it a value
  that starts with `"` is decoded and any other string is taken as is. Never read: `toolAction` and `toolSummary` (model-written labels on almost every call,
  8,874/8,993, that can carry command text), `CodeContent`, `Content`, `TargetContent`, `ReplacementContent`,
  `ReplacementChunks`, `Target`, `Replacement`, `Instruction`, `Description`, `ArtifactMetadata`, `Arguments`, `Prompt`, `TimerCondition`,
  `DurationSeconds`, `Task`, `TaskName`, `TaskSummary`, `RecordingName`, `MediaPaths`, `CommandId`, `TaskId`, `Action`,
  `domain`, `is_multi_select`, `plan`, `reason`, `brief`, `kind`, `limit` and every other argument; `Cwd` only for the cwd fallback above. Old and new names are
  both mapped (the 1.4.x CLI emits `read_file` / `write_file` where older versions emit `view_file` / `write_to_file`,
  and adds `edit_file` with `Path`, `Target` and `Replacement`: found by the integration's real-data count, not in the
  research file).
  Rooms are the ADAPTERS 6.2 Antigravity column, through the core's hints (D4):

| tool (`name`) | descriptor | room |
|---|---|---|
| `view_file` (older), `read_file` (1.4.x) | `kind: 'read'`, `path: AbsolutePath` (`read_file`: `Path`, else `AbsolutePath`) | archive |
| `list_dir` | `kind: 'read'`, `path: DirectoryPath` | archive |
| `grep_search` | `kind: 'search'`, `query: Query`, `path: SearchPath` | archive |
| `find_by_name` | `kind: 'search'`, `query: Pattern`, `path: SearchDirectory` | archive |
| `write_to_file` (older), `write_file` (1.4.x) | `kind: 'edit'`, `path: TargetFile` (`write_file`: `Path`, else `TargetFile`) | dev |
| `edit_file` (1.4.x) | `kind: 'edit'`, `path: Path`, else `TargetFile` (`Target` and `Replacement`, the old and new text, are never read) | dev |
| `replace_file_content`, `multi_replace_file_content` | `kind: 'edit'`, `path: TargetFile` | dev |
| `run_command` | `kind: 'shell'`, `command: CommandLine` (a string; the summary is its program name via `programOf`, 3.1) | program rule of 3.1 (archive / research / server) |
| `command_status`, `manage_task` | `kind: 'shell'` without a command (background command and task control; ids and actions are not read) | server |
| `search_web` | `kind: 'web'`, `query` | research |
| `search_marketplace` | `kind: 'web'`, `query` from the first non-empty entry of `queries` (`kind` and `limit` are not read) | research |
| `read_url_content` | `kind: 'web'`, `url: Url` (host only) | research |
| `call_mcp_tool` | `kind: 'web'`, `mcpServer: ServerName`, `mcpTool: ToolName`, so `tool` is `mcp__<server>__<tool>` (a uuid-looking server -> ZERO_UUID, section 5); `Arguments` is never read. Without both names: a plain web call | MCP names: none, the page classifies them (D4); without names: research |
| `list_resources`, `read_resource`, `list_plugin_accounts` | `kind: 'web'`, no argument read | research |
| `enter_plan_mode`, `exit_plan_mode` | `kind: 'other'`, no argument read (`reason` and `plan` are never read); `AntigravitySession` puts the `meeting` room hint on `tool_start` | meeting |
| `ask_question` | `kind: 'ask'`, `questions` (at most 50; the `question` and at most 4 `options` each, an option being a string or a `label`) -> `question` / `options` (R33, `askFields`); its result line ends it | desk |
| `define_subagent`, `invoke_subagent`, `send_message`, `manage_subagents`, `browser_subagent` | `kind: 'agent'`, no argument read | here |
| `generate_image` | `kind: 'other'`, no argument read | here |
| `schedule` | `kind: 'other'`, no argument read; `AntigravitySession` puts the `lounge` room hint on its `tool_start` (as Codex `clock.sleep`, 4.7; the core has no lounge kind) | lounge |
| `swarm` | `kind: 'agent'`, no argument read (`brief`, `tasks` and `action` are never read); `AntigravitySession` puts the `lounge` room hint on `tool_start` | lounge |
| `list_permissions` | hidden plumbing: no `tool_start` and no `tool_end`, but the call keeps its place in the pairing, so its result line is taken and gives nothing | - |
| any other name (new tools) | `kind: 'other'`, no argument read, `tool` = the name | here |

- End status (the result line). Error lines come only from structured fields; result bodies (`content` of a result
  step, `steps/*/output.txt`) never reach an event:
  - `status` `ERROR`, a non-empty `error`, or an integer `exit_code` (a number or a numeric string) other than 0 ->
    `failed`. The error line is `Exit code <n>` for a non-zero exit code, else the first line of `error` (the core
    reduces it: `sanitizeLine`, `cleanText`, <= 120).
  - `status` `RUNNING` -> ok with `background` (R28): the command or timer went to the background, and the line is never
    rewritten. Its later completion notice (`messages/<uuid>.json`) is never opened, so the call simply ends here.
  - `DONE` or no status (with `exit_code` 0 or absent) -> ok; `INVALID` and any unknown status -> `failed` without an
    error line (the core's fallback `failed`).
  - `denied` and `interrupted` are never produced: the study found no structural marker for a user denial or a user
    interrupt (permission decisions live only in the SQLite store, all granted).

Floors (D1):
- An ordinary workspace goes through the shared `projectKey` (4.4), so an Antigravity conversation and a Claude, Grok
  or Codex session in the same folder share a floor; a project-local worktree (`.worktrees/<name>`,
  `.claude/worktrees/<name>`) joins its repository's floor with a worktree badge, as for Claude. No Antigravity-managed
  worktree exists in the study, so the descriptor has no `worktreeFloor` rule. The Antigravity Runner is therefore one
  of the Runners without a floor rule: at the group's first rescan the Grok and Codex Runners also wait for its first
  attach pass (4.6 startup order, at most `FIRST_PASS_WAIT_MS`), and it never waits itself.

Descriptor and session end:
- `src/adapters/antigravity/index.mjs`: `id: 'antigravity'`, `defaultRoot: '~/.gemini'` and `deps()`: the Runner bundle
  `{ agent: 'antigravity', SessionState: AntigravitySession, Tailer, scan: a fresh createAntigravityScanner(),
  sidecarWatcher: a fresh AntigravityMeta }`, one scanner (with its line counts and file choices) and one metadata
  watcher (with its file signatures and parsed summaries) per Runner. No `sidecars(ref)` hook, no `readSubMeta` /
  `readJournalLabels` (Claude-only), no `worktreeFloor` and no replay support (D12). `AntigravitySession` takes the
  Runner's constructor options (`id`, `kind`, `parentId`, `agentType`, `now`, and `facts` for the argument format; the
  Claude-only ones are ignored) and wraps `SessionCore`.
- A main never idles out by itself (4.0.2); it ends when its file leaves the active window (section 6).

Tests (the P5e end condition, ADAPTERS 9): synthetic fixtures shaped from the research file (`test/fixtures/antigravity.mjs`
record builder, `test/fixtures/antigravity-tree.mjs` folder trees with the app folders), under temp roots only (never
the real `~/.gemini`, `~/.codex`, `~/.grok` or `~/.claude`); tests that spawn the bin set `HOME` to a temp folder,
because the bin fills the default `~/.gemini` root. Unit tests per module (`test/antigravity-discover.test.mjs`,
`antigravity-meta`, `antigravity-proto`, `antigravity-records`, `antigravity-session`), the review fixes
(`antigravity-fixes`: checkpoint pairing, top-level `USER_REQUEST`, early idle; `antigravity-idle-status`: turns
without a closing answer ended by a standing idle; `antigravity-symlinks`: linked metadata
folders and the `noFollow` Tailer; `antigravity-switch`: open tools across a file switch; `antigravity-docs`: this
section against the name table); the conformance harness (4.0.2)
must run against the Antigravity adapter too. Fixtures must cover both tool vocabularies (`view_file` / `write_to_file` with
`toolAction` / `toolSummary` bait, and `read_file` / `write_file`), both transcript forms (native and JSON-string
arguments), the file preference and its switch, the allowlist (bait files such as `history.jsonl`, `oauth_creds.json`,
`conversations/*.db`, `messages/*.json`, the desktop app's `antigravity/conversations/*.pb` and a look-alike folder
`antigravity-bait/` with a valid-looking transcript are never opened, checked with an fs spy; a transcript under
`antigravity/brain/` is read), the proto reader (malformed and oversized input, depth bounds, no throw), the metadata files (annotation, summary
entry, `task.md` statuses, re-read only on change), every mapping row above (USER_REQUEST extraction, positional
pairing, abandoned closes, `list_permissions`, `RUNNING` results, exit codes, quiet-time turn ends), a truncated last
line, and a mixed start with Claude, Codex, Grok and Antigravity on one floor and the bin's `office-sim: agents
claude-code,codex,grok,antigravity` line. The only real-data use is a read-only check against `~/.gemini` that prints
counts only (events, unpaired tools, apply errors, privacy hits).

## 5. Privacy and rooms
- Never put these into any event: Bash/Monitor `command`, terminal `command`/`cwd`, Write `content`, Edit
  `old_string`/`new_string`, Agent `prompt`, Workflow `script`/`args`, SendMessage `message`/`content`, ExitPlanMode raw
  `plan` (only `planFromMarkdown` headings), StructuredOutput fields, SubagentHandback `message`, WebFetch `prompt`,
  `*javascript_tool.text`, browser typed text, form values, firestore documents/filters, emails, PR urls,
  `__unparsedToolInput.raw`, tool_result content (except the short `error` first line), full file paths (basename only),
  full URLs (host only).
- Codex (4.7) adds to that list: `exec` scripts (only the first `tools.<name>` identifier is read), `cmd` / `command`
  strings and argv beyond the program name, `apply_patch` bodies, call arguments outside the descriptor table
  (`justification`, `message`, ...), tool outputs (only exit codes and fixed phrases), `CommandExecution` output and
  `cwd`, `FileChange` contents and diffs, `role: user` / `developer` messages, the IDE / desktop context sections in
  front of a `## My request:` marker (active file, open tabs, mentioned files), `agent_message` task text, encrypted
  reasoning, and every `session_meta` field other than the ones 4.7 names (account and user ids above all).
  `history.jsonl` and the SQLite stores are never opened.
- Antigravity (4.8) adds to that list: the `toolAction` / `toolSummary` labels, `run_command` `CommandLine` beyond the
  program name and its `Cwd` (a cwd fallback only), file contents and replacement chunks (`CodeContent`, `Content`,
  `TargetContent`, `ReplacementContent`, `ReplacementChunks`, `Instruction`, `Description`), `call_mcp_tool`
  `Arguments`, the prompts of `schedule`, `generate_image` and `browser_subagent`, result step bodies and
  `steps/*/output.txt`, the `USER_INPUT` blocks other than `USER_REQUEST` (`ADDITIONAL_METADATA`,
  `USER_SETTINGS_CHANGE`, `PLAN`), `SYSTEM_MESSAGE`, `CHECKPOINT` and `CONVERSATION_HISTORY` content, and every summary
  protobuf field other than the ones 4.8 names (the git remote URL and owner/repo above all). `history.jsonl`, the
  background-message files (`messages/*.json`), the SQLite stores, the encrypted `.pb` conversations (the desktop
  app's `antigravity/conversations/*.pb` among them) and the credential and settings files of `~/.gemini` are never
  opened. In the desktop-app folder `antigravity/` only the files 4.8 names are read, under the rules of the CLI folder:
  the step transcripts under `brain/<uuid>/.system_generated/logs/`, `agyhub_summaries_proto.pb` (four fields per
  conversation), `annotations/<uuid>.pbtxt` (the title) and `brain/<uuid>/task.md`.
- One scrub (`cleanText` in `summarize.mjs`) runs on every free-text field before it is truncated: `prompt.text`,
  `say.text`, `thinking.text`, `session.title`, `tool_start.summary` pieces, `question`, `options`, plan item
  `content` (ExitPlanMode items after the markdown links, HTML and backticks are stripped), `tool_end.error`,
  `system.text`, and the labels `branch`, `worktree`, `agentType`. In order:
  1. `mcp__<server>` whose server segment looks like a uuid (`looksLikeUuid`) -> `mcp__<ZERO_UUID>`.
  2. `file://[localhost]/path` -> the path (then rule 7).
  3. URLs with a scheme -> host (`hostOf`, `(url)` when unparsable), trailing sentence punctuation kept.
  4. scp form `user@host:path` -> host.
  5. scheme-less URLs: a dotted host (last label 2+ letters), `localhost`, IPv4 or `[IPv6]`, optional `:port`, then
     `/`, `?` or `#` -> host. Never inside a path or a word. With `user@` in front it is an email (rule 6).
  6. emails (also `me@corp.example/x`) -> `(email)`; the domain is not kept.
  7. absolute paths -> basename: `/`, `//`, `///`, `~/`, `./`, `../`, `$VAR/`, `${VAR}/`, `C:\`, `C:/`, `\\server\`.
     A path may start after any whitespace, punctuation, symbol or control character, or at the line start; glued to
     an ASCII word or path character it is not a path (`src/x`, `TCP/IP`, `and/or`); glued to a non-ASCII letter it
     needs a second separator (`설정/.claude/` is a path, `예/아니오` is not). It continues across a space when the
     next word runs straight into another separator (`Application Support/x`), across `\ ` and balanced `(...)`, never
     across a newline, and ends at whitespace or `" ' \` < > ) ] } , ; * |` and control characters. A path cut by a
     glued `* < > |` keeps no directory name (`/a/CLIENT/*.pdf` -> `*.pdf`, `**/foo/*.mjs` -> `**/*.mjs`).
  The order inside the scrub (`scrub()` in `src/summarize.mjs`). The secret mask below runs first, on a view of
  the text as the page will get it: what the truncation deletes (ANSI colour codes, C0 and C1 control characters,
  DEL, zero-width and bidi characters, lone surrogates) is out and every white space is one space, so a token with
  such a character inside it is the same token. When the mask finds none of its shapes, rules 1 to 7 read the text
  exactly as they did before the mask existed (a colour code is one boundary character; every other character
  stays in place until the truncation), so a text without a listed shape is sent as it always was. When the mask
  replaces something, rules 1 to 7 read that view with the marker in it, in which three things stay as a boundary:
  a line break (a path does not go on across it, rule 7), the place between a backslash and a line break (the space
  the break becomes is no escaped space of a path), and the place of removed characters directly in front of a path
  or a URL scheme (`ls`, a colour code, `/Users/x/f.txt` is the word `ls` and a path); in such a text a deleted
  character directly in front of a separator inside a path can split the path, so more than its last name is
  sent. Last, the mask looks at the result once more, again on the view of it as the page will get it, because a
  rule can put two pieces together into a listed shape (the word `Bearer` and a path whose last name is a token).
  A text that itself holds the marker word in brackets can come out a little shorter than before the mask (the
  marker in front of an at-sign and a domain is an address).
- The secret mask (launch readiness W10, D33 to D39; `src/secret-mask.mjs`). It is a net, not a detector: a fixed
  list of shapes is replaced by the marker `(secret)`, and every other text is shown as written. A secret of any
  other shape is not recognised and is shown like any other text. It runs first inside the scrub above, in front of
  rule 1, and once more behind rule 7: behind the 1,024-character cut of `cleanText` (the word that cut splits is
  dropped) and before the length cap, so a cap never leaves a piece of a masked token. It reads the text as it will be sent (the paragraph above):
  a shape with a colour code, a control character or a zero-width character inside it, or with a line break or a
  no-break space where it has a space, is the same shape (`test/secret-mask-wire.test.mjs`; the limits are named
  under "What the mask does not see" below). The scrub is its only caller; no other code calls it, and a
  text that has to be masked goes through `cleanText`. It never throws. The rules are applied in passes until the
  text no longer changes (a text with a shape in it takes two passes, the second of which changes nothing; a text
  that still changed in a ninth would be replaced by the marker alone), so masking a masked text again changes
  nothing. The shapes:
  - Known prefixes, each only at a token start: the start of the text, or a character before it that is not an ASCII
    letter, an ASCII digit, `_` or `-` (white space, punctuation and a letter of another script, such as Hangul,
    all count as a start, and so does the place where a control character, a colour code or a zero-width character
    was taken out, also behind a letter, and the place behind a line break or tab written out as two characters,
    `\n`, `\r` or `\t`, as a JSON-escaped dump has them). The whole run of the named characters behind the prefix is replaced.
    `sk-ant-` and `sk-proj-`: 20 or more of `A-Za-z0-9_-`. Any other `sk-`: 20 or more of `A-Za-z0-9_-` with at
    least one digit (`sk-ant-` and `sk-proj-` have only their own rule: with fewer than 20 behind them they are not
    that other shape either). `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`: 30 or more letters and digits. `github_pat_`:
    30 or more of `A-Za-z0-9_`. `xoxa-`, `xoxb-`, `xoxe-`, `xoxo-`, `xoxp-`, `xoxr-`, `xoxs-`: 10 or more of
    `A-Za-z0-9-` with at least one digit. `AKIA` and `ASIA`: exactly 16 of `A-Z0-9`. `AIza`: exactly 35 of
    `A-Za-z0-9_-`. `glpat-`: 20 or more of `A-Za-z0-9_-`. `npm_`: exactly 36 letters and digits. `hf_`: 30 or more
    letters and digits. `sk_live_`, `sk_test_`, `rk_live_`, `rk_test_`: 16 or more letters and digits. "Exactly"
    means the run has that length: a longer run is not that shape and is not masked.
  - A JSON Web Token, at a token start: three runs of `A-Za-z0-9_-` joined by dots, the first two starting with
    `eyJ`, each 10 or more characters.
  - The word `Bearer` (any letter case, not glued to a word in front of it), spaces or tabs, then 16 or more
    characters of `A-Za-z0-9` and `-._~+/=` with at least one digit: those characters are replaced, the word stays.
  - The value of an `Authorization` header behind its scheme, and the value of an `x-api-key` header: the header
    name (any letter case; also behind a hyphen or an underscore, as in `Proxy-Authorization` or
    `HTTP_AUTHORIZATION`, and as a JSON key in quotes; not as the end of a longer word, so no letter or digit stands
    directly in front of it, unless that letter is the `n`, `r` or `t` of a written-out line break or tab), a colon,
    then the value. Up to four quote marks, backslashes or markdown emphasis marks (`*`, `_`) may stand between the
    name and the colon, and behind the colon up to four of those, blanks, and up to four of those or of `[ { ( <`
    in front of the value (five or more hide the header); emphasis marks closed directly behind a scheme word do
    not make it another word. A word of the value ends in front of a written-out line break or tab (what stands
    behind that inside the same word is not looked at) and in front of the name of a next header where that name
    starts a word (two headers on following lines or joined by a comma); a second word that ends with a colon and
    stands at the start of a line is the name of another header, not a value. A blank in these
    rules is a space or a tab, and also the backslash of a wrapped line (a backslash with a blank behind it). A value runs to white space, or to a quote mark (`"`, `'` or
    a backtick) that closes something: one that stands at the end of the text or in front of white space or one of
    `) ] } > < , ; : . ! ? & |`, with any more quote marks and backslashes between. A quote mark in front of a
    letter, a digit or any other character is part of the value, so no tail of a value stays in view. For
    `x-api-key` that value is replaced, unless it is a plain word (below). For `Authorization`, when the first word is a known scheme (`Basic`,
    `Bearer`, `Digest`, `Token`, `ApiKey`, `Negotiate`, `NTLM`, `OAuth`, `DPoP`, `HOBA`, `Mutual`, `vapid`,
    `AWS4-HMAC-SHA256`, `SCRAM-SHA-1`, `SCRAM-SHA-256`; letter case ignored), the scheme stays and the word behind
    it is replaced, whatever it looks like (a known scheme with nothing behind it has no value, and nothing is
    replaced); otherwise the first word is replaced unless it is a plain word, and the word behind it too when the
    first one has the shape of a scheme (a letter, then at most 19 letters, digits or hyphens), unless both are
    plain words. A plain word is at most 15 letters and hyphens with no capital behind its first letter, with up to
    three of `. , ; : ! ? )` behind it: it reads as prose, not as a credential, so `Authorization: required for
    all endpoints` keeps its words. The price: a credential without a known scheme that is nothing but such a word
    is shown.
  - A PEM private key: from its `-----BEGIN ... PRIVATE KEY-----` line (a label of at most 40 capitals, digits and
    spaces) through the next `-----END ... PRIVATE KEY-----` line; when no such END line follows in the text (a key
    longer than the 1,024 characters that are read), to the end of the text, whatever stands between its lines
    (header lines of the older encrypted layout, quoting, joined strings). A sentence that only names the BEGIN
    line therefore loses what follows it.
  - Name and value. `name=value` with nothing but `=` between them, when the name ends with `password`, `passwd`,
    `pwd`, `secret`, `token`, `apikey`, `api_key`, `api-key`, `access_key`, `access-key`, `private_key` or
    `private-key` (letter case ignored; whatever stands in front of that ending, such as `OPENAI_` or `--`, does not
    matter). The name and the sign stay, the value becomes the marker. A value in quotes (`"` or `'`, also written
    with a backslash in front) is replaced inside its quotes, up to the closing quote or, when that is not in the
    text, to the end of the text (the text the mask reads has no line breaks any more); when more of the value is
    glued to the closing quote, the whole of it is replaced, quotes included. A name and its sign that are only
    named inside quotes have no value and nothing is replaced: the quote behind the sign closes something (the end
    of the text, white space or one of the closing characters above follows) and directly in front of the name, or
    in front of a `?` or `&` before it, stands the same quote, escaped or not as the one behind the sign (`the
    "password=" parameter`, `grep 'token=' src`), or a quote mark that comes again in the quote marks right behind
    the sign (`'password="'`). A value in quotes that
    stands inside quotes of another kind (`'NAME="value"'`), or in escaped quotes inside quotes of the same kind,
    is a value and is replaced. The value may also begin on
    the next line of a wrapped command (the sign, a backslash, a line break).
    A bare value runs as a header value does (to white space, or to a quote mark that closes). In a
    URL query (the name stands right behind `?` or `&`) the characters `. , ; : ! ? ) ] }` at the end of the value
    stay outside it, because rule 3 gives them back to the sentence. `==` and `=>` are code, not a value. The JSON
    form `"name": "value"` (at most 8 spaces or tabs around the colon, also with escaped quotes) is treated the
    same way for a string value; a value that is not a string is left alone.
  - Not masked by the name rule: `name: value` in prose (`Token: expired, retrying`), spaces around the sign, and a
    name that only contains such a word (`total_tokens=1532`, `max_tokens=4096`, `tokenizer=x`).
  Never masked, unless the text is the value of one of the shapes above (the word behind a known scheme, the value
  behind a listed name and its sign): git hashes, UUIDs, base64 or hex text, file names, version strings, kebab-case
  names that do not have one of the prefixed shapes, Korean text, and every string of the built-in demo
  (`public/js/sources.js`). A kebab-case name that has a prefixed shape is masked like any other text of that
  shape: 20 or more characters behind `sk-` with a digit among them, 20 or more behind `sk-ant-`, `sk-proj-` or
  `glpat-`, 10 or more behind one of the `xox` prefixes with a digit.
  The ellipsis that the length cap writes as the last character is not part of a value, and a scheme word that the
  cap cut is not a value, so a text that was capped and is cleaned again (a title is, on its way to the recap) comes
  out the same. Two exceptions. When the cap cuts directly behind the backslash of an escaped quote, that backslash
  is read as a value or as part of one the second time. And for the three shapes of an exact length (`AKIA` and `ASIA`, `AIza`, `npm_`), a
  longer run, which is not that shape and is shown as written, can be cut by the cap to exactly that length and is
  then masked when the capped text is cleaned again, so such a title can read differently in `/state` and in
  `/api/recap`.
  Ranges that overlap become one marker; when two shapes run into each other and leave text glued to the marker,
  the next pass takes that text into the value it belongs to. The marker survives the rules behind it: a path whose
  last segment became the marker is reduced to the marker, and the closing bracket of a marker at the end of a URL
  is not taken for sentence punctuation (the URL becomes its host as usual).
  Cost: the mask looks twice per text (first and last in the scrub). A text with none of the prefixes or fixed words
  pays each time for the view of the text (one test when nothing has to be taken out), one search for the mark of
  removed characters and one test of one regular expression (an alternation of fixed words): measured, `cleanText`
  takes about 1.14 times as long as before the mask over 50,000 ordinary strings. With a candidate, each rule walks
  forward once per pass, rejects a candidate that is not at a token start in constant time and continues behind
  what it masked; the header rule alone reads a word again for each header name inside one unbroken word, which
  the 1,024-character cut bounds (under a millisecond for the worst text found). No sample of a shape is written into this
  repository: tests build theirs when they run (`test/fixtures/secret-samples.mjs`).
  Text is masked before it is shortened. `cleanText` itself drops the word its 1,024-character cut splits. Three
  places shortened a text to fewer than 1,024 characters in front of the scrub and now scrub first: the Grok Bot
  title (5.1), a markdown plan line longer than 1,000 characters (`planFromMarkdown`, section 2) and a `task.md`
  line longer than 1,000 characters (4.8). The cuts at 4,096 characters in the Codex and Antigravity adapters stay:
  behind them `cleanText` cuts at 1,024 and drops the split word. An ExitPlanMode item loses its markdown emphasis
  markers (`**`, `__`, `~~`, `*`, `_`) after the scrub, so when any were dropped, what is left is sent through
  `cleanText` once more before the item is capped at 80 code points (`planFromMarkdown`; an item without such
  markers is scrubbed once, as before): a listed shape with such a marker inside it,
  or a bold name in front of its sign, is masked whole.
  What the mask does not see. A character that the truncation does not delete stays inside a token and the token is
  then not that shape (a soft hyphen, a zero-width joiner or a variation selector, for example). Two tokens with
  only a deleted character between them are read as one run, and the second is shown. A URL given as the whole
  value of a tool's `url` field is reduced to its host before the scrub, in lower case, so a case-sensitive shape
  given as that URL is not recognised. A line of key text in the place of a program name of a shell command is a
  name. A plan or task line longer than 1,000 characters can be cut inside a token whose markup the reader drops
  later. A written-out escape other than `\n`, `\r` and `\t` in front of a shape (`\u000a`, a written-out
  colour code, `%0A`) is no token start. A line wrapped the PowerShell or cmd way (a backtick or a caret in front of
  the line break) is not read as wrapped, and a JSON name and value whose quotes are escaped twice are not read.
  Other markup around a header name (a closing bracket, an HTML tag, a link) hides its colon. These are outside
  the fixed list, like every other shape D33 leaves alone.
  Names are not free text and have their own rules. `tool_start.tool` is a name: the raw tool name of a
  Claude Code transcript or hook (with the uuid rule below), and in the core of the other adapters a plain tool name
  through `cleanText` and an MCP name `mcp__<server>__<tool>` with both segments reduced to `[A-Za-z0-9_-]` and the
  uuid rule, not through the scrub (4.0.2). The label a summary makes from an MCP name is scrubbed one segment at a
  time, before `_` becomes a space. Also not sent through the scrub: `session.project` and `projectLabel` (the
  floor key and its last segment, see below), ids (`sessionId`, `toolUseId`), and the fixed words of `agent`,
  `surface`, `reason`, `kind` and `status`. `ts` is a time: the timestamp of a Claude Code record is sent in ISO
  form when it parses as a time and is left out otherwise (the event then carries the last known time or the server
  time), and the core of the other adapters does the same (4.0.2).
- `tool_start.tool` is the raw tool name except that an mcp server segment that looks like a uuid (strict, one-char
  typos, 24+ hex, bare `mcp__<uuid>` too) becomes `ZERO_UUID`; human server names are never masked.
- `session.project` is the one field that carries a full path: it is the floor key (4.4), the first cwd. The browser
  uses it as a map key and shows `projectLabel` (or the basename of the key); the full path is shown only as the
  tooltip of the floor button (`public/js/hud.js`).
- Decision (2026-10-21): `session.project` stays the full path. Considered and declined:
  - A hash keyed by a secret made at each server start (HMAC). It hides the path, but it changes the wire. The key
    changes on every restart, so an open page must reload (the page never removes a floor). It also loses the tooltip
    that tells apart two repos with the same basename.
  - A plain hash without a secret. It hides little: the basename is already on the wire as `projectLabel`, and the
    parent folders are easy to guess, so hashing candidate paths finds it.
  The exposure is the one in section 0. Without `--auth`, other OS users and local processes can read `/state` and
  `/events`; on a shared machine use `--auth`. Raw `/state` or SSE output carries these paths, so check it before you
  share it.
- The browser classifies rooms with `public/js/rooms.js`; the server only sends `room` hints from 3.1.
- Claude Code hook bodies (`POST /api/hooks/claude`, 7.2, launch readiness D16): a body is read, reduced to a tool
  name match and discarded. For a session the Store follows, exactly six fields are read: `session_id`,
  `hook_event_name`, `notification_type`, `tool_name` (of a `PermissionRequest`), `agent_id`, and `transcript_path`,
  which is only compared with the Claude root: by spelling, and when that fails by what the file system says of the
  folder part (`realpath` of the nearest folder that exists, 7.2). The transcript itself is never opened or looked
  at, nothing is read or listed, and the path is not kept or logged.
  `tool_input`, `message`, `title`, `cwd`, `permission_mode`, `permission_suggestions` and every other field are not
  read. The event that results,
  `tool_wait`, carries the character id, a time and the `toolUseId` of a `tool_start` the transcript already produced,
  so no text of the body reaches the Store, the ring, `/state` or a page. After the handler returns nothing of the
  body is kept, with three exceptions, all ids and a tool name only (the session id, the `agent_id` or character id,
  and the name as `tool_start.tool` would carry it, at most 200 characters). A wait that was sent keeps the session
  id, the character id and the `toolUseId` until that tool's `tool_end`, the character's `session_end`, or the moment
  the tool or the character leaves the bounded list of open tools (7.2 Matching), so there are never more of them
  than open tools. A wait that is held until its
  `tool_start` arrives keeps them, at most 64 at a time; a held wait is used for at most 10 s and is dropped at the
  next hook body, pushed event or counter read after that (no timer runs). A permission event that sent or held a
  wait keeps them for the repeat rule of 7.2, at most 256 at a time, used for 1 s and dropped the same way.
  `/healthz` and the bridge's counters hold numbers only. A session only hooks report (not
  in the Store, D14) is mapped as before by `parseClaudeHookPayload`, which also keeps, per tool such a session has
  open, its session id and tool name with the id of the `tool_start` it sent (at most 500 entries), to close that
  tool at `PostToolUse`. The events of such a session follow the rules of this section: the summary
  through `summarize` (3.1), every text through `cleanText`, `project`, `projectLabel` and `worktree` from `cwd` like
  a transcript's, and nothing else of `tool_input`. Stricter than a transcript in three places: the error line of a
  failed tool is the fixed text `Tool failed` (the hook's `error` and `tool_output` fields are not read, because a
  line of them can carry a secret of a shape the mask does not list); the line of a `StopFailure` is the fixed text
  `API error / rate limit` (`stop_reason` is not read, for the same reason); and a `tool_name` goes on the wire only
  when it matches `[A-Za-z0-9_.:-]{1,128}` (the charset of D20; a connector uuid in an mcp name is masked as in
  3.1), else the event is not sent. Different from a transcript in one place: the `agent_type` of a `SubagentStart`
  is the `Agent` tool's summary when it matches `[A-Za-z0-9_.:-]{1,64}` (any name of that shape, where a
  transcript's `Agent` summary names only the built-in types of 3.1; it goes through `cleanText`, so a name with
  the shape of a listed secret shows as the marker), else the summary is `subagent`. The session
  title of a `SessionStart` is the last segment of `cwd` through `cleanText`, at most 80 characters. A body `tool_use_id` is used as the `toolUseId`
  only when it passes the id rule of a session id (`publicSessionId`), else a synthetic id is made. A `Notification`
  of such a session sends no text of its `message`.
- Live log observation (6.2): the output file, every status object (GET / POST `/observe`) and every `observe` SSE
  message hold only numbers, booleans, ISO times, the per-observation ids `f#` / `s#`, the agent ids, the file kinds,
  the checklist ids, the end reasons (`user`, `ready`, `duration`, `bytes`, `close`), fs error codes (`/^E[A-Z0-9_]{1,31}$/`, else `?`), the output file's own name (never its folder)
  and categorical values read from these fields only: Grok `updates.jsonl` `method` and `params.update.sessionUpdate`;
  Grok `events.jsonl` `type`, `phase` (`phase_changed` only) and `decision` (`permission_resolved` only); Codex rollout
  `type` and `payload.type`; the key names and JSON value types (never the values) of `active_sessions.json` rows.
  Each such value must match `/^[A-Za-z0-9_.:-]{1,64}$/` (`VALUE_RE`) and must not look like an id (a uuid shape, or
  16 or more hex characters in a row), else it is written as `?`. `method` is the exception to the regex: both real
  values contain `/`, so only the two known values `session/update` and `_x.ai/session/update` (constants of
  `src/observe/records.mjs`, not file content) are written as they are, any other value is `?`. Never written: paths,
  file or folder names, session ids, uuids, cwd, titles, prompts, messages, commands, tool names, tool arguments, MCP
  server names, model ids, error text, or any other string value. `session_index.jsonl` lines are counted and measured,
  never parsed; the top-level keys of an `active_sessions.json` object (possibly session ids) are never written. The
  observer opens only the files 6.2 names (never auth, config, history, `prompt_history.jsonl`, `chat_history.jsonl`,
  SQLite or `summary.json`). `test/observe-privacy.test.mjs` and `test/observe-server.test.mjs` put BAIT strings in
  every free-text field and check the file, every status and every frame.

### 5.1 Desktop apps: paths outside the agent roots (launch readiness D12)

Three scans look at files of desktop apps so that a chat in the app can stand in the office as a character. The
adapter sections (4.1 to 4.8) list what is read under an agent root; these scans are reads those lists do not name,
and all but one of their paths are outside the roots. They are on by default. None has a switch of its own: each runs
inside its adapter's scan and only while that adapter's root is the default one (compared as absolute paths, links
not resolved), so it is off when the adapter is off (`--agents` without it, or its root does not exist), when the root
option points anywhere else (`--claude-root`, `--codex-root`, `--grok-root`), and in `--replay` (no scan runs there).
The paths are macOS paths and are tried on every platform; where they do not exist the scan finds nothing. A path that is
missing or unreadable (`ENOENT`, `ENOTDIR`, `EACCES`, `EPERM`, `ELOOP`, `ENAMETOOLONG`) counts as absent. Every file
that is opened is opened `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`; nothing is written, and tests pass temp folders through
the scan options (`appSupportDir`, `logsDir`, `logsRoot`, `classicRoot`, `grokBotRoot`, `appSupportRoot`,
`unifiedLogPath`), never the real ones.

**Claude Desktop** (`src/desktop-claude.mjs`, called by `scan` of `src/discover.mjs`; root `~/.claude/projects`).
`<support>` is `~/Library/Application Support/Claude`, `<logs>` is `~/Library/Logs/Claude`.
- Activity check (`computeClaudeCloudActivity`), at every rescan (`--rescan`) and, while the character is attached, at
  every tail tick (`--interval`). It lists `<support>/IndexedDB/https_claude.ai_0.indexeddb.leveldb/` and `lstat`s the
  entries named `*.log`, `*.ldb` or `MANIFEST*`; it lists `<support>/IndexedDB/https_claude.ai_0.indexeddb.blob/1/` and
  `.../3/`, lists each folder in them and `lstat`s each file there (names starting with `.` are skipped); it `lstat`s
  `<logs>/mcp.log` and `<logs>/main.log`. No IndexedDB file and not `main.log` is ever opened. From all of this it
  keeps: how many regular files there are (`main.log` is not counted), the sum of their sizes, the newest modification
  time, the size of `mcp.log`, and the path and inode of one anchor file (`main.log`, else `mcp.log`, else the newest
  file), which is the Store key of the character. Linked entries are skipped: a linked file is not a regular file for
  `lstat`, and a linked folder inside `blob/1/` or `blob/3/` is not entered. A link in the path of a listed folder
  itself is followed by the listing.
- The character: when the newest modification time is inside the active window (`--active`), one main ref with the
  fixed id `claude-desktop-cloud` exists. Its records are made up by the scan, not read from a file: title `Claude
  Desktop Chat`, cwd `/Claude Desktop` (so `session.project` is `/Claude Desktop` and `projectLabel` `Claude Desktop`),
  entrypoint `claude-desktop` (`surface: 'app'`), and, at attach and whenever the count, size sum or newest time
  changes (unless that tick already produced a tool event), a turn with the prompt `Claude Desktop Chat` and the reply
  `Active in Claude Desktop`, timed at the newest modification time. The file names, sizes and count never leave the
  server.
- `mcp.log` (`ClaudeDesktopTailer`), at every tail tick while attached. Only bytes appended after the attach are read
  (the offset starts at the size the file has then), at most the last 128 KiB per read (`MAX_MCP_READ_BYTES`; older
  bytes of a larger burst are skipped; after the file shrinks, reading restarts at most 128 KiB before its end). The
  open checks that the handle is a regular file with the inode `lstat` saw. The text is split into lines; the
  unfinished last line waits in memory for the next read. A line is used only when it has the form
  `<ISO time>Z [info] [<server>] Message from client: <rest>` or `... Message from server: <rest>`:
  - a client line opens a call only when `<rest>` is a request whose method is exactly `tools/call` (launch
    readiness D20). A `<rest>` that starts with `{` is read as JSON: its first complete object is parsed (whatever the
    app writes after that object is ignored), and the line is a call only when the object's own `method` is the string
    `tools/call`. Kept: the time, `<server>`, the request `id` (a string or a number, else `0`) and `params.name`.
    `params.arguments` is never read. The one other form that opens a call is the summary line, a `<rest>` that
    begins `method="tools/call"` (then `id=<n>`, a number or a quoted string, else `0`); it gives no name. A `<rest>`
    that starts with `{` and is cut off or does not parse, a request with any other method, and any other text that
    merely contains `tools/call` open nothing;
  - a server line closes the open call of the same server and id when `<rest>` is a JSON object (read the same way)
    that has no `method`, an `id` (a string or a number) and a `result` or an `error` member; it is an error when
    there is no `result`. A `<rest>` that does not start with `{` closes a call when it has `id=<n>` and contains
    `result` or `error` (an error when `error` is there and `result` is not);
  - every other line, and everything else on these lines, is dropped. `<rest>` is where the app logs the JSON-RPC
    message, tool arguments and results included, so those bytes are read into memory and parsed. Apart from the
    items kept above they are discarded right after the parse: never stored, logged or sent. At most 1,024 open calls
    are remembered, each under its server name and request id; a server name or id that does not have the name shape
    below is remembered only as the first 16 hex digits of its SHA-256 digest.
- Names (D20). A server name (the text in `[<server>]`) and a tool name (`params.name`) are passed on only when they
  match `[A-Za-z0-9_.:-]{1,64}` (`MCP_NAME_RE`). Any other value becomes a generic label: `mcp` for a server name
  with a space, a path, an email address or more than 64 characters; `call` for a tool name of another shape, a
  missing one, or one that is not a string.
- What reaches the page from `mcp.log`: `tool_start` with `tool` `mcp__<server>__<name>` (the two names after the
  rule above; in each part every run of characters other than letters, digits and `_` becomes `_`), a `summary` made
  from that name by the usual tool rule, and the line's time; its `tool_end`; and `say` `Completed <server>` with the
  same server name or label.
- Known limit: the names are checked for their shape, not against a list. A string of the allowed shape that an MCP
  server registered as a tool name, or that the app's configuration gives a server as its name, is shown as it is.
  Servers whose names have spaces all show as `mcp`.
- `POST /api/focus-terminal` for this character (macOS) runs `lsof -t -- <anchor file>` and `ps -o tty= -p <pid>`,
  as it does with the transcript path of any other character.

**ChatGPT desktop** (`src/adapters/codex/desktop-cloud.mjs`, called by the Codex scan; root `~/.codex`).
- At every rescan: `lstat` of `~/Library/Logs/com.openai.codex`, a listing of its `<YYYY>/<MM>/<DD>` folders for the
  recent days (the active window plus one day, seven days at most; local and UTC dates), `lstat` of each
  `codex-desktop-*-t0-*.log` there, and for one modified inside the active window a read of its last 512 KiB. While a
  character of that log is attached, each tail tick reads the bytes appended to it (512 KiB at most). Kept from the
  lines: the time at the line start, a conversation uuid after `conversationId=` or `threadId=` on the lifecycle lines
  the module lists (`CLOUD_EVENT_PATTERNS`, `DEAD_CONV_RE`), and whether a line is a window, stop or turn-complete
  marker. Nothing else of a line is kept.
- At every rescan: a listing of `~/Library/Application Support/com.openai.chat/`, of each `conversations-v3-*` folder
  in it, and `lstat` of each `<uuid>.data` file. The `.data` files are never opened: their name, size and modification
  time are all that is used.
- What reaches the page: one character per conversation with the id `codex-<uuid>` (the uuid from a log line, from a
  `.data` file name, from the log file's own name for the companion window, or a fixed placeholder), the fixed titles
  `ChatGPT Desktop Chat`, `ChatGPT Dot` and `ChatGPT Classic Chat`, the fixed floors `ChatGPT Desktop`, `ChatGPT Dot`
  and `ChatGPT Classic`, and made-up turns `Active in <title>`.

**Grok Bot** (`src/adapters/grok/desktop-bot.mjs`, called by the Grok scan; root `~/.grok`).
- At every rescan, `lstat` only (modification time), never opened: in `~/.grokbot/` the files
  `local-exec-supervisor.json`, `local-exec-daemon.json`, `local-exec-daemon-connection.json` and `settings.json`; in
  `~/Library/Application Support/Grok Bot/` the files `window-state.json`, `gateway-descriptor.json`,
  `sand-statsig-bootstrap.json`, `Cookies`, `Preferences`, `DIPS`, `DIPS-wal`, `Network Persistent State` and
  `sentry/scope_v3.json`.
- At every rescan, opened and read: the last 64 KiB of `~/.grokbot/local-exec-daemon.log`, of which only one fact is
  kept (does the last non-empty line contain `shutting down`); and each `*.blob` file of
  `~/Library/Application Support/Grok Bot/sand-client-persistence/` that is 256 KiB or smaller, whole, parsed as JSON.
  From a blob the scan uses `value.rows[]` entries with a uuid `id`: the `id`, `name`, `title`, the numbers
  `lastActivityAt`, `lastViewedAt`, `updatedAt` and `createdAt`, and `awaitingUserResponse`; or else `value.agentId`.
- Inside the root, and so an exception to the `logs/` entry of the 4.6 never-opened list: at every rescan, when
  `~/.grok/logs/unified.jsonl` was modified inside the active window, its last 256 KiB, each line parsed as JSON.
  Used: `ts`, `sid` (a uuid), `msg` (compared with a fixed list of turn-end messages). `ctx.prompt_id` is parsed and
  not used.
- While a character is attached, a tail tick only `lstat`s its watch file (the blob, the newest state file, or
  `unified.jsonl`).
- What reaches the page: a character `grok-<uuid>` (a row `id`, `value.agentId`, a `sid`, or a fixed placeholder)
  titled `Grok Bot`, or `Grok Bot · <text>`, where `<text>` is the row's `title`, else `name`, through `cleanText`
  with a cap of 48 code points (scrubbed first and shortened after, so no piece of a listed secret shape, an address or a path
  that reaches past the cap is left; when nothing is left of it the title is `Grok Bot`); the floor `Grok Bot`; and
  made-up turns `Active in <title>`.

`test/desktop-cloud-chats.test.mjs` runs the three scans against temp folders; `test/desktop-disclosure.test.mjs`
pins the Claude Desktop statements above (which calls touch which paths, and that BAIT text in `main.log`, in the
IndexedDB files and in the arguments and results of `mcp.log` lines reaches neither the Store nor a live event);
`test/desktop-claude-names.test.mjs` pins the D20 rules with bait in every place a name used to be taken from
(arguments written before the name, a line that only mentions `tools/call`, a server name with an email address and a
path, a 300-character name).

## 6. Server behaviour (`src/server.mjs`, `bin/office-sim.mjs`)
- The bin is two files. `bin/office-sim.mjs` is a stub with no static import of a project module: it reads
  `process.versions.node`, and when the major version is below 22 it writes exactly one line to stderr, `office-sim:
  Node <version> is older than the supported floor (22); continuing`, before any other project module is read. It
  never refuses to run. It then imports `src/cli-main.mjs` and calls `main()` with its own module URL. Everything this
  document says the bin does is in `main()`. The repo root (for `commit`) and `<repo>/.observe` are resolved from the
  stub's location, not from `src/`, so a copied bin with a linked `src` keeps its own root. Tests fake an old Node in a
  child process with a `--require` preload that redefines `process.versions.node`; there is no test hook in the code.
- CLI flags: `--port 4747 --host 127.0.0.1 --interval 250 --active 30 --rescan 3000 --claude-root ~/.claude/projects`,
  and `--auth` (a switch without a value; `--auth=x` is an error). Replay (6.1): `--replay <file> --speed <x> --loop`;
  `--speed` (0.1..1000, default 1) and `--loop` (switch) are errors without `--replay`. `--interval` is the tail poll in ms (50..5000),
  `--active` the minutes of mtime window for attaching files, `--host` must be a loopback address.
  `--claude-root <dir>` is the Claude Code transcripts root (default `~/.claude/projects`); `--root <dir>` is an alias
  that sets the same option. Both set the `start()` option `root`.
- `--cdn` (a switch without a value; `--cdn=x` is an error) sets the `start()` option `cdn` (default `false`; a
  non-boolean is a RangeError). It adds `https://cdn.jsdelivr.net` to the page CSP's `script-src` and changes nothing
  else. Without it the page loads everything from this server (assets below). The only thing that needs it is the
  opt-in WebGPU renderer (`?renderer=webgpu`, 8.1), whose files are not vendored.
- Opening the browser (P4 `--open`; the default, `--no-open` and `--demo` since launch readiness D6 / D7). `--open`,
  `--no-open` and `--demo` are switches without a value (`--open=x` is an error). `--open` and `--no-open` set one parsed
  key, `open` (`true` / `false`, the last one wins like any repeated option); without either the key is absent.
  `src/open-policy.mjs` decides once, before the listen, with the pure `shouldOpen({ open, auth, isTTY, env, platform })`
  (it reads nothing from `process`; the bin passes `process.stdout.isTTY === true`, `process.env`, `process.platform`):
  - `--open`: open, always (as before D7: also on a pipe, with `CI` set, and with `--auth` on any platform).
  - `--no-open`: never open.
  - neither flag: open only when all of these hold: stdout is a terminal (`isTTY === true`); the `CI` environment
    variable is unset or empty (any non-empty value counts as set, `false` included); the platform has an opener
    (`hasOpener`: darwin and win32 always, anywhere else `DISPLAY` or `WAYLAND_DISPLAY` must be non-empty, because
    `xdg-open` needs a graphical session); and, with `--auth`, the opener is not `xdg-open` (the trade-off below: on
    Linux and the BSDs the user opens the printed token URL by hand).
  So a bin whose stdout is a pipe or a file (a script, the `/office` skill, every test) opens nothing unless `--open`
  is given. `--demo` changes the URL that is opened: the printed URL plus `#demo` (`pageUrl`), the page's demo
  mode. The printed `office-sim: <url>` line never carries the fragment. When the bin does not open (D19), `--demo`
  instead adds one stdout line, `office-sim: demo <url>#demo` (`demoLine`; `<url>` is the printed URL, so with
  `--auth` the token URL), after the URL, agents, not-implemented and replay lines; in the reuse case below it
  follows the `already running` line. Without `--demo` the stdout lines are unchanged. `open` and `demo` are not
  `start()` options (the bin strips them).
  When it opens: after the listen and the URL / agents lines (and the
  replay line), the bin opens the printed `url` in the default browser through `src/open-url.mjs`, so with `--auth` it
  opens the token URL. Opener: darwin `open <url>`, win32 `cmd /c start "" <url>` (verbatim arguments), anything else
  `xdg-open <url>`; the URL is always one argv element. It is spawned detached with stdio ignored, `unref()`-ed and never
  awaited. Only a loopback `http://` URL whose path, query and fragment use `[A-Za-z0-9/?=#_.-]` is opened (what the bin
  prints, plus `#demo`), so nothing reaches `cmd` that it could read as a command. Every failure (a refused URL, a
  spawn throw, an `error` event such as ENOENT, a non-zero exit) is exactly one log line, `open failed: <cmd>: <code>`
  or `open failed: <cmd> exited <n>`, without the URL; the server keeps serving. When the decision is no, nothing is
  spawned. Trade-off: with `--auth --open` the token URL sits in the argv
  of the opener and of any browser it starts, whereas office-sim itself never has the token in its argv or env. On
  Linux, `xdg-open` in generic mode waits for the browser, and a browser launched fresh (none was running) keeps the URL
  in its main-process argv until it exits, so other local users can read the token from `ps` or `/proc` for the
  browser's lifetime, which can outlast the run. macOS `open` hands the URL to LaunchServices, not to the browser's
  argv. On a shared Linux host, `--auth --open` therefore weakens what `--auth` is for; open the token URL by hand in an
  already running browser instead. That is why the terminal default never opens with `--auth` where `xdg-open` is the
  opener; on macOS and Windows it does. The token is still per run. Tests
  replace the opener through `PATH` (fake `open` / `xdg-open` scripts) and fake the terminal in the child process with
  a `--require` preload that defines `process.stdout.isTTY` (`test/first-run-cli.test.mjs`); there is no test hook in
  the code. `test/open-policy.test.mjs` checks the decision with every input injected, and that no test hands its own
  stdout to a child (no inherited stdio), so the suite never opens a browser.
- The no-session line (D6, the command-line half): when the first rescan is over (`start().ready`) and the Store holds
  no session (`store.sessionCount === 0`, the `sessions` number of `/healthz`: no transcript inside the `--active`
  window was attached), the bin writes one line to stdout, `office-sim: no agent session in the last <N> minutes; the
  page shows a demo until one starts`, with `<N>` the `--active` value (default 30). At most once per run, and only
  when stdout is a terminal (`noSessionLineWanted`: `isTTY === true`): on a pipe or a file the stdout lines stay exactly
  the ones listed below, which the skill, scripts and `test/healthz.test.mjs` read. Never in replay mode, never with
  `--demo`, and not once stopping has begun. The bin does not wait for the first rescan (the signal handlers are in
  place right after the agents line) and adds no timer or poll for it. A session that is attached but already ended
  still counts as a session here, so the line can be missing while the page has nobody to show. The page half of D6
  (the demo and its banner) is section 9.1.
- The default port is 4747 and there is no fallback port: the port is written into hook URLs and into the `/office`
  skill, so the bin never binds another port by itself. A busy port (`src/port-reuse.mjs`,
  `onListenFailure`): when the listen fails with EADDRINUSE and the resolved port (`portArg ?? port`, when within
  1..65535) can be probed, the bin sends one `GET http://<host>:<port>/healthz`, bounded to 1 s for the whole exchange and to
  64 KiB of body, and looks whether the answer is what the skill's probe accepts (status 200, JSON with `ok: true`
  and an `agents` array). What it does with an office-sim found there depends on this run's arguments (D18):
  - Reuse, only when the user did not pass `--port` and argv holds nothing but `--open`, `--no-open` and `--demo` (`reuseAllowed`; an empty argv
    included): it prints `office-sim: already running at http://<host>:4747/` on stdout, opens that URL when opening
    is on (the decision above, made with this run's flags: `--open`, or the terminal default; with `--demo` the
    opened URL ends in `#demo`, and when nothing is opened the `office-sim: demo <url>#demo` line follows), and exits
    0; no second server is started. In the reuse case the process ends right after it starts the opener, so only a
    refused URL or a missing opener is logged, not the opener's exit code.
  - With an explicit `--port <N>` or any other argument (`--replay`, `--auth`, `--agents`, a root, `--notify`, `--cdn`, `--host`, ...) the
    running server is never silently reused (exit 1, one stderr line): when `/healthz` on `<port>` identifies an
    office-sim, the error hint names the running URL and `--port`: `office-sim: <message> (port in use by the
    office-sim running at http://<host>:<port>/; only a run with no option other than --open, --no-open, --demo reuses
    it: stop it, or try --port 0 or another port)`. Nothing is printed on stdout and nothing is opened.
  Anything else (another program, an office-sim started with `--auth`, which answers 401, no answer in time, or an
  out-of-range port such as `--port 0`) produces one stderr line with the `(port in use: try --port 0 or another port)` hint, exit 1.
- The `/office` skill (P4, `skills/office/SKILL.md`) depends on these server facts, so changing one means changing the
  skill and `test/skill-commands.test.mjs`: `GET /healthz` -> 200 JSON that starts `{"ok":true,` and has an `agents`
  array (the probe prints at most the first 2000 characters; the whole body is shorter, `test/skill-file.test.mjs`
  checks a four-adapter body with large counters), and `/office status` reports `agents`, `sessions`, `clients`,
  `version`, `commit` and, only when one is non-zero or set, the counters and each `runners.<id>.scanErr`; with
  `--auth` every request without the cookie, `/healthz` included, gets 401 with the body `unauthorized: open the URL
  printed by office-sim`; stdout starts with `office-sim: <url>` then `office-sim: agents <ids|none>`; SIGTERM stops the
  server (exit 0, forced after 3 s; a repeat SIGINT / SIGTERM within 500 ms of the first is the same keystroke and is
  ignored, because `npm start` delivers one Ctrl-C twice, from the terminal and from npm, 1-2 ms apart; a later one
  exits 130 at once); a failed listen prints one `office-sim: <message>` line (EADDRINUSE with a
  `(port in use: ...)` hint) and exits 1 (the skill always passes `--port`, so the reuse above never replaces this
  line for it). The skill starts `node <repo>/bin/office-sim.mjs --port <4747|0> [--auth] --no-open`
  with the absolute bin path and stops only processes whose argv is exactly that (`node <repo>/bin/...`; on Windows the
  same rule as a case-insensitive regex). It passes `--no-open` and never `--open`: it runs the platform opener itself, waits at most
  3 s and reports the result (on Linux it never runs `xdg-open` with an `--auth` token URL), so a failed open is seen
  and the user gets the URL to open by hand. Before it says `/office stop` stops a server it reused on 4747, it checks
  that the server's argv is that command (`ours pid <n>`).
  One text serves three installs (W7), and its step 1 decides which one it is with one command: the real path of
  the skill's base directory, two levels up, either holds `bin/office-sim.mjs` or it does not (`MISSING`).
  - A path: the skill is the link `npm run skill:install` made into a clone. Everything above applies.
  - `MISSING`: the skill is a copy with no checkout behind it, either the plugin's (`plugin/skills/office`, 6.3,
    invoked as `/office-sim:office`) or the one `office-sim init` made (6.3). It starts the server from npm instead,
    `npx -y office-sim@latest --no-open [--auth] --port <4747|0>`, as a background task with the same private output
    file, and reads the same `office-sim:` lines with the same wait command, run up to two more times when it printed
    nothing because npx was still downloading the package. Probe, status, open and the report are the same.
    Without a checkout there is no bin path to match, so the skill stops nothing by a process pattern: a reused
    server counts as ours only when the same conversation started it, and `/office stop` stops only the background
    task that conversation started (the two stop commands are for the checkout only).
  `test/skill-commands.test.mjs` runs the npx line with a fake `npx` that hands its arguments to this repository's
  bin; no test contacts the registry, and `npx -y office-sim@latest` itself is not verified here.
- Adapters (P5a, 4.0.1): `--agents <id,id>` is a comma list of adapter ids, each validated against `KNOWN_AGENTS` (an
  unknown id is a usage error, exit 2). It narrows the enabled set (D3); without it every implemented adapter whose root
  exists is on. `--codex-root <dir>`, `--grok-root <dir>` and `--antigravity-root <dir>` are accepted, `~`-expanded and
  stored in the `start()` option `roots`. `--grok-root` is live since P5c: it is the Grok root (default `~/.grok`, 4.6).
  `--codex-root` is live since P5d: it is the Codex root (default `~/.codex`, 4.7). `--antigravity-root` is live since
  P5e: it is the Antigravity root (default `~/.gemini`; the adapter enters only its `antigravity-cli/`,
  `antigravity-ide/` and `antigravity/` folders, or the root itself when its folder name is one of the three, 4.8). The
  bin fills the
  root of every implemented non-Claude adapter that has no flag with the descriptor's default
  (`roots: { ...defaultRoots(), ...flags }`); `start()` itself never falls back to a default root, so a `start()` call
  without `roots.grok` (every test that does not pass one) never checks or reads `~/.grok`, one without
  `roots.codex` never checks or reads `~/.codex`, and one without `roots.antigravity` never checks or reads `~/.gemini`.
  After the URL line the bin
  prints `office-sim: agents <ids>` (the enabled ids, comma-separated in `KNOWN_AGENTS` order, e.g.
  `office-sim: agents claude-code,codex,grok,antigravity` when all four roots exist) or `office-sim: agents none`, then
  one line `office-sim: <id> is not implemented yet` for each requested id that is known but not implemented (since P5e
  every known id is implemented, so this line no longer appears; the rule stays for a future id).
- RunnerGroup: one Runner per enabled adapter, all sharing one Store and one HTTP layer. It forwards `startLoops`,
  `rescan`, `setInterval` (so `POST /config` reaches every Runner) and `close`, and sums `files.size`, `badLines`,
  `skippedLines` and `applyErrors` over its Runners. Its first `rescan` lets a Runner with a D1 floor rule (Grok,
  Codex) scan only after the first rescans of the Runners without a rule (Claude, Antigravity) are done, or after 10 s at
  most (4.6 Floors, startup order, 4.7 Floors and 4.8 Floors); the result array keeps the Runner order. A missing or unreadable adapter root disables that adapter with
  one log line without the path (`<id>: root not found, adapter off` or `<id>: root not readable (<code>), adapter
  off`); the server still starts and serves an empty office. The root check runs before the server listens and gives
  up after 2 s (`ETIMEDOUT`), so a stalled root never keeps the server from starting. A disabled adapter that was
  selected is checked again every rescan period and switched on when its root can be opened (4.0.1 F1), with one log
  line `<id>: root found, adapter on`; the bin's `office-sim: agents` line shows the set at start only. The late
  object may carry `onEnabled(id)`, called once the new Runner is in the group (a throw is ignored); the server uses it
  to broadcast a fresh `observe` status when a grok or codex root switches on (6.2).
- Loops: every `interval` ms stat each attached file and read appended bytes; every `rescan` ms run `scan()` to attach
  new files and detach files outside the active window (emit `session_end` reason `idle` for them); every 1 s call
  `idle()` on each session. Loops never overlap (skip a tick while the previous one runs). The poll loop is a
  `setTimeout` chain: the next poll runs one interval after the last one ended. An interval change only ever brings
  the pending poll earlier (last poll + new interval when that is sooner); a longer interval applies after the pending
  poll, and an unchanged value is a no-op, so repeated `POST /config` never starves polling.
- Active window: a file is inside it when its mtime is within `--active` minutes. A main transcript also stays inside
  while any sub/wf file of the same session is inside (a main that only waits for its subagents writes nothing), so
  it is not detached while its subagents are live.
- A file that fails to poll is retried with backoff (`interval * 2^n`, at most 30 s) and logged once per error code,
  with one `poll recovered` line; an attach that fails is rolled back (retried at the next rescan) and logged once per
  path and error code. A failing `scan()` skips that rescan tick (nothing is detached) and is logged as
  `scan failed: <code>` once per error code, with one `scan recovered` line. A loop tick that throws (poll, rescan or
  idle) is counted every time (`loopErrors` in /healthz) and logged as `<loop> loop failed: <message>` only when the
  message differs from the last one logged for that loop (there is no recovered line), so a tick that fails the same
  way on every period writes one line. A record whose link step (`store.observe`, sub task deltas) throws is counted
  every time (`linkErrors`) and only the first 20 are logged (`link failed in <basename>: <message>`), like the
  session `apply` / `idle` / `setInfo` throws counted in `applyErrors`. One file failing never skips the other
  files of the same rescan. Attach and poll log lines carry the error code and the file basename, scan lines the error
  code only (no root path); HTTP error log lines carry the request path without its query (no token).
- Relocation: when a session's file moves to a new path with the same inode, its tail offset and partial line move
  with it (no replay, no re-announce, lines written during the move stream live). A copy (new inode) is attached again
  from scratch; a subagent that ended while it moved still gets its `session_end`. When the character was on the open
  pages, the Store keeps the ids of the tools it had open there (`detachFile(path, { moved: true })`, at most 1,000
  characters) and, right after the re-announce (`session` + `snapshotEvents()`), sends `tool_end` `abandoned` (the
  core's shape, 4.0.2) for each of them that is not open in the new snapshot, so the pages hold exactly the server's
  open tools and asks. Ids that come back unchanged and still open (Claude, Codex, Grok) get nothing; a tool that ended
  during the move (its end was read only in the new file's replay) now closes `abandoned` instead of staying open on the
  pages. Antigravity ids carry the line position, which differs between its two transcripts (4.8). A character that is
  ended when announced gets only its `session_end`. Only a move is covered: a file attached again at the same path
  (truncation, or a new inode at that path) is announced as before.
- Attach = `Tailer.readAll` in replay mode, then emit `session` + `snapshotEvents()` live so open pages see the
  newcomer. Process attaches one at a time and yield, so a 60 MB file never blocks polling for long.
- HTTP: `GET /` serves `public/office.html` wrapped in `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>:root{color-scheme:light}
  body{margin:0}[hidden]{display:none!important}</style></head><body>` ... `</body></html>` (the wrapper is
  `pageHead({ lang: 'en' })` and `PAGE_TAIL` from `src/page-shell.mjs`; `office.html` goes between them byte for byte).
  The served `lang` is English because the fragment's own text is English; the page sets `<html lang>` to the language
  it picks once scripts run (section 9.2).
  `GET /js/<name>.js` serves
  `public/js` (reject `..`, only `[a-z0-9_-]+\.js`, `text/javascript; charset=utf-8`).
  `GET /vendor/<name>` serves `public/vendor` with the same policy as `/js/` (`cache-control: no-cache`, the base
  headers, 404 for a missing file): only a flat name that matches `[A-Za-z0-9]+([.-][A-Za-z0-9]+)*\.(js|txt)`, so no
  folder, no leading dot, no other extension; `.js` is `text/javascript; charset=utf-8` and `.txt` is `text/plain;
  charset=utf-8`. Anything else under `/vendor/` is 404 (a `..` is already 400 by the path guard below).
  `GET /events` SSE: headers
  `text/event-stream`, `cache-control: no-cache`, `connection: keep-alive`; write `retry: 2000`; if `Last-Event-ID`
  is in the ring send the missed events, else a `snapshot`; then live events with `id:` = seq; `: ping` every 15 s.
  `GET /state` -> snapshot JSON. `GET /config` / `POST /config {intervalMs}` (rules below, broadcast `config`).
  `GET /observe` / `POST /observe {action}` only with `observeDir` (6.2; without it GET and HEAD are 404 and POST is
  405, as for any unknown path).
  `GET /healthz` -> `{ ok, files, sessions, agents, clients, version, commit, startedAt, uptimeMs, badLines,
  skippedLines, applyErrors, loopErrors, linkErrors, rejectedRefs, runners }`, keys in this order (built by
  `src/server-health.mjs`; maintenance PR 2 added every key after `clients`, the first five keep their order and
  meaning). `ok`: true; `files`: attached files summed over the Runners; `sessions`: characters in the Store; `agents`:
  the enabled adapter ids (`KNOWN_AGENTS` order, a late adapter from when it turns on, F1); `clients`: open SSE
  connections. `version`: the `package.json` `version`, read once by `start()` (null when unreadable). `commit`: the
  `start()` option `build.commit`, the short sha of the checkout the server runs from; the bin runs
  `git rev-parse --short=12 HEAD` once in its repo root (2 s limit, git's output and errors are not shown, stdout lines
  unchanged) and any failure gives null, as does a `start()` without the option. It asks git only when the repo root
  is itself a checkout (`<root>/.git`, a folder, or a file for a worktree or submodule), with every inherited `GIT_*`
  variable removed and `GIT_CEILING_DIRECTORIES` set to the root's parent: a copy that is not a checkout (an unpacked
  download, a folder vendored inside another repository) gives null, and an inherited `GIT_DIR` (a server started from
  another repository's hook) cannot put that repository's sha there. `start()` refuses a commit that is not
  7-40 lowercase hex digits (RangeError), so no path or text can get there. `startedAt` (ISO) and `uptimeMs`: since
  `start()` was called. Counters, each the sum over `runners`: `badLines` (lines that are not JSON, R6), `skippedLines`
  (lines over the Tailer's line limit), `applyErrors` (session `apply` / `idle` / `setInfo` throws), `loopErrors` (loop
  ticks that threw), `linkErrors` (link steps that threw); then `rejectedRefs` (the Store's ref guard count, 4.0.1 F2, a
  lower bound). Non-zero counters mean records are being read wrongly or not at all (a format change, a broken
  parser), which an idle office does not show. `runners`: one entry per enabled adapter, keyed by id in `agents` order:
  `{ files, lastScanMs, lastScanAt, scanErr, badLines, skippedLines, applyErrors, loopErrors, linkErrors }`.
  `lastScanMs` (integer ms, timed on the monotonic clock, so a wall clock step during a scan cannot make it negative
  or hours long) and `lastScanAt` (ISO, wall clock) are the duration and end of the last `scan()` call that returned
  (null before the first one, and always in replay mode, which has no scan); a scan that throws keeps them and sets
  `scanErr` to its error code until a scan returns again: an uppercase identifier of 2-32 characters (`EACCES`,
  `ERR_...`, the adapters' scan cap `SCAN_CAPPED`), `EUNKNOWN` when the error has no code or one of another shape (it
  could carry a path); never its message.
  The body holds only numbers, ISO times, adapter ids, the version, the sha and error codes (no path, file name,
  session id or message text), and building it reads in-memory fields only (no fs call per request). No CORS headers.
  Order of checks for every request:
  1. Host guard: the `Host` header must be `localhost:<port>`, `127.0.0.1:<port>` or `[::1]:<port>`, and an `Origin`
     header, when present, must be `http://` + one of those; else 403 (DNS rebinding and cross-origin guard).
  2. Path guard: `..` or encoded `.` / `/` / `\` in the raw path -> 400.
  3. `--auth` (when on): `GET /?t=<token>` with the right token -> 302 to `/` with
     `Set-Cookie: osim_<port>=<token>; HttpOnly; SameSite=Strict; Path=/` and `cache-control: no-store`. Every other
     request, every route (`/`, `/index.html`, `/js/*`, `/vendor/*`, `/events`, `/state`, `/config`, `/observe`, `/healthz`, 404s), needs that
     cookie, else 401 `unauthorized: open the URL printed by office-sim`. The token is 32 random bytes (base64url)
     made in-process per run (never argv or env), compared in constant time; the cookie name carries the port.
  4. `/events`, `/state`, `/config`, and `/observe` when the feature is on: a `Sec-Fetch-Site` header other than
     `same-origin` or `none` -> 403 (absent passes, for local tools).
  5. `POST /config` and `POST /observe`: `Origin`, when present, must equal `http://` + the request's own `Host` (403 `{error:'cross-origin
     request'}`); `Content-Type` must be `application/json` (415); the body is at most 4096 bytes (a larger
     `Content-Length` or body -> 413 `{error:'body too large'}`, the rest is drained up to 1 MiB so the client gets the
     413, beyond that the socket is closed); invalid JSON -> 400; `/config`: `intervalMs` must be an integer
     50..5000 (400); `/observe`: `action` must be `"start"` or `"stop"` (400 `{error}`), nothing starts on a refused
     request. `POST /api/hooks/claude` (7.2) passes checks 1 to 5 as well, with one difference: its body may be up
     to 1 MiB (a larger one -> the same 413, drained up to 2 MiB).
- Hosted demo (GitHub Pages, `https://wahyzmaster.github.io/office-sim/`): `node scripts/build-demo.mjs --out <dir>`
  (default `_site`; zero dependencies, no network) writes a static copy of `public/` plus `index.html`, `og.png` (a copy
  of `docs/assets/theme-studio.png`) and an empty `.nojekyll`. `index.html` is the same wrapper with `lang="en"` and,
  right after the viewport meta, the tags only a hosted page needs: `description`, `canonical`, `og:title`,
  `og:description`, `og:type`, `og:url`, `og:image` (the absolute `og.png` URL) and `twitter:card`
  (`summary_large_image`); the description text is the `package.json` `description`, attribute-escaped. Then
  `public/office.html`, unchanged, and `</body></html>`. The local server never sends these tags. The script refuses an
  out dir that is the repository root, a parent of it, or inside `public/`. The comparison uses real locations, not
  spellings: symbolic links are resolved (`fs.realpathSync.native`, which also gives the on-disk spelling on a file
  system that ignores case) up to the nearest existing ancestor of the out dir, the not yet existing rest is appended,
  and a broken link on the way is refused. The site is written to that resolved location. The out dir check and the
  input checks (a non-empty `package.json` `description`, `public/office.html`, the og source being a regular file)
  all run before the first write, so a refused build creates nothing, not even the out dir; a failure during the copy
  itself can leave a partial site. Existing files in the out dir are overwritten and nothing is ever deleted. No server
  runs there, so the page plays the demo scenario (it is not opened from loopback).
- Response headers: every response (pages, data, errors, SSE) carries `x-content-type-options: nosniff`,
  `referrer-policy: no-referrer`, `cross-origin-resource-policy: same-origin`. `GET /` and `/index.html` also send
  `x-frame-options: DENY` and `Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-…' (one hash
  per inline <script> of the served page, recomputed when office.html changes); style-src 'self' 'unsafe-inline';
  font-src 'none'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none';
  form-action 'none'`. No host is named: the default page can load from loopback only. With `cdn` (`--cdn`),
  `script-src` is `'self' https://cdn.jsdelivr.net 'sha256-…'` and every other directive is the same.
- Page assets: `public/office.html` names no font host and no web font (text uses the system font stacks of its
  `--font-*` variables), and its importmap sends `three`, `three/addons/controls/OrbitControls.js` and
  `three/addons/renderers/CSS2DRenderer.js` to `./vendor/<file>` (three@0.160.0, `public/vendor/`). Every static
  import of a bare specifier in `public/js` has such an exact entry (the others are relative, `./<name>.js`). The `three/addons/` prefix entry stays on
  `https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/` for the one dynamic import of 8.1, which the default CSP
  refuses. The hosted demo build copies `vendor/` with the rest of `public/`, and has no CSP of its own.
- `start(options)` returns `{ url, token, port, store, ready, close(), stats(), agents, notImplemented }` so tests can
  run it on port 0 against a temp root (`agents`: the enabled adapter ids, read live so a late root (4.0.1 F1) shows
  up; `stats()` adds the Store's `rejectedRefs` to the Runner counters, keys unchanged by maintenance PR 2: the newer
  `loopErrors`, `linkErrors` and scan times are read from /healthz; `notImplemented`: requested ids that are
  known but not implemented, `KNOWN_AGENTS` order). `build` (`{ commit }`, default null): the build identity /healthz
  reports (above). Replay options: `replay` (path), `speed`, `loop`, and the test
  hook `replayTiming` (`{ maxGapMs, holdMs, restartMs, statusMs }`). Adapter test hooks: `deps` (claude-code deps
  override), `adapters` (registry override), `probe` (replaces the root check) and `probeTimeoutMs`. `roots` gives the
  root of each non-Claude adapter (an adapter without one is not started, see above). With `auth: true`, `url` is
  `http://<host>:<port>/?t=<token>` (what the bin prints) and `token` is set; without it `token` is null and `url` has
  no query. `cdn` (boolean, default false): the page CSP rule above. `observeDir` (a folder path, `~`-expanded and resolved; default null) turns on the live log observation
  (6.2): `/observe` and the `observe` SSE message exist only then. The bin passes `<repo>/.observe` in live mode and
  nothing in replay mode. Test hooks `observeTiming` (`{ intervalMs, rescanMs, notifyMs }` of the observation loop,
  defaults 100, 2000, 1000) and `observeLimits` (`{ readyGraceMs, maxMs, maxBytes, keep }`, the auto-stop limits and
  the files kept of 6.2, defaults 600000, 14400000, 52428800, 20; only positive numbers pass, `keep` only a positive
  integer, anything else keeps the default; the bin passes neither). `close()` stops a running observation and writes its summary record (the open pages get
  the ended status) before the SSE connections are closed; it runs alongside the Runners' close.

### 6.1 Replay mode (`--replay <file> --speed <x> [--loop]`, P3)
- Input: one main transcript (`<uuid>.jsonl`) plus its `<uuid>/subagents/**` files (`sessionRefs`).
  `--claude-root` (`--root`), `--active` and `--rescan` do not apply. A main file renamed away from its uuid uses the
  first record's `sessionId` as its stem, so R10 does not treat every line as fork history.
  Replay is Claude-only (D12, 4.0.1).
- Pipeline: `ReplayRunner` extends the live `Runner` and keeps `prepare` / `publish` / `onLine` / `detach`, so
  SessionState, Store, the SSE wire format, privacy (section 5) and the page are exactly the live ones. Only the line
  source differs: instead of tailing, every poll tick (`--interval`, default 250 ms) releases the lines that are due.
- Timeline: each file's lines keep file order (R12); a line's time is the latest timestamp seen so far in its file
  (untimed leading sidecars take the first one), so time never runs backwards. Files are merged by that time, the
  main file first on ties. A line is due `sum(min(gap_i / speed, maxGapMs))` after the start: gaps are divided by
  `--speed` and every gap is capped at 5 s of real time (a one-hour break plays as 5 s). Lines over 8 MB are skipped
  and counted like the tailer.
- A file attaches (and its character is announced) when its first line is due, so a subagent appears when it really
  started, after its parent's Agent call has been indexed. The first `session` event of a fresh main has no project
  yet; the next one (first record with a `cwd`) has it.
- Clock: record times only decide when lines are released. Time rules (R25 hold, R27, R29 idle ends, R30 end_turn)
  keep running on the real clock as in live mode, so at 4x they last 4x longer in recorded time. Gaps longer than 5 s
  are cut, so idle-based ends that would have fired inside a long recorded break may fire later or not at all; the
  records that close turns and subagents (stop hook, parent results, notifications) still do.
- End: without `--loop` the last state stays on screen (`state: done`), the server keeps serving. With `--loop`
  the final state is held 3 s, every character is detached with `session_end` reason `done` (the Store index for the
  session is dropped, so R9 uuid dedupe and the done keys start fresh), and 2 s later round N+1 starts.
- The bin prints the URL, the agents lines of section 6 (always `agents claude-code` in replay, D12, then one
  `<id> is not implemented yet` line per requested unimplemented id), then `replay <speed>x[, loop]`; replay log lines
  carry error codes and basenames.

### 6.2 Live log observation ("기록 관찰", `/observe`)
Why: the open items of ADAPTERS 5.1 / 5.2 and PLAN section 9 item 5 ask in what unit Grok `updates.jsonl` and Codex
rollouts grow while a session runs, when Grok writes `events.jsonl` lines while a permission prompt is open, and what
`~/.grok/active_sessions.json` rows look like. The observation watches the user's normal Grok and Codex work (no extra
model use) and records counts and shapes only, never content. Approved 2026-10-21: (1) start and stop from a page
button and panel, served by `/observe` with the `/config` guards; (2) a checklist shows progress and the panel says
when everything is collected (`충분히 모였어요`); the user ends it with the panel's button (not by saying so in chat);
(3) results go to `<repo>/.observe/`, the page shows a counts-only summary, and Claude reads the newest file when the
user asks (`관찰 결과 반영해 줘`); (4) the status shows only in the panel (Runner, Store and characters unchanged).
- Switch: the `start()` option `observeDir` (6). Without it nothing of this section exists and the wire is
  byte-identical to a server without the feature. One `ObserveControl` per server. Its roots are read at each
  `start()` and `status()` from the RunnerGroup: the root of the `grok` Runner and of the `codex` Runner when that
  adapter is on now (the absolute root the Runner uses; a late root, 4.0.1 F1, counts and is announced with a fresh
  `observe` message through `late.onEnabled`). Neither on -> `available: false`; `start` is then a 200 no-op that
  returns `running: false` and makes no folder.
- Watched, read-only (`src/observe/observer.mjs`): Grok `<grok>/sessions/<group>/<session>/updates.jsonl` and
  `events.jsonl` (group and session folders are listed; a session folder's own entries are not, only those two names
  are lstat-ed; subagent children are their own session folders) and `<grok>/active_sessions.json`; Codex
  `<codex>/sessions/<YYYY>/<MM>/<DD>/rollout-*.jsonl` in today's and yesterday's local day folders plus every day
  folder that held a rollout modified within 10 minutes at the start scan, and `<codex>/session_index.jsonl`. Every
  30 s (the Codex adapter's `FULL_WALK_MS`) all day folders are walked again (`src/observe/codex-walk.mjs`): a day with
  a rollout modified after the start (a resumed old thread, a `.jsonl` decompressed again) joins the watched days, and
  that file is watched from its size at that walk, even when it was born after the start (so an old thread's content
  is never counted as one append). Links
  are never followed (Dirent / lstat: only real folders and regular files); a file is opened `O_RDONLY | O_NOFOLLOW |
  O_NONBLOCK` and the handle must be a regular file with the lstat-ed inode (the `src/adapters/grok/events.mjs`
  pattern), so a link, a FIFO or a file swapped in between is never read and never blocks. Those two guard the last
  name only, so before every read of a watched file (each poll) and before a rescan keeps a file its walk did not find,
  every folder between the root and the file (`sessions`, the group, the session; `sessions`, `YYYY`, `MM`, `DD`) is
  lstat-ed again and must still be a real folder (the `realFolders` rule of `src/adapters/codex/discover.mjs`; one
  lstat per folder per pass). A folder that became a link, or is gone, makes the file `gone`; it is never read through
  the link and never `reset`. Nothing else in the roots is opened (section 5).
- Per file: a file that existed before the start starts at its size at the start scan (only new appends count); a file
  that appears later starts at 0, and so does a file the start scan finds whose birth time is in a later millisecond
  than the start (created while the scan was still walking; without a birth time a file found by the start scan counts
  as existing, so an old file appended to in that window is not reread from 0); a file modified more than 10 minutes
  before the start sleeps until a rescan sees its size, mtime or
  inode move and is then read from its size at that moment (the bytes in between are not counted as one append, which
  would skew the per-append numbers). Inode change or shrink -> a `reset` record and 0 of the new file; a vanished file
  -> `gone`. When a watched start falls inside a line, the rest of that line counts in `lines` when it ends, but it is
  never parsed and is left out of `maxLineBytes` (the byte before the start is read through the same safe open).
- Loop (`src/observe/control.mjs`): one `setTimeout` chain (handles `unref`-ed): each tick runs `rescan()` when 2000
  ms have passed, then `poll()`, then appends the tick's records to the output file, every 100 ms; steps never
  overlap, and start, stop and close run one after another. The next tick is set before each step (review fix), so a
  step stuck on a stalled mount does not stop the chain: a tick that comes while the previous step still runs starts
  no step and only checks the time limits (Auto-stop, below). `start()` resolves once the start record is written,
  before the first rescan (so the totals in its reply are 0 and a slow mount cannot hang `POST /observe`). `stop()`
  and the server's `close()` cancel the loop, wait for a step still running at most 1500 ms (`STOP_WAIT_MS`: an fs
  call on a stalled mount cannot be aborted, so the stop button, later `POST /observe` calls and the shutdown never
  hang on it; the step left behind writes nothing, its later records are dropped), append the `summary` record (from
  the in-memory tally) and close the file. Writing the summary and closing the file are waited for at most another
  1500 ms (review fix: an output folder on a stalled mount holds the stop no longer either); a summary write left
  behind goes in, and the file is closed after it, when that mount answers again (`last.bytes` then leaves it out).
- Auto-stop (maintenance PR 3, the user's numbers, 2026-10-21; constants in `control.mjs`): an observation also ends by
  itself at whichever comes first: `ready` 10 minutes (`READY_GRACE_MS` 600000) after the checklist first became
  `ready` during this observation, `duration` 4 hours (`MAX_MS` 14400000) after the start (ready or not), `bytes` once
  the output file holds 50 MB (`MAX_BYTES` 52428800 bytes written, the start record included). Each tick checks after
  its write, and a tick that comes while the previous step is still running checks too, so a time limit starts the
  stop at most one tick (100 ms) late even while a step is stuck on a stalled mount; like any stop it then waits for
  that step at most `STOP_WAIT_MS`, so `elapsedMs` can end up to that much past the limit (review fix: before it, a
  stuck step held the time limits until it returned). The size limit is met at the first tick at or over it (the
  summary record still goes in after, so the file ends a little over 50 MB). When two are met in the same tick the
  time limit whose moment came first wins (`ready` on a tie), then `bytes`. An auto-stop does exactly what
  `POST /observe stop` does (the summary record, the close, `status.last`, an immediate `observe` message) through the
  same queue as start / stop / close, so a stop or close that came first ends it with its own reason instead.
  `reason` in the summary record and in `status.last` says why it ended: `user` (`POST /observe stop`), `ready`,
  `duration`, `bytes` or `close` (the server's `close()`, Ctrl-C / SIGTERM). A summary without `reason` (written before
  this rule, or rebuilt by `summarize(records)`, which gives `reason: null`) means unknown.
- Retention (`src/observe/retention.mjs`): right after a start has made its new file and written the start record
  (never after a failed start; before the first tick, so the `start()` reply is still the status before the first
  rescan), the output folder keeps the 20 newest observation files (`KEEP_FILES`), the new one counted, and older ones are deleted.
  Only entries directly in `observeDir` whose name matches `/^observe-\d{8}-\d{6}(?:-\d{1,2})?\.jsonl$/` and that
  `lstat` shows to be regular files count and may be deleted (`unlink`); links (never followed), folders, other names,
  anything in a subfolder and the running file are never touched (the running file is kept even when older names sort
  after it). Order: the name's stamp, then the `-n` suffix (none = 1, numeric), newest kept. Errors are skipped per
  file (`readdir`, `lstat`, `unlink`; counted in the control's `pruned` for debugging, never in the status, never
  logged with a path) and never fail the start; a folder that stalls is waited for at most `STOP_WAIT_MS`, and a pass
  still running then is abandoned: it deletes nothing more (review fix: its late listing could hold the next
  observation's running file).
- Output file: `<observeDir>/observe-<YYYYMMDD-HHMMSS>.jsonl` (local time of the start; `-2` .. `-99` before `.jsonl`
  when that name is taken), folder mode 0700, file mode 0600, opened `O_CREAT | O_EXCL | O_NOFOLLOW`; a link or a
  non-folder at `observeDir` refuses the start with an error code. A failed or short write is resumed at the next tick
  (or by the stop) from its first unwritten byte, so no record is cut, glued to the next one or written twice; up to
  20,000 records (`MAX_PENDING`) wait behind a failing write and past that the oldest waiting ones are dropped. The
  status and the summary stay right (they come from the in-memory tally); a summary whose own write fails at the stop
  is lost (one whose write stalls goes in later, see Loop). Nothing else is ever written there (retention, below, only deletes older observation files). One JSON object
  per line; `t` is ms since the start, `f#` / `s#` number the files and sessions per observation (a Grok session's
  two files share one `s#`, every Codex rollout has its own, the index has none):
  - `start` `{ type, v: 1, startedAt, intervalMs, rescanMs, platform, agents: { grok, codex } }` (first).
  - `file` `{ type, t, file, session, agent, kind, event }`: `kind` `grok-updates` | `grok-events` | `codex-rollout` |
    `codex-index`, `event` `watch` (seen at the start scan or woken) | `new` (appeared later) | `reset` | `gone`.
  - `append` `{ type, t, file, bytes, lines, partialTail, midLineStart, maxLineBytes, kinds, lagMs, bad, oversize,
    perm? }` per file per poll that saw growth: `lines` = complete lines that ended in these bytes (a line begun in an
    earlier append counts here); `partialTail` = the bytes do not end with `\n`; `midLineStart` = the byte before them
    was not `\n`; `kinds` = `{ "<field>:<value>": n }` over the parsed complete lines (section 5 lists the fields, e.g.
    `sessionUpdate:tool_call`); `lagMs` = `{ min, max }` of observed time minus record time over those lines (Grok
    updates: the top-level `timestamp`, the write time in whole seconds (ms tolerated, like the adapter), so these
    lags read 0..999 ms long; `params._meta.agentTimestampMs` only when there is no `timestamp`, because it is the
    agent's clock: ADAPTERS 5.2 found it a median 18.8 s before the permission decision on the first
    `tool_call_update`; Grok events `ts`; Codex `timestamp`; negative values kept) or null when none parse; `bad` = blank lines, unparsable lines and JSON that is
    not an object; `oversize` = lines over 4 MB (counted once, never buffered whole); `perm` (Grok events only, when
    any) = `[{ ev: 'req' | 'res', lagMs }]` for the `permission_requested` / `permission_resolved` lines in line order
    (`kinds` loses the order inside one append; the summary pairs them FIFO). `session_index.jsonl` lines are never
    buffered or parsed: no kinds, `lagMs` null, `bad` 0.
  - `active` `{ type, t, shape, rows, keys }` when `active_sessions.json` exists at the start scan and when a rescan sees
    its mtime, size or inode move (read at most 1 MB; nothing when it disappears). `shape` `array` | `object` |
    `other`; for an array `rows` = elements and `keys` = the union of the object elements' keys; for an object `rows` =
    entries and `keys` = the union of the keys of its object values (its own top-level keys are never written); `keys`
    maps each name to its JSON value type (`string`, `number`, `boolean`, `null`, `object`, `array`; several types
    sorted and joined with `|`). Never a value.
  - `error` `{ type, t, kind, file, code }`: `kind` a file kind or `grok-scan`, `codex-scan`, `grok-active`; `file` the
    `f#` or null; one record each time a target's error code changes. ENOENT and ENOTDIR are not errors.
  - `summary` (last, at stop, auto-stop or server close): `{ type, t, endedAt, reason, agents, totals: { files,
    appends, bytes, lines }, kinds, errors, grokPermission, active, checklist, ready }` (`reason` as in Auto-stop). `kinds` per file kind (every kind of an enabled agent,
    sorted): `{ files, appends, lines, bytes, linesPerAppend: { '0', '1', '2', '3-5', '6+' }, partialTail,
    midLineStart, lagMin, lagMax, resets, gone, bad, oversize, values }` where `bytes`, `lagMin` (over each append's
    min) and `lagMax` (over each append's max) are distributions `{ n, p50, p90, max }` (nearest rank, null when
    empty) and `values` sums the `kinds` keys. `errors` = `{ <kind>: { <code>: n } }`. `grokPermission` = `{ requested,
    resolved, unmatched, unresolved, dropped, waits, waitsAtLeastMs: 1000, longWaits, sinceToolCall, lagRequested,
    lagResolved }`: per Grok session each request waits FIFO for the next resolution; `waits` = the `t` of the append
    that showed the resolution minus the `t` of the one that showed the request (observation times, poll grain);
    `sinceToolCall` = the request's `t` minus the `t` of that session's latest `updates.jsonl` append with a
    `sessionUpdate:tool_call`; a `reset` of that `events.jsonl` drops the open requests (`dropped`). `active` = `{
    reads, withRows, shapes: [{ shape, keys, reads, maxRows }] }`. `checklist` and `ready` as below, at the stop.
- Checklist (ids on the wire, Korean labels only on the page): `grok-updates` (Grok `updates.jsonl` appends, need
  20), `grok-wait` (Grok permission waits with an observed gap of 1000 ms or more, need 1), `grok-active`
  (`active_sessions.json` reads with at least 1 row, need 1), `codex-rollout` (Codex rollout appends, need 20). Each
  item is `{ id, have, need, done, off }`; an item of an agent that is not on is `off` (have 0, done false) and does
  not block `ready`; `ready` = at least one item is on and every on item is done.
- Status (the `observe` message of section 2 and the HTTP replies): `{ available, agents: { grok, codex }, running,
  startedAt: ISO | null, elapsedMs, checklist, ready, totals: { files, appends }, last, bytes, endsAt, limits }`. While
  running `agents` are the run's own; while stopped they are the adapters on now and the checklist shows have 0. `last`
  = `{ file, endedAt, elapsedMs, ready, checklist, totals, bytes, reason }` of the latest ended observation (`file` is
  the output file name only, never its folder; `bytes` the file's size at the end, the summary included) or null.
  `bytes` = bytes written to the output file so far (0 when stopped); `endsAt` = ISO of the earliest time-based
  auto-stop, `min(start + maxMs, readyAt + readyGraceMs)` with the second term only once ready (null when stopped;
  `readyAt` is the moment the record that filled the checklist came in, so a status with `ready` true always carries
  the grace in `endsAt`, review fix);
  `limits` = `{ readyGraceMs, maxMs, maxBytes, keep }` (always present, so the page never hard-codes the numbers; `keep`
  is the retention count, added beyond the first draft of these keys for the page's limits line).
- HTTP (guards: section 6 order of checks, like `/config`): `GET` / `HEAD /observe` -> 200 `{ type: 'observe',
  ...status }`; `POST /observe {"action":"start"|"stop"}` -> 200 `{ type: 'observe', ...status }` (start while running
  and stop while stopped are no-ops); any other action -> 400; a start whose output file cannot be made -> 500
  `{ error: 'observe start failed', code }` (`code` a plain `E...` code, else `EUNKNOWN`; never the message or the
  folder); other methods -> 405 with `allow: GET, HEAD, POST`.
- Page (`public/js/observe-panel.js`, `#toggle-observe` and `#observe` in `office.html`): the top-bar button `기록
  관찰` stays hidden until a live `observe` message arrives (so never in `#demo`, the artifact or `#bench`, and never
  on a server without the feature). While running it reads `관찰 중 · mm:ss` (the clock runs on the page between
  messages); when `ready` it turns into the accent `충분히 모였어요`. The button only opens and closes the panel (its
  tooltips say so; ending is the panel's button). Its accessible name stays `기록 관찰` (`기록 관찰, 관찰 중`,
  `기록 관찰, 충분히 모였어요`; never the ticking clock), and a visually hidden `aria-live` line outside the panel
  (`#observe-announce`) announces the start, `ready` and the end while the panel is closed (an open panel's own
  `aria-live` state line speaks instead); an auto-stop is announced with its reason (`기록 관찰이 자동으로 끝났어요
  (다 모인 뒤 10분).`, and the state line reads `관찰이 자동으로 끝났어요 (다 모인 뒤 10분). 다시 시작하면 새 파일에
  모아요.`). The panel shows the one-line explanation, a muted limits line made from
  `limits` (`다 모인 뒤 10분, 최대 4시간, 50 MB 에서 자동으로 끝나요. 결과 파일은 최근 20개만 남겨요.`; hidden when
  `limits` is missing), while running a line with the bytes written (`1.2 MB 기록됨`) and, once `ready`, the time left
  to the auto-stop (`09:59 뒤 자동으로 끝나요`, from `endsAt - startedAt - elapsed`, so it runs and stops with the
  page clock), the
  checklist with Korean labels and have/need bars (off items greyed with the reason), the `grok-wait` hint (answer a
  permission prompt after more than one second; it needs a Grok permission mode that asks), and one start / end button:
  `관찰 시작`, then `지금 끝내기` with the note that ending now keeps what was collected, or `관찰 끝내기` as the primary
  action once ready. Ending is this button; nothing has to be said in chat. After an end it shows the saved file name,
  the reason (`직접 끝냄`, `자동으로 끝남 (다 모인 뒤 10분)`, `자동으로 끝남 (최대 4시간)`, `자동으로 끝남 (최대 50 MB)`,
  `서버가 꺼지면서 끝남`; nothing for an unknown reason), a counts-only line (files, appends, checklist items filled) and `Claude 에게 '관찰 결과 반영해 줘' 라고 하면 이 파일을
  읽어 문서에 반영해요`. A failed POST shows a short line in the panel (a 500 shows its error code). While a POST is in
  flight, or while the live connection is lost, the panel's button is `aria-disabled` (still focusable, clicks
  ignored) rather than `disabled`, so the keyboard focus stays on it. Because ending and starting are the same button,
  it ignores clicks for 800 ms after its own request and for 1.5 s after a stop the panel did not ask for (an
  auto-stop or another tab; review fix), so a click aimed at `관찰 끝내기` that lands after the change does not start
  a new observation. When the live source reports `retry` (the SSE
  connection dropped) the status is stale: the clock stops, the button is inert and the state line says
  `서버와 연결이 끊겼어요. 다시 연결되면 상태를 새로 받아요.`; the next `observe` message replaces it, and if the
  observation was running before and the server now has no observation and no `last` (it was restarted), the panel
  says `앞의 관찰은 서버가 꺼지면서 끝났어요. 결과 파일에 요약이 없을 수 있어요.` At 720 px and narrower the panel
  is bounded to its own grid row (`align-self: stretch`, at most 45vh, scrolls inside), so the legend, the log and the
  inspector below never cover its button. `available: false`
  keeps the button so the panel can say that no Grok or Codex log folder is on (start disabled). The page keeps only
  the known fields of a status (`readStatus`) and shows a file name only when it has no `/`. The open / closed state
  of the panel is not saved.
- Hand-off: the user tells Claude `관찰 결과 반영해 줘`; Claude reads the newest `observe-*.jsonl` in `<repo>/.observe/`
  (its summary record first; a file cut off by a hard kill of the server has none, and `summarize(records)` of
  `src/observe/summary.mjs` rebuilds it from the records) and updates ADAPTERS 5.1 / 5.2 and the CONTRACT sections the numbers settle. The file
  holds only what section 5 allows, so it can be read without exposing content.

### 6.3 Setup commands and the Claude Code plugin (launch readiness W7)

Two things connect Claude Code to a running office-sim: the two hooks of 7.2 and the `/office` skill. They reach a
user in one of three ways: the plugin (hooks and skill), `office-sim init` (hooks and skill), or from a clone
`npm run skill:install` (the skill, as a link) with `office-sim hooks install` (the hooks). None of it happens at
server start, and the server never writes a settings file.

- Dispatch. When the first argument of the bin is `init` or `hooks`, `main()` hands the whole argv to `run()` of
  `src/cli-init.mjs` before any server option is parsed, sets the exit code from its result and returns. No server is
  started. Only the first argument counts: `office-sim --port 0 init` is still the usage error `unexpected argument:
  init`. The forms are `office-sim init`, `office-sim hooks install`, `office-sim hooks uninstall` and `office-sim
  hooks status`; `hooks` without one of the three actions is a usage error. `-h` or `--help` anywhere after the
  command prints the setup usage (`COMMAND_USAGE`) and exits 0. The server usage (`USAGE`) ends with three lines that
  name the commands and `office-sim init --help`.
- Options, the same for every command: `--settings <path>` (the Claude Code settings file, default
  `<home>/.claude/settings.json`), `--home <dir>` (default `os.homedir()`), `--port <n>` (an integer in 1..65535,
  default 4747: the port written into the hook URL, and the port `status` asks; 0 is refused, because the URL goes
  into a file and must name the port the server listens on), and the switches `--dry-run` and `--yes`. `--name=value`
  is accepted for the three options with a value. A bad argument writes one stderr line, an empty line and the setup
  usage, and exits 2. The home directory is looked up only when a default path needs it: with `--home` no path under
  the real home directory is built, read or written, and a `hooks` command with `--settings` needs no home at all.
- What a command may write, and nothing else:
  1. the settings file: the merge of `installClaudeHooks`, or the removal of `uninstallClaudeHooks` (both 7.2);
  2. `<settings>.office-sim.bak`, once: the settings file as it was before the first install changed it;
  3. `init` only: the folder `<home>/.claude/skills/office` with a copy of every regular file under
     `<package root>/skills/office` (today `SKILL.md`) and the marker file `.office-sim-init.json`
     (`{ "installedBy": "office-sim init", "version": "<package version>" }`). The marker is written first, then
     the files.
  `init` writes in the order 3, 2, 1: the skill folder first, the settings file last.
  Missing parent folders are created. Nothing is ever deleted, moved or renamed, and no link is made. Links above
  the skill folder are followed as the user set them up: a `<home>`, `<home>/.claude` or `<home>/.claude/skills`
  that is a symbolic link (a dotfiles setup), and a settings file that is one, are written through, with the backup
  beside the link. The no-link rule below covers the skill folder itself and what is inside it. The package
  root is the folder above the bin (the same root as for `commit`, section 6), so the copy comes from the install
  that runs the command. `uninstall` leaves the backup and the skill folder as they are.
- Print first, then ask. `init`, `hooks install` and `hooks uninstall` print what they would change as `office-sim: `
  lines on stdout before anything is written: `settings file <path> (exists | will be created)`; the backup
  (`backup <path> (the file as it is now, written once before the first change)`, `backup <path> is already there and
  stays as it is`, or `backup: none (there is no settings file yet)`); one line per hook, `add hook <Event>[ (matcher
  permission_prompt)]: http POST <url>, timeout 2 s`; `replace <n> office-sim hook(s) already in the file` when older
  ones go; for `init`, `skill folder <path> (will be created | will be updated | is up to date)` with the source
  folder and the file names; for `uninstall`, `remove <n> office-sim hook(s): <Event> <n>, ...`. Then:
  - `--dry-run`: `office-sim: dry run: nothing written`, exit 0. It wins over `--yes`.
  - `--yes`: write.
  - neither, and stdin and stdout are both terminals: one prompt, `office-sim: write these changes? [y/N] `. `y` or
    `yes` (any letter case) writes. Anything else, Enter and the end of input included, writes nothing: stderr
    `office-sim: nothing written`, exit 1.
  - neither, and no terminal: nothing is written; one stderr line that starts `office-sim: nothing written:` and
    names `--yes` and `--dry-run`; exit 1.
  When there is nothing to change, nothing is asked and nothing is written, exit 0: `the hooks are already in <path>:
  nothing to change` (decided on the parsed JSON, so a settings file that already holds exactly these hooks is not
  rewritten, whatever its layout), a skill folder that `is up to date`, `no office-sim hooks in <path>: nothing to
  remove`, `no settings file at <path>: nothing to remove`. After a write: `copied the skill to <path>`, `wrote
  backup <path>` (when one was made), `wrote <settings>`, `removed <n> office-sim hook(s) from <path>`. The printed
  plan and the written file come from the same functions (`planClaudeHooks`, `planClaudeUnhook`: read, compute, write
  nothing); the write computes again from the file as it is at that moment, so a change made while the prompt was
  open is merged, not overwritten. After a yes (the prompt or `--yes`) and before the first write, the plan is made
  once more (`hooks install`: the settings plan; `init`: that and the skill plan): a refusal that only shows then (a
  settings file that stopped being mergeable, a skill folder somebody made meanwhile) is reported like the refusals
  below, with `office-sim: nothing was written`. A settings write that fails (`office-sim: failed: <code> while
  writing <settings>`, exit 1) can leave the backup of step 2 behind, because the backup is written first; one more
  stderr line then says so (`the backup <path> was written before the failure and stays: a later install keeps it
  as it is`), and only when this run wrote that backup (`installClaudeHooks` marks its error with `step` and
  `backupWritten`). When the backup itself cannot be written the line is `office-sim: failed: <code> while writing
  the backup <path>`, followed by a line that says the settings file was not changed and that a backup file found
  at that path now is not whole and has to be removed before the next install. An empty or whitespace-only settings file holds no hooks for all three commands: `install` treats it
  as `{}`, `status` counts none, `uninstall` answers `no office-sim hooks in <path>: nothing to remove`.
- Refusals: exit 1, on stderr, before any prompt and with nothing written. A settings file that is not a JSON object,
  whose `hooks` is not an object, or whose `hooks.PermissionRequest` or `hooks.Notification` is there and is not an
  array (the messages of 7.2, followed by the path). For `init`, a skill target that `init` did not make. The target
  is examined with `lstat` and never followed: a symbolic link (the link `npm run skill:install` makes: writing
  through it would change the clone), a file, or a folder without the marker file (or whose marker does not say
  `office-sim init`, or is not a regular file: a marker that is a link is not read). The message is `office-sim:
  refused: <path> ...` and a second line that starts `office-sim: nothing was written.` and says how to proceed:
  remove or rename the folder yourself (for the link, `npm run skill:uninstall` in that checkout) and run `init`
  again, or run `office-sim hooks install` for the hooks alone. A target that cannot be examined at all (for example
  a file where `<home>/.claude/skills` should be) is refused the same way: `refused: <path> cannot be looked at
  (<code>)`. A refused `init` installs no hooks either.
  A folder with the marker is ours: when a file in it differs from the source, `init` writes the source's files over
  it; a file the source does not have is left alone. Inside such a folder nothing is read or written through a
  link. Every path the copy would write (each file of the source and the marker, and each folder on the way to
  them) is examined with `lstat` before the prompt: a symbolic link there (also one that points to nothing), a
  folder where a file belongs, or a file where a folder belongs, is refused, `refused: <path> is a symbolic link,
  and init never writes through a link` or `refused: <path> is not a regular file | folder, and init does not
  replace it`, with the same second line (remove or rename that path yourself). The writes then open each file
  with `O_NOFOLLOW` (where the platform has that flag), so a link put in a file's place after the check fails the
  copy (`ELOOP`) instead of being followed; a folder on the way is checked only before the write. A package
  without `skills/office/SKILL.md` is refused the same way.
- A write that fails (exit 1). The two parts of `init` are two writes and cannot be made one step, so `init` does
  not promise both or neither after the first write has begun; it promises the order and an exact report. The skill
  is copied first. When that copy fails: `office-sim: failed: <code> while copying the skill to <path>` and a line
  that says the settings file was not changed and that a second `init` completes a folder the copy left behind (or
  refuses it when its marker file is not whole: then the folder has to be removed by hand first). The settings file
  is written last. When that write fails: `office-sim: failed: <code> while writing <settings>` and, for `init`
  after a copy in the same run, a line that says the skill was already copied to `<path>` and stays there, and how
  to go on (`init` again or `office-sim hooks install` for the hooks; removing the folder by hand takes the copy
  back). No `wrote` line and no `done` line is printed for a part that failed.
- `hooks status` writes nothing. It prints the state of the settings file (`no such file`, `not JSON, cannot be
  read`, or `<n> office-sim hook(s)`); for each event of `HOOK_EVENTS` one of `installed, posts to <url>` (an http
  hook of ours whose URL is exactly `buildHookUrl({ port })`), `installed for port <p>, not <port>` or `not
  installed`; the number of older command hooks (7.2), when there are any; `hooks installed: yes | no | partly`; and
  what one `GET /healthz` at `127.0.0.1:<port>` says (the bounded probe of the busy default port, section 6):
  `running (an office-sim answers /healthz)`, `running with --auth (...)` for the 401 of 7.2, `another program
  answers there`, or, when the probe got nothing it could use, `no office-sim answers (nothing listens there, or a
  program holds the port and gave no usable /healthz answer in 1 s)`: the probe does not tell a refused connection
  from a listener that stays silent or sends too much, so this line does not say the port is free. The last line
  says that hooks from the plugin are not in the settings file and are not checked. Exit 0, or 1 when the settings
  file is not JSON.
- Exit codes: 0 done, nothing to do, or a dry run; 1 refused, declined, failed, or no terminal without `--yes`;
  2 usage error.
- The plugin. The marketplace file is at the repository root and the plugin in its own folder, because Claude Code
  copies only the plugin folder into its cache:
  - `.claude-plugin/marketplace.json`: `name` `office-sim`, `owner.name`, `metadata.description`, and one entry in
    `plugins`: `name` `office-sim`, `source` `./plugin`, a `description`.
  - `plugin/.claude-plugin/plugin.json`: `name` `office-sim`, `version`, `description`, `author.name`, `homepage`,
    `repository`, `license` `MIT`, `keywords`. `version` equals the `version` of `package.json`
    (`test/plugin-files.test.mjs` fails when they differ), so every version bump changes both files in the same
    commit. A bump made by hand (as for 0.12.0) edits both. `publish.yml` bumps by itself only in a real release
    whose `package.json` still has the version that is on npm: there `npm version` changes and commits
    `package.json` alone, and the four lines after it write the same version into the manifest, add it, amend the
    release commit (`git commit --amend --no-edit`) and move the tag onto the amended commit (`git tag -f -a`,
    annotated with the commit's message, as npm makes it), all before the publish step, so the commit that is
    published and pushed carries both files. A dry run changes neither file. `test/release-workflow.test.mjs` pins
    the lines and their place; `test/release-plugin-version.test.mjs` runs them as written in a temporary
    repository.
  - `plugin/hooks/hooks.json`: `{ "hooks": { "PermissionRequest": [{ "hooks": [h] }], "Notification": [{ "matcher":
    "permission_prompt", "hooks": [h] }] } }` with `h` = `{ "type": "http", "url":
    "http://127.0.0.1:4747/api/hooks/claude", "timeout": 2 }`. That is what the installer writes, without the marker
    query: a plugin hook is not in a settings file, so no uninstaller has to find it. The port is the default one
    (D1), so a server started with another `--port` gets nothing from the plugin; `office-sim hooks install --port
    <n>` writes hooks for such a server.
  - `plugin/skills/office/SKILL.md`: a byte-identical copy of `skills/office/SKILL.md`, a regular file. As a plugin
    skill its command is `/office-sim:office`.
  The plugin folder holds these three files and nothing else. Claude Code fetches it from the GitHub repository
  (`/plugin marketplace add WahyzMaster/office-sim`, then `/plugin install office-sim@office-sim`). It is not part
  of the npm package: `package.json` `files` ships `skills/` (which `init` copies) and neither `plugin/` nor
  `.claude-plugin/`. With the plugin and the settings hooks both in place every prompt is reported twice, and the
  repeat rule of 7.2 drops the second report.
- Tests: `test/cli-init.test.mjs` (every command in process, with `--home` or an injected home under the temp
  folder and the prompt as a function), `test/cli-init-safety.test.mjs` (links and other odd entries inside the
  skill folder, a refusal that shows only while the prompt is open, the write order and the two failure reports, a
  held port in `status`), `test/cli-init-bin.test.mjs` (the real bin with a `HOME` that does not
  exist: no command creates it or names it), `test/plugin-files.test.mjs` (the three plugin files against
  `HOOK_EVENTS`, the default port, the hook route on a real server, the package version and the skill copy).
  `status` asks only a server on port 0, a port that was just closed, or a throwaway listener.
- Not verified here: that a running Claude Code installs the plugin from this layout and fires its http hooks (the
  layout follows the plugin reference as read on 2026-11-12), the limits of 7.2, and a run of `publish.yml` on
  GitHub Actions with the manifest lines (they were run with a local npm and git only).

## 7. Permission-approval wait (P3 finding, Grok live in P5g, Claude Code hooks in 7.2)

Question: can the page show "waiting for the user's permission" while a tool call waits for an approval prompt?
Answer for live Claude Code, from the transcript alone: **no certain signal exists, so live Claude mode shows nothing**
(unchanged by P5g), unless the Claude Code hooks of 7.2 are installed: they report the prompt from outside the
transcript (launch readiness D13).
Codex and Antigravity write nothing while a prompt is open either, so they show nothing live. Live Grok does show it
(P5g, below), because Grok Build writes a record when the prompt opens. Evidence for Claude, from a structure-only
count over the local corpus (5,107 files, 929,610 lines, 225,155 paired tool_use/tool_result; counts in
`docs/research/permission-decision.json`):

- Nothing is written while a prompt is open. `permissionDecision {decision, source, reasonType}` exists only on the
  tool_result record (32,065 results), i.e. after the decision and after the tool ran. Between a tool_use and a
  result that a human decided, the only records are other assistant lines, sidecars (`custom-title`, `agent-name`,
  `last-prompt`, `pr-link`, `queue-operation`, ...) and 2 PreToolUse hook attachments, which also appear before
  calls that never prompted. There is no `permission_request` record and no PermissionRequest / Notification hook
  attachment in the corpus.
- `source` does not mean a click either: `user_permanent` (316, reasonType `rule`) is an allow-rule the user saved
  earlier; its Read calls finish in p50 0.3 s. Only `user_temporary` (94) is a click in that moment, and 89 of those
  are AskUserQuestion / ExitPlanMode, which already go to the desk (R33/R34). Ordinary tools: 5 (mcp).
- A time threshold would be a guess: auto-approved calls already run long (`config` Bash p99 68.6 s, WebFetch p50
  7.3 s, mcp p99 61 s) while the human-approved mcp calls took p50 38 s; the ranges overlap.
- The corpus is mostly `permissionMode: auto` (4,957 of 5,182 user records), so prompts are rare here; in `default`
  mode they would be common and still invisible in the transcript.

What would make live mode possible: a record written when the prompt opens, e.g. a user-configured
`PermissionRequest` / `Notification` hook that appends to a side file the server could tail. 7.2 does this with an
http hook that posts to the server (no side file).

Replay mode can show it without guessing, because the result line is already on disk: a tool_start gets
`awaitsApproval: true` when its result has `permissionDecision.source === 'user_temporary'` or is a user rejection
(`toolDenialKind: 'user-rejected'`, or text starting `The user doesn't want to proceed`), and the tool is not
AskUserQuestion / ExitPlanMode. `user_permanent`, `config` and `hook` decisions never set it. The page sends that
character to 내 자리 with a `승인 대기 · <tool> <summary>` bubble (`허용` / `거절` chips) until the tool_end, then shows
`승인됨`, `거절됨` (denied / interrupted) or the failure. The wait shown covers the prompt and the run of the tool,
because the transcript does not record when the click happened.

### 7.1 Grok live (P5g)

Grok Build writes `permission_requested` to the session's `events.jsonl` when a permission prompt opens and
`permission_resolved` when it is answered (4.6 Approval wait). The event means only that a permission prompt is open;
the decider may be Grok's automatic review rather than a person (no field names the decider, most long waits last
5-30 s, and 52 of the 56 long real denials came from auto mode), so the page wording stays neutral.
- Server: when a read finds a prompt for an open, visible, non-ask tool open 1 s or more, it sends `tool_wait
  { toolUseId, waiting: true }` (`ts` = the time the prompt opened); an allow sends `waiting: false`, a deny sends
  nothing (the tool's `tool_end` `denied` closes it). The reads run at attach and at every rescan, so a wait shows
  1-4 s after the prompt opens and clears up to 3 s after an allow (`--rescan` scales both). Auto-approved prompts
  (about 0 ms) and prompts answered before a read finds them 1 s old never show.
- Page (`public/js/approval.js`): the same picture as replay. The character takes the tool out of its work (only that
  id when several tools were merged into one visit, also when a merged sibling failed) and goes to 내 자리 with a
  `승인 대기 · <tool> <summary>` bubble and `허용` / `거절` chips. On `waiting: false` it goes back to the tool's room:
  when the desk visit is still queued, the visit is swapped for the tool work in place, so the character goes straight
  back to work; when it is already at the desk it shows `승인됨` from the allow, stays 1.2 s and then walks back to the
  tool's room until the `tool_end`; when it is still walking there it shows `승인됨` on arrival (never the open
  question) and does the same. The page keeps no latch of its own: the server sends one `true` per id and core, so a
  `true` after an allow comes from a new core (a restarted server whose first snapshot did not carry the wait yet)
  and sends the character back to the desk. A deny arrives as the
  `tool_end` `denied` and shows `거절됨` (an `interrupted` end too). A live wait stays open through thinking, say and
  sibling `tool_start`s (the 5 s stale-ask rule does not apply to it); a new prompt or the turn end still close it.
- Reconnect: the snapshot carries a still-open wait right after its `tool_start`, so a new page goes to the desk at
  once; a live wait whose tool is open in the snapshot without a `tool_wait` was allowed while the page was away and
  goes back to work. A page that does not know `tool_wait` ignores it.
- Same-path re-attach (the limitation of 4.5, re-announce): when a Grok `updates.jsonl` is replaced at its path while
  a wait shows, the re-announce repeats the open `tool_start` and, if the prompt is still open, its `tool_wait` copy
  (the page ignores both). If the allow lands while the file re-attaches, the new session has no wait and no `false`
  is sent: `/state` and new pages are right, but an open page keeps the desk visit until the `tool_end` (or a reload).
- `awaitsApproval` stays replay-only (Claude). The Claude Code, Codex and Antigravity adapters never send
  `tool_wait`, and their wire output is unchanged; a Claude Code `tool_wait` comes only from the hook route (7.2).

### 7.2 Claude Code live, through hooks (launch readiness D13 to D16, D25)

The transcript has no record of an open prompt (above), but Claude Code runs hooks when one opens. With the two hooks
below installed, a live Claude Code permission prompt shows the same desk visit as 7.1. Without them nothing changes:
live Claude mode shows no approval wait.

- Hooks (`src/hooks-receiver.mjs`): `HOOK_EVENTS` is exactly `PermissionRequest` and `Notification` (D13).
  `installClaudeHooks({ settingsPath, port, host })` merges into a Claude Code `settings.json`: per event one matcher
  group `{ hooks: [{ type: 'http', url, timeout: 2 }] }`, the `Notification` group with `matcher: 'permission_prompt'`.
  `url` is `buildHookUrl({ port, host })`: `http://127.0.0.1:<port>/api/hooks/claude?source=office-sim-claude-hook`
  (`[::1]` for host `::1`, `127.0.0.1` for any other host; port 4747 for a value that is not a port number). The query
  is the marker (`HOOK_MARKER`) by which the uninstaller knows our hooks; the route ignores it. The installer keeps
  every other setting, event and hook, refuses a file that is not a JSON object (`Refusing to modify unparseable
  settings.json`, `Refusing to modify non-object settings.json`), whose `hooks` is not an object (`Refusing to modify
  settings.json: hooks field is not an object`), or whose value under one of the two events is there and is not an
  array (`Refusing to modify settings.json: hooks.<Event> is not an array`: the installer adds to that list and would
  otherwise replace the value; under any other event such a value is left exactly as it is). A refused file stays as
  it was and gets no backup. The installer writes the file as it was to `<settings>.office-sim.bak` once, before
  the first change, and first removes every older office-sim hook, whatever its event (versions before 0.12.0 wrote a curl `command`
  hook with the marker for thirteen events), so a second run changes nothing. `uninstallClaudeHooks({ settingsPath })`
  removes the http hooks and those older command hooks: only our handlers leave a matcher group, a group or an event
  list that this empties is dropped, and so is an emptied `hooks` object; it writes only when it removed something.
  Neither function runs at server start: installing is an explicit step, `office-sim hooks install` or `office-sim
  init` (6.3). Both functions write what their plan functions compute without writing (`planClaudeHooks`,
  `planClaudeUnhook`), and `findClaudeHooks` lists our hooks in a file for `office-sim hooks status`. The plugin
  (6.3) registers the same two hooks in its own `hooks/hooks.json`, with the same URL minus the marker query.
- Route: `POST /api/hooks/claude` (other methods 405). The guards of `POST /config` apply (section 6: Host and Origin,
  the `--auth` cookie, `Sec-Fetch-Site`, `Content-Type: application/json` else 415), with a body limit of 1 MiB
  (`HOOK_MAX_BODY`: the `tool_input` of a `Write` or `Edit` call is large; a larger `Content-Length` or body -> 413,
  drained up to 2 MiB). 400 only when the body is not JSON (`{error:'invalid json'}`), or is not an object with a
  `session_id` that fits the public id rule (`publicSessionId`; `{error:'invalid hook payload'}`). Every other body,
  used or ignored, gets 200 with exactly `{}` (D16): a 2xx without decision fields leaves Claude Code's prompt as it
  is. With `--auth` the hook request carries no cookie and gets 401, so no wait shows.
- Which bodies count (`HooksBridge.handle` in `src/hooks-bridge.mjs`), in this order:
  1. D15: a `transcript_path` that is a string must resolve (a leading `~/` expanded, then `path.resolve`) to a path
     strictly inside the Claude root (`--claude-root`), compared by spelling. Only when that fails is the file system
     asked, so that a root and a path that reach the same folder through a link (a linked `~/.claude`, a root given
     in its real spelling) or in another letter case (a volume that ignores case) still match: the root as
     `fs.realpathSync.native` spells it (once per run), then, per body, the folder that would hold the transcript
     (`realpath` of the nearest folder that exists, at most 64 levels up, the rest of the path appended as given).
     The bridge does not touch the root folder before a body names a path outside it. The transcript itself is not
     opened or looked at and need not exist; a path longer than 4096 characters or with a NUL is not looked up.
     Otherwise the body is ignored and counted (`foreign`), with one log line per run that names no path: another
     agent that runs Claude hook files must not show as Claude Code. A body without `transcript_path` passes. A
     `session_id` the Store holds as another adapter's character is ignored the same way.
  2. `PermissionRequest`, and `Notification` with `notification_type: 'permission_prompt'`: a permission event
     (Matching, below). Any other `Notification` of a session the Store follows is ignored.
  3. Any other event name: ignored when the Store has an entry for that `session_id` (D14: the transcript stays the
     source of sessions, tools and turns). For a session the Store does not follow, the mapping of before 0.12.0
     stays (`parseClaudeHookPayload`): `SessionStart` -> `session`, `PreToolUse` -> `tool_start`, `PostToolUse` /
     `PostToolUseFailure` -> `tool_end` (a failure with the fixed error line `Tool failed`, section 5),
     `SubagentStart` / `SubagentStop` -> an `Agent` tool (summary: a name-shaped `agent_type`, else `subagent`,
     section 5), `PreCompact` -> `system` `compact`, `Stop` / `TeammateIdle` -> `turn_end`, `StopFailure` ->
     `system` `api_error` (the fixed line `API error / rate limit`, section 5) and `turn_end`,
     `SessionEnd` / `TaskCompleted` -> `session_end`. Such a session is not in the Store's registry: its events reach
     the ring and the open pages, never a snapshot. The installed hooks send none of these events.
  4. `Notification` of a session the Store does not follow (D14, as before 0.12.0): one of type `permission_prompt`,
     or one whose `message` matches `/permission|approve|approval|confirm/i`, sends `tool_wait { toolUseId:
     'perm_<first 8 characters of the session id>', waiting: true }`, exactly the D25 fields and nothing of the
     message. The id names no `tool_start`, so the office scene does nothing with it (no character walks to the
     desk, an open question stays, and a session the page has no `session` event for gets no character:
     `test/page-approval-hooks.test.mjs`). The notifiers announce it: the native one shows "Waiting for Approval"
     (text `Command awaiting approval`), and the page's Web Notification fallback its "input needed" line. The same
     id is sent again for the next such Notification, so "at most one `true` per `toolUseId`" does not hold for it. One of
     type `permission_prompt` is first treated as a permission event: when hooks of that session opened a tool
     (`PreToolUse` of an older install), that tool is marked instead, and when a wait of that session already shows,
     or the same Notification came less than 1 s ago, nothing is sent. A `PermissionRequest` of such a session is a
     permission event like any other (it can only match a tool that hooks opened).
- Matching. The hook body has no tool_use id, so the bridge keeps the open tools of every character from the events
  the Store pushes (`tool_start` opens, `tool_end` closes, `session_end` clears; at most 256 tools per character and
  1000 characters, the oldest leaving first together with its sent wait; a tool that leaves this way while it is
  still open is forgotten, so a later prompt can mark it or another tool a second time: that needs 257 open tools on
  one character or 1000 characters with open tools at once). The character is the `session_id`, or, with an `agent_id` the Store holds as a Claude Code
  character of that session (a subagent's character id is its `agentId` and its entry's `sid` is the session id,
  4.5), that subagent. A permission event picks the newest open tool of the character whose `tool` equals `tool_name`
  (compared as on the wire, a connector uuid masked), that is not an ask tool (a `tool_start` with `question` or
  `options`, the room `desk`, or an ask tool's name: those walk to the desk on their own, R33/R34) and that has no
  wait yet, and sends `tool_wait { toolUseId, waiting: true }` with `ts` = the time the hook arrived. A
  `PermissionRequest` whose `tool_name` is an ask tool, or is not a non-empty string of at most 200 characters, is
  ignored. Characters of the other adapters are not tracked and are never the target.
  - Repeats (`DEDUP_MS`, 1 s), checked before anything is picked or held: a permission event is ignored and counted
    (`duplicates`) when one with the same `session_id`, the same `agent_id` (or none) and the same `tool_name` (none
    for a `Notification`) is held right now, or sent or held a wait less than 1 s ago. This is one prompt reported
    twice, for example by a hook that is registered both in `settings.json` and by a plugin: the two bodies arrive
    together. Without the rule the second body would mark a second open tool of that name, or stay held and mark the
    next tool of that name, which never prompted. The ids are those of the body, not the character it resolves to.
    Limit: a second real prompt for the same tool name less than 1 s after the first (two parallel calls answered at
    once), or while the first is still held, gets no wait from its `PermissionRequest`.
  - No such tool, `PermissionRequest`: the hook can arrive before the tailer has read the `tool_use` line (the tail
    interval, 250 ms by default). The wait is held, at most 64 at a time (the oldest is dropped first) and for 10 s
    (`HOLD_MS`), and is sent right after the matching `tool_start` is pushed, with `ts` still the hook's arrival
    time. That also covers a session or a subagent whose file the next rescan attaches within those 10 s.
  - Every open tool of that name already had its wait (and the request is no repeat): nothing is sent and nothing is
    held (`unmatched`). Holding it would hand the wait to the next `tool_start` of that name, whichever call that
    is. Limit: a prompt for a second tool of that name whose `tool_use` line is not read yet, while the first one
    was allowed and still runs, is not shown (the character is still at the desk for the first).
  - An `agent_id` the Store does not have (yet): the parent's matching open tool when there is one, else the wait is
    held for the subagent's character only. An `agent_id` that is a character of another session is ignored.
  - `Notification` carries no `tool_name` and fires only after the prompt has waited about six seconds. It does
    nothing when the session already has a sent wait that is still open, or when the character has an open ask
    tool (`duplicates`). Else it marks the newest open non-ask tool of the character that never had a wait, whatever
    its name (a guess, right when one tool is open), and it is never held. A request of that session that is still
    held does not stop it: by then that request found no tool for six seconds (a tool name the transcript spells
    another way, a subagent whose `agent_id` is not its character id), so the Notification takes its place, and
    when it marks a tool the session's oldest held request is dropped (one prompt, one wait). With no open tool to
    mark it does nothing (`unmatched`) and the held request stays. For such a subagent the marked tool is the
    parent's (usually the `Agent` call that runs it), since nothing ties the prompt to the subagent's character.
- End of a wait: no hook reports that a prompt was allowed, so `waiting: false` is never sent. The wait ends with the
  tool's `tool_end` (`ok` shows `승인됨`; `denied` and `interrupted` show `거절됨`, as in replay mode); the page also
  closes it at a new prompt, the turn end or the session end, as for Grok (7.1). Limit: after an allow the character
  stays at the desk until the tool ends, so an approved long-running tool (a long build, a subagent run) shows
  "awaiting approval" for its whole run, as in replay mode (above). A tool gets one `true` at most: a later
  permission event never marks a tool that already had its wait.
- Snapshots (D25): the bridge keeps the sent `tool_wait` of a tool until that tool's `tool_end` (or the character's
  `session_end`, or until the tool or the character leaves the bounded list of open tools, Matching), and the HTTP layer puts a copy right after that tool's `tool_start` into `GET /state` and every
  `snapshot` message (`HooksBridge.decorate`), so a page that connects or reconnects shows the wait; without the copy
  the page would read the open tool as allowed (7.1 Reconnect). This is the `/state` rule of section 2: an open tool
  whose last `tool_wait` is `true` has its copy there. The waits live in the server process: after a server restart
  an open prompt is not shown again, because its hook fired only once.
- Native notifications (`--notify`) and the recap treat a hook `tool_wait` like the Grok one: one `ask` notification
  "Waiting for Approval" whose text is the summary of the open tool's `tool_start` (the per-session cool-down
  applies), and no recap counter changes.
- Not shown: a prompt whose hook body is refused (D15, `--auth`), a prompt of a tool without a `tool_start` (plumbing
  tools), a prompt whose `tool_use` line is read more than 10 s after the hook, the two limits of Matching (a second
  prompt for the same tool name within 1 s or while the first is held; a prompt that beats the tailer while an older
  tool of that name still shows its wait), a later prompt whose `PermissionRequest` was lost in one of these ways
  while another tool of the session still shows its wait (the `Notification` does nothing then), and every prompt
  while the server is not running or listens on another port than the hook URL names (D1). D15 is decided by
  spelling and by the folder part as the file system resolves it; the transcript file itself is not resolved, so a
  transcript that is itself a link from outside the root is refused.
- `start()` returns the bridge as `hooks`. `hooks.stats()` gives counters only: `{ waits, duplicates, unmatched,
  expired, dropped, ignored, foreign, legacy, held, openWaits }` (`waits` sent; `duplicates` repeats and
  Notifications of a prompt that already shows; `unmatched` permission events with nothing to mark that were not
  held; `expired` and `dropped` held waits that left by age or by the bound; `ignored` other events and unusable
  bodies; `foreign` D15; `legacy` events of hook-only sessions). They are not part of `/healthz`.
- Not verified against a running Claude Code: that its http hook request carries `Content-Type: application/json` and
  no cross-site `Origin` or `Sec-Fetch-Site` (else the guards answer 415 or 403 and no wait shows), that a subagent
  call's `agent_id` equals the `agentId` of its transcript file (when it does not, only the Notification shows the
  prompt, on the parent), whether a `Notification` carries `agent_id`, that two parallel calls never send their
  `PermissionRequest` within 1 s of each other, the six seconds of the `Notification`, and what Claude Code does when
  the server is slow or down. The tests use fixture bodies shaped as the hook reference describes them (read
  2026-11-12): `test/hooks-bridge.test.mjs`, `test/hooks-bridge-repeat.test.mjs`, `test/hooks-http.test.mjs`,
  `test/hooks-install.test.mjs` and `test/page-approval-hooks.test.mjs`.

## 8. Post-`v0.10.1` Extensions (`v0.11.0`, `GLO-1243`)

### 8.1 Progressive WebGPU Renderer & High-Concurrency LOD (`public/js/webgpu-stage.js`, `public/js/detail.js`)
- Default rendering remains `THREE.WebGLRenderer` (`webgl2`). Appending `?renderer=webgpu` or `#webgpu` probes `navigator.gpu.requestAdapter()`, dynamically imports Three.js `WebGPURenderer`, awaits `.init()`, and swaps the stage renderer in place (`stage.swapRenderer`). Any missing capability, timeout, or runtime exception leaves `webgl2` running with zero crash and records `fallbackReason` on `stage.rendererInfo`.
- The WebGPU renderer files are not vendored: the import resolves through the importmap's `three/addons/` prefix to `https://cdn.jsdelivr.net`, which the local page's CSP allows only when the server runs with `--cdn` (section 6). When the import of that module is refused or fails (the CSP without `--cdn`, offline, any import error) the page stays on `webgl2` and the info carries `fallbackCode: 'load'` with a short `fallbackReason` naming `--cdn`; `rendererBadgeLabel` shows that hint in Korean or English, and only for that code. Other outcomes have no `fallbackCode`. An import that does not answer within the time limit is one of them: it is a timeout like the adapter probe's and the renderer init's (`fallbackReason` `WebGPU init timed out`) and shows no `--cdn` hint, because a slow CDN says nothing about the CSP.
- High-concurrency benchmark URLs (`#bench-20x6` or `?bench=1&floors=20&mains=4&subs=2`) drive `100+` concurrent agents across `20+` floors (`public/js/bench.js`). `floorDetail(index, focusIndex, overview, { totalFloors, totalAgents })` and `crowdStride({ totalAgents, overview })` automatically shed overview cast shadows above `60` agents / `12` floors and stride distant non-focused animation ticks while keeping the focused floor at full `1x` fidelity.

### 8.2 Interactive `--replay` Timeline Scrubber (`GET/POST /api/replay`, `src/replay-control.mjs`, `public/js/replay-scrubber.js`)
- `/config` preserves its 5-key `replay` summary (`{ state, speed, loop, round, progress }`, where `state` adds `'paused'`).
- When started with `--replay <file.jsonl>`, `GET /api/replay` returns `{ ok: true, active: true, type: 'replay', state, paused, speed, loop, round, progress, cursor, total, elapsedMs, durationMs, markers }` (and `404` when `--replay` is inactive). `markers` are scrubbed timeline milestones (`prompt`, `plan`, `subagent`, `error`, `turn_end`) extracted via `extractReplayMarkers` (`src/replay-timeline.mjs`) without paths or tool bodies.
- `POST /api/replay` (loopback + same-origin + `Sec-Fetch-Site` guarded) accepts `{ action: 'pause' | 'resume' | 'toggle' | 'speed' | 'seek', speed?, cursor?, progress?, paused? }`. Forward or backward `seek` deterministically rebuilds `Store` state up to `target` across main and subagent transcripts and broadcasts `{ type: 'snapshot', reset: true, seq, events }` plus `{ type: 'replay', ...detail }` over `/events`.

### 8.3 Optional Plug-In Adapter Registry (`--plugins`, `src/adapters/plugins.mjs`)
- Built-in `KNOWN_AGENTS` (`claude-code`, `codex`, `grok`, `antigravity`) remains unchanged by default. Passing `--plugins gemini-cli` (or `start({ plugins: ['gemini-cli'] })`) merges validated plug-in descriptors (`validatePluginDescriptor`) onto the adapter map and accepts `--gemini-cli-root <dir>` (default `~/.gemini/tmp`).

## 9. First-run page (launch readiness `v0.12.0`, `GLO-1248`: D6, D8, D9, D10)

What a first-time visitor's page does before any setting is saved. All of it is page behaviour (`public/`): the wire
format, the Store and the routes are unchanged.

### 9.1 Empty live office: the demo under a banner (D6, `public/js/empty-state.js`)
- Scope: live mode only (the page is served from loopback and the URL has neither `#demo` nor a bench request).
  `#demo`, a page that is not on loopback (the hosted demo, an artifact), and a loopback page whose first `/events`
  connection never opens keep their behaviour: the demo source (`MockSource`) is the page's only source, there is no
  banner, and the speed buttons show. `#bench` keeps its own synthetic source (`BenchSource`, 8.1) and has no banner
  either.
- In live mode the `LiveSource` stays connected for the whole life of the page. The demo is an overlay: a second,
  short-lived `MockSource` that the first-run controller (`createFirstRun`) creates, ticks in the frame loop next to the
  live source and drops. Its events carry `demo: true` (a page-only mark, never on the wire).
- When it starts (`firstRunStep`, a pure function; phases `wait` -> `armed` -> `grace` -> `demo` -> `live`):
  1. the first complete snapshot of the page's life carries no `session` event (a snapshot with `partial: true` does
     not count; the server does not send `partial` today, the page only honours it);
  2. a `config` message says the server is not in replay mode (no `replay` key). The handshake sends the snapshot
     first and the config right after it, so the page decides at the config. Replay mode never shows the demo;
  3. 1.5 s of frames pass (`GRACE_S`) with still no `session`, live or in a snapshot. The server answers `/events`
     before its first rescan is over, so the first snapshot of a just-started server is empty for everybody; the grace
     time keeps a visitor who has sessions from seeing the demo flash by. A hidden tab runs no frames: there the demo
     starts when the tab is shown.
  A first snapshot that has a session, a `session` inside the grace time, or replay mode end the decision: the page is
  live for good and never shows the demo, also when the office empties later.
- While the demo runs: a banner (`#empty-banner`, `role="status"`, inside `#hud` so overlay mode hides it; it lets
  clicks through to the stage) reads `No agent session is running right now. Start Claude Code, Codex, Grok or
  Antigravity and it appears here. This is a demo.` or its Korean equivalent. The sentence names no time window (D21):
  the `activeMinutes` of the `config` message is not used by the page, and only the terminal line of section 6 names
  the `--active` window. The source chip shows the demo state whatever the connection does (its tooltip is
  the banner text; a lost connection still reaches the observe panel). An empty snapshot (a reconnect, a restarted
  server) is not handed to the office, because it would send the demo staff home. Live events that are not `session`
  pass to the office as usual (they belong to no character the page knows, so they wait in the inbox).
- When it stops: at the first `session` event from the live source, or the first snapshot that carries one. In this
  order: the demo source is dropped and the banner is hidden; an open plan drawer is closed (the `closeBoard` hook,
  `close()` of `public/js/board-detail.js`: during the demo every floor is a demo floor, so the drawer can only show
  one of them); the office is cleared through the reset path
  (`applySnapshot([], { reset: true })`: characters, boards, held events, tool texts); the empty demo floors are
  removed, all of them (`pruneEmptyFloors(0)`; everywhere else one empty floor is kept); the activity log is emptied;
  the chip goes back to the connection state; then the event or snapshot that caused the switch is applied. From then
  on the page is plain live mode.
- The page calls `/api/notify`, `/api/flywheel`, `/api/recap/review` and `/api/focus-terminal` only when its source
  is the `LiveSource` (`isLive`): never on the hosted page, with `#demo` or in `#bench`. The notification toggle there
  only saves the browser-side choice, and the focus button and the `T` key show the usual "not found" bubble without a
  request. The first-run demo does count as live (the server is there), but its sessions are not the server's: its
  `demo: true` events are never announced by the browser notification fallback, and a session whose events carry
  that mark is never sent to `/api/recap/review` or `/api/focus-terminal` (`public/js/agent-extras.js` remembers the
  marked ids; a `session` event without the mark makes an id a real session again).
  `test/demo-api-gate.test.mjs` checks both kinds of demo with a recording fetch.

### 9.2 Language (D8)
- The UI language is, in this order: `?lang=` (`en` is English; any other value is Korean, as before), the saved
  choice (`lang` in the `office-sim:v1` preferences, written when the language button is used), the browser locale.
  For the locale, `detectLang` returns `ko` only when the language subtag of `navigator.language` is `ko` (D22: the
  whole value, or the part before the first `-` or `_`, in any letter case: `ko`, `ko-KR`, `KO-kr`) and `en` for
  everything else, a missing locale included. Other subtags that merely begin with those letters (`kok-IN`, `kor`)
  are not Korean.
- `public/office.html` carries English text and English `aria-label`s, and the server wraps it in `lang="en"`
  (section 6), so the page reads as English before scripts run and for every non-Korean visitor. The exception is the
  observe panel (`#observe`, `#toggle-observe`, 6.2), which starts hidden and is Korean only.
- Once scripts run: `hud.js` rewrites the visible text in the chosen language as before, and
  `public/js/static-text.js` sets the `aria-label`s (`STATIC_TEXT`, Korean and English for each) and `<html lang>`, at
  start and after every use of the language button.
- The inline script of `office.html` (the boot line and the message shown when the 3D engine has not loaded after 9 s)
  picks its language by the same order and the same subtag rule, since no module has run at that point. It runs
  inside one function and leaves no global variable. Its 9 s message asks for a reload and names no network: the 3D
  engine is served by the page's own origin (`public/vendor/`, section 6).

### 9.3 Sound (D9)
- Sound starts off. It is on at page load only when the saved preference says so (`soundOn: true` in `office-sim:v1`,
  written by the sound button or by choosing a voice) and the voice is not `mute` (`soundPrefOn` in
  `public/js/sound.js`). The button in `office.html` starts unpressed and reads `Muted`.

### 9.4 Maintainer tools behind labs (D10, `public/js/labs.js`)
- Labs is on for a page load when the URL has `?labs=1` (also `true`, `on`) or the saved preference `labs: true` exists
  in `office-sim:v1`. `?labs=1` saves it; `?labs=0` (also `false`, `off`) removes it; any other value is ignored. It is
  resolved once, before the Hud reads the preferences, and sets the class `labs` on `<body>`.
- With labs off: the Flywheel button is hidden and its `Y` shortcut does nothing; the RCI meter and Lens selector pill
  is hidden and its `V` shortcut does nothing; the tail-interval input is hidden (`body:not(.labs)` in `office.html`);
  and the page sends no request to `/api/flywheel` (not the scan at load, not from the flywheel conveyor). The features
  are still in the page: labs only shows them. The `Tune` button (the secondary appearance and camera controls) is not
  a maintainer tool and always shows; its tooltip names the tail-interval control only with labs on (D24:
  `moreTitleLabs` / `moreTitle` in `SIM_OVERLAYS_TEXT`). The lens labels name no cost in either language (the second
  lens is `2: Heatmap` / `2: 열지도`: it colours a room by the context estimate of section 10 and by how many
  characters are in it).
- With labs on, everything behaves as before, except that `/api/flywheel` also needs live mode (9.1).

### 9.5 Characters that wait on you: the tab title and one chip (W7, `public/js/needs-you.js`)
- What is counted: the characters that have an ask nobody answered yet. The page keeps, per character, a map from
  tool id to the task it became (`pending`, `public/js/agent.js`); a character counts when one of those tasks is an
  ask (`kind: 'ask'`) that is not answered (`waitsOnHuman`). That covers a question and a plan approval
  (`AskUserQuestion`, `ExitPlanMode`, and whatever else a `tool_start` sends to the room `desk`), a permission wait
  known in replay mode (`awaitsApproval`, section 7) and an open live `tool_wait` (7.1, 7.2). Limit: a Claude Code
  permission wait (7.2) has no end of its own, because no hook reports an allow, so after the prompt was allowed the
  character stays counted until that tool ends (or until the page closes the ask at a new prompt, the turn end or
  the session end, 7.2 End of a wait); for a long-running tool the count overstates for that long. It is counted from
  the moment the event arrives, not from the moment the character reaches the desk: walking needs frames, and a
  hidden tab runs none. A character is counted once, however many asks it has.
- What is not counted: a character of the first-run demo (9.1). The module keeps the ids whose events carry `demo:
  true`, by the rule of 9.1 (a `session` event without the mark makes an id real again), so a question that is part
  of that demo never shows as waiting. A character the LLM filter hides is not counted either, like in the floor
  buttons. Everything else the page shows counts, also the characters of the stand-alone demo (`#demo`, the hosted
  page), of replay mode and of `#bench`: there the count describes the scene on the page.
- The tab title: `document.title` is `(N) Office Sim` while N characters wait and `Office Sim` (what `office.html`
  starts with) at zero (`needsYouTitle`). The title is not translated.
- The chip: one `<button id="needs-you" class="chip">`, made by the module and placed right after the source chip
  (`office.html` has no markup for it). It is hidden at zero. Its label is `Needs you N` / `확인 필요 N`, and its
  tooltip and `aria-label` say in the same language that N characters wait for an answer and that a click goes
  through them (`needsYouText`). A click selects the next waiting character (`nextWaiting`): the one after the
  selected character in the list, around its end, or the first one when the selection is elsewhere. The list is
  ordered by floor, then by arrival. The floor is focused first when the character is on another one or the page is
  in overview, and the camera follows the character, as after a click on a notification. The selection is silent:
  the character is not petted, because that would replace its question bubble.
- When it is refreshed: after every office event and every applied snapshot (once per burst, in a microtask, so
  also in a hidden tab), at a click on the language button, and once a second for what changes without an event
  (the LLM filter). Nothing is sent to the server and nothing is saved.
- `test/needs-you.test.mjs` checks the pure functions and, with the real `Office` and `Agent` classes and a fake
  document, the count through questions, plan approvals, live waits, their ends, snapshots and demo events.

### 9.6 The mini window (W9, D29 to D31, `public/js/pip.js`)
A small window that stays on top of other applications and shows the office while the person works elsewhere. It is
a Document Picture-in-Picture window. All of it is page behaviour: no route, no event and no stored value belongs to
it.

- Support check (D29): the page offers it only when its window has `documentPictureInPicture` with a
  `requestWindow` function (`pipSupported`). That is desktop Chromium (Chrome, Edge). Elsewhere (Safari, Firefox,
  mobile browsers) `installPip` returns `null` and adds nothing to the page: no control, no style, no listener.
- The control: one `<button id="pip-open" class="chip">`, made by the module and placed after the needs-you chip
  (after the source chip when that chip is missing); `office.html` has no markup for it. Its label is `Mini window` /
  `미니 창`, and its tooltip and `aria-label` say in the same language what it does (`pipText`). A click on the
  language button relabels it, the placeholder and the mini window.
- Opening: the click handler calls `documentPictureInPicture.requestWindow({ width: 420, height: 300 })` at once
  (the browser wants a user gesture; it may give another size, and it may remember the size the person chose
  before). Nothing on the page changes before the window exists. When the request is refused or throws (Chrome
  refuses one made without a user gesture with `NotAllowedError`), the page stays exactly as it was and no rejection
  is left unhandled. A click while the request is pending, or while the mini window is open, does nothing.
- What moves (D30): the stage's canvas and its labels element (`stage.renderer.domElement`,
  `stage.labels.domElement`) are moved, as nodes, into the mini window's document, canvas first. The renderer, its
  WebGL context and the listeners on the canvas are the same objects as before. They sit in a `<div id="stage">` of
  that document, which takes the `role` and `aria-label` of the tab's stage.
  - Styles: every `<style>` element and every `<link rel="stylesheet">` the page has at that moment is made again
    in the mini window's document, in order (the rules this module added for the tab are left out), followed by the
    mini window's own rules. Styles the page adds later are not copied.
  - Root attributes: `lang` and `data-theme` of `<html>` are copied, and a `MutationObserver` on the tab's root
    keeps them in step while the window is open; an attribute that is removed (lighting `Auto` removes
    `data-theme`) is removed there too.
  - The tab: a placeholder (`<div id="pip-placeholder">`) is put right after `#stage`, in the middle of the page,
    with one sentence (`The office is in the mini window.` / `사무실은 지금 미니 창에 있어요.`) and one button
    (`Bring it back here` / `여기로 가져오기`). It is outside `#stage` because that element has `role="img"`. It is
    part of the stage layer: a panel of the HUD that is open over the middle of the page covers it, as it would
    cover the stage.
- The line of the mini window (D31): under the stage, one line of fixed height with the waiting count and one
  button. The count is the text of the needs-you chip (`needsYouText`: `Needs you N` / `확인 필요 N`; the chip's
  tooltip is not copied, because it promises a click and this text is no button) for the list `installNeedsYou`
  keeps (9.5), and it is hidden at zero. The button is `Back to
  tab` / `탭으로 돌아가기`. The window's title is the tab's title, count included.
- Size: `stage.setSizeSource(fn)` (`public/js/scene.js`) makes `stage.resize()` take the size from `fn` instead of
  from the stage's host element; a source that is missing or gives zero falls back to the host. While the window is
  open the source is the box above the line, so every resize (the one at opening, the mini window's `resize`
  event, and the one inside `Office.layout()`) fits the mini window. After a resize at opening, at a `resize` event
  and at closing, the stage is drawn once at the new size, because a resize empties the canvas and the next frame
  that runs `step` may be several frames away. Closing clears the source: the stage has the size of the tab again.
- Frames (D30): `main.js` runs its one frame loop through `createFrameLoop(step)`. The loop asks one window at a
  time for an animation frame: the tab's, and the mini window's while that window is open, so that the stage does
  not depend on the tab's frames (a browser gives a hidden tab none). `loop.use(window, minMs, each)` cancels the
  pending frame of the old window and asks the new one; a callback of an earlier request does nothing and asks for
  nothing, so there is one chain of frames at any time, also after open, close and open again.
  - Rate: in the tab every frame runs `step`. In the mini window `step` runs at most 30 times a second
    (`FRAME_CAP_MS` = 1000 / 30, `frameStep`): a frame runs when it comes no more than `FRAME_SLACK_MS` (2 ms)
    before the time the next one is due; that time then moves on by 1000 / 30 ms from itself or from the frame,
    whichever is later. So over time there is at most one step per 1/30 s: every second frame on a 60 Hz display,
    every fourth at 120 Hz, every frame at 30 Hz or below. The first frame after a change of window runs at once.
  - Time step: `dt` is the real time since the frame that last ran `step` (skipped frames are not lost), never
    negative and at most `MAX_DT_S` (0.1 s), as before. A window's frame times count from the start of its own
    document, so the loop moves them onto the tab's clock with the offset it sees at the first frame of that
    window; `dt` is never a difference of two clocks.
  - After every frame of the mini window that ran `step`, the title, the line and the floor rule below are checked.
- One floor (D31): at opening the module remembers whether the office was in overview, and which floor was focused
  (the floor itself, so a floor whose number changes meanwhile is found again; when it is gone, its old number is
  used). If the office was in overview, the focused floor is shown instead. At opening, and after that whenever
  the list of waiting characters changes: when characters wait and none of them is on the shown floor, the floor of
  the first one in the list is focused (`floorToShow`; the list is ordered by floor, then arrival). A floor the
  person picks by hand stays until the list changes again; the module does not hold the view between changes.
- Closing (D30), three ways with one result (`restore`): the mini window's `Back to tab` button (it also asks the
  browser to bring the tab forward), the placeholder's button, and the window's own close button or the browser's
  return control (the `pagehide` event of the mini window). Each puts the labels element and the canvas back into
  `#stage`, canvas first and before whatever followed them there, removes the placeholder, removes the listeners
  and the observer, takes the `dragging` class off the canvas, clears the size source, moves the loop back to the
  tab at full rate, and restores the remembered view (`Office.focus` is called only for what differs). A second
  close does nothing.
- Input: the module adds no input handling. Orbit, zoom, selection and the plan board keep working through the
  listeners that are on the canvas already, and their events come from the mini window's document; what they open
  (the inspector, the plan drawer) opens in the tab. One listener is the module's own: `main.js` ends the drag
  cursor (the canvas's `dragging` class) at a `pointerup` on the tab's window, which a `pointerup` inside the mini
  window does not reach, so the module removes the class at a `pointerup` on the mini window, and again at closing.
  Known limit: when the mini window closes while a pointer is still held down on the canvas (a second input device,
  or the keyboard on `Back to tab` during a drag), no `pointerup` reaches the orbit controls; back in the tab the
  view then follows the mouse until the next click on the stage.
- Labels: the room signs (`.sign`) are hidden in the mini window, where they would cover most of a small floor;
  name tags and bubbles stay (D32).
- What it never does: it sends nothing to the server, stores nothing (no preference is saved, the next page load
  starts without a mini window), contacts no origin, and changes nothing under `src/`, `bin/` or `scripts/`.
- Not covered: the opt-in WebGPU renderer (8.1) was not tried in a mini window. A tab that the browser reports as
  hidden while its mini window is open was not observed either: with another tab in front and with the browser
  window minimised, Chrome 157 under automation kept reporting the tab as visible (`step` went on at 30 a second in
  both cases).
- `test/pip.test.mjs` (the control, opening, the refusals, the three ways to close, the floor rule, language,
  theme, size) and `test/pip-frames.test.mjs` (the cap as a pure function, the loop on stub windows, the size
  source of `scene.js`, the wiring in `main.js`) use stub documents and a stub `documentPictureInPicture`
  (`test/fixtures/pip-dom.mjs`); no browser runs in the suite.

## 10. Estimated context and token figures (launch readiness `v0.12.0`, D11)

- No cost. Office Sim shows and returns no cost, price or currency figure: not in the inspector, not in the recap
  Markdown, not in `/api/recap` (no `estimatedCostUsd`, removed in `v0.12.0`). `src/session-recap.mjs` and
  `public/js/agent-extras.js` hold no price constant.
- The figures that stay are estimates, not readings. No wire event carries the usage a model reports (section 2), so
  the server (`SessionRecapTracker`) and the page (`applyEventToMetrics`) each add a fixed amount per event they see:
  `prompt` 650 tokens (input), `thinking` 450 (output), `say` 1.5 tokens per character of the event text with a floor of
  80 (output), `tool_start` 900 (input). Every amount is also added to the context estimate, which stops at the window
  and is multiplied by 0.35 at a `system` event of kind `compact` (that factor is part of the estimate only: the
  toast a character shows at a compaction, `Context compacted` / `기억 압축 완료`, states no percentage, D24). The
  window is 200,000 tokens for every agent and model (`DEFAULT_CONTEXT_WINDOW`, `DEFAULT_CONTEXT_LIMIT`). The two
  counts are independent (the page counts in the browser, per page load; the server counts the events of its Store),
  so they need not agree.
- `GET /api/recap?sessionId=<id>` answers `200` with `{ sessionId, agent, title, projectLabel, branch, worktree,
  durationSec, turns, compactions, apiErrors, toolCalls, toolErrors, toolCounts, filesTouched, contextTokens,
  contextWindow, contextOccupancyPct, estimatedInputTokens, estimatedOutputTokens, unreviewedDone, ended, markdown }`
  (`404` `{ error: 'session not found' }` for an id it has not seen); without `sessionId` it answers
  `{ sessions: [ ... ] }` with the same objects. `contextTokens`, `contextOccupancyPct`, `estimatedInputTokens` and
  `estimatedOutputTokens` are the estimates above. `markdown` names them `Context Fuel (est.)` and `Tokens (est.)`.
- The page says "estimate" wherever it puts a label on these figures, in Korean and English (`EXTRAS_TEXT`): the
  inspector rows `Context Fuel (est.)` / `컨텍스트 연료 (추정)` and `Tokens (est.)` / `토큰 (추정)` (`data-row`
  `contextFuel` and `estTokens`; their values start with `~`, and their tooltip says the number comes from event counts,
  not from the model), the tooltip of the recap button, and the two Markdown lines of the recap card, which are English
  like the rest of that card. The ring under a character has no text: its colour is green below 60% of the estimate,
  amber from 60% and red from 80% (`computeContextFuelColor`).
- `test/honest-numbers.test.mjs` checks the absent cost fields and constants, the labels in both languages, the
  inspector rows and the README wording; `test/p1-p4-roadmap.test.mjs` checks `/api/recap` in both forms.

## 11. Optional Fleet transport

[Enrollment and removal](FLEET.md) require explicit `--fleet-config <file>` on a live instance. Demo and replay cannot be combined with that flag. Without it there is no peer listener, fetch or aggregate route. Fleet configuration adds `fleet: true` to live config messages. The existing local session wire format and action routes remain unchanged.

- Only the guarded local server returns `GET /api/fleet/v1` with `{machines}`. Its first element is local. Each other element has the configured id, status, age since last success in milliseconds or null, optional generation and sessions. Reads initiate asynchronous peer refreshes, shared between tabs. The browser polls every two seconds. A first read may report connecting. A peer read has a 1.5 second deadline and retry backoff. After ten seconds a previous report expires. Denial, invalid data and incomplete reports clear sessions immediately upon processing.
- Only the separate IPv4 loopback exporter returns `GET /v1/snapshot` with a bearer read key. Its default port is 4748. Serve forwards HTTPS 8443 to this listener. A viewer connects to the configured Tailscale IPv4 address and verifies the matching full DNS name. Up to 16 peers and 16 distinct reader keys are allowed. The transport follows no redirects.
- A source exports only local state as `{version:1,id,generation,seq,complete,sessions}`. Generation, session and unmapped project identifiers are random-key HMACs truncated to 24 hex digits. Explicitly mapped roots use a shared random 24-hex project ID, stable across source restarts and visible to authorized readers. Consumers scope session and parent IDs by machine and generation. Only IDs recognized by the viewer's sharedProjects map use a shared floor. The guarded aggregate can add a viewer-local sharedLabel to a session and badge to a machine. Neither field appears on the peer wire. Each report replaces one machine's data. Sequence numbers increase per sample. No cumulative report is added to another. Limit 500 sessions and 512 KiB per peer response.
- The only session fields are `id, parent, sub, project, label, agent, age, wait, open, last, calls, input, output`. Age is elapsed milliseconds or null. Wait is question, permission, plan or null. Last is a fixed tool category or null. Counters may be null. Labels are filtered project basenames or configured aliases. Adapters can observe initial replay events for the local fleet estimator without publishing them to the session stream. The estimate uses section 10 weights and covers currently represented sessions. Fleet has no historical billing record or remote action channel.
