import { incidents, metrics } from './cases.js';
import { formatReading } from './triage.js';
import { historicalIncidents, profiles, siteLabel, sites } from './sites.js';

const byId = id => document.getElementById(id);
const queue = byId('incidents');
const history = byId('incident-history');
const simulateMissing = byId('simulate-missing');
const assessment = byId('assessment');
const statusBadge = byId('assessment-status');
const sourceDialog = byId('source-dialog');
const deleteDialog = byId('delete-dialog');
const investigateButton = byId('investigate');
const incidentDialog = byId('incident-dialog');
const incidentForm = byId('incident-form');
const profileSelect = incidentForm.elements.namedItem('profile');
const incidentButtons = new Map();
const deletedStorageKey = 'copilot-deleted-incidents';
const deletedIds = readDeletedIds();
let selected;
let lastDeleted;
let pendingInvestigation;
let nextIncidentId = 1;

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function readings() {
  return simulateMissing.checked
    ? { ...selected.current, [selected.missingMetric]: null }
    : selected.current;
}

function renderMetrics() {
  const current = readings();
  const cards = Object.keys(selected.baseline).map(key => {
    const { label } = metrics[key];
    const card = element('div', '', 'metric');
    card.append(
      element('div', label, 'metric-label'),
      element('strong', formatReading(key, current[key]), current[key] === null ? 'unavailable' : ''),
      element('div', `Baseline ${formatReading(key, selected.baseline[key])}`, 'baseline'),
    );
    return card;
  });
  byId('metrics').replaceChildren(...cards);
}

function resetAssessment() {
  pendingInvestigation?.abort();
  pendingInvestigation = undefined;
  investigateButton.disabled = false;
  assessment.removeAttribute('aria-busy');
  statusBadge.textContent = 'Ready';
  statusBadge.dataset.state = 'ready';
  assessment.replaceChildren(element('p', 'Run the investigation to compare the KPI readings with the training runbooks.', 'placeholder'));
}

function readDeletedIds() {
  try {
    const ids = JSON.parse(sessionStorage.getItem(deletedStorageKey) ?? '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

function saveDeletedIds() {
  try {
    sessionStorage.setItem(deletedStorageKey, JSON.stringify([...deletedIds]));
  } catch {
    // Deletion and undo still work in memory when browser storage is unavailable.
  }
}

function selectIncident(incident) {
  selected = incident;
  for (const [id, { button }] of incidentButtons) {
    button.setAttribute('aria-pressed', String(id === incident?.id));
  }
  byId('incident-workspace').hidden = !incident;
  byId('empty-queue').hidden = Boolean(incident);
  simulateMissing.checked = false;
  resetAssessment();
  if (!incident) return;

  byId('missing-label').textContent = `Simulate a missing ${incident.missingLabel} reading`;
  const kind = selected.id.startsWith('HIST-') ? 'Simulated history' : selected.custom ? 'Manual entry' : 'Demo case';
  byId('incident-meta').textContent = `${incident.id}  /  ${kind}  /  ${incident.site}`;
  byId('incident-title').textContent = incident.title;
  byId('incident-summary').textContent = incident.summary;
  renderMetrics();
}

function nextVisibleIncident() {
  return [...incidentButtons.values()].find(({ button }) => !button.hidden);
}

function deleteSelectedIncident() {
  if (!selected) return;
  lastDeleted = incidentButtons.get(selected.id);
  lastDeleted.button.hidden = true;
  if (!selected.custom) {
    deletedIds.add(selected.id);
    saveDeletedIds();
  }
  byId('queue-feedback').hidden = false;
  byId('queue-message').textContent = `Deleted ${selected.title} from this session.`;
  const next = nextVisibleIncident();
  selectIncident(next?.incident);
  (next?.button ?? byId('new-incident')).focus();
}

function undoDeletion() {
  if (!lastDeleted) return;
  const { incident, button } = lastDeleted;
  lastDeleted = undefined;
  button.hidden = false;
  if (deletedIds.delete(incident.id)) saveDeletedIds();
  byId('queue-feedback').hidden = true;
  selectIncident(incident);
  button.focus();
}

function openSource(runbook) {
  byId('source-meta').textContent = runbook.id;
  byId('source-title').textContent = runbook.title;
  byId('source-section').textContent = runbook.section;
  byId('source-passage').textContent = runbook.passage;
  sourceDialog.showModal();
}

function citationButton(runbook) {
  const source = element('button', `[${runbook.id}] ${runbook.title} ↗`, 'citation');
  source.type = 'button';
  source.addEventListener('click', () => openSource(runbook));
  return source;
}

function candidateCard({ runbook, missing }) {
  const card = element('article', '', 'finding');
  card.append(element('h3', missing.length ? `Candidate · ${runbook.hypothesis}` : runbook.hypothesis));
  if (missing.length) {
    const labels = missing.map(key => metrics[key].label).join(', ');
    card.append(element('p', `Retrieve the missing reading for ${labels} and rerun triage before prioritizing this hypothesis.`));
  } else {
    const evidence = runbook.checks.map(({ metric }) =>
      `${metrics[metric].label} ${formatReading(metric, selected.baseline[metric])} → ${formatReading(metric, readings()[metric])}`);
    card.append(element('p', evidence.join(' · '), 'evidence'));
    const actions = element('ol', '');
    actions.append(...runbook.actions.map(action => element('li', action)));
    card.append(actions);
  }
  card.append(citationButton(runbook));
  return card;
}

function renderAssessment(result) {
  const messages = {
    supported: ['Runbook match', 'The KPI pattern supports this working hypothesis. Verify it with the checks below.'],
    multiple: ['Multiple matches', 'The readings support several hypotheses. Use the next checks to distinguish them.'],
    incomplete: ['Insufficient evidence', 'A runbook partially matches. Complete the missing telemetry before prioritizing a cause.'],
    unmatched: ['No runbook match', 'Review the telemetry window and collect more evidence before proposing a cause.'],
  };
  const [badge, summary] = messages[result.status];
  statusBadge.textContent = badge;
  statusBadge.dataset.state = result.status;
  const { candidates, synthesis, trace } = result;
  const origin = [`MCP · ${trace.tool} (${trace.transport})`];
  if (trace.skill) origin.push(`SKILL.md · ${trace.skill}`);
  if (trace.model) origin.push(`LLM · ${trace.model}`);
  const details = [
    element('p', origin.join('  /  '), 'pipeline'),
    element('p', summary, 'assessment-summary'),
  ];
  if (synthesis) {
    const generated = element('div', '', 'synthesis');
    generated.append(
      element('h3', 'LLM summary'),
      element('p', synthesis.summary),
    );
    for (const { runbook } of candidates) {
      if (synthesis.citationIds.includes(runbook.id)) generated.append(citationButton(runbook));
    }
    details.push(generated);
  } else {
    details.push(element('p', 'LLM summary unavailable. Showing the MCP runbook result.', 'assessment-summary'));
  }
  assessment.replaceChildren(...details, ...candidates.map(candidateCard));
}

async function investigate() {
  const investigation = new AbortController();
  pendingInvestigation = investigation;
  investigateButton.disabled = true;
  statusBadge.textContent = 'Investigating';
  statusBadge.dataset.state = 'ready';
  assessment.replaceChildren(element('p', 'Retrieving runbook evidence and requesting a summary…', 'placeholder'));
  assessment.setAttribute('aria-busy', 'true');

  try {
    const input = selected.custom
      ? { current: readings(), baseline: selected.baseline }
      : { incidentId: selected.id, simulateMissing: simulateMissing.checked };
    const response = await fetch('/api/investigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: investigation.signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (pendingInvestigation === investigation) renderAssessment(result);
  } catch {
    if (pendingInvestigation !== investigation) return;
    statusBadge.textContent = 'Investigation failed';
    statusBadge.dataset.state = 'error';
    assessment.replaceChildren(element('p', 'Check that the Node app and MCP tool are running, then retry.', 'placeholder'));
  } finally {
    if (pendingInvestigation === investigation) {
      pendingInvestigation = undefined;
      investigateButton.disabled = false;
      assessment.removeAttribute('aria-busy');
    }
  }
}

function addIncidentButton(incident, container, prepend = false) {
  const button = element('button', '', 'queue-item');
  button.type = 'button';
  button.append(element('span', incident.id, 'meta'), element('strong', incident.title),
    element('span', incident.site, 'site'));
  button.addEventListener('click', () => selectIncident(incident));
  button.hidden = deletedIds.has(incident.id);
  incidentButtons.set(incident.id, { incident, button });
  if (prepend) container.prepend(button);
  else container.append(button);
}

function option(value, label) {
  const node = element('option', label);
  node.value = value;
  return node;
}

function renderTelemetryFields() {
  const fields = profiles[profileSelect.value].metrics.map(key => {
    const { label, states, unit } = metrics[key];
    const row = element('div', '', 'telemetry-row');
    row.append(element('span', unit ? `${label} (${unit})` : label));
    for (const snapshot of ['baseline', 'current']) {
      const input = document.createElement(states ? 'select' : 'input');
      input.name = `${snapshot}-${key}`;
      input.setAttribute('aria-label', `${snapshot === 'baseline' ? 'Baseline' : 'Current'} ${label}`);
      if (states) input.append(option('', 'Unavailable'), option('true', states.true), option('false', states.false));
      else {
        input.type = 'number';
        input.step = 'any';
        input.placeholder = 'Unavailable';
        if (unit === '%') input.max = 100;
        if (unit !== 'dBm') input.min = 0;
      }
      row.append(input);
    }
    return row;
  });
  const heading = element('div', '', 'telemetry-row reading-head');
  for (const label of ['Metric', 'Baseline', 'Current']) heading.append(element('span', label));
  byId('telemetry-fields').replaceChildren(heading, ...fields);
}

function readSnapshot(form, snapshot, keys) {
  return Object.fromEntries(keys.map(key => {
    const value = form.get(`${snapshot}-${key}`);
    return [key, value === '' ? null : metrics[key].states ? value === 'true' : Number(value)];
  }));
}

for (const incident of incidents) addIncidentButton(incident, queue);
for (const incident of historicalIncidents) addIncidentButton(incident, history);

const siteSelect = incidentForm.elements.namedItem('siteId');
siteSelect.append(option('', 'Select a site'));
for (const id of Object.keys(sites)) siteSelect.append(option(id, siteLabel(id)));
for (const [key, { domain }] of Object.entries(profiles)) profileSelect.append(option(key, domain));
profileSelect.addEventListener('change', renderTelemetryFields);
byId('new-incident').addEventListener('click', () => {
  incidentForm.reset();
  byId('form-error').hidden = true;
  renderTelemetryFields();
  incidentDialog.showModal();
});
byId('cancel-incident').addEventListener('click', () => incidentDialog.close());
incidentForm.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(incidentForm);
  const { domain, metrics: keys, missingMetric, missingLabel } = profiles[data.get('profile')];
  const title = data.get('title').trim();
  const siteId = data.get('siteId');
  const baseline = readSnapshot(data, 'baseline', keys);
  const current = readSnapshot(data, 'current', keys);
  const error = byId('form-error');
  if (!title || !keys.some(key => baseline[key] !== null && current[key] !== null)) {
    error.textContent = 'Enter an incident title and at least one baseline and current reading for the same metric.';
    error.hidden = false;
    return;
  }

  const incident = {
    id: `INPUT-${String(nextIncidentId++).padStart(3, '0')}`,
    custom: true,
    site: siteLabel(siteId),
    title, domain, missingMetric, missingLabel, baseline, current,
    summary: data.get('notes').trim(),
  };
  addIncidentButton(incident, queue, true);
  selectIncident(incident);
  incidentDialog.close();
  investigate();
});
simulateMissing.addEventListener('change', () => {
  renderMetrics();
  resetAssessment();
});
investigateButton.addEventListener('click', investigate);
byId('delete-incident').addEventListener('click', () => {
  if (!selected) return;
  byId('delete-description').textContent = `Remove “${selected.title}” (${selected.id}) from this session’s queue?`;
  deleteDialog.returnValue = '';
  deleteDialog.showModal();
});
deleteDialog.addEventListener('close', () => {
  if (deleteDialog.returnValue === 'delete') deleteSelectedIncident();
});
byId('undo-delete').addEventListener('click', undoDeletion);
selectIncident(nextVisibleIncident()?.incident);
