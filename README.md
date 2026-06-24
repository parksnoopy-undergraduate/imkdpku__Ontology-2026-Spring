# 明清宫廷瓷器知识图谱

Static client-side app for extracting and viewing Ming-Qing court ceramics knowledge graphs. Full system write-up lives in [`SYSTEM.md`](SYSTEM.md).

No Python backend is required for the web UI. The site runs from `index.html` + `static/` and can publish directly to GitHub Pages or be staged by the parent Pages shell under `/ontology/`.

## What it does

```text
image/text upload -> browser LLM API call -> schema-constrained JSON -> D3 graph
                                                   |
                                                   v
                                       JSON / TTL / Cypher export
```

- CSR only.
- Live provider calls happen in the browser.
- `config.toml` supplies default provider, model, retry settings, and optional public/free `api_key`.
- User can also paste a session-only BYOK key in the page.
- No GPU is required at runtime. Because the project does not have GPU access for local model serving, live extraction uses hosted LLM APIs.
- The training/evaluation/batch workflow uses **Pydantic Strict schema validation** to reject malformed JSON, wrong field types, invalid triple structures, and ontology-incompatible values before scoring or graph use.
- The static browser app loads validated cached examples and performs client-side JSON/schema checks before drawing.
- Cached demo graph data lives in `static/data/cache.json`.
- Ontology/schema data lives in `static/data/schema.json`.
- JS/CSS/vendor libs are bundled in this repo; no CDN assets.

## Hosted layout

```text
index.html
config.toml
static/css/app.css
static/js/main.js
static/js/state.js
static/js/dom.js
static/js/data.js
static/js/providers.js
static/js/graph-utils.js
static/js/graph-view.js
static/js/cache-ui.js
static/js/export.js
static/vendor/d3.min.js
static/data/schema.json
static/data/cache.json
```

Hosted page:

```text
https://parksnoopy-undergraduate.github.io/ontology/
```

The deployed page is already served from `parksnoopy-undergraduate.github.io` under `/ontology/`. Runtime paths are:

```text
/ontology/                         -> CSR app page
/ontology/config.toml              -> copied from config.toml
/ontology/static/css/app.css       -> copied from static/css/app.css
/ontology/static/js/main.js        -> copied from static/js/main.js
/ontology/static/data/schema.json  -> copied from static/data/schema.json
/ontology/static/data/cache.json   -> copied from static/data/cache.json
```

No runtime `/api/...` backend exists on GitHub Pages. The hosted `/ontology/` route uses CSR/BYOK/static-cache mode and skips startup `/api/config` probing.

See [`SYSTEM.md`](SYSTEM.md) for implemented modules, usage flow, output contract, deployment notes, and limitations.

## Configure provider defaults

Edit `config.toml`:

```toml
[provider]
name = "openrouter"
retry_max = 3
retry_delay = 1

[anthropic]
model = "claude-sonnet-4-8"
api_key = ""
max_tokens = 8192

[openrouter]
model = "moonshotai/kimi-k2.6:free"
api_key = ""
base_url = "https://openrouter.ai/api/v1"
```

Use `api_key` only for a public/free demo key on the hosted page. Do not commit private paid keys. When a config key exists, the UI shows `<Provider> API key: using config.toml key (hidden)`; it does not copy the key into the editable BYOK field. Paid/private keys should be pasted in the browser field instead; browser stores pasted keys only in `sessionStorage`.

`retry_max` is the total number of extraction attempts. `retry_delay` is the wait in seconds before the next attempt. The page status reports each attempt and retry wait.

OpenRouter usually works better from browsers. Anthropic may fail because provider CORS can block direct browser requests.

## Use the hosted page

Open:

```text
https://parksnoopy-undergraduate.github.io/ontology/
```

Use cached examples without an API key, or paste a session-only API key in the page for live extraction.

## Local preview for maintainers

Only needed when editing this repo:

```bash
bunx serve .
```

Open shown local URL. Do not open `index.html` with `file://`; browser module/fetch rules can block `config.toml` and `static/data/*.json`.

## UI notes

- `Open cached examples` loads `static/data/cache.json`; session entries show `<provider>/<model>` with accent styling and stay above `gold standard` entries. `Unload cached examples` closes that list and clears cached data from UI memory.
- `Extract and draw graph` calls selected provider from browser, retrying according to `config.toml`.
- Similar extracted ontology nodes open one in-page popper per entry; pick a repr-labeled canonical target, or keep separate.
- Language selector redraws current graph; no page reload.
- Theme toggle switches `御墨` / `宣纸`.
- Hierarchy groups start collapsed and are localized.
- Clicking blank graph space clears the focused selection.
- `Hide faulty items` / `Show faulty items` toggles faulty nodes and links in the current graph.
- Export outputs currently displayed graph only:
  - no graph -> popup `nothing to export`
  - selected/focused node -> selected node + directly related nodes/links
  - no selected node -> full displayed graph

## Extraction JSON shape

Live extraction asks the selected LLM API to return one JSON object. In the training/evaluation/batch workflow, this same contract is enforced with Pydantic Strict schema validation before scoring or graph construction:

```json
{
  "source_book": "紫砂器",
  "artifact": {
    "label": "明万历紫砂胎雕漆四方壶",
    "triples": [
      ["belongsToDynasty", "Ming"],
      ["belongsToReign", "Wanli"],
      ["hasShape", "FangHu"],
      ["hasClay", "Zini"],
      ["hasTechnique", "Diaoqi"],
      ["madeBy", "ShiDabin"],
      ["collectedAt", "QingCourtCollection"]
    ],
    "attributes": {
      "height": 13.0,
      "mouthDiameter": 7.8,
      "footDiameter": 9.8
    }
  },
  "inscriptions": [
    {
      "inscriptionText": "时大彬制",
      "inscriptionType": "ArtistMark",
      "inscriptionScript": "Regular",
      "inscriptionPosition": "Base",
      "inscriptionMethod": "Incised"
    }
  ]
}
```

Allowed root keys:

- `source_book`
- `source_page`
- `artifact`
- `inscriptions`
- `note`

Allowed artifact keys:

- `label`
- `triples`
- `attributes`

Allowed attributes currently include:

- `height`
- `mouthDiameter`
- `footDiameter`
- `bottomDiameter`
- `length`
- `width`
- `footDistance`

Allowed inscription keys:

- `inscriptionText`
- `inscriptionType`
- `inscriptionScript`
- `inscriptionPosition`
- `inscriptionShape`
- `inscriptionColor`
- `inscriptionMethod`

Relations and controlled vocabulary come from `static/data/schema.json`.
