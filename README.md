# ResearchMind

A second brain built around a real Obsidian vault. You write and browse in
Obsidian; **ResearchMind** reads the same Markdown files, builds a knowledge
graph out of your `[[links]]` and `#tags`, and serves it to Claude (or any MCP
client) so your AI tools can search, connect and add to your notes.

```
Obsidian (write, browse, graph view)       Claude Code / other MCP clients
             │ plain .md files                          │ MCP (stdio)
             ▼                                          ▼
   ┌──────────────────────── ResearchMind ───────────────────────┐
   │ notes.py   parse frontmatter, [[wikilinks]], #tags          │
   │ index.py   SQLite index + full-text search (incremental)    │
   │ graph.py   knowledge graph: related notes, paths, islands   │
   │ brain.py   ties it together; safe writes (never overwrites) │
   │ server.py  MCP tools          cli.py  same from the shell   │
   └─────────────────────────────────────────────────────────────┘
```

Works with any Obsidian vault; `vault/` here is an empty starter.

## Setup

```bash
cd ResearchMind
uv sync                       # install into .venv
uv run pytest                 # run the tests
```

Open `vault/` in Obsidian: **Open folder as vault → ResearchMind/vault**.

## Use it from the shell

```bash
uv run researchmind overview                  # hubs, tags, wanted notes, orphans
uv run researchmind search spectral radius
uv run researchmind read "Muon Optimizer"
uv run researchmind related "Spectral Radius"
uv run researchmind path "Muon Optimizer" "Looped Models"
uv run researchmind log "finished reading chapter 2"
```

Point it at another vault with `--vault PATH` or `RESEARCHMIND_VAULT=PATH`.

## Connect it to Claude Code

```bash
claude mcp add --scope user researchmind -- uv --directory /path/to/ResearchMind run researchmind serve
```

Then, in any Claude Code session, ask things like *"what do my notes say about
spectral radius?"* or *"log that I fixed the PDF reader"*.

| Tool | What it does |
|---|---|
| `search_notes` | Full-text search (titles, aliases and tags rank highest; partial words match) |
| `read_note` | A note with its tags, outgoing links and backlinks |
| `related_notes` | Most connected notes, each with the reasons |
| `find_connection` | Shortest chain of links between two notes |
| `list_notes` | Recently edited notes, by folder or tag |
| `vault_overview` | Hubs, tags, wanted (linked but unwritten) notes, orphans, clusters |
| `create_note` | New note (in `Inbox/` by default); never overwrites |
| `append_to_note` | Add to the end of a note |
| `log_to_daily` | Timestamped line under `## Log` in `Daily/YYYY-MM-DD.md` |

Every tool call first re-reads any file changed since the last call, so edits
made in Obsidian show up immediately. The index lives in
`vault/.researchmind/` (ignored by Obsidian and git) and can be deleted at any
time; it rebuilds itself.

## Web app (`web/`, deploys to Vercel)

An Obsidian-style site for the vault: file explorer, rendered notes (wikilinks,
tags, LaTeX) with backlinks and related notes, an interactive graph, search, a
timeline, a Ctrl+K switcher, and **Ask** — Gemini or Claude answers from your notes
(Graph RAG: search hits plus their graph neighbours) and cites them as links.

Vercel can't see your laptop, so the site runs on a snapshot:
`researchmind export` writes `web/data/brain.json`, and a deploy uploads it.

```bash
cd ResearchMind/web
npm install
cp .env.example .env.local    # add OPENROUTER_API_KEY (SITE_PASSWORD optional locally)
npm run sync && npm run dev   # http://localhost:3000
npm run deploy                # sync + vercel deploy --prod
```

In Vercel → Settings → Environment Variables set **`SITE_PASSWORD`** and one AI
key (see `web/.env.example`). The whole site sits behind that password, and in
production it refuses to serve anything if `SITE_PASSWORD` is missing.
`brain.json` holds every note, so it is git-ignored and only ever goes to your
own Vercel project.

Ask picks its model from the environment:

| Set | Ask uses |
|---|---|
| `OPENROUTER_API_KEY` | your pick of OpenRouter models (GPT-OSS, Nemotron, …), chosen per question |
| `GEMINI_API_KEY` | `gemini-flash-latest` (free tier; override with `GEMINI_MODEL`). Free-tier prompts may be used by Google to improve its products. |
| `ANTHROPIC_API_KEY` | `claude-opus-5-5`, adaptive thinking, server-side fallback (paid API credit; not covered by a Claude Pro plan) |
| both | Gemini, unless `AI_PROVIDER=claude` |
| neither | Ask is hidden; everything else works |

Env vars are read at build time for the pages, so redeploy after changing them.
For free, private questions about the vault, use the MCP server from Claude Code.

## Papers → knowledge graph (`/papers`)

Drop a research paper (PDF, .txt or .md) on the **Papers** page. The PDF is read to text in the
browser, then an OpenRouter model maps it into the vault:

- a **paper note** (`Papers/<Title>/<Title>.md`): summary, structure, key ideas by kind, how the
  ideas fit together, questions to check your understanding, key references
- one note per **section** (`Papers/<Title>/Sections/`)
- one note per **concept** in a shared `Concepts/` folder, so papers that use the same idea meet
  in the graph; concepts you already have notes for (e.g. *Spectral Radius*) link to those instead
- cited papers become unwritten notes, and turn into real links if you upload them later

Everything shows up at once in the file tree, graph, search, timeline and Ask. Remove a paper
from its note (**Remove paper**).

| Model (OpenRouter id) | Notes |
|---|---|
| `openai/gpt-oss-120b:free` | default; good balance |
| `nvidia/nemotron-3-ultra-550b-a55b:free` | largest; slower; NVIDIA logs free-endpoint prompts |
| `openai/gpt-oss-20b:free` | fastest; fine for short papers |
| the same ids without `:free` | paid, higher rate limits |

Long papers are cut to their first 120,000 characters (about 30k tokens). Scanned PDFs have no
text layer, so they can't be read.

**Setup:** set `OPENROUTER_API_KEY`. Locally, papers are saved to `web/data/papers/` (git-ignored).
On Vercel, add **Storage → Upstash for Redis** (free) to the project; it sets `KV_REST_API_URL`
and `KV_REST_API_TOKEN`. Pages now render per request so new papers appear without a redeploy;
the vault itself still comes from the `brain.json` snapshot (`npm run sync`).

## Connect AI (`/connect`): visitors use their own accounts

Anyone signed in to the site can bring their own AI, so questions and paper maps run on **their**
tokens instead of yours:

- **Sign in with OpenRouter**: one click (OAuth PKCE); OpenRouter creates a key on their account
  for this site. Unlocks GPT-OSS 120B/20B, Nemotron 3 Ultra (free versions included) and Claude via OpenRouter.
- **Paste an OpenRouter key** (`sk-or-…`) instead, if they prefer.
- **Paste a Claude API key** (`sk-ant-…`, from the Claude Console) for Claude Sonnet 5.5 / Opus 5.5
  directly. A Claude Pro/Max subscription doesn't include API use.

Keys stay in the visitor's browser (localStorage) and go to this server with each request in a
header; the server uses them for that one call and never stores them. Their key wins over the
site's; with no key of their own, the site's `OPENROUTER_API_KEY` / `ANTHROPIC_API_KEY` is used
(only for the models in `OPENROUTER_MODELS`). Effort: Low · Medium · High · Extra (Extra = Claude
`xhigh`, or OpenRouter `high` with twice the tokens).

## Deploy publicly on Vercel (`PUBLIC_MODE=1`)

Public mode is for sharing ResearchMind with anyone: **no site password, no personal vault**
(it starts empty), and **each visitor's papers are private to their browser** (a random cookie;
kept 90 days after their last upload). Visitors bring their own AI on `/connect`, so you pay nothing.

```bash
cd ResearchMind/web
npm install
npx vercel login              # opens the browser
npx vercel link               # create a project, e.g. "researchmind"
```

Then in the Vercel dashboard for that project:

1. **Storage → Upstash for Redis → Create / Connect** (free plan) and connect it to the project.
   It adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
2. **Settings → Environment Variables**: add `PUBLIC_MODE` = `1` (Production).
   Don't set `OPENROUTER_API_KEY` unless you want to pay for visitors who haven't connected.

```bash
npx vercel deploy --prod      # not `npm run deploy`: public mode doesn't need the vault sync
```

Open the URL → **Connect AI** → **Sign in with OpenRouter** → upload a paper.
Your private, password-protected site still works as before (`npm run deploy` without `PUBLIC_MODE`).

## Vault layout

| Folder | For |
|---|---|
| `Home.md` | Start page, links to everything |
| `Inbox/` | Quick captures; notes Claude creates land here |
| `Daily/` | One note per day: plan, log, notes |
| `Projects/` | One note per project |
| `Learning/` | Study notes |
| `Templates/` | Obsidian templates (Daily, Note) |

## Roadmap

- [x] **Phase 1** — index, knowledge graph, MCP server, CLI
- [ ] **Phase 2** — capture daemon: Claude Code sessions, git commits, shell history → daily notes
- [x] **Phase 3** — Graph RAG "ask your brain" + web app on Vercel (Ask · Graph · Search · Timeline)
- [x] **Phase 4a** — paper upload → knowledge graph (OpenRouter: Nemotron, GPT-OSS)
- [ ] **Phase 4b** — semantic search, recommendations
