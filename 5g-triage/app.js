import { incidents, metrics, runbooks } from './cases.js';
import { firstCustomRunbook, maxCustomRunbooks, numericRules } from './runbook-rules.js';
import { formatReading } from './triage.js';
import { historicalIncidents, profiles, siteLabel, sites } from './sites.js';
import { initialWorkflow, transitionWorkflow, workflowLabels } from './incident-workflow.js';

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
const workflowStorageKey = 'copilot-incident-workflow-v1';
const savedWorkspace = readWorkspace();
const deletedStorageKey = 'copilot-deleted-incidents';
const deletedIds = readDeletedIds();
let selected;
let lastDeleted;
let pendingInvestigation;
let pendingChat;
let chatHistory = [];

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

function readWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(workflowStorageKey) ?? '{}');
    return {
      manualIncidents: Array.isArray(saved?.manualIncidents) ? saved.manualIncidents : [],
      workflows: saved?.workflows ?? {},
    };
  } catch {
    return { manualIncidents: [], workflows: {} };
  }
}

function saveWorkspace(incident) {
  try {
    const workspace = readWorkspace();
    if (incident.custom && !workspace.manualIncidents.some(item => item.id === incident.id)) {
      const { workflow, ...manualIncident } = incident;
      workspace.manualIncidents.push(manualIncident);
    }
    workspace.workflows[incident.id] = incident.workflow;
    localStorage.setItem(workflowStorageKey, JSON.stringify(workspace));
    byId('storage-warning').hidden = true;
  } catch {
    byId('storage-warning').hidden = false;
  }
}

function saveDeletedIds() {
  try {
    sessionStorage.setItem(deletedStorageKey, JSON.stringify([...deletedIds]));
  } catch {
    // Deletion and undo still work in memory when browser storage is unavailable.
  }
}

function setWorkflowBadge(badge, status) {
  badge.textContent = workflowLabels[status];
  badge.dataset.state = status;
}

function displayTimestamp(value) {
  return new Date(value).toLocaleString();
}

function renderWorkflow(incident) {
  const { status, closures } = incident.workflow;
  setWorkflowBadge(byId('incident-status'), status);
  byId('close-incident').hidden = status !== 'in-progress';
  byId('reopen-incident').hidden = status !== 'closed';
  byId('investigation-toolbar').hidden = status === 'closed';
  byId('assessment-panel').hidden = status === 'closed';
  byId('closure-history').hidden = !closures.length;
  const records = [...closures].reverse().map(record => {
    const article = element('article', '', 'finding closure-entry');
    const heading = record.simulated ? 'Steps performed in the simulation' : 'Steps performed';
    article.append(element('h3', heading));
    if (record.closedAt) article.append(element('p', `Closed ${displayTimestamp(record.closedAt)}`, 'evidence'));
    const steps = element('ol', '');
    steps.append(...record.steps.map(step => element('li', step)));
    article.append(steps);
    if (record.outcome) article.append(element('p', `Outcome · ${record.outcome}`));
    if (record.reopenedAt) article.append(element('p', `Reopened ${displayTimestamp(record.reopenedAt)}`, 'evidence'));
    return article;
  });
  byId('closure-records').replaceChildren(...records);
}

function applyWorkflow(incident, event) {
  const next = transitionWorkflow(incident.workflow, event, new Date().toISOString());
  if (next === incident.workflow) return false;
  incident.workflow = next;
  saveWorkspace(incident);
  const { button, badge } = incidentButtons.get(incident.id);
  setWorkflowBadge(badge, next.status);
  const group = next.status === 'closed' ? history : queue;
  if (button.parentElement !== group) group.prepend(button);
  renderWorkflow(incident);
  return true;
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
  resetChat(incident);
  if (!incident) return;

  byId('missing-label').textContent = `Simulate a missing ${incident.missingLabel} reading`;
  const kind = selected.id.startsWith('HIST-') ? 'Simulated history' : selected.custom ? 'Manual entry' : 'Demo case';
  byId('incident-meta').textContent = `${incident.id}  /  ${kind}  /  ${incident.site}`;
  byId('incident-title').textContent = incident.title;
  byId('incident-summary').textContent = incident.summary;
  renderMetrics();
  renderWorkflow(incident);
}

function nextVisibleIncident() {
  return [...incidentButtons.values()].find(({ button }) => !button.hidden);
}

function deleteSelectedIncident() {
  if (!selected) return;
  lastDeleted = incidentButtons.get(selected.id);
  lastDeleted.button.hidden = true;
  deletedIds.add(selected.id);
  saveDeletedIds();
  byId('queue-feedback').hidden = false;
  byId('queue-message').textContent = `Deleted ${selected.title} from this session.`;
  renderRestoreButton();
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
  renderRestoreButton();
  byId('queue-feedback').hidden = true;
  selectIncident(incident);
  button.focus();
}

function openSource(runbook) {
  byId('source-meta').textContent = runbook.id;
  byId('source-title').textContent = runbook.title;
  byId('source-section').textContent = runbook.section;
  byId('source-passage').textContent = runbook.passage;
  const actions = byId('source-actions');
  if (actions) {
    actions.replaceChildren(...runbook.actions.map(action => element('li', action)));
    actions.hidden = !actions.childElementCount;
  }
  const heading = byId('source-checks-heading');
  if (heading) heading.hidden = !runbook.actions.length;
  const details = byId('source-details');
  if (details) {
    details.replaceChildren();
    for (const [title, body] of [['Verify recovery', runbook.verification], ['Escalation handoff', runbook.escalation]]) {
      if (body) details.append(element('h3', title), element('p', body));
    }
    if (runbook.reference) {
      const link = element('a', runbook.reference.title);
      link.href = runbook.reference.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      details.append(element('h3', 'Technical reference'), link,
        element('p', 'CEMANA defines the matching rules for this training scenario.'));
    }
  }
  const sourceType = byId('source-type');
  if (sourceType) sourceType.textContent = runbook.custom ? 'Browser-added runbook' : 'Synthetic training runbook';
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
  if (!selected || selected.workflow.status === 'closed') return;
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
    const knowledge = readKnowledge();
    if (knowledge.length) input.knowledge = knowledge;
    const response = await fetch('/api/investigate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: investigation.signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (pendingInvestigation === investigation) {
      applyWorkflow(selected, { type: 'investigated' });
      renderAssessment(result);
    }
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

function addIncidentButton(incident, prepend = false) {
  const saved = savedWorkspace.workflows[incident.id];
  incident.workflow = saved && Object.hasOwn(workflowLabels, saved.status) && Array.isArray(saved.closures)
    ? saved
    : initialWorkflow(incident.performedSteps);
  const button = element('button', '', 'queue-item');
  const badge = element('span', '', 'status workflow-status');
  setWorkflowBadge(badge, incident.workflow.status);
  button.type = 'button';
  button.append(element('span', incident.id, 'meta'), element('strong', incident.title),
    element('span', incident.site, 'site'), badge);
  button.addEventListener('click', () => selectIncident(incident));
  button.hidden = deletedIds.has(incident.id);
  incidentButtons.set(incident.id, { incident, button, badge });
  const container = incident.workflow.status === 'closed' ? history : queue;
  if (prepend) container.prepend(button);
  else container.append(button);
}

function option(value, label) {
  const node = element('option', label);
  node.value = value;
  return node;
}

const knowledgeStorageKey = 'copilot-runbook-knowledge-v1';

function readKnowledge() {
  try {
    const saved = JSON.parse(localStorage.getItem(knowledgeStorageKey) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function initKnowledge() {
  const knowledgeDialog = byId('knowledge-dialog');
  const knowledgeForm = byId('knowledge-form');
  if (!knowledgeForm) return;
  const knowledgeMetric = knowledgeForm.elements.namedItem('metric');
  const knowledgeOperator = knowledgeForm.elements.namedItem('operator');
  const knowledgeState = knowledgeForm.elements.namedItem('state');
  const knowledgeThreshold = knowledgeForm.elements.namedItem('threshold');
  function renderKnowledgeRule() {
    const { states, unit } = metrics[knowledgeMetric.value];
    byId('knowledge-comparison').hidden = Boolean(states);
    byId('knowledge-number').hidden = Boolean(states);
    byId('knowledge-state').hidden = !states;
    knowledgeThreshold.disabled = Boolean(states);
    knowledgeState.disabled = !states;
    knowledgeThreshold.placeholder = unit || '';
    if (states) {
      knowledgeState.replaceChildren(option('true', states.true), option('false', states.false));
    }
  }

  function renderSavedKnowledge(books) {
    byId('saved-knowledge').hidden = books.length === 0;
    byId('knowledge-list').replaceChildren(...books.map(book => citationButton({ ...book, custom: true })));
  }

  for (const [key, { label }] of Object.entries(metrics)) knowledgeMetric.append(option(key, label));
  for (const [key, { label }] of Object.entries(numericRules)) knowledgeOperator.append(option(key, label));
  knowledgeMetric.addEventListener('change', renderKnowledgeRule);
  byId('add-knowledge').addEventListener('click', () => {
    knowledgeForm.reset();
    byId('knowledge-error').hidden = true;
    renderKnowledgeRule();
    renderSavedKnowledge(readKnowledge());
    knowledgeDialog.showModal();
  });
  byId('cancel-knowledge').addEventListener('click', () => knowledgeDialog.close());
  knowledgeForm.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(knowledgeForm);
    const books = readKnowledge();
    const error = byId('knowledge-error');
    const title = data.get('title').trim();
    const hypothesis = data.get('hypothesis').trim();
    const section = data.get('section').trim();
    const passage = data.get('passage').trim();
    const actions = data.get('steps').split('\n').map(line => line.trim()).filter(Boolean);
    const metric = knowledgeMetric.value;
    const isState = Boolean(metrics[metric].states);
    const operator = isState ? 'state' : knowledgeOperator.value;
    const value = isState ? knowledgeState.value === 'true' : knowledgeThreshold.valueAsNumber;
    const validValue = isState || (Number.isFinite(value) && (!['risesBy', 'fallsBy'].includes(operator) || value > 0));
    if (books.length >= maxCustomRunbooks) {
      error.textContent = `This browser can store up to ${maxCustomRunbooks} custom runbooks.`;
    } else if (!title || !hypothesis || !section || !passage || !actions.length
        || actions.length > 5 || actions.some(action => action.length > 160) || !validValue) {
      error.textContent = 'Complete every field. Enter up to five checks of 160 characters each and a valid threshold. Changes from baseline must be positive.';
    } else {
      const next = Math.max(firstCustomRunbook - 1, ...books.map(({ id }) => Number(id.slice(3)))) + 1;
      const id = `RB-${String(next).padStart(2, '0')}`;
      const updated = [...books, { id, title, hypothesis, section, passage, actions, metric, operator, value }];
      try {
        localStorage.setItem(knowledgeStorageKey, JSON.stringify(updated));
      } catch {
        error.textContent = 'Browser storage is unavailable. The runbook could not be saved.';
        error.hidden = false;
        return;
      }
      error.hidden = true;
      knowledgeForm.reset();
      renderKnowledgeRule();
      renderSavedKnowledge(updated);
      byId('knowledge-status').textContent = `${id} saved. It will be included in the next investigation in this browser.`;
      return;
    }
    error.hidden = false;
  });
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

for (const incident of [...incidents, ...historicalIncidents]) addIncidentButton(incident);
for (const incident of savedWorkspace.manualIncidents) addIncidentButton(incident, true);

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
    id: `INPUT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    custom: true,
    site: siteLabel(siteId),
    title, domain, missingMetric, missingLabel, baseline, current,
    summary: data.get('notes').trim(),
  };
  addIncidentButton(incident, true);
  saveWorkspace(incident);
  selectIncident(incident);
  incidentDialog.close();
  investigate();
});
simulateMissing.addEventListener('change', () => {
  renderMetrics();
  resetAssessment();
});
investigateButton.addEventListener('click', investigate);
const closeDialog = byId('close-dialog');
const closeForm = byId('close-form');
byId('close-incident').addEventListener('click', () => {
  if (selected?.workflow.status !== 'in-progress') return;
  closeForm.reset();
  byId('close-error').hidden = true;
  byId('close-description').textContent = `${selected.id} · ${selected.title}`;
  closeDialog.showModal();
});
byId('cancel-close').addEventListener('click', () => closeDialog.close());
closeForm.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(closeForm);
  if (!applyWorkflow(selected, { type: 'close', steps: data.get('steps'), outcome: data.get('outcome') })) {
    const error = byId('close-error');
    error.textContent = 'Enter at least one step you performed before closing the incident.';
    error.hidden = false;
    return;
  }
  closeDialog.close();
  selectIncident(selected);
  byId('reopen-incident').focus();
});
byId('reopen-incident').addEventListener('click', () => {
  if (applyWorkflow(selected, { type: 'reopen' })) {
    selectIncident(selected);
    investigateButton.focus();
  }
});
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

// The queue is usable even if the optional knowledge form is absent in older markup.
initKnowledge();

function renderRestoreButton() {
  const restore = byId('restore-incidents');
  if (restore) restore.hidden = ![...deletedIds].some(id => incidentButtons.has(id));
}

byId('restore-incidents')?.addEventListener('click', () => {
  for (const id of deletedIds) {
    const item = incidentButtons.get(id);
    if (!item) continue;
    item.button.hidden = false;
    deletedIds.delete(id);
  }
  lastDeleted = undefined;
  saveDeletedIds();
  byId('queue-feedback').hidden = true;
  renderRestoreButton();
  const next = nextVisibleIncident();
  if (!selected) selectIncident(next?.incident);
  (incidentButtons.get(selected?.id)?.button ?? next?.button)?.focus();
});
renderRestoreButton();

function findRunbookById(id) {
  return [...runbooks, ...readKnowledge()].find(book => book.id === id);
}

function appendChatMessage(role, text, citationIds = []) {
  const container = byId('chat-messages');
  if (!container) return;
  const bubble = element('div', '', `chat-msg ${role}`);
  bubble.append(element('span', role === 'user' ? 'Engineer' : 'Triage Assistant', 'chat-msg-role'));
  bubble.append(element('div', text));
  if (citationIds.length) {
    const cites = element('div', '', 'chat-citations');
    for (const id of citationIds) {
      const book = findRunbookById(id);
      if (book) cites.append(citationButton(book));
    }
    if (cites.childElementCount) bubble.append(cites);
  }
  container.append(bubble);
  container.scrollTop = container.scrollHeight;
}

function resetChat(incident) {
  pendingChat?.abort();
  pendingChat = undefined;
  chatHistory = [];
  const container = byId('chat-messages');
  const sendBtn = byId('chat-send');
  const statusEl = byId('chat-status');
  if (sendBtn) sendBtn.disabled = false;
  if (statusEl) statusEl.textContent = 'Runbook-grounded';
  if (!container) return;
  container.replaceChildren();
  if (incident) {
    appendChatMessage('assistant', `Ask me about ${incident.id} (${incident.title}). I answer using the MCP runbooks and current KPI readings.`);
  }
}

async function askChat(question) {
  const trimmed = question.trim();
  if (!trimmed || !selected) return;
  const inputEl = byId('chat-input');
  const sendBtn = byId('chat-send');
  const statusEl = byId('chat-status');
  pendingChat?.abort();
  const controller = new AbortController();
  pendingChat = controller;

  appendChatMessage('user', trimmed);
  if (inputEl) inputEl.value = '';
  if (sendBtn) sendBtn.disabled = true;
  if (statusEl) statusEl.textContent = 'Thinking…';

  try {
    const payload = selected.custom
      ? { current: readings(), baseline: selected.baseline }
      : { incidentId: selected.id, simulateMissing: simulateMissing.checked };
    const knowledge = readKnowledge();
    if (knowledge.length) payload.knowledge = knowledge;
    payload.question = trimmed;
    if (chatHistory.length) payload.history = chatHistory.slice(-12);

    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Chat request failed');
    if (pendingChat !== controller) return;

    chatHistory.push({ role: 'user', content: trimmed }, { role: 'assistant', content: data.reply });
    appendChatMessage('assistant', data.reply, data.citationIds ?? []);
    if (statusEl) {
      statusEl.textContent = data.trace?.model ? `LLM · ${data.trace.model}` : 'MCP · Runbook reply';
    }
  } catch (error) {
    if (error.name === 'AbortError' || pendingChat !== controller) return;
    appendChatMessage('assistant', 'Unable to reach the triage chat endpoint. Make sure the server is running and retry.');
    if (statusEl) statusEl.textContent = 'Chat error';
  } finally {
    if (pendingChat === controller) {
      pendingChat = undefined;
      if (sendBtn) sendBtn.disabled = false;
    }
  }
}

byId('chat-form')?.addEventListener('submit', event => {
  event.preventDefault();
  askChat(byId('chat-input')?.value ?? '');
});

byId('chat-suggestions')?.addEventListener('click', event => {
  const chip = event.target.closest('.chat-chip');
  if (chip?.dataset.question) askChat(chip.dataset.question);
});

function setChatOpen(open) {
  const panel = byId('chat-panel');
  const fab = byId('chat-fab');
  if (!panel || !fab) return;
  panel.hidden = !open;
  fab.setAttribute('aria-expanded', String(open));
  if (open) byId('chat-input')?.focus();
}

byId('chat-fab')?.addEventListener('click', () => {
  const panel = byId('chat-panel');
  if (panel) setChatOpen(panel.hidden);
});

byId('chat-close')?.addEventListener('click', () => {
  setChatOpen(false);
  byId('chat-fab')?.focus();
});

byId('chat-panel')?.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    setChatOpen(false);
    byId('chat-fab')?.focus();
  }
});
