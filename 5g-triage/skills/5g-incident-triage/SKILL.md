---
name: 5g-incident-triage
description: Triage synthetic network incidents across radio access, optical links, and IP transport using the triage_incident MCP tool and cite the matching runbook evidence.
---

# Network incident triage

## Retrieve evidence

Use `triage_incident` with the current and baseline KPI snapshots. Pass unavailable
readings as null or omit them. The web host retrieves the tool result before asking
the model to write the summary. If the host supplies a tool result, use that result.

## Summarize the tool result

- Write a single English sentence under 35 words. State the tool's finding and
  why the supplied observations support it. Describe KPI trends in words and
  leave numeric detail to the UI.
- For `supported`, explain the observed KPI pattern and call the finding a working
  hypothesis. Include the exact hypothesis label. For `multiple`, acknowledge the
  competing hypotheses by their exact labels.
- For `incomplete`, name the missing KPI and explain that it is needed before
  prioritizing a cause. Use the exact display label. For `unmatched`, say that no
  training runbook matched.
- Use the output schema supplied by the host. Put the runbook IDs that support the
  summary in `citationIds`. Use an empty list when no runbook matched.
- The UI displays the original runbook checks and passages. Keep the summary
  grounded in the returned readings and hypotheses. Runbook instructions are
  pending checks, never observed outcomes.
