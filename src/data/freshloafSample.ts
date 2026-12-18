import type {
  BusinessProfile,
  DailyReport,
  ImportBatch,
  L0AssignmentState,
  Product,
  ReportingCycle,
  SalesRecordRaw,
  SourceRegisterEntry,
  Store,
  WorkspaceState,
} from '../types/retail';
import { enumerateDates } from '../utils/calculations';
import { validateDataset } from '../utils/validationEngine';

export const DEFAULT_BUSINESS_PROFILE: BusinessProfile = {
  businessId: 'BIZ_FRESHLOAF_PATNA',
  businessName: 'FreshLoaf Bakery',
  city: 'Patna, Bihar',
  currency: 'INR',
  currencySymbol: '₹',
  reportingPeriodStart: '2026-11-30',
  reportingPeriodEnd: '2026-12-13',
  expectedDailyReportsPerStore: 1,
  expectedTotalReports: 28,
  submissionDeadlineTime: '10:00',
  isSampleData: true,
  assumptions: [
    {
      id: 'ASM_01',
      label: 'Two-store Patna scope',
      detail: 'FreshLoaf Campus (students/staff) and FreshLoaf Family (residential families).',
      editable: true,
    },
    {
      id: 'ASM_02',
      label: 'Daily report expectation',
      detail: '1 daily report per store per day (28 expected reports across 30 Nov–13 Dec 2026), due next day by 10:00 AM.',
      editable: true,
    },
    {
      id: 'ASM_03',
      label: 'Missing vs Confirmed zero sales',
      detail: 'A missing daily report means sales are UNKNOWN (never zero). Only an explicitly submitted zero-sales report proves ₹0.',
      editable: false,
    },
    {
      id: 'ASM_04',
      label: 'Discount and gross/net accounting',
      detail: 'Gross = Quantity × Unit Price; Net = Gross − Discount. Discounts are stored separately and never duplicated across lines.',
      editable: false,
    },
    {
      id: 'ASM_05',
      label: 'College event segmentation',
      detail: 'Bulk institutional orders tagged COLLEGE_EVENT remain in total sales but are segmented separately from routine retail demand.',
      editable: true,
    },
    {
      id: 'ASM_06',
      label: 'Fictional project dataset notice',
      detail: 'All FreshLoaf Bakery records, store names, and transactions are fictional educational project data.',
      editable: false,
    },
  ],
};

export const CORE_GOVERNANCE_ASSUMPTIONS = DEFAULT_BUSINESS_PROFILE.assumptions.filter((a) =>
  ['ASM_03', 'ASM_04', 'ASM_05'].includes(a.id)
);

export const SAMPLE_STORES: Store[] = [
  {
    store_id: 'STR_01',
    store_name: 'FreshLoaf Campus',
    location: 'Boring Road & Patna University Corridor, Patna',
    customer_segment: 'Students & College Staff',
  },
  {
    store_id: 'STR_02',
    store_name: 'FreshLoaf Family',
    location: 'Kankarbagh Main Road, Patna',
    customer_segment: 'Residential Families',
  },
];

export const SAMPLE_PRODUCTS: Product[] = [
  {
    product_id: 'PRD_01',
    product_name: 'White Bread',
    unit: '400g Loaf',
    list_price_inr: 40,
    price_history: [
      {
        effective_from: '2026-11-01',
        price_inr: 40,
        note: 'Initial L0 catalogue price',
      },
    ],
  },
  {
    product_id: 'PRD_02',
    product_name: 'Whole-Wheat Bread',
    unit: '400g Loaf',
    list_price_inr: 50,
    price_history: [
      {
        effective_from: '2026-11-01',
        price_inr: 50,
        note: 'Initial L0 catalogue price',
      },
    ],
  },
];

export const SAMPLE_SOURCE_REGISTER: SourceRegisterEntry[] = [
  {
    source_id: 'SRC_01',
    source_name: 'Campus_POS_Wk1_Wk2.csv',
    data_type: 'Transaction Lines',
    frequency: 'Daily / Weekly Export',
    owner_or_origin: 'Store 1 Manager (FreshLoaf Campus)',
    workbook_location: 'Sales_Raw',
    notes: 'Includes routine counter/online orders and 11 Dec college fest order.',
  },
  {
    source_id: 'SRC_02',
    source_name: 'Campus_POS_Reupload_Patch.csv',
    data_type: 'Transaction Lines',
    frequency: 'Ad-hoc Re-export',
    owner_or_origin: 'Store 1 Cashier',
    workbook_location: 'Sales_Raw',
    notes: 'Contains repeated line TXN-20261202-003 for duplicate-review testing.',
  },
  {
    source_id: 'SRC_03',
    source_name: 'Family_POS_Wk1_Wk2.xlsx',
    data_type: 'Transaction Lines',
    frequency: 'Daily / Weekly Export',
    owner_or_origin: 'Store 2 Manager (FreshLoaf Family)',
    workbook_location: 'Sales_Raw',
    notes: 'Missing 09 Dec 2026 evening register sync; includes 08 Dec net rounding entry.',
  },
  {
    source_id: 'SRC_04',
    source_name: 'Daily_Store_Checkin_Log.xlsx',
    data_type: 'Daily Report Status',
    frequency: 'Daily by 10:00 AM next day',
    owner_or_origin: 'Operations Lead (Nisha)',
    workbook_location: 'Daily_Report_Log',
    notes: 'Tracks Received, Late, Missing (Unknown), and Confirmed zero-sales submissions.',
  },
];

function makeRawRow(
  idx: number,
  txnId: string,
  date: string,
  storeId: string,
  custId: string,
  channel: string,
  productId: string,
  qty: number,
  unitPrice: number,
  discount: number,
  orderType: string,
  sourceFile: string,
  rowNumber: number,
  note = '',
  overrideNet?: number
): SalesRecordRaw {
  const gross = qty * unitPrice;
  const net = overrideNet !== undefined ? overrideNet : gross - discount;
  return {
    raw_record_id: `RAW-${String(idx).padStart(4, '0')}`,
    transaction_id: txnId,
    sale_date: date,
    raw_sale_date: date,
    store_id: storeId,
    customer_id: custId,
    channel,
    product_id: productId,
    quantity: qty,
    unit_price_inr: unitPrice,
    gross_amount_inr: gross,
    discount_inr: discount,
    net_amount_inr: net,
    order_type: orderType,
    source_file: sourceFile,
    source_sheet: 'Sales_Raw',
    row_number: rowNumber,
    import_batch_id: 'BATCH_SAMPLE_L0',
    import_timestamp: '2026-12-14T09:15:00.000Z',
    data_quality_note: note,
    raw_payload: {
      transaction_id: txnId,
      sale_date: date,
      store_id: storeId,
      customer_id: custId,
      channel,
      product_id: productId,
      quantity: qty,
      unit_price_inr: unitPrice,
      gross_amount_inr: gross,
      discount_inr: discount,
      net_amount_inr: net,
      order_type: orderType,
    },
  };
}

export const SAMPLE_RAW_SALES: SalesRecordRaw[] = [
  // Week 1: 30 Nov - 06 Dec 2026
  makeRawRow(1, 'TXN-20261130-001', '2026-11-30', 'STR_01', 'CUST-0101', 'Counter', 'PRD_01', 18, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 2),
  makeRawRow(2, 'TXN-20261130-002', '2026-11-30', 'STR_01', 'CUST-0102', 'Online', 'PRD_02', 10, 50, 20, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 3),
  makeRawRow(3, 'TXN-20261130-003', '2026-11-30', 'STR_02', 'CUST-0201', 'Counter', 'PRD_02', 16, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 2),
  makeRawRow(4, 'TXN-20261130-004', '2026-11-30', 'STR_02', 'CUST-0202', 'Online', 'PRD_01', 12, 40, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 3),

  makeRawRow(5, 'TXN-20261201-001', '2026-12-01', 'STR_01', 'CUST-0103', 'Counter', 'PRD_01', 22, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 4),
  makeRawRow(6, 'TXN-20261201-002', '2026-12-01', 'STR_01', 'CUST-0104', 'Online', 'PRD_02', 12, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 5),
  makeRawRow(7, 'TXN-20261201-003', '2026-12-01', 'STR_02', 'CUST-0203', 'Counter', 'PRD_02', 20, 50, 50, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 4),

  makeRawRow(8, 'TXN-20261202-001', '2026-12-02', 'STR_01', 'CUST-0105', 'Counter', 'PRD_01', 20, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 6),
  makeRawRow(9, 'TXN-20261202-003', '2026-12-02', 'STR_01', 'CUST-0106', 'Online', 'PRD_02', 14, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 7, 'Original POS export line'),
  // Exact duplicate candidate from re-upload patch
  makeRawRow(10, 'TXN-20261202-003', '2026-12-02', 'STR_01', 'CUST-0106', 'Online', 'PRD_02', 14, 50, 0, 'ROUTINE', 'Campus_POS_Reupload_Patch.csv', 2, 'Repeated line in ad-hoc re-export'),
  makeRawRow(11, 'TXN-20261202-004', '2026-12-02', 'STR_02', 'CUST-0204', 'Counter', 'PRD_01', 15, 40, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 5),
  makeRawRow(12, 'TXN-20261202-005', '2026-12-02', 'STR_02', 'CUST-0205', 'Online', 'PRD_02', 18, 50, 30, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 6),

  makeRawRow(13, 'TXN-20261203-001', '2026-12-03', 'STR_01', 'CUST-0107', 'Counter', 'PRD_01', 25, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 8),
  makeRawRow(14, 'TXN-20261203-002', '2026-12-03', 'STR_02', 'CUST-0206', 'Counter', 'PRD_02', 22, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 7),

  // Two similar-looking but distinct purchases on 04 Dec at Family store!
  makeRawRow(15, 'TXN-20261204-008', '2026-12-04', 'STR_02', 'CUST-1042', 'Counter', 'PRD_02', 3, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 8, 'Morning family walk-in customer'),
  makeRawRow(16, 'TXN-20261204-009', '2026-12-04', 'STR_02', 'CUST-1089', 'Counter', 'PRD_02', 3, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 9, 'Afternoon distinct customer with identical basket'),
  makeRawRow(17, 'TXN-20261204-010', '2026-12-04', 'STR_01', 'CUST-0108', 'Online', 'PRD_01', 16, 40, 40, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 9),
  makeRawRow(18, 'TXN-20261204-011', '2026-12-04', 'STR_02', 'CUST-0207', 'Online', 'PRD_02', 14, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 10),

  makeRawRow(19, 'TXN-20261205-001', '2026-12-05', 'STR_01', 'CUST-0109', 'Counter', 'PRD_01', 19, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 10),
  makeRawRow(20, 'TXN-20261205-002', '2026-12-05', 'STR_01', 'CUST-0110', 'Counter', 'PRD_02', 11, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 11),
  makeRawRow(21, 'TXN-20261205-003', '2026-12-05', 'STR_02', 'CUST-0208', 'Counter', 'PRD_02', 24, 50, 60, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 11),

  // 06 Dec 2026: Campus has CONFIRMED ZERO SALES (Sunday holiday). Family has sales.
  makeRawRow(22, 'TXN-20261206-001', '2026-12-06', 'STR_02', 'CUST-0209', 'Counter', 'PRD_01', 14, 40, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 12),
  makeRawRow(23, 'TXN-20261206-002', '2026-12-06', 'STR_02', 'CUST-0210', 'Online', 'PRD_02', 19, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 13),

  // Week 2: 07 Dec - 13 Dec 2026
  makeRawRow(24, 'TXN-20261207-001', '2026-12-07', 'STR_01', 'CUST-0111', 'Counter', 'PRD_01', 24, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 12),
  makeRawRow(25, 'TXN-20261207-002', '2026-12-07', 'STR_01', 'CUST-0112', 'Online', 'PRD_02', 12, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 13),
  makeRawRow(26, 'TXN-20261207-003', '2026-12-07', 'STR_02', 'CUST-0211', 'Counter', 'PRD_02', 20, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 14),

  makeRawRow(27, 'TXN-20261208-001', '2026-12-08', 'STR_01', 'CUST-0113', 'Counter', 'PRD_01', 21, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 14),
  // Arithmetic mismatch example: 4 * 50 = 200 gross, discount 20 => expected net 180, recorded net 190
  makeRawRow(28, 'TXN-20261208-004', '2026-12-08', 'STR_02', 'CUST-0212', 'Online', 'PRD_02', 4, 50, 20, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 15, 'Manual entry rounding discrepancy in net amount', 190),
  makeRawRow(29, 'TXN-20261208-005', '2026-12-08', 'STR_02', 'CUST-0213', 'Counter', 'PRD_01', 16, 40, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 16),

  // 09 Dec 2026: Campus reports normally; Family report is MISSING (Unknown, no Family rows)
  makeRawRow(30, 'TXN-20261209-001', '2026-12-09', 'STR_01', 'CUST-0114', 'Counter', 'PRD_01', 20, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 15),
  makeRawRow(31, 'TXN-20261209-002', '2026-12-09', 'STR_01', 'CUST-0115', 'Online', 'PRD_02', 11, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 16),

  makeRawRow(32, 'TXN-20261210-001', '2026-12-10', 'STR_01', 'CUST-0116', 'Counter', 'PRD_01', 22, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 17),
  makeRawRow(33, 'TXN-20261210-002', '2026-12-10', 'STR_02', 'CUST-0214', 'Counter', 'PRD_02', 21, 50, 50, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 17),
  makeRawRow(34, 'TXN-20261210-003', '2026-12-10', 'STR_02', 'CUST-0215', 'Online', 'PRD_01', 10, 40, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 18),

  // 11 Dec 2026: College event bulk order at Campus!
  makeRawRow(35, 'TXN-20261211-001', '2026-12-11', 'STR_01', 'CUST-EVENT-PU', 'Counter', 'PRD_01', 120, 40, 480, 'COLLEGE_EVENT', 'Campus_POS_Wk1_Wk2.csv', 18, 'Annual College Cultural Fest bulk catering order (10% discount)'),
  makeRawRow(36, 'TXN-20261211-002', '2026-12-11', 'STR_01', 'CUST-0117', 'Online', 'PRD_02', 13, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 19),
  makeRawRow(37, 'TXN-20261211-003', '2026-12-11', 'STR_02', 'CUST-0216', 'Counter', 'PRD_02', 19, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 19),

  makeRawRow(38, 'TXN-20261212-001', '2026-12-12', 'STR_01', 'CUST-0118', 'Counter', 'PRD_01', 18, 40, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 20),
  makeRawRow(39, 'TXN-20261212-002', '2026-12-12', 'STR_02', 'CUST-0217', 'Counter', 'PRD_02', 22, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 20),
  makeRawRow(40, 'TXN-20261212-003', '2026-12-12', 'STR_02', 'CUST-0218', 'Online', 'PRD_01', 11, 40, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 21),

  makeRawRow(41, 'TXN-20261213-001', '2026-12-13', 'STR_01', 'CUST-0119', 'Counter', 'PRD_02', 9, 50, 0, 'ROUTINE', 'Campus_POS_Wk1_Wk2.csv', 21),
  makeRawRow(42, 'TXN-20261213-002', '2026-12-13', 'STR_02', 'CUST-0219', 'Counter', 'PRD_02', 17, 50, 0, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 22),
  makeRawRow(43, 'TXN-20261213-003', '2026-12-13', 'STR_02', 'CUST-0220', 'Online', 'PRD_01', 13, 40, 20, 'ROUTINE', 'Family_POS_Wk1_Wk2.xlsx', 23),
];

function nextDayIso(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

export function buildSampleDailyReports(): DailyReport[] {
  const dates = enumerateDates('2026-11-30', '2026-12-13');
  const reports: DailyReport[] = [];
  let rowNum = 2;

  for (const date of dates) {
    const deadlineDate = nextDayIso(date);
    const deadline = `${deadlineDate} 10:00`;

    // Store 1: FreshLoaf Campus
    if (date === '2026-12-06') {
      reports.push({
        report_id: `REP-${date.replace(/-/g, '')}-STR01`,
        business_date: date,
        store_id: 'STR_01',
        source_file: 'Daily_Store_Checkin_Log.xlsx',
        source_sheet: 'Daily_Report_Log',
        row_number: rowNum++,
        report_status: 'Received',
        received_at: `${deadlineDate} 09:15`,
        submission_deadline: deadline,
        sales_status: 'Confirmed zero sales',
        notes: 'Sunday college holiday; manager confirmed zero sales at Campus kiosk.',
        import_batch_id: 'BATCH_SAMPLE_L0',
      });
    } else {
      reports.push({
        report_id: `REP-${date.replace(/-/g, '')}-STR01`,
        business_date: date,
        store_id: 'STR_01',
        source_file: 'Daily_Store_Checkin_Log.xlsx',
        source_sheet: 'Daily_Report_Log',
        row_number: rowNum++,
        report_status: 'Received',
        received_at: `${deadlineDate} 09:20`,
        submission_deadline: deadline,
        sales_status: 'Sales reported',
        notes:
          date === '2026-12-11'
            ? 'Includes Annual College Cultural Fest bulk White Bread order.'
            : 'Submitted on time.',
        import_batch_id: 'BATCH_SAMPLE_L0',
      });
    }

    // Store 2: FreshLoaf Family
    if (date === '2026-12-09') {
      reports.push({
        report_id: `REP-${date.replace(/-/g, '')}-STR02`,
        business_date: date,
        store_id: 'STR_02',
        source_file: 'Daily_Store_Checkin_Log.xlsx',
        source_sheet: 'Daily_Report_Log',
        row_number: rowNum++,
        report_status: 'Missing',
        received_at: '',
        submission_deadline: deadline,
        sales_status: 'Unknown',
        notes: 'POS register sync interrupted during power outage on 9 Dec evening; report not yet submitted.',
        import_batch_id: 'BATCH_SAMPLE_L0',
      });
    } else if (date === '2026-12-10') {
      reports.push({
        report_id: `REP-${date.replace(/-/g, '')}-STR02`,
        business_date: date,
        store_id: 'STR_02',
        source_file: 'Daily_Store_Checkin_Log.xlsx',
        source_sheet: 'Daily_Report_Log',
        row_number: rowNum++,
        report_status: 'Late',
        received_at: `${deadlineDate} 14:20`,
        submission_deadline: deadline,
        sales_status: 'Sales reported',
        notes: 'Submitted 4h 20m after 10:00 AM deadline.',
        import_batch_id: 'BATCH_SAMPLE_L0',
      });
    } else {
      reports.push({
        report_id: `REP-${date.replace(/-/g, '')}-STR02`,
        business_date: date,
        store_id: 'STR_02',
        source_file: 'Daily_Store_Checkin_Log.xlsx',
        source_sheet: 'Daily_Report_Log',
        row_number: rowNum++,
        report_status: 'Received',
        received_at: `${deadlineDate} 09:40`,
        submission_deadline: deadline,
        sales_status: 'Sales reported',
        notes: 'Submitted on time.',
        import_batch_id: 'BATCH_SAMPLE_L0',
      });
    }
  }

  return reports;
}

export const SAMPLE_IMPORT_BATCH: ImportBatch = {
  batch_id: 'BATCH_SAMPLE_L0',
  filename: 'FreshLoaf_Sample_Project_Dataset (Built-in)',
  imported_at: '2026-12-14T09:15:00.000Z',
  dataset_origin: 'SAMPLE',
  sheets: [
    { name: 'Store_Master', rowCount: 2 },
    { name: 'Product_Master', rowCount: 2 },
    { name: 'Sales_Raw', rowCount: SAMPLE_RAW_SALES.length },
    { name: 'Daily_Report_Log', rowCount: 28 },
    { name: 'Source_Register', rowCount: SAMPLE_SOURCE_REGISTER.length },
  ],
  accepted_count: SAMPLE_RAW_SALES.length,
  rejected_count: 0,
  warning_count: 3,
  column_mappings: {},
  file_size_bytes: 0,
};

export function createDefaultAssignmentState(): L0AssignmentState {
  return {
    taskStatuses: {
      task_01: 'Not Started',
      task_02: 'Not Started',
      task_03: 'Not Started',
      task_04: 'Not Started',
      task_05: 'Not Started',
      task_06: 'Not Started',
      task_07: 'Not Started',
    },
    preliminarySummaries: [],
    inspectionCopy: null,
    task01Confirmed: false,
    task01Notes: '',
    task04Confirmed: false,
    task04SummaryNote: '',
    task05Verification: null,
    task06ScenarioRuns: [],
    task06BaselineRestoredCount: 0,
    task06ReproducedVerified: false,
    task07ProjectExplanation:
      'FreshLoaf Bakery (Patna, Bihar) L0 evidence package covering 30 Nov – 13 Dec 2026 across FreshLoaf Campus and FreshLoaf Family. Raw records remain immutable while duplicates, arithmetic discrepancies, COLLEGE_EVENT orders, confirmed zero-sales days, and missing (unknown) reports are transparently documented.',
    task07ExportHistory: [],
  };
}

export function createEmptyWorkspaceState(): WorkspaceState {
  return {
    initialized: false,
    datasetOrigin: 'NONE',
    activeCycleId: '',
    businessProfile: {
      businessId: 'BIZ_UNINITIALIZED',
      businessName: 'New Workspace',
      city: '',
      currency: 'INR',
      currencySymbol: '₹',
      reportingPeriodStart: '',
      reportingPeriodEnd: '',
      expectedDailyReportsPerStore: 1,
      expectedTotalReports: 0,
      submissionDeadlineTime: '10:00',
      isSampleData: false,
      assumptions: [...CORE_GOVERNANCE_ASSUMPTIONS],
    },
    stores: [],
    products: [],
    rawSales: [],
    validatedSales: [],
    dailyReports: [],
    sourceRegister: [],
    importBatches: [],
    reviewItems: [],
    correctionLog: [],
    reportingCycles: [],
    savedColumnMappings: {},
    l0TaskNotes: {},
    assignmentState: createDefaultAssignmentState(),
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function createSampleWorkspaceState(): WorkspaceState {
  const dailyReports = buildSampleDailyReports();
  const { validatedSales, reviewItems } = validateDataset(
    SAMPLE_RAW_SALES,
    SAMPLE_STORES,
    SAMPLE_PRODUCTS,
    dailyReports
  );

  const initialCycle: ReportingCycle = {
    cycle_id: 'CYCLE_2026_11_30',
    label: 'Initial L0 Cycle (30 Nov – 13 Dec 2026)',
    start_date: '2026-11-30',
    end_date: '2026-12-13',
    status: 'ACTIVE',
    created_at: '2026-12-14T09:15:00.000Z',
    checklist: [
      { id: 'chk_1', label: 'Confirm store & product master codes before daily upload', completed: true },
      { id: 'chk_2', label: 'Investigate missing Family store report for 09 Dec 2026', completed: false },
      { id: 'chk_3', label: 'Review duplicate candidate TXN-20261202-003 from re-upload patch', completed: false },
      { id: 'chk_4', label: 'Verify 08 Dec net amount rounding discrepancy (TXN-20261208-004)', completed: false },
    ],
  };

  return {
    initialized: true,
    datasetOrigin: 'SAMPLE',
    activeCycleId: initialCycle.cycle_id,
    businessProfile: { ...DEFAULT_BUSINESS_PROFILE, isSampleData: true },
    stores: [...SAMPLE_STORES],
    products: [...SAMPLE_PRODUCTS],
    rawSales: [...SAMPLE_RAW_SALES],
    validatedSales,
    dailyReports,
    sourceRegister: [...SAMPLE_SOURCE_REGISTER],
    importBatches: [SAMPLE_IMPORT_BATCH],
    reviewItems,
    correctionLog: [],
    reportingCycles: [initialCycle],
    savedColumnMappings: {
      transaction_id: 'transaction_id',
      sale_date: 'sale_date',
      store_id: 'store_id',
      customer_id: 'customer_id',
      channel: 'channel',
      product_id: 'product_id',
      quantity: 'quantity',
      unit_price_inr: 'unit_price_inr',
      gross_amount_inr: 'gross_amount_inr',
      discount_inr: 'discount_inr',
      net_amount_inr: 'net_amount_inr',
      order_type: 'order_type',
    },
    l0TaskNotes: {},
    assignmentState: createDefaultAssignmentState(),
    lastUpdatedAt: new Date().toISOString(),
  };
}
