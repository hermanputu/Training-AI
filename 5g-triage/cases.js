import { siteLabel } from './sites.js';

export const metrics = {
  throughput: { label: 'DL throughput', unit: 'Mbps' },
  utilization: { label: 'DL PRB utilization', unit: '%' },
  rsrp: { label: 'Median RSRP', unit: 'dBm' },
  handover: { label: 'Handover success', unit: '%' },
  carrierUp: { label: 'Fiber link state', states: { true: 'Up', false: 'Down' } },
  opticalLoss: { label: 'Loss of signal alarm', states: { true: 'Active', false: 'Clear' } },
  receivePower: { label: 'Optical RX power', unit: 'dBm' },
  rtt: { label: 'Transport RTT', unit: 'ms' },
  transportUtilization: { label: 'Transport utilization', unit: '%' },
  packetLoss: { label: 'Packet loss', unit: '%' },
};

export const incidents = [
  {
    id: 'INC-1042', title: 'Evening throughput drop', site: siteLabel('12JKP0070'),
    domain: 'Radio access', missingMetric: 'utilization', missingLabel: 'PRB',
    summary: 'Downlink throughput fell during the evening busy hour. Radio coverage indicators look stable.',
    baseline: { throughput: 82, utilization: 61, rsrp: -89, handover: 98 },
    current: { throughput: 24, utilization: 94, rsrp: -90, handover: 98 },
  },
  {
    id: 'INC-1043', title: 'Signal degradation', site: siteLabel('16BDO0037'),
    domain: 'Radio access', missingMetric: 'rsrp', missingLabel: 'RSRP',
    summary: 'Users near the sector edge reported slow service after a sharp decline in received signal strength.',
    baseline: { throughput: 68, utilization: 53, rsrp: -91, handover: 97 },
    current: { throughput: 22, utilization: 49, rsrp: -111, handover: 96 },
  },
  {
    id: 'INC-1044', title: 'Handover failure spike', site: siteLabel('16SBY0137'),
    domain: 'Radio access', missingMetric: 'handover', missingLabel: 'handover success',
    summary: 'Mobility complaints rose along the sector boundary while received signal strength remained stable.',
    baseline: { throughput: 74, utilization: 58, rsrp: -92, handover: 98 },
    current: { throughput: 65, utilization: 62, rsrp: -93, handover: 76 },
  },
  {
    id: 'INC-1045', title: 'Fiber link down', site: siteLabel('27BKU0037'),
    domain: 'Optical transport', missingMetric: 'opticalLoss', missingLabel: 'optical LOS',
    summary: 'An aggregation uplink went down and traffic stopped forwarding.',
    baseline: { carrierUp: true, opticalLoss: false, receivePower: -10.5 },
    current: { carrierUp: false, opticalLoss: true, receivePower: null },
  },
  {
    id: 'INC-1046', title: 'Transport latency spike', site: siteLabel('16TBN0063'),
    domain: 'IP transport', missingMetric: 'transportUtilization', missingLabel: 'transport utilization',
    summary: 'Round-trip delay rose on a metro transport path during peak traffic.',
    baseline: { rtt: 8, transportUtilization: 47, packetLoss: 0.1 },
    current: { rtt: 41, transportUtilization: 93, packetLoss: 1.2 },
  },
];

export const runbooks = [
  {
    id: 'RB-01', title: 'Cell capacity triage', section: '§2.1 · Busy-hour congestion',
    hypothesis: 'Busy-hour congestion',
    checks: [
      { metric: 'throughput', test: (now, before) => now <= before * 0.75 },
      { metric: 'utilization', test: (now, before) => now >= 85 && now - before >= 15 },
      { metric: 'rsrp', test: (now, before) => Math.abs(now - before) <= 5 },
    ],
    passage: 'When downlink throughput falls at least 25%, PRB utilization reaches 85% and rises at least 15 percentage points, and RSRP stays within 5 dB of baseline, investigate load first. Compare active users and PRB utilization against the same busy hour on prior days. Check adjacent sectors for spare capacity before escalating to capacity planning.',
    actions: [
      'Compare active users and DL PRB utilization with the same busy hour on prior days.',
      'Check adjacent sectors for spare capacity before escalating to capacity planning.',
    ],
  },
  {
    id: 'RB-02', title: 'Radio coverage triage', section: '§3.2 · Received signal degradation',
    hypothesis: 'Radio coverage degradation',
    checks: [
      { metric: 'throughput', test: (now, before) => now <= before * 0.75 },
      { metric: 'rsrp', test: (now, before) => before - now >= 10 },
    ],
    passage: 'When downlink throughput falls at least 25% and median RSRP declines by 10 dB or more, investigate coverage. Compare the RSRP distribution with adjacent sectors and review radio alarms and recent antenna changes.',
    actions: [
      'Compare the RSRP distribution with adjacent sectors.',
      'Review radio alarms and recent antenna changes.',
    ],
  },
  {
    id: 'RB-03', title: 'Mobility triage', section: '§4.1 · Handover failures',
    hypothesis: 'Handover failure concentration',
    checks: [
      { metric: 'handover', test: (now, before) => before - now >= 10 },
      { metric: 'rsrp', test: (now, before) => Math.abs(now - before) <= 5 },
    ],
    passage: 'When handover success falls at least 10 percentage points and RSRP stays within 5 dB of baseline, inspect mobility counters. Break down failures by target cell and cause code. Compare the affected neighbor relations with recent configuration changes.',
    actions: [
      'Break down handover failures by target cell and cause code.',
      'Compare affected neighbor relations with recent configuration changes.',
    ],
  },
  {
    id: 'RB-04', title: 'Optical link triage', section: '§5.1 · Link down with loss of signal',
    hypothesis: 'Optical signal loss',
    checks: [
      { metric: 'carrierUp', test: (now, before) => before === true && now === false },
      { metric: 'opticalLoss', test: (now, before) => before === false && now === true },
    ],
    passage: 'When a previously up fiber link goes down and an optical loss-of-signal alarm becomes active, investigate the optical path. Correlate alarm timestamps on both ends, then review transceiver diagnostics and any available receive-power readings. Check maintenance records before escalating to the fiber team.',
    actions: [
      'Compare link state and optical alarm timestamps at both endpoints.',
      'Review transceiver diagnostics, available receive-power readings, and maintenance records before escalating to the fiber team.',
    ],
  },
  {
    id: 'RB-05', title: 'Transport delay triage', section: '§6.1 · Elevated RTT under load',
    hypothesis: 'Transport queueing under load',
    checks: [
      { metric: 'rtt', test: (now, before) => now >= 2 * before && now - before >= 10 },
      { metric: 'transportUtilization', test: (now, before) => now >= 85 && now - before >= 15 },
    ],
    passage: 'When round-trip time at least doubles and rises by 10 ms or more while utilization reaches 85% and rises at least 15 percentage points, investigate queueing. Verify the same probe endpoints and time window. Compare interface queue depths, discards, and utilization in both directions before attributing latency to congestion.',
    actions: [
      'Repeat the RTT measurement using the same probe endpoints and a comparable time window.',
      'Compare queue depths, discards, and interface utilization in both directions.',
    ],
  },
];
