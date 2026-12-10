# Network Triage

A training application for signal degradation, optical fiber faults, and IP
transport latency. The English UI includes five demo cases and ten simulated
historical cases. The historical examples use supplied site IDs and names as
references. Their timings, symptoms, and readings are illustrative.

## Setup

Install Node.js 22.9 or later and [Ollama](https://ollama.com/download). Open
Ollama Desktop or start it in a separate terminal with `ollama serve`.

From the repository root:

```bash
ollama pull qwen2.5:1.5b
cd 5g-triage
npm ci
cp -n .env.example .env
npm start
```

Open [the web UI](http://127.0.0.1:8060/). The default LLM endpoint is Ollama
at `http://127.0.0.1:11434/v1` with model `qwen2.5:1.5b`. For another
OpenAI-compatible Chat Completions endpoint that accepts JSON Schema, configure
`LLM_BASE_URL`, `LLM_MODEL`, and, if needed, `LLM_API_KEY` in `.env`. Use
`PORT` to change the app port. The web app serves neither `.env` nor the
server-side files.

## Deploy on Vercel

Set the Vercel project root to `5g-triage`. The build copies the web UI
and logo to `dist` and Vercel runs `api/investigate.js` as a Node.js function.
The hosted app uses the same MCP tool over an in-memory transport.
The hosted app summarizes matched runbooks on Vercel Functions using
[FLAN-T5 Small](https://huggingface.co/Xenova/flan-t5-small)
([Apache 2.0 license](assets/flan-t5-APACHE-2.0.txt)).
The model ranks notes assembled from the MCP readings and runbooks. The build
packages its weights with the function, so visitors do not download a model
and inference needs no API key or AI Gateway payment method. To use a different model,
set `AI_GATEWAY_MODEL` for AI Gateway
with OIDC or `LLM_BASE_URL` for an external provider. Local development
continues to use the stdio MCP server and the Ollama defaults.

## Demo

| Incident | Observed evidence | Retrieved runbook |
|---|---|---|
| Fiber link down (INC-1045) | The port changed from Up to Down and the loss-of-signal alarm became active | RB-04, Optical link triage |
| Transport latency spike (INC-1046) | RTT rose from 8 to 41 ms and utilization rose from 47% to 93% | RB-05, Transport delay triage |
| Signal degradation (INC-1043) | RSRP declined from −91 to −111 dBm and throughput fell from 68 to 22 Mbps | RB-02, Radio coverage triage |

Select an incident, click **Investigate incident**, and open its runbook
citation. Toggle **Simulate a missing reading** for that case and rerun to
see how the app requests missing evidence. Each seeded case has a matching
handbook runbook with investigation steps when its readings are available.

## Manual input

1. Click **New incident** and choose one of the 74 supplied sites.
2. Enter a title, choose a domain, and fill in baseline and current telemetry.
   Leave unavailable values blank. At least one metric must have both readings.
3. Click **Add and investigate**. The case is selected in the queue and saved
   in this browser. The site's ID, name, title, and notes stay in the browser.
   The investigation endpoint receives only the telemetry.

The manual form accepts measurements you provide. The demo and simulated
history ship with invented readings. Runbook thresholds are training values.
Choose **Delete incident** and confirm in the dialog to remove the selected
case from your session queue.
**Undo** restores the most recently deleted case. Removing a demo or history
entry from your queue has no effect on the shared catalog.

## Add runbook knowledge

Select **Add knowledge**. Enter the runbook title, working hypothesis, source
and section, guidance excerpt, and up to five checks. Choose an existing
telemetry metric and a comparison. Numeric metrics support current thresholds
and changes from baseline. Boolean metrics match a selected current state.
Both readings must be available for the rule to match.

The browser assigns the next ID starting at `RB-06` and stores up to eight
custom runbooks in local storage. On investigation the browser sends these
runbooks with the telemetry. The MCP tool evaluates built-in and custom rules
together and returns a citation when a rule matches. Custom knowledge is
scoped to the browser and is sent to the application endpoint at investigation
time. Use synthetic training content.

## Incident lifecycle

The queue shows **Open** and **In Progress** cases. A successful investigation
moves an open case to **In Progress**. Select **Close incident** and record the
steps you performed, one per line. You can also record the outcome or a
verification result. Confirm with **Save and close**.

Only **Closed** cases appear in Incident History. Select one to review its
completed steps. The ten seeded history cases show steps performed in the
simulation. **Reopen incident** returns a closed case to **Open** and preserves
its earlier closure notes for the next investigation.

Lifecycle status, manual incidents, and closure notes are stored in browser
local storage. Each browser maintains its own records.

## Architecture and testing

The UI calls `POST /api/investigate`. The Node agent calls `triage_incident` via
MCP stdio. The tool applies runbook rules across the supplied telemetry. The
agent loads [SKILL.md](skills/5g-incident-triage/SKILL.md) and asks the LLM to
summarize retrieved findings. The UI displays the original tool's runbook
citations and evidence even if the LLM is unavailable.

```bash
npm test
```

The integration suite uses the real HTTP app and MCP server with a fixture LLM
endpoint. It covers runbook matching, missing evidence, historical cases,
manual input, invalid telemetry, provider fallback, and citation validation.

To smoke-test the real configured model with the app running:

```bash
curl --max-time 35 -fsS http://127.0.0.1:8060/api/investigate \
  -H 'Content-Type: application/json' \
  -d '{"incidentId":"INC-1045","simulateMissing":false}'
```

Expect `status: supported`, a citation to `RB-04`, and `trace.model` set to
the configured model when synthesis succeeds. For an external MCP host, configure
`node /absolute/path/to/5g-triage/mcp-server.js` as a stdio server. Use
`tools/list` to inspect the `current` and `baseline` telemetry schema.
