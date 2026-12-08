import {
  DEFAULT_PROMISE_INTEGRITY_CONFIG,
  DEFAULT_SCORING_CONFIG,
  type ActivityEvent,
  type Commitment,
  type Supplier,
  type WorkspaceState,
} from '../types/domain';
import { addCalendarDays, getTodayISO } from '../utils/date';

interface DemoRevisionSeed {
  newOffset: number;
  reason: string;
  recordedOffset: number;
  recordedBy: string;
}

interface DemoCommitmentSeed {
  po: string;
  supplierId: string;
  item: string;
  qty: number;
  unit: string;
  valueUsd: number;
  orderOffset: number;     // days relative to today (negative = past)
  promisedOffset: number;  // days relative to today
  revisedOffset?: number;
  revisionReason?: string;
  revisionRecordedBy?: string;
  revisionChain?: DemoRevisionSeed[];
  actualOffset?: number;   // undefined = open commitment
  deliveredQty?: number;   // defaults to qty if actualOffset is set, else 0
  hadPartial?: boolean;
  closedShort?: boolean;
  evidence: string;
  notes: string;
}

export function createDemoWorkspace(anchorTodayISO: string = getTodayISO()): WorkspaceState {
  const createdBase = `${addCalendarDays(anchorTodayISO, -195)}T09:00:00.000Z`;

  const suppliers: Supplier[] = [
    {
      id: 'sup-kestrel',
      code: 'SUP-101',
      name: 'Kestrel Precision Machining',
      category: 'CNC & Metalwork',
      contactName: 'Hannah Sato',
      contactEmail: 'hsato@kestrelmachining.example',
      contactPhone: '+1 (503) 555-0148',
      location: 'Portland, OR',
      targetLeadTimeDays: 14,
      notes: 'Primary ISO 9001 CNC aluminum and stainless housing supplier. Consistent ASN notifications 48h prior to dispatch.',
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: 'sup-vanguard',
      code: 'SUP-102',
      name: 'Vanguard Fasteners & Alloys',
      category: 'Hardware & Fasteners',
      contactName: 'Marcus Delgado',
      contactEmail: 'mdelgado@vanguardalloys.example',
      contactPhone: '+1 (312) 555-0192',
      location: 'Chicago, IL',
      targetLeadTimeDays: 10,
      notes: 'High-tensile structural bolts, locknuts, and machined dowel pins on blanket call-off pricing.',
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: 'sup-meridian',
      code: 'SUP-103',
      name: 'Meridian Polymer Extrusions',
      category: 'Plastics & Molding',
      contactName: 'Priya Nair',
      contactEmail: 'pnair@meridianpolymer.example',
      contactPhone: '+1 (216) 555-0174',
      location: 'Cleveland, OH',
      targetLeadTimeDays: 16,
      notes: 'Custom HDPE seals and reinforced polymer shrouds. Resin colorant changeovers occasionally split large runs.',
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: 'sup-atlas',
      code: 'SUP-104',
      name: 'Atlas Industrial Hydraulics',
      category: 'Fluid Power & Valves',
      contactName: 'Derek Kowalski',
      contactEmail: 'dkowalski@atlashydraulics.example',
      contactPhone: '+1 (414) 555-0126',
      location: 'Milwaukee, WI',
      targetLeadTimeDays: 18,
      notes: 'Sole-source proportional manifold assemblies and pressure relief valves. Experiencing sub-tier spool casting bottlenecks since Q3.',
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: 'sup-northstar',
      code: 'SUP-105',
      name: 'Northstar Packaging Systems',
      category: 'Corrugated & Crating',
      contactName: 'Claire Tremblay',
      contactEmail: 'ctremblay@northstarpack.example',
      contactPhone: '+1 (612) 555-0163',
      location: 'Minneapolis, MN',
      targetLeadTimeDays: 9,
      notes: 'Export-grade ISPM-15 timber crates, foam inserts, and double-wall corrugated cartons.',
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: 'sup-redwood',
      code: 'SUP-106',
      name: 'Redwood Circuit Assemblies',
      category: 'Electronics & Controls',
      contactName: 'David Okafor',
      contactEmail: 'dokafor@redwoodcircuits.example',
      contactPhone: '+1 (512) 555-0181',
      location: 'Austin, TX',
      targetLeadTimeDays: 21,
      notes: 'PCB assembly and PLC sensor harnesses. Added second SMT line two months ago to resolve earlier backlog.',
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: 'sup-solstice',
      code: 'SUP-107',
      name: 'Solstice Coating Services',
      category: 'Surface Finishing',
      contactName: 'Elena Morozov',
      contactEmail: 'emorozov@solsticecoatings.example',
      contactPhone: '+1 (303) 555-0137',
      location: 'Denver, CO',
      targetLeadTimeDays: 12,
      notes: 'Newly onboarded Type III hard-anodizing and powder-coat vendor currently in trial evaluation window.',
      createdAt: `${addCalendarDays(anchorTodayISO, -48)}T11:30:00.000Z`,
      updatedAt: `${addCalendarDays(anchorTodayISO, -48)}T11:30:00.000Z`,
    },
  ];

  const seeds: DemoCommitmentSeed[] = [
    // Kestrel Precision Machining — Low Risk (10 evaluated, 9 on-time, steady)
    { po: 'PO-2026-1004', supplierId: 'sup-kestrel', item: '6061-T6 Bearing Housings (Rev C)', qty: 120, unit: 'pcs', valueUsd: 14400, orderOffset: -182, promisedOffset: -168, actualOffset: -169, evidence: 'BOL-KES-4410', notes: 'Arrived 1 day early; zero dimensional rejects on incoming QA.' },
    { po: 'PO-2026-1019', supplierId: 'sup-kestrel', item: 'Stainless Pump Shafts 316L', qty: 80, unit: 'pcs', valueUsd: 9600, orderOffset: -162, promisedOffset: -148, actualOffset: -148, evidence: 'BOL-KES-4482', notes: 'Delivered on schedule with mill certificates attached.' },
    { po: 'PO-2026-1037', supplierId: 'sup-kestrel', item: 'Motor Mounting Flanges CNC', qty: 200, unit: 'pcs', valueUsd: 11200, orderOffset: -141, promisedOffset: -127, actualOffset: -128, evidence: 'BOL-KES-4539', notes: 'Early drop off at Dock B.' },
    { po: 'PO-2026-1054', supplierId: 'sup-kestrel', item: 'Gearbox End Plates Machined', qty: 90, unit: 'pcs', valueUsd: 13500, orderOffset: -120, promisedOffset: -106, actualOffset: -106, evidence: 'BOL-KES-4611', notes: 'Full quantity verified on receipt.' },
    { po: 'PO-2026-1071', supplierId: 'sup-kestrel', item: 'Drive Coupling Hubs', qty: 150, unit: 'pcs', valueUsd: 10800, orderOffset: -101, promisedOffset: -87, actualOffset: -85, evidence: 'BOL-KES-4690', notes: '2-day carrier weather hold on I-5 corridor; notified prior to dispatch.' },
    { po: 'PO-2026-1088', supplierId: 'sup-kestrel', item: 'Aluminum Manifold Blocks', qty: 60, unit: 'pcs', valueUsd: 16200, orderOffset: -82, promisedOffset: -68, actualOffset: -68, evidence: 'BOL-KES-4752', notes: 'Complete lot received on committed date.' },
    { po: 'PO-2026-1102', supplierId: 'sup-kestrel', item: '6061-T6 Bearing Housings (Rev C)', qty: 140, unit: 'pcs', valueUsd: 16800, orderOffset: -64, promisedOffset: -50, actualOffset: -51, evidence: 'BOL-KES-4817', notes: 'Repeat order delivered 1 day early.' },
    { po: 'PO-2026-1118', supplierId: 'sup-kestrel', item: 'Precision Alignment Collars', qty: 300, unit: 'pcs', valueUsd: 7500, orderOffset: -47, promisedOffset: -33, actualOffset: -33, evidence: 'BOL-KES-4891', notes: 'Verified packaging and heat-lot labels.' },
    { po: 'PO-2026-1131', supplierId: 'sup-kestrel', item: 'Actuator Clevis Brackets', qty: 110, unit: 'pcs', valueUsd: 8900, orderOffset: -31, promisedOffset: -17, actualOffset: -17, evidence: 'BOL-KES-4964', notes: 'Delivered on time, full count.' },
    { po: 'PO-2026-1144', supplierId: 'sup-kestrel', item: 'Stainless Pump Shafts 316L', qty: 100, unit: 'pcs', valueUsd: 12000, orderOffset: -18, promisedOffset: -4, actualOffset: -5, evidence: 'BOL-KES-5028', notes: 'Received 1 day ahead of schedule.' },
    { po: 'PO-2026-1161', supplierId: 'sup-kestrel', item: 'Gearbox End Plates Machined', qty: 120, unit: 'pcs', valueUsd: 18000, orderOffset: -4, promisedOffset: 10, evidence: 'ASN-KES-5090', notes: 'In CNC roughing stage; ASN scheduled.' },

    // Vanguard Fasteners & Alloys — Low Risk (8 evaluated, 7 on-time, minor variance)
    { po: 'PO-2026-1009', supplierId: 'sup-vanguard', item: 'M12x45 Grade 10.9 Hex Bolts', qty: 5000, unit: 'pcs', valueUsd: 4200, orderOffset: -175, promisedOffset: -165, actualOffset: -165, evidence: 'BOL-VAN-8102', notes: 'Palletized bulk shipment received intact.' },
    { po: 'PO-2026-1028', supplierId: 'sup-vanguard', item: 'Hardened Dowel Pins 8x40mm', qty: 3000, unit: 'pcs', valueUsd: 3100, orderOffset: -151, promisedOffset: -141, actualOffset: -142, evidence: 'BOL-VAN-8194', notes: '1 day early.' },
    { po: 'PO-2026-1046', supplierId: 'sup-vanguard', item: 'Stainless Nylon Locknuts M10', qty: 8000, unit: 'pcs', valueUsd: 2950, orderOffset: -129, promisedOffset: -119, actualOffset: -119, evidence: 'BOL-VAN-8267', notes: 'Delivered complete.' },
    { po: 'PO-2026-1065', supplierId: 'sup-vanguard', item: 'Alloy Anchor Studs 3/4-10', qty: 1200, unit: 'pcs', valueUsd: 6400, orderOffset: -104, promisedOffset: -94, actualOffset: -91, evidence: 'BOL-VAN-8350', notes: '3-day delay due to zinc-nickel plating batch rework.' },
    { po: 'PO-2026-1084', supplierId: 'sup-vanguard', item: 'Socket Head Cap Screws M8', qty: 6000, unit: 'pcs', valueUsd: 3600, orderOffset: -80, promisedOffset: -70, actualOffset: -70, evidence: 'BOL-VAN-8421', notes: 'Full delivery on committed date.' },
    { po: 'PO-2026-1105', supplierId: 'sup-vanguard', item: 'Spring Washers & Shims Kit', qty: 400, unit: 'sets', valueUsd: 5200, orderOffset: -57, promisedOffset: -47, actualOffset: -47, evidence: 'BOL-VAN-8512', notes: 'Pre-kitted per assembly line spec.' },
    { po: 'PO-2026-1124', supplierId: 'sup-vanguard', item: 'M12x45 Grade 10.9 Hex Bolts', qty: 5000, unit: 'pcs', valueUsd: 4200, orderOffset: -35, promisedOffset: -25, actualOffset: -26, evidence: 'BOL-VAN-8604', notes: 'Received 1 day early.' },
    { po: 'PO-2026-1142', supplierId: 'sup-vanguard', item: 'Titanium Retaining Rings', qty: 1500, unit: 'pcs', valueUsd: 7800, orderOffset: -16, promisedOffset: -6, actualOffset: -6, evidence: 'BOL-VAN-8699', notes: 'Delivered on time with material cert.' },
    { po: 'PO-2026-1159', supplierId: 'sup-vanguard', item: 'Alloy Anchor Studs 3/4-10', qty: 1000, unit: 'pcs', valueUsd: 5400, orderOffset: -3, promisedOffset: 7, evidence: 'CONF-VAN-8741', notes: 'Awaiting standard LTL dispatch.' },

    // Meridian Polymer Extrusions — Moderate Risk (7 evaluated, occasional partial & 2 late)
    { po: 'PO-2026-1012', supplierId: 'sup-meridian', item: 'HDPE Perimeter Wiper Seals', qty: 600, unit: 'meters', valueUsd: 5100, orderOffset: -172, promisedOffset: -156, actualOffset: -156, evidence: 'BOL-MER-2104', notes: 'Spools arrived undamaged.' },
    { po: 'PO-2026-1033', supplierId: 'sup-meridian', item: 'Glass-Filled Nylon Shrouds', qty: 240, unit: 'pcs', valueUsd: 11800, orderOffset: -146, promisedOffset: -130, actualOffset: -127, hadPartial: true, evidence: 'BOL-MER-2188', notes: '160 pcs shipped on time; final 80 pcs arrived 3 days late after die cleaning.' },
    { po: 'PO-2026-1058', supplierId: 'sup-meridian', item: 'UHMW Conveyor Wear Strips', qty: 400, unit: 'meters', valueUsd: 6800, orderOffset: -116, promisedOffset: -100, actualOffset: -100, evidence: 'BOL-MER-2259', notes: 'On-time complete receipt.' },
    { po: 'PO-2026-1079', supplierId: 'sup-meridian', item: 'EPDM Compression Gaskets', qty: 1200, unit: 'pcs', valueUsd: 4900, orderOffset: -90, promisedOffset: -74, revisedOffset: -70, revisionReason: 'Raw EPDM compound delivery pushed 4 days by upstream refinery.', actualOffset: -71, evidence: 'BOL-MER-2341', notes: 'Met revised date 1 day early, +3d vs original promise.' },
    { po: 'PO-2026-1099', supplierId: 'sup-meridian', item: 'Polycarbonate Sight Guards', qty: 180, unit: 'pcs', valueUsd: 8200, orderOffset: -66, promisedOffset: -50, actualOffset: -50, evidence: 'BOL-MER-2412', notes: 'Complete lot received on time.' },
    { po: 'PO-2026-1121', supplierId: 'sup-meridian', item: 'Glass-Filled Nylon Shrouds', qty: 300, unit: 'pcs', valueUsd: 14700, orderOffset: -40, promisedOffset: -24, actualOffset: -22, hadPartial: true, evidence: 'BOL-MER-2498', notes: 'Split shipment across two trucks; balance arrived +2d.' },
    { po: 'PO-2026-1139', supplierId: 'sup-meridian', item: 'HDPE Perimeter Wiper Seals', qty: 800, unit: 'meters', valueUsd: 6800, orderOffset: -23, promisedOffset: -7, actualOffset: -7, evidence: 'BOL-MER-2560', notes: 'Delivered on time, full length.' },
    { po: 'PO-2026-1156', supplierId: 'sup-meridian', item: 'UHMW Conveyor Wear Strips', qty: 500, unit: 'meters', valueUsd: 8500, orderOffset: -12, promisedOffset: 4, evidence: 'CONF-MER-2614', notes: 'Extrusion scheduled for tomorrow.' },

    // Atlas Industrial Hydraulics — High Risk, Worsening Trend (8 evaluated, 4 consecutive late + 1 active overdue!)
    { po: 'PO-2026-1007', supplierId: 'sup-atlas', item: 'Proportional Control Valves V4', qty: 24, unit: 'units', valueUsd: 21600, orderOffset: -178, promisedOffset: -160, actualOffset: -160, evidence: 'BOL-ATL-7011', notes: 'Q2 order met promised schedule with pressure test logs.' },
    { po: 'PO-2026-1025', supplierId: 'sup-atlas', item: 'High-Pressure Relief Cartridges', qty: 60, unit: 'pcs', valueUsd: 10200, orderOffset: -156, promisedOffset: -138, actualOffset: -139, evidence: 'BOL-ATL-7084', notes: 'Arrived 1 day early.' },
    { po: 'PO-2026-1049', supplierId: 'sup-atlas', item: 'Hydraulic Check Valves 350 Bar', qty: 50, unit: 'pcs', valueUsd: 8750, orderOffset: -130, promisedOffset: -112, actualOffset: -112, evidence: 'BOL-ATL-7156', notes: 'On-time complete receipt.' },
    { po: 'PO-2026-1068', supplierId: 'sup-atlas', item: '4-Station Steel Manifold Blocks', qty: 18, unit: 'units', valueUsd: 19800, orderOffset: -108, promisedOffset: -90, actualOffset: -89, evidence: 'BOL-ATL-7229', notes: 'Minor 1-day slip during hydrostatic bench sign-off.' },
    { po: 'PO-2026-1091', supplierId: 'sup-atlas', item: 'Proportional Control Valves V4', qty: 30, unit: 'units', valueUsd: 27000, orderOffset: -84, promisedOffset: -66, revisedOffset: -61, revisionReason: 'Sub-tier spool casting foundry backlog.', actualOffset: -59, evidence: 'BOL-ATL-7315', notes: 'Missed both original (+7d) and revised (+2d) commitments.' },
    { po: 'PO-2026-1109', supplierId: 'sup-atlas', item: 'Pilot-Operated Sequence Valves', qty: 40, unit: 'units', valueUsd: 16400, orderOffset: -63, promisedOffset: -45, actualOffset: -36, evidence: 'BOL-ATL-7402', notes: '+9d delay; no proactive notice before due date.' },
    { po: 'PO-2026-1127', supplierId: 'sup-atlas', item: '4-Station Steel Manifold Blocks', qty: 20, unit: 'units', valueUsd: 22000, orderOffset: -46, promisedOffset: -28, revisedOffset: -20, revisionReason: 'Test stand calibration failure and seal shortage.', actualOffset: -17, hadPartial: true, evidence: 'BOL-ATL-7488', notes: 'First 12 shipped late; remaining 8 arrived +11d vs original promise.' },
    {
      po: 'PO-2026-1136',
      supplierId: 'sup-atlas',
      item: 'Proportional Control Valves V4',
      qty: 28,
      unit: 'units',
      valueUsd: 25200,
      orderOffset: -36,
      promisedOffset: -18,
      revisedOffset: -10,
      revisionReason: 'Solenoid coil backorder at sub-vendor.',
      revisionChain: [
        {
          newOffset: -14,
          reason: 'Initial solenoid coil shipment held in inbound inspection (+4d).',
          recordedOffset: -22,
          recordedBy: 'S. Patel (Buyer)',
        },
        {
          newOffset: -10,
          reason: 'Solenoid coil backorder at sub-vendor pushed final assembly (+4d).',
          recordedOffset: -16,
          recordedBy: 'R. Chen (Sr. Buyer)',
        },
      ],
      actualOffset: -4,
      evidence: 'BOL-ATL-7541',
      notes: '+14d delay forced overtime shift on Assembly Line 2.',
    },
    { po: 'PO-2026-1149', supplierId: 'sup-atlas', item: 'High-Pressure Relief Cartridges', qty: 75, unit: 'pcs', valueUsd: 12750, orderOffset: -24, promisedOffset: -6, evidence: 'EMAIL-ATL-1129', notes: 'OVERDUE: Escalated twice to account manager; tracking number still pending.' },

    // Northstar Packaging Systems — High Risk, Frequent Partial Deliveries & Delays (7 evaluated + 1 partial overdue)
    { po: 'PO-2026-1015', supplierId: 'sup-northstar', item: 'ISPM-15 Export Timber Crates', qty: 45, unit: 'units', valueUsd: 13500, orderOffset: -168, promisedOffset: -159, actualOffset: -153, hadPartial: true, evidence: 'BOL-NOR-3102', notes: 'Delivered 30 first, remaining 15 arrived +6d late.' },
    { po: 'PO-2026-1039', supplierId: 'sup-northstar', item: 'Double-Wall Master Cartons', qty: 1200, unit: 'boxes', valueUsd: 4800, orderOffset: -138, promisedOffset: -129, actualOffset: -129, evidence: 'BOL-NOR-3189', notes: 'On-time full pallet load.' },
    { po: 'PO-2026-1061', supplierId: 'sup-northstar', item: 'Die-Cut PE Foam Insert Sets', qty: 500, unit: 'sets', valueUsd: 7250, orderOffset: -112, promisedOffset: -103, actualOffset: -97, deliveredQty: 460, hadPartial: true, closedShort: true, evidence: 'BOL-NOR-3251', notes: 'Closed short by 40 sets after water-jet breakdown; arrived +6d.' },
    { po: 'PO-2026-1082', supplierId: 'sup-northstar', item: 'ISPM-15 Export Timber Crates', qty: 60, unit: 'units', valueUsd: 18000, orderOffset: -87, promisedOffset: -78, revisedOffset: -74, revisionReason: 'Heat-treatment kiln queue delay.', actualOffset: -73, hadPartial: true, evidence: 'BOL-NOR-3328', notes: 'Split over two flatbed loads; final batch +5d vs original.' },
    { po: 'PO-2026-1104', supplierId: 'sup-northstar', item: 'Heavy-Duty Corner Board Protectors', qty: 2000, unit: 'pcs', valueUsd: 2600, orderOffset: -61, promisedOffset: -52, actualOffset: -52, evidence: 'BOL-NOR-3409', notes: 'Full quantity received on time.' },
    { po: 'PO-2026-1122', supplierId: 'sup-northstar', item: 'Die-Cut PE Foam Insert Sets', qty: 600, unit: 'sets', valueUsd: 8700, orderOffset: -41, promisedOffset: -32, actualOffset: -24, hadPartial: true, evidence: 'BOL-NOR-3485', notes: '+8d late; partial delivery required emergency buffer draw.' },
    { po: 'PO-2026-1138', supplierId: 'sup-northstar', item: 'ISPM-15 Export Timber Crates', qty: 50, unit: 'units', valueUsd: 15000, orderOffset: -22, promisedOffset: -13, actualOffset: -8, deliveredQty: 44, hadPartial: true, closedShort: true, evidence: 'BOL-NOR-3552', notes: '6 crates damaged during loading; buyer closed PO short to expedite export.' },
    { po: 'PO-2026-1152', supplierId: 'sup-northstar', item: 'Double-Wall Master Cartons', qty: 1500, unit: 'boxes', valueUsd: 6000, orderOffset: -13, promisedOffset: -3, deliveredQty: 900, hadPartial: true, evidence: 'BOL-NOR-3611-A', notes: '900 boxes received; remaining 600 backordered past due date.' },

    // Redwood Circuit Assemblies — Moderate Risk, Improving Trend (6 evaluated: earlier 3 late, recent 3 on-time/early!)
    { po: 'PO-2026-1018', supplierId: 'sup-redwood', item: 'Motor Controller PCBA v2.4', qty: 75, unit: 'units', valueUsd: 26250, orderOffset: -176, promisedOffset: -155, actualOffset: -146, evidence: 'BOL-RED-9012', notes: '+9d delay during microcontroller allocation crunch.' },
    { po: 'PO-2026-1044', supplierId: 'sup-redwood', item: 'PLC Sensor Wiring Harnesses', qty: 150, unit: 'sets', valueUsd: 12400, orderOffset: -145, promisedOffset: -124, revisedOffset: -119, revisionReason: 'Connector crimp tooling replacement.', actualOffset: -118, evidence: 'BOL-RED-9088', notes: '+6d vs original promise.' },
    { po: 'PO-2026-1073', supplierId: 'sup-redwood', item: 'Operator HMI Display Modules', qty: 40, unit: 'units', valueUsd: 18400, orderOffset: -114, promisedOffset: -93, actualOffset: -89, evidence: 'BOL-RED-9164', notes: '+4d delay before second SMT line commissioned.' },
    { po: 'PO-2026-1097', supplierId: 'sup-redwood', item: 'Motor Controller PCBA v2.4', qty: 80, unit: 'units', valueUsd: 28000, orderOffset: -86, promisedOffset: -65, actualOffset: -65, evidence: 'BOL-RED-9237', notes: 'On-time delivery after new SMT line went live.' },
    { po: 'PO-2026-1119', supplierId: 'sup-redwood', item: 'PLC Sensor Wiring Harnesses', qty: 160, unit: 'sets', valueUsd: 13200, orderOffset: -58, promisedOffset: -37, actualOffset: -38, evidence: 'BOL-RED-9310', notes: '1 day early; 100% AOI pass report included.' },
    { po: 'PO-2026-1141', supplierId: 'sup-redwood', item: 'Safety Interlock Relay Boards', qty: 95, unit: 'units', valueUsd: 15600, orderOffset: -32, promisedOffset: -11, actualOffset: -11, evidence: 'BOL-RED-9394', notes: 'Delivered on committed date.' },
    { po: 'PO-2026-1158', supplierId: 'sup-redwood', item: 'Operator HMI Display Modules', qty: 50, unit: 'units', valueUsd: 23000, orderOffset: -9, promisedOffset: 12, evidence: 'CONF-RED-9442', notes: 'Component kitting verified complete.' },

    // Solstice Coating Services — Insufficient Data (only 2 completed + 1 pending)
    { po: 'PO-2026-1129', supplierId: 'sup-solstice', item: 'Type III Hard Anodize — Trial Lot A', qty: 40, unit: 'pcs', valueUsd: 2800, orderOffset: -42, promisedOffset: -30, actualOffset: -30, evidence: 'BOL-SOL-1008', notes: 'Initial qualification batch completed on time; coating thickness verified.' },
    { po: 'PO-2026-1146', supplierId: 'sup-solstice', item: 'Industrial Epoxy Powder Coat — Lot B', qty: 65, unit: 'pcs', valueUsd: 3900, orderOffset: -21, promisedOffset: -9, actualOffset: -7, evidence: 'BOL-SOL-1024', notes: '+2d due to masking fixture adjustment on trial order.' },
    { po: 'PO-2026-1162', supplierId: 'sup-solstice', item: 'Type III Hard Anodize — Trial Lot C', qty: 55, unit: 'pcs', valueUsd: 3650, orderOffset: -5, promisedOffset: 7, evidence: 'CONF-SOL-1041', notes: 'Third trial commitment; completion will reach scoring threshold.' },

    // Additional upcoming open commitments for proactive Risk Radar coverage (appended so prior IDs cmt-101..cmt-155 stay unchanged)
    { po: 'PO-2026-1163', supplierId: 'sup-atlas', item: 'Proportional Control Valves V4', qty: 22, unit: 'units', valueUsd: 19800, orderOffset: -12, promisedOffset: 6, evidence: 'CONF-ATL-7604', notes: 'Scheduled for Assembly Line 2 replenishment; pre-dispatch verification pending.' },
    { po: 'PO-2026-1164', supplierId: 'sup-northstar', item: 'ISPM-15 Export Timber Crates', qty: 40, unit: 'units', valueUsd: 12000, orderOffset: -2, promisedOffset: 9, evidence: 'CONF-NOR-3655', notes: 'Export shipment crating order; full-lot delivery requested.' },
  ];

  const commitments: Commitment[] = seeds.map((s, idx) => {
    const orderDate = addCalendarDays(anchorTodayISO, s.orderOffset);
    const promisedDate = addCalendarDays(anchorTodayISO, s.promisedOffset);
    const revisedDate =
      s.revisedOffset !== undefined
        ? addCalendarDays(anchorTodayISO, s.revisedOffset)
        : undefined;
    const actualDeliveryDate =
      s.actualOffset !== undefined
        ? addCalendarDays(anchorTodayISO, s.actualOffset)
        : undefined;
    const deliveredQuantity =
      s.deliveredQty !== undefined
        ? s.deliveredQty
        : actualDeliveryDate
          ? s.qty
          : 0;

    const revisions = s.revisionChain
      ? s.revisionChain.map((step, ri) => {
          const prevDate =
            ri === 0
              ? promisedDate
              : addCalendarDays(anchorTodayISO, s.revisionChain![ri - 1].newOffset);
          return {
            id: `rev-${idx + 1}-${ri + 1}`,
            previousDate: prevDate,
            newDate: addCalendarDays(anchorTodayISO, step.newOffset),
            reason: step.reason,
            recordedAt: `${addCalendarDays(anchorTodayISO, step.recordedOffset)}T14:20:00.000Z`,
            recordedBy: step.recordedBy,
          };
        })
      : revisedDate && s.revisionReason
        ? [
            {
              id: `rev-${idx + 1}`,
              previousDate: promisedDate,
              newDate: revisedDate,
              reason: s.revisionReason,
              recordedAt: `${addCalendarDays(promisedDate, -3)}T14:20:00.000Z`,
              recordedBy: s.revisionRecordedBy ?? (idx % 2 === 0 ? 'S. Patel (Buyer)' : 'R. Chen (Sr. Buyer)'),
            },
          ]
        : [];

    const receipts = [];
    if (actualDeliveryDate && s.hadPartial && !s.closedShort) {
      const firstQty = Math.round(deliveredQuantity * 0.6);
      const secondQty = deliveredQuantity - firstQty;
      receipts.push(
        {
          id: `rcpt-${idx + 1}-a`,
          receivedDate: promisedDate,
          quantity: firstQty,
          evidenceRef: `${s.evidence}-A`,
          notes: 'Initial partial receipt logged at receiving dock.',
          recordedAt: `${promisedDate}T11:15:00.000Z`,
        },
        {
          id: `rcpt-${idx + 1}-b`,
          receivedDate: actualDeliveryDate,
          quantity: secondQty,
          evidenceRef: `${s.evidence}-B`,
          notes: 'Final balance delivery logged.',
          recordedAt: `${actualDeliveryDate}T15:40:00.000Z`,
        }
      );
    } else if (actualDeliveryDate) {
      receipts.push({
        id: `rcpt-${idx + 1}-a`,
        receivedDate: actualDeliveryDate,
        quantity: deliveredQuantity,
        evidenceRef: s.evidence,
        notes: s.closedShort
          ? 'Short quantity received and commitment closed.'
          : 'Complete order received.',
        recordedAt: `${actualDeliveryDate}T15:10:00.000Z`,
      });
    } else if (deliveredQuantity > 0) {
      receipts.push({
        id: `rcpt-${idx + 1}-a`,
        receivedDate: addCalendarDays(promisedDate, -1),
        quantity: deliveredQuantity,
        evidenceRef: s.evidence,
        notes: 'Partial shipment received; remaining balance open.',
        recordedAt: `${addCalendarDays(promisedDate, -1)}T13:25:00.000Z`,
      });
    }

    const updatedDate = actualDeliveryDate ?? revisedDate ?? orderDate;

    const createdAt = `${orderDate}T09:30:00.000Z`;

    return {
      id: `cmt-${idx + 101}`,
      supplierId: s.supplierId,
      poNumber: s.po,
      itemDescription: s.item,
      orderedQuantity: s.qty,
      deliveredQuantity,
      unit: s.unit,
      orderValueUsd: s.valueUsd,
      orderDate,
      promisedDate,
      originalPromisedDate: promisedDate,
      originalPromiseCreatedAt: createdAt,
      revisedDate,
      actualDeliveryDate,
      hadPartialDelivery: Boolean(s.hadPartial),
      closedShort: Boolean(s.closedShort),
      notes: s.notes,
      evidenceRef: s.evidence,
      revisions,
      receipts,
      createdAt,
      updatedAt: `${updatedDate}T16:00:00.000Z`,
    };
  });

  const activities: ActivityEvent[] = [
    {
      id: 'act-1',
      type: 'commitment_created',
      title: 'Created PO-2026-1159',
      detail: 'Vanguard Fasteners & Alloys · 1,000 pcs Alloy Anchor Studs',
      supplierId: 'sup-vanguard',
      timestamp: `${addCalendarDays(anchorTodayISO, -3)}T10:15:00.000Z`,
    },
    {
      id: 'act-2',
      type: 'delivery_recorded',
      title: 'Recorded delivery for PO-2026-1136 (+14d late)',
      detail: 'Atlas Industrial Hydraulics · 28/28 units Proportional Control Valves V4',
      supplierId: 'sup-atlas',
      timestamp: `${addCalendarDays(anchorTodayISO, -4)}T15:40:00.000Z`,
    },
    {
      id: 'act-3',
      type: 'delivery_recorded',
      title: 'Partial receipt logged for PO-2026-1152',
      detail: 'Northstar Packaging Systems · 900/1,500 boxes received (600 open)',
      supplierId: 'sup-northstar',
      timestamp: `${addCalendarDays(anchorTodayISO, -4)}T13:25:00.000Z`,
    },
    {
      id: 'act-4',
      type: 'commitment_created',
      title: 'Created PO-2026-1161',
      detail: 'Kestrel Precision Machining · 120 pcs Gearbox End Plates',
      supplierId: 'sup-kestrel',
      timestamp: `${addCalendarDays(anchorTodayISO, -4)}T09:30:00.000Z`,
    },
    {
      id: 'act-5',
      type: 'delivery_recorded',
      title: 'Recorded delivery for PO-2026-1144 (-1d early)',
      detail: 'Kestrel Precision Machining · 100/100 pcs Stainless Pump Shafts 316L',
      supplierId: 'sup-kestrel',
      timestamp: `${addCalendarDays(anchorTodayISO, -5)}T14:50:00.000Z`,
    },
    {
      id: 'act-6',
      type: 'commitment_created',
      title: 'Created PO-2026-1162',
      detail: 'Solstice Coating Services · 55 pcs Type III Hard Anodize (Trial Lot C)',
      supplierId: 'sup-solstice',
      timestamp: `${addCalendarDays(anchorTodayISO, -5)}T11:05:00.000Z`,
    },
    {
      id: 'act-7',
      type: 'delivery_recorded',
      title: 'Recorded delivery for PO-2026-1142 (On time)',
      detail: 'Vanguard Fasteners & Alloys · 1,500/1,500 pcs Titanium Retaining Rings',
      supplierId: 'sup-vanguard',
      timestamp: `${addCalendarDays(anchorTodayISO, -6)}T16:10:00.000Z`,
    },
    {
      id: 'act-8',
      type: 'delivery_recorded',
      title: 'Recorded delivery for PO-2026-1146 (+2d late)',
      detail: 'Solstice Coating Services · 65/65 pcs Industrial Epoxy Powder Coat',
      supplierId: 'sup-solstice',
      timestamp: `${addCalendarDays(anchorTodayISO, -7)}T15:00:00.000Z`,
    },
    {
      id: 'act-9',
      type: 'delivery_recorded',
      title: 'Closed PO-2026-1138 short (+5d late)',
      detail: 'Northstar Packaging Systems · 44/50 units Export Timber Crates',
      supplierId: 'sup-northstar',
      timestamp: `${addCalendarDays(anchorTodayISO, -8)}T14:15:00.000Z`,
    },
    {
      id: 'act-10',
      type: 'date_revised',
      title: 'Revised promised date on PO-2026-1136',
      detail: 'Atlas Industrial Hydraulics · Pushed +8d due to solenoid coil backorder',
      supplierId: 'sup-atlas',
      timestamp: `${addCalendarDays(anchorTodayISO, -21)}T14:20:00.000Z`,
    },
  ];

  return {
    version: 1,
    suppliers,
    commitments,
    scoringConfig: { ...DEFAULT_SCORING_CONFIG },
    promiseIntegrityConfig: { ...DEFAULT_PROMISE_INTEGRITY_CONFIG },
    activities,
    aiCache: {},
  };
}
