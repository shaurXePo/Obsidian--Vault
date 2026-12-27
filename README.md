<div align="center">

# 🧠 ResearchMind

### Drop in a research paper. Get back a map of its ideas.

*What if every paper you read became part of one connected brain, and you could ask it anything?*

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/python-3.11+-3776AB?logo=python&logoColor=white)
![Obsidian](https://img.shields.io/badge/vault-Obsidian-7C3AED?logo=obsidian&logoColor=white)
![MCP](https://img.shields.io/badge/Claude-MCP%20server-D97757)
![OpenRouter](https://img.shields.io/badge/AI-OpenRouter%20·%20Claude-6467F2)
![Vercel](https://img.shields.io/badge/deploy-Vercel-000000?logo=vercel&logoColor=white)

✨ [At a glance](#-at-a-glance) · 🚀 [Quick start](#-quick-start) · 📄 [Papers → graph](#-papers--knowledge-graph) · 🤖 [AI models](#-ai-models--connect-your-own) · 🔌 [Claude MCP](#-use-it-from-claude-code-mcp) · 🚢 [Deploy](#-deploy-on-vercel) · 🧭 [Roadmap](#-roadmap)

</div>

---

<p align="center">
  <img src="docs/home.jpg" alt="ResearchMind dashboard: glass panels over an animated 3D brain where your ideas light up" width="100%">
  <br><sub>The dashboard: your papers' ideas light up on a slowly turning 3D brain (drag to rotate). Shown with the example paper <i>Universal Transformers</i> (2019).</sub>
</p>

## ✨ At a glance

ResearchMind is an **Obsidian-style second brain** in the browser. Upload a paper and an AI model splits it
into **linked notes** (one for the paper, one per section, one per key idea) and joins them to everything
already in your vault. Ideas shared by several papers become shared notes, so papers find each other in the graph.

| | |
|---|---|
| 📄 **Paper → notes** | PDF, `.txt` or `.md`. Read in the browser, mapped by AI into a paper note, section notes and concept notes |
| 🌌 **3D brain dashboard** | Glass panels over an animated neural-cloud brain; your most connected ideas light up on it |
| 🕸️ **Knowledge graph** | Interactive force graph of notes, unwritten ideas and tags; hover to light up a neighbourhood |
| 🔗 **Links like Obsidian** | `[[wikilinks]]`, `#tags`, backlinks, an outline, and *related notes* ranked with the reasons |
| 🤖 **Ask (Graph RAG)** | Answers from your notes plus their graph neighbours, cited as clickable `[[links]]` |
| 🎛️ **Model + effort** | 9 free OpenRouter models + every new free one · paid GPT-OSS, DeepSeek, Kimi, Qwen, Ergo, Claude · Ollama (your computer or cloud) · every Hugging Face Inference Providers model · automatic backup · effort Low · Medium · High · Extra |
| 🔑 **Bring your own AI** | Visitors *Sign in with OpenRouter* or add a Claude API key, so it runs on their tokens |
| 🔍 **Search & timeline** | BM25 full-text search with prefix matching · day-by-day timeline · `Ctrl K` quick switcher |
| 🧩 **Claude MCP server** | The same vault as tools for Claude Code: search, read, related, path-finding, safe writes |
| 🌍 **Public mode** | No password, empty vault, each visitor's papers kept private to their browser |

<p align="center">
  <img src="docs/paper-note.jpg" alt="A mapped paper: summary, sections, key ideas, backlinks" width="49%">
  <img src="docs/graph.jpg" alt="Knowledge graph of a mapped paper" width="49%">
  <img src="docs/papers.jpg" alt="Papers page: upload, model and effort" width="49%">
  <img src="docs/ask.jpg" alt="Ask: model picker and effort levels" width="49%">
  <br><sub>A mapped paper · its knowledge graph · upload with model + effort · Ask with model + effort</sub>
</p>

## 🚀 Quick start

```bash
git clone https://github.com/shaurXePo/Obsidian--Vault ResearchMind
cd ResearchMind/web
npm install
cp .env.example .env.local     # optional: OPENROUTER_API_KEY, SITE_PASSWORD …
npm run dev                    # http://localhost:3000
```

Open **Connect AI** (⚿), click **Sign in with OpenRouter**, then **Papers** (▤) → drop a PDF → **Map this paper**.
Locally, papers are saved to `web/data/papers/` (git-ignored).

<details>
<summary><b>Python side: index, CLI and MCP server</b></summary>

```bash
uv sync                       # install into .venv
uv run pytest                 # run the tests
uv run researchmind overview  # hubs, tags, wanted notes, orphans
uv run researchmind search attention
uv run researchmind related "Home"
uv run researchmind log "finished reading chapter 2"
```

Open `vault/` in Obsidian (**Open folder as vault**). Point the tools at another vault with
`--vault PATH` or `RESEARCHMIND_VAULT=PATH`. `uv run researchmind export` writes `web/data/brain.json`,
the snapshot the web app shows in private mode (`npm run sync` does the same).

</details>

## 📄 Papers → knowledge graph

```
 PDF ──► text (pdf.js, in the browser) ──► AI model ──► JSON ──► notes + links ──► graph
                                            ▲
                     the vault's note titles, so ideas you already have get linked, not duplicated
```

Each paper becomes:

- 📘 **a paper note** `Papers/<Title>/<Title>.md`: TL;DR, summary, structure, key ideas by kind, how the ideas fit together, self-test questions, key references
- 📑 **section notes** `Papers/<Title>/Sections/`, with previous / next links
- 💡 **concept notes** in a shared `Concepts/` folder: two papers that use the same idea meet there
- 👻 **cited papers** as *unwritten* notes, which turn into real links when you upload them later

Long papers are read up to their first 120,000 characters (about 30k tokens). Scanned PDFs have no text layer, so they can't be read.

## 🤖 AI models & connect your own

**Free on OpenRouter** (no credit needed; rate limited, and some providers log free-endpoint prompts):

| Model | id | Notes |
|---|---|---|
| Nemotron 3 Ultra 550B | `nvidia/nemotron-3-ultra-550b-a55b:free` | default · largest · 1M context |
| Muse Glimmer 1.5 30B (Meta) | `meta/muse-glimmer-1.5:free` | best free model under 100B · dense 30B · 1M context |
| GLM 5.3 | `z-ai/glm-5.3:free` | strong all-rounder · 1M context |
| Nemotron 3.5 Super | `nvidia/nemotron-3.5-super-vl:free` | 1M context |
| Gemma 4 31B / 26B A4B | `google/gemma-4-31b-it:free`, `google/gemma-4-26b-a4b-it:free` | Google's open models · 26B is fast |
| INTELLECT-4 | `prime-intellect/intellect-4:free` | 1M context |
| Nemotron 3.5 Lightning · Nemotron 3 Nano 30B | `…-lightning:free`, `…-nano-omni-30b-a3b-reasoning:free` | fast, for short papers |
| Flint 1.1 40B | `recursive/flint-v1.1:free` | 2.5B active · fast · 262K context |
| Auto | `openrouter/free` | OpenRouter picks whichever free model is up |
| **+ every other free model** | live from OpenRouter's catalogue | appears in the picker by itself, refreshed every 6 h |

**Paid on OpenRouter** (needs the visitor's own OpenRouter account): GPT-OSS 120B / 20B, Nemotron 3 Ultra,
Muse Glimmer 1.5, Inkling 2 Mini, Amazon Ergo, Amazon Nova 2 Lite, Claude Sonnet / Opus 5.5, and the Chinese families:

| Family | Developer | Models in the picker |
|---|---|---|
| Qwen | Alibaba | Qwen 4 Max · Qwen 3.8 Max · 3.8 Max Prime · Qwen 4 35B A3B · Qwen 3.8 27B |
| DeepSeek | DeepSeek | V4 Pro · V4.1 Flash (Dec) · V4 Flash · V3.2 · R1 |
| Kimi | Moonshot AI | K3.1 Pro · K3 · K3.2 Flash · K2.7 Code · K2.6 |
| GLM | Z.ai (Zhipu) | GLM 5.4 · 5.3 · 5.2 · 5 (5.3 also free) |
| Hunyuan | Tencent | Hy4 · Hy4 Preview |
| MiniMax | MiniMax | M3 · M3.1 Flash |
| Step | StepFun | Step 5 Preview |

(OpenRouter withdrew free GPT-OSS 120B and 20B in late 2026; the paid ones still work.)

**🛟 Automatic backup:** if the chosen model is down, rate limited or withdrawn before it starts answering,
the next free model takes over (up to 4 tries, ending with `openrouter/free`) and the page says which one answered.
Backups are always free models, so a fallback never costs money.

**🦙 Ollama:**

| Where | Cost | How |
|---|---|---|
| **On your computer** | free, private | Install Ollama, `ollama pull qwen4:35b-a3b` (≈24 GB) or `gpt-oss:20b` (16 GB), start it with `OLLAMA_ORIGINS=<site address> ollama serve`, then **Connect** on `/connect`. The browser talks to your Ollama directly; the site only builds the prompt. Reads up to 60,000 characters of a paper (32k-token window). |
| **Ollama Cloud** | billed per token by Ollama | Paste an API key from ollama.com/settings/keys: GPT-OSS 120B, DeepSeek V4, Kimi K3, GLM 5.3, Nemotron 3 Ultra, Gemma 4 and the rest of Ollama's cloud list. |
| **Self-hosted site** | free | Running ResearchMind yourself? Set `OLLAMA_BASE_URL=http://localhost:11434/v1` and the server uses your Ollama for everyone. |

**🤗 Hugging Face:** every chat model that Hugging Face's [Inference Providers](https://huggingface.co/docs/inference-providers)
serve today (DeepSeek, Qwen, GLM, Kimi, Llama, Mistral, Gemma…), read live from `router.huggingface.co/v1/models`
and refreshed every 6 hours. Only models some provider runs are listed (the Hub's "Inference Available" filter);
the rest of the Hub's millions of models have nobody serving them. Paste a fine-grained token with
"Make calls to Inference Providers" on `/connect`. Billed to that Hugging Face account: PRO includes monthly credit,
free accounts need to buy credit. Effort maps to each model's own reasoning levels; if a model is down,
DeepSeek V4.1 Flash, then Qwen 4 35B, take over.

**Claude direct:** `claude-sonnet-5-5`, `claude-opus-5-5` with a Claude API key.
**Effort:** Low · Medium · High · Extra (Extra = Claude `xhigh`, or `high` with twice the token budget).

**🔑 Connect AI (`/connect`):** visitors bring their own account, so it runs on *their* tokens:

1. **Sign in with OpenRouter**: one click (OAuth PKCE); OpenRouter creates a key on their account. No key to copy.
2. **Paste an OpenRouter key** (`sk-or-…`) instead, if they prefer.
3. **Connect Ollama** on their own computer (free), or paste an **Ollama Cloud** key.
4. **Paste a Hugging Face token** (`hf_…`) for every model Hugging Face's Inference Providers serve.
5. **Paste a Claude API key** (`sk-ant-…`, from the Claude Console). A Claude Pro / Max plan doesn't include API use.

Keys stay in the visitor's browser and travel to the server only with each request; they're never stored.
The site's own `OPENROUTER_API_KEY` / `ANTHROPIC_API_KEY` / `OLLAMA_API_KEY` / `HF_TOKEN` is used only when a visitor hasn't connected anything,
and the site's OpenRouter key runs free models only unless you set `OPENROUTER_ALLOW_PAID=1`.

## 🔌 Use it from Claude Code (MCP)

```bash
claude mcp add --scope user researchmind -- uv --directory /path/to/ResearchMind run researchmind serve
```

Then ask Claude Code things like *"what do my notes say about attention?"* or *"log that I fixed the PDF reader"*.

| Tool | What it does |
|---|---|
| `search_notes` | Full-text search (titles, aliases and tags rank highest; partial words match) |
| `read_note` | A note with its tags, outgoing links and backlinks |
| `related_notes` | Most connected notes, each with the reasons |
| `find_connection` | Shortest chain of links between two notes |
| `list_notes` | Recently edited notes, by folder or tag |
| `vault_overview` | Hubs, tags, wanted (linked but unwritten) notes, orphans, clusters |
| `create_note` · `append_to_note` · `log_to_daily` | Safe writes: never overwrite |

Every call re-reads files changed since the last one, so edits made in Obsidian show up immediately.

## 🚢 Deploy on Vercel

**Public mode** (`PUBLIC_MODE=1`): no password, an empty vault, each visitor's papers private to their browser
(kept 90 days after their last upload). Visitors bring their own AI, so it costs you nothing.

1. Import this repo in Vercel and set **Root Directory** to `web`.
2. **Storage → Upstash for Redis** (free) → connect it to the project (adds `KV_REST_API_URL` / `KV_REST_API_TOKEN`).
3. **Environment Variables** → `PUBLIC_MODE` = `1`.
4. Deploy, open **Connect AI** → **Sign in with OpenRouter** → upload a paper.

**Private mode** (default): set `SITE_PASSWORD`; the site shows your own vault snapshot (`npm run deploy`
syncs it and deploys with the Vercel CLI). See [`web/.env.example`](web/.env.example) for every setting.

## 🧱 How it's built

```
   Obsidian (write, browse)                      Claude Code / MCP clients
          │ plain .md files                              │ MCP (stdio)
          ▼                                              ▼
 ┌─────────────────────────── ResearchMind (Python) ───────────────────────────┐
 │ notes.py  frontmatter, [[wikilinks]], #tags   index.py  SQLite + full text   │
 │ graph.py  knowledge graph, related notes      server.py MCP tools · cli.py   │
 └───────────────────────────── export → brain.json ───────────────────────────┘
                                       │
 ┌──────────────────────────── web/ (Next.js 16) ──────────────────────────────┐
 │ lib/graph.ts      the same graph logic in TypeScript, so papers merge live  │
 │ lib/paperNotes.ts paper → paper / section / concept notes                    │
 │ lib/ingest.ts     prompt + validation    lib/openrouter.ts · lib/claude.ts   │
 │ lib/papers.ts     Upstash Redis or local files   proxy.ts password / public  │
 └──────────────────────────────────────────────────────────────────────────────┘
```

| Folder | For |
|---|---|
| `vault/` | An empty starter vault: `Home.md`, `Inbox/`, `Daily/`, `Papers/`, `Concepts/`, `Templates/` |
| `src/researchmind/` | Python index, graph, CLI and MCP server |
| `tests/` | `pytest` suite for the Python side |
| `web/` | The Next.js app |

## 🧭 Roadmap

- [x] **Phase 1**: index, knowledge graph, MCP server, CLI
- [x] **Phase 2**: web app: notes, graph, search, timeline, Ask (Graph RAG)
- [x] **Phase 3**: paper upload → knowledge graph · OpenRouter models · effort levels · connect your own AI · public mode
- [x] **Phase 4**: live free-model list · automatic model backup · Ollama (local and cloud) · Hugging Face
- [ ] **Phase 4**: semantic search, figure and table extraction, reading recommendations

<div align="center"><sub>Built with Next.js, TypeScript, Python, NetworkX, SQLite FTS and Obsidian.</sub></div>
