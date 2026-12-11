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
      "Align cell, carrier, busy-hour interval and sample count. Compare active users, DL throughput and PRB load with the same hour on comparable days.",
      "Check whether throughput recovers outside the peak. Compare adjacent sectors and inspect radio quality, retransmissions and backhaul utilization in the affected interval.",
      "If demand and PRB load rise together while radio quality and transport remain stable, send recurring hotspots to capacity planning. If several cells slow down on one uplink, investigate transport first.",
    ],
    verification: "Compare throughput, PRB use and user count at the next comparable busy hour. Record the service impact and whether the pattern recurs.",
    escalation: "Send cell and sector IDs, busy-hour windows, active-user counts, PRB and throughput trends, and adjacent-sector headroom to RAN capacity planning.",
    reference: { title: "3GPP TS 32.425 · E-UTRAN performance measurements", url: "https://portal.3gpp.org/Specifications.aspx?WiUid=60165&q=1" }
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
      "Compare median RSRP and its distribution for the same sector, band and observation area. Record sample counts and any shift in where users were measured.",
      "Check neighboring sectors in the same interval. Correlate the onset with radio alarms, transmit-power changes, antenna tilt or recent site work.",
      "If degradation is localized to one sector, request an RF or field review of that antenna path. If RSRP is stable but radio quality drops, collect interference and load measurements.",
    ],
    verification: "Repeat measurements over comparable locations and load. Verify that both RSRP distribution and user throughput recover.",
    escalation: "Give RF optimization the affected sector, band, measurement window, sample counts, neighboring-sector comparison and change or alarm timestamps.",
    reference: { title: "3GPP TS 36.214 §5.1.1 · LTE reference signal received power", url: "https://www.etsi.org/deliver/etsi_ts/136200_136299/136214/18.00.00_60/ts_136214v180000p.pdf" }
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
      "Compare attempts, successes and failures for the same source-to-target pair and time window. Check whether a small number of attempts explains the percentage swing.",
      "Separate preparation failures from execution failures. For preparation failures, check target availability, admission rejections and signaling alarms. For execution failures, compare target radio quality and coverage overlap.",
      "Rank affected target cells by failed attempts. Check whether the worst relations coincide with recent neighbor changes or a target outage.",
    ],
    verification: "Verify success rates and absolute failure counts for the original cell pair over a comparable number of attempts. Check both handover directions separately.",
    escalation: "Send the source and target cell IDs, direction, attempts, failure stage, cause codes, timestamps and relevant configuration changes to RAN mobility support.",
    reference: { title: "3GPP TS 32.425 · E-UTRAN performance measurements", url: "https://portal.3gpp.org/Specifications.aspx?WiUid=60165&q=1" }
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
      "Identify both endpoint ports and the affected circuit. Align link-down and LOS timestamps and check maintenance records, remote power and administrative state.",
      "Compare local Rx with remote Tx, then reverse direction. Record readings in dBm and the alarm limits for each installed optic. Mark unavailable readings as missing.",
      "If one receiver reports low power, trace that direction through the patching and span records. If both ends lose multiple circuits together, correlate shared equipment or route alarms before dispatch.",
    ],
    verification: "Confirm both endpoints are up, LOS has cleared and received power is within the installed optic limits. Verify traffic passes and inspect new errors or link flaps during the observation window.",
    escalation: "Give optical transport or field operations the circuit ID, both ports, optic types, Tx/Rx readings and limits, alarm times, maintenance ticket and affected services.",
    reference: { title: "Cisco · Troubleshoot transceivers in IOS XE enterprise routers", url: "https://www.cisco.com/c/en/us/support/docs/ios-nx-os-software/ios-xe-17/226619-troubleshoot-transceivers-in-cisco-ios.html" }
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
      "Repeat the RTT probe with the same endpoints, packet size, traffic class and sampling interval. Compare median and tail latency, packet loss and probe count.",
      "Align delay spikes with directional interface utilization, queue depth and discard counter increments. Short bursts can be hidden by long averaging intervals.",
      "If the same egress queue builds during delay spikes, investigate contention or shaping on that interface. If the path changed or queues stayed flat, compare routing and endpoint response time.",
    ],
    verification: "Repeat the same probes under comparable load. Record RTT distribution, loss and queue discard increments and verify that service delay returned to its expected range.",
    escalation: "Send IP transport operations the probe parameters, path, interface and direction, traffic class, queue counters and time-aligned RTT and utilization graphs.",
    reference: { title: "IETF RFC 2681 · A round-trip delay metric for IPPM", url: "https://www.rfc-editor.org/rfc/rfc2681" }
  },
];
