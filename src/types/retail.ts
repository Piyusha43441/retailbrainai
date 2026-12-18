export type SalesChannel = 'Counter' | 'Online' | string;
export type OrderType = 'ROUTINE' | 'COLLEGE_EVENT' | string;
export type ReportStatus = 'Received' | 'Missing' | 'Late';
export type SalesReportStatus = 'Sales reported' | 'Confirmed zero sales' | 'Unknown';

export type ValidationStatus =
  | 'VALID'
  | 'WARNING'
  | 'ERROR'
  | 'DUPLICATE_CANDIDATE'
  | 'EXCLUDED'
  | 'UNRESOLVED';

export type UserDecision =
  | 'PENDING'
  | 'ACCEPTED'
  | 'EXCLUDED_DUPLICATE'
  | 'KEPT_SEPARATE'
  | 'CORRECTED'
  | 'NEEDS_INVESTIGATION';

export interface BusinessAssumption {
  id: string;
  label: string;
  detail: string;
  editable: boolean;
}

export interface BusinessProfile {
  businessId: string;
  businessName: string;
  city: string;
  currency: 'INR';
  currencySymbol: '₹';
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  expectedDailyReportsPerStore: number;
  expectedTotalReports: number;
  submissionDeadlineTime: string; // e.g. "10:00" next day
  isSampleData: boolean;
  assumptions: BusinessAssumption[];
}

export interface Store {
  store_id: string;
  store_name: string;
  location: string;
  customer_segment: string;
}

export interface ProductPriceHistoryEntry {
  effective_from: string;
  price_inr: number;
  note?: string;
}

export interface Product {
  product_id: string;
  product_name: string;
  unit: string;
  list_price_inr: number;
  price_history: ProductPriceHistoryEntry[];
}

export interface SalesRecordRaw {
  raw_record_id: string;
  transaction_id: string;
  sale_date: string;
  raw_sale_date: string;
  store_id: string;
  customer_id: string;
  channel: SalesChannel;
  product_id: string;
  quantity: number | string;
  unit_price_inr: number | string;
  gross_amount_inr: number | string;
  discount_inr: number | string;
  net_amount_inr: number | string;
  order_type: OrderType;
  source_file: string;
  source_sheet: string;
  row_number: number;
  import_batch_id: string;
  import_timestamp: string;
  data_quality_note: string;
  raw_payload: Record<string, unknown>;
}

export interface ValidationIssue {
  code:
    | 'EXACT_DUPLICATE_CANDIDATE'
    | 'SIMILAR_DISTINCT_BASKET'
    | 'ARITHMETIC_GROSS_MISMATCH'
    | 'ARITHMETIC_NET_MISMATCH'
    | 'MISSING_REQUIRED_FIELD'
    | 'INVALID_DATE'
    | 'INVALID_NUMBER'
    | 'UNKNOWN_STORE_ID'
    | 'UNKNOWN_PRODUCT_ID'
    | 'COLLEGE_EVENT_ORDER'
    | 'PRICE_VARIANCE_FROM_MASTER'
    | 'NEGATIVE_VALUE'
    | 'TRANSACTION_DISCOUNT_WARNING';
  severity: 'ERROR' | 'WARNING' | 'INFO';
  message: string;
  field?: string;
  relatedRecordIds?: string[];
}

export interface SalesRecordValidated {
  raw_record_id: string;
  transaction_id: string;
  sale_date: string;
  store_id: string;
  customer_id: string;
  channel: SalesChannel;
  product_id: string;
  quantity: number;
  unit_price_inr: number;
  gross_amount_inr: number;
  discount_inr: number;
  net_amount_inr: number;
  order_type: OrderType;
  source_file: string;
  source_sheet: string;
  row_number: number;
  import_batch_id: string;
  import_timestamp: string;
  data_quality_note: string;
  validation_status: ValidationStatus;
  user_decision: UserDecision;
  issues: ValidationIssue[];
  included_in_totals: boolean;
  audit_timestamp?: string;
  decision_reason?: string;
}

export interface DailyReport {
  report_id: string;
  business_date: string;
  store_id: string;
  source_file: string;
  source_sheet?: string;
  row_number?: number;
  report_status: ReportStatus;
  received_at: string;
  submission_deadline: string;
  sales_status: SalesReportStatus;
  notes: string;
  import_batch_id?: string;
}

export interface SourceRegisterEntry {
  source_id: string;
  source_name: string;
  data_type: string;
  frequency: string;
  owner_or_origin: string;
  workbook_location: string;
  notes: string;
}

export interface ImportBatch {
  batch_id: string;
  filename: string;
  imported_at: string;
  dataset_origin: 'SAMPLE' | 'USER_UPLOAD';
  sheets: { name: string; rowCount: number }[];
  accepted_count: number;
  rejected_count: number;
  warning_count: number;
  column_mappings: Record<string, Record<string, string>>;
  file_size_bytes: number;
}

export type ReviewCategory =
  | 'EXACT_DUPLICATE_CANDIDATE'
  | 'SIMILAR_DISTINCT_BASKET'
  | 'ARITHMETIC_MISMATCH'
  | 'MISSING_VALUE'
  | 'INVALID_DATE'
  | 'INVALID_NUMBER'
  | 'UNKNOWN_STORE'
  | 'UNKNOWN_PRODUCT'
  | 'COLLEGE_EVENT_ORDER'
  | 'MISSING_REPORT'
  | 'ZERO_SALES_REPORT';

export type ReviewStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'NEEDS_INVESTIGATION';

export interface QualityReviewItem {
  id: string;
  raw_record_id: string;
  related_record_ids: string[];
  category: ReviewCategory;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  title: string;
  evidence: string;
  why_flagged: string;
  suggested_action: string;
  status: ReviewStatus;
  decision_note: string;
  updated_at: string;
}

export interface CorrectionLogEntry {
  correction_id: string;
  timestamp: string;
  actor: string;
  record_id: string;
  record_type: 'SALES' | 'DAILY_REPORT' | 'STORE' | 'PRODUCT';
  action: string;
  field: string;
  before_value: string;
  after_value: string;
  reason: string;
  reversible: boolean;
  previous_decision?: UserDecision;
  previous_included?: boolean;
  previous_status?: ValidationStatus;
}

export interface ReportingCycle {
  cycle_id: string;
  label: string;
  start_date: string;
  end_date: string;
  status: 'ACTIVE' | 'PLANNED' | 'ARCHIVED';
  created_at: string;
  checklist: { id: string; label: string; completed: boolean }[];
}

export type AssignmentTaskId =
  | 'task_01'
  | 'task_02'
  | 'task_03'
  | 'task_04'
  | 'task_05'
  | 'task_06'
  | 'task_07';

export type AssignmentTaskStatus = 'Not Started' | 'In Progress' | 'Completed';

export interface PreliminarySummarySnapshot {
  snapshot_id: string;
  created_at: string;
  dataset_origin: 'SAMPLE' | 'USER_UPLOAD' | 'NONE';
  total_raw_rows: number;
  total_gross_inr: number;
  total_discounts_inr: number;
  total_net_inr: number;
  total_units: number;
  source_files: string[];
  missing_reports_count: number;
  confirmed_zero_count: number;
  notes: string;
}

export interface InspectionCopyFinding {
  finding_id: string;
  category: string;
  record_ref: string;
  auto_summary: string;
  user_explanation: string;
}

export interface InspectionCopyState {
  copy_id: string;
  created_at: string;
  row_count: number;
  snapshot_rows: SalesRecordRaw[];
  findings: InspectionCopyFinding[];
  overall_explanation: string;
}

export interface IndependentVerificationRecord {
  verified_at: string;
  store_id: string;
  week1_net_inr: number;
  week2_net_inr: number;
  line_sum_week1_inr: number;
  line_sum_week2_inr: number;
  reconciled: boolean;
  week1_complete: boolean;
  week2_complete: boolean;
  notes: string;
}

export interface ScenarioTestRun {
  run_id: string;
  timestamp: string;
  label: string;
  question: string;
  scenario_mode: string;
  baseline_net_inr: number;
  scenario_net_inr: number;
  answer_summary: string;
}

export interface L0AssignmentState {
  taskStatuses: Record<AssignmentTaskId, AssignmentTaskStatus>;
  preliminarySummaries: PreliminarySummarySnapshot[];
  inspectionCopy: InspectionCopyState | null;
  task01Confirmed: boolean;
  task01Notes: string;
  task04Confirmed: boolean;
  task04SummaryNote: string;
  task05Verification: IndependentVerificationRecord | null;
  task06ScenarioRuns: ScenarioTestRun[];
  task06BaselineRestoredCount: number;
  task06ReproducedVerified: boolean;
  task07ProjectExplanation: string;
  task07ExportHistory: { exported_at: string; format: 'CSV' | 'EXCEL' | 'PDF' | 'ZIP'; filename: string }[];
}

export interface WorkspaceState {
  initialized: boolean;
  datasetOrigin: 'NONE' | 'SAMPLE' | 'USER_UPLOAD';
  activeCycleId: string;
  businessProfile: BusinessProfile;
  stores: Store[];
  products: Product[];
  rawSales: SalesRecordRaw[];
  validatedSales: SalesRecordValidated[];
  dailyReports: DailyReport[];
  sourceRegister: SourceRegisterEntry[];
  importBatches: ImportBatch[];
  reviewItems: QualityReviewItem[];
  correctionLog: CorrectionLogEntry[];
  reportingCycles: ReportingCycle[];
  savedColumnMappings: Record<string, string>;
  l0TaskNotes: Record<number, string>;
  assignmentState: L0AssignmentState;
  lastUpdatedAt: string;
}

export interface DashboardFilters {
  startDate: string;
  endDate: string;
  storeId: string; // 'ALL' or specific store_id
  productId: string; // 'ALL' or specific product_id
  channel: string; // 'ALL' or 'Counter' | 'Online'
  orderType: string; // 'ALL' | 'ROUTINE' | 'COLLEGE_EVENT'
}

export type AppRoute =
  | 'overview'
  | 'l0_tasks'
  | 'workspace'
  | 'quality'
  | 'stores_products'
  | 'analytics'
  | 'assistant'
  | 'reports'
  | 'levels'
  | 'settings';
