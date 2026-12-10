export const sites = Object.fromEntries(`30KDI0033 PUNGGOLAKA_CM
30KDI0042 BONGGOYA_TB
21PLK0112 BERENG_SEBANGAU_MT
22SMR0202 LEMPAKE2_PL
16BDO0037 TAMANSARI_BONDOWOSO_PL
16JBR0247 PAKUSARI2_MT
16JBR0256 PAKUSARI1_IB
16LMJ0008 SUPITURANG_IB
16LMJ0031 SUMBERWULUHCANDIPURO_MT
16PCN0019 ARJOWINANGUN_PCN_ST
16SPG0056 DALPENANG_PL
16TBN0063 PUCANGAN_TBN_PL
16BWI0119 MUNCAR2_MT
16BDO0073 MANGLI_BDO_TB
16JBR0026 SUKORENOJEMBER_ST
16JBR0243 HUB_MT_HARYONO_SUMBERSARI_PL
16PCN0028 PURWOREJO_PACITAN_CG
16PSN0028 PASURUAN_KOTA_BL
16SMP0033 SARONGGI_SUMENEP_ST
16SBY0137 KALIANAK_EP
10MGR0005 LINTANG_TB
10TJN0001 SELAT_NASIK_EP
03PAI0012 LINGGAJATI_TARUSAN_MT
04PBR0047 TUGU_SONGKET_PL
04PBR0088 KAMBOJA_DELIMA_TB
04PBR0223 JLSEKOLAH2_GT
06SGE0034 RENGAS_BATANGHARI_PL
05TPI0018 SEBONG_PAREH_MT
12JKP0070 BESI_JKT_TM
27BKU0066 FATUFIA_LIME_STONE
27BKU0128 FATUFIA_MESS_UTARAC2_TO
27BKU0037 FATUFIA_SERVER_TENANT
27BKU0063 FATUFIA_TENANTE_TO
13DPK0223 HARJAMUKTICIMANGGIS2_BL
27BKU0064 HCAI1
27BKU0039 HYNC1_TO
12JKP0608 JLIMAM_BONJOL_BL
27BKU0091 LIME_STONE2
15SMN0034 MI_AMBARKETAWANG002_BL
11TGN0250 MI_CIAKAR_TGN1_BL
13DPK0378 MI_CILANGKAPDEPOK_BL
13DPK0392 MI_CIMPAEUN001_BL
12JKT0285 MI_CIRACAS017_BL
15SMN0184 MI_CONDONGCATUR037_BL
13DPK0015 MI_CURUG001_BL
12JKT0060 MI_DUKUH015_BL
13DPK0029 MI_DURENSERIBU003_BL
14SMG0103 MI_GISIKDRONO011_BL
12JKS0171 MI_GROGOLSELATAN002_BL
14SKA0120 MI_JAGALAN007_BL
13BKS0238 MI_JAKA_SAMPURNA009_BL
16SDA0353 MI_JANTI_BL
14SKA0052 MI_JAYENGAN001_BL
12JKB0302 MI_KEDANGKALIANGKE2_BL
12JKB0190 MI_KEMBANGANSELATAN025_BL
16SDA0224 MI_LARANGAN_SIDOARJO006_BL
14SKA0049 MI_MANGKUBUMEN011_BL
27BKU0020 MI_MENARA_INJEKSI_CS
12JKS0464 MI_MSJDBAITULHUDA_BL
13BKS0441 MI_MUSTIKA_SARI001_BL
13DPK0093 MI_PASIRPUTIH005_BL
12JKU0396 MI_PEGANGSAANDUA031_BL
12JKT0534 MI_PONDOKKELAPA011_BL
12JKT0592 MI_PULOGEBANG002_BL
14SKA0053 MI_PUNGGAWAN001_BL
16PSN0001 MI_RANDUSARI_PASURUAN001_BL
14PKL0030 MI_SAMPANGANPEKALONGAN001_BL
14SKA0114 MI_SANGKRAH001_BL
13CKR0141 MI_SATRIA_JAYA001_BL
13DPK0056 MI_SAWANGANBARU001_BL
16SDA0331 MI_SAWOTRATAP_BL
16GSK0151 MI_SEKAR_KURUNG_BL
14SKA0057 MI_SERENGAN004_BL
14SKA0045 MI_SERENGAN006_BL`.split('\n').map(row => row.split(' ')));

export const profiles = {
  radio: {
    domain: 'Radio access', metrics: ['throughput', 'utilization', 'rsrp', 'handover'],
    missingMetric: 'rsrp', missingLabel: 'RSRP',
  },
  optical: {
    domain: 'Optical transport', metrics: ['carrierUp', 'opticalLoss', 'receivePower'],
    missingMetric: 'opticalLoss', missingLabel: 'optical LOS',
  },
  transport: {
    domain: 'IP transport', metrics: ['rtt', 'transportUtilization', 'packetLoss'],
    missingMetric: 'transportUtilization', missingLabel: 'transport utilization',
  },
};

export function siteLabel(siteId) {
  return `${siteId} / ${sites[siteId]}`;
}

const historicalSteps = [
  ['Matched the link-down and loss-of-signal timestamps at both endpoints.', 'Inspected and reseated the affected patch connection.', 'Verified that the port returned to Up and the loss-of-signal alarm cleared.'],
  ['Compared sector-edge RSRP against the neighboring sectors and the earlier baseline.', 'Reviewed antenna alarms and corrected the simulated antenna alignment issue.', 'Repeated signal and throughput measurements after the correction.'],
  ['Repeated RTT probes between the same metro ring endpoints during the busy hour.', 'Compared queue depths and discards in both directions and moved the simulated traffic off the congested path.', 'Confirmed RTT and utilization returned near baseline.'],
  ['Compared active users and PRB utilization with the same busy hour on prior days.', 'Checked adjacent-sector capacity and tested traffic redistribution.', 'Verified that busy-hour throughput improved with lower utilization.'],
  ['Matched port-down and loss-of-signal alarms and checked maintenance records.', 'Checked both transceivers and replaced the simulated failed jumper.', 'Confirmed link stability and normal receive power after restoration.'],
  ['Repeated RTT probes on the same uplink and reviewed queue depth and interface discards.', 'Moved the simulated peak traffic to a path with spare capacity.', 'Repeated the probes and checked that delay returned near baseline.'],
  ['Grouped handover failures by target cell and cause code.', 'Compared neighbor relations with the change log and corrected the affected simulated relation.', 'Verified handover success against the baseline.'],
  ['Compared RSRP and throughput with adjacent sectors.', 'Reviewed radio alarms and corrected the affected sector configuration in the simulation.', 'Repeated the coverage measurements after the change.'],
  ['Reproduced the RTT and packet loss increase using the same probe endpoints.', 'Compared queue depths and discards, then redistributed simulated traffic.', 'Confirmed both RTT and packet loss improved after redistribution.'],
  ['Reviewed the RSRP distribution and checked radio alarms and recent antenna changes.', 'Corrected the simulated coverage issue before retesting mobility.', 'Verified that signal strength and handover success recovered.'],
];

export const historicalIncidents = [
  ['30KDI0033', 'optical', 'Fiber outage with active LOS', 'The aggregation uplink stopped forwarding traffic.',
    { carrierUp: true, opticalLoss: false, receivePower: -12 },
    { carrierUp: false, opticalLoss: true, receivePower: null }],
  ['30KDI0042', 'radio', 'Signal degradation at sector edge', 'Reports of slow service clustered along the sector edge.',
    { throughput: 63, utilization: 54, rsrp: -88, handover: 97 },
    { throughput: 31, utilization: 56, rsrp: -103, handover: 96 }],
  ['21PLK0112', 'transport', 'Metro ring delay during peak hour', 'Round-trip delay rose during the busy period.',
    { rtt: 9, transportUtilization: 52, packetLoss: 0.1 },
    { rtt: 35, transportUtilization: 91, packetLoss: 0.8 }],
  ['22SMR0202', 'radio', 'Busy-hour throughput drop', 'Throughput fell while resource usage rose.',
    { throughput: 78, utilization: 60, rsrp: -90, handover: 98 },
    { throughput: 28, utilization: 93, rsrp: -92, handover: 97 }],
  ['16JBR0247', 'optical', 'Optical uplink outage', 'An optical port dropped and reported a loss-of-signal alarm.',
    { carrierUp: true, opticalLoss: false, receivePower: -14 },
    { carrierUp: false, opticalLoss: true, receivePower: null }],
  ['16JBR0256', 'transport', 'Elevated RTT on a busy uplink', 'Probe delay rose at the same time as interface utilization.',
    { rtt: 11, transportUtilization: 45, packetLoss: 0 },
    { rtt: 37, transportUtilization: 88, packetLoss: 0.2 }],
  ['16LMJ0008', 'radio', 'Mobility failures near sector boundary', 'Reported session interruptions clustered around handovers.',
    { throughput: 72, utilization: 53, rsrp: -91, handover: 98 },
    { throughput: 64, utilization: 59, rsrp: -93, handover: 77 }],
  ['16LMJ0031', 'radio', 'Weak signal and declining throughput', 'Downlink performance fell as median signal strength declined.',
    { throughput: 58, utilization: 46, rsrp: -90, handover: 98 },
    { throughput: 29, utilization: 48, rsrp: -104, handover: 98 }],
  ['16PCN0019', 'transport', 'Transport delay and packet loss increase', 'The delay probe and interface telemetry both moved away from baseline.',
    { rtt: 12, transportUtilization: 57, packetLoss: 0.1 },
    { rtt: 36, transportUtilization: 92, packetLoss: 0.7 }],
  ['16SPG0056', 'radio', 'Coverage and mobility degradation', 'Lower signal strength coincided with slow downloads and more handover failures.',
    { throughput: 80, utilization: 57, rsrp: -91, handover: 98 },
    { throughput: 37, utilization: 65, rsrp: -106, handover: 85 }],
].map(([siteId, profile, title, summary, baseline, current], index) => ({
  id: `HIST-${String(index + 1).padStart(3, '0')}`,
  site: siteLabel(siteId),
  title, summary, baseline, current,
  performedSteps: historicalSteps[index],
  domain: profiles[profile].domain,
  missingMetric: profiles[profile].missingMetric,
  missingLabel: profiles[profile].missingLabel,
}));
