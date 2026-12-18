import * as XLSX from 'xlsx';
import type {
  DailyReport,
  Product,
  SalesRecordRaw,
  SourceRegisterEntry,
  Store,
} from '../types/retail';
import {
  buildSampleDailyReports,
  SAMPLE_PRODUCTS,
  SAMPLE_RAW_SALES,
  SAMPLE_SOURCE_REGISTER,
  SAMPLE_STORES,
} from '../data/freshloafSample';
import { normalizeId, parseSaleDate, parseStrictNumber } from './validationEngine';

export const MAX_UPLOAD_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
let rawBatchSeq = 0;

export const EXPECTED_SALES_FIELDS = [
  { key: 'transaction_id', label: 'Transaction ID', required: true },
  { key: 'sale_date', label: 'Sale Date', required: true },
  { key: 'store_id', label: 'Store ID', required: true },
  { key: 'customer_id', label: 'Customer ID', required: false },
  { key: 'channel', label: 'Channel', required: false },
  { key: 'product_id', label: 'Product ID', required: true },
  { key: 'quantity', label: 'Quantity', required: true },
  { key: 'unit_price_inr', label: 'Unit Price (INR)', required: true },
  { key: 'gross_amount_inr', label: 'Gross Amount (INR)', required: false },
  { key: 'discount_inr', label: 'Discount (INR)', required: false },
  { key: 'net_amount_inr', label: 'Net Amount (INR)', required: false },
  { key: 'order_type', label: 'Order Type', required: false },
  { key: 'data_quality_note', label: 'Data Quality Note', required: false },
] as const;

export interface ParsedSheetPreview {
  name: string;
  headers: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
}

export interface ParsedWorkbookResult {
  filename: string;
  fileSizeBytes: number;
  sheets: ParsedSheetPreview[];
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on CSV/Excel exports.
 */
export function sanitizeExportCell(val: unknown): string | number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : '';
  }
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function sanitizeRowForExport<T extends Record<string, unknown>>(row: T): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = sanitizeExportCell(v);
  }
  return out;
}

export function validateUploadFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const validExt = lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv');
  if (!validExt) {
    return `Unsupported file format for "${file.name}". Please upload .xlsx, .xls, or .csv files only.`;
  }
  if (file.size === 0) {
    return `File "${file.name}" is empty (0 bytes).`;
  }
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return `File "${file.name}" exceeds the 15 MB safety limit.`;
  }
  return null;
}

/**
 * Parses XLSX/XLS/CSV safely with cellFormula: false and raw: true so formulas are never executed
 * and string identifiers (including leading zeros) are preserved.
 */
export async function parseSpreadsheetFile(file: File): Promise<ParsedWorkbookResult> {
  const err = validateUploadFile(file);
  if (err) throw new Error(err);

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellNF: false,
    raw: true,
  });

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error(`No readable sheets found in "${file.name}".`);
  }

  const sheets: ParsedSheetPreview[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
      raw: true,
    });
    const rows = rawRows.filter((row) =>
      Object.values(row).some((v) => v !== '' && v !== null && v !== undefined)
    );
    const headers =
      rawRows.length > 0
        ? Object.keys(rawRows[0])
        : (XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 })[0] ?? []).map((h) => String(h));

    return {
      name,
      headers,
      rows,
      rowCount: rows.length,
    };
  });

  return {
    filename: file.name,
    fileSizeBytes: file.size,
    sheets,
  };
}

export function autoSuggestColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({
    original: h,
    clean: h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  const aliases: Record<string, string[]> = {
    transaction_id: ['transactionid', 'txnid', 'billno', 'invoiceid', 'orderid'],
    sale_date: ['saledate', 'date', 'txndate', 'businessdate', 'orderdate'],
    store_id: ['storeid', 'branchid', 'shopid', 'outletid', 'store'],
    customer_id: ['customerid', 'custid', 'rollno', 'memberid', 'clientid'],
    channel: ['channel', 'saleschannel', 'mode', 'ordermode'],
    product_id: ['productid', 'itemid', 'skuid', 'sku', 'product'],
    quantity: ['quantity', 'qty', 'units', 'count'],
    unit_price_inr: ['unitpriceinr', 'unitprice', 'price', 'rate', 'mrp'],
    gross_amount_inr: ['grossamountinr', 'grossamount', 'gross', 'grosssales'],
    discount_inr: ['discountinr', 'discount', 'disc'],
    net_amount_inr: ['netamountinr', 'netamount', 'net', 'netsales', 'total'],
    order_type: ['ordertype', 'category', 'eventtype', 'tag'],
    data_quality_note: ['dataqualitynote', 'note', 'notes', 'remarks', 'comment'],
  };

  for (const field of EXPECTED_SALES_FIELDS) {
    const candidates = aliases[field.key] ?? [field.key.replace(/_/g, '')];
    const match = normalizedHeaders.find(
      (h) => h.clean === field.key.replace(/_/g, '') || candidates.includes(h.clean)
    );
    if (match) {
      mapping[field.key] = match.original;
    }
  }
  return mapping;
}

export function mapRowsToRawSales(
  rows: Record<string, unknown>[],
  mapping: Record<string, string>,
  filename: string,
  sheetName: string,
  batchId: string,
  existingRowCount: number
): {
  rawRecords: SalesRecordRaw[];
  rowErrors: { sheet: string; rowNumber: number; message: string }[];
  rowWarnings: { sheet: string; rowNumber: number; message: string }[];
} {
  const nowIso = new Date().toISOString();
  const rawRecords: SalesRecordRaw[] = [];
  const rowErrors: { sheet: string; rowNumber: number; message: string }[] = [];
  const rowWarnings: { sheet: string; rowNumber: number; message: string }[] = [];

  rows.forEach((row, index) => {
    const excelRowNum = index + 2; // 1-indexed header at row 1
    const get = (key: string) => {
      const col = mapping[key];
      return col ? row[col] : undefined;
    };

    const rawId = `RAW-${batchId.slice(-6)}-${String(existingRowCount + index + 1).padStart(4, '0')}-${String(++rawBatchSeq % 1000).padStart(3, '0')}`;
    const txnId = normalizeId(get('transaction_id'));
    const rawDate = get('sale_date');
    const storeId = normalizeId(get('store_id'));
    const productId = normalizeId(get('product_id'));
    const qtyVal = get('quantity');
    const unitPriceVal = get('unit_price_inr');

    if (!txnId || !storeId || !productId || rawDate === undefined || rawDate === '') {
      rowErrors.push({
        sheet: sheetName,
        rowNumber: excelRowNum,
        message: `Missing required identifier or date (txn="${txnId}", store="${storeId}", product="${productId}", date="${String(rawDate ?? '')}"). Row preserved for quality review.`,
      });
    }

    if (qtyVal === undefined || qtyVal === '' || unitPriceVal === undefined || unitPriceVal === '') {
      rowWarnings.push({
        sheet: sheetName,
        rowNumber: excelRowNum,
        message: `Missing quantity or unit price on row ${excelRowNum}.`,
      });
    }

    const record: SalesRecordRaw = {
      raw_record_id: rawId,
      transaction_id: txnId,
      sale_date: normalizeId(rawDate),
      raw_sale_date: normalizeId(rawDate),
      store_id: storeId,
      customer_id: normalizeId(get('customer_id')),
      channel: normalizeId(get('channel')) || 'Counter',
      product_id: productId,
      quantity: typeof qtyVal === 'number' ? qtyVal : normalizeId(qtyVal),
      unit_price_inr: typeof unitPriceVal === 'number' ? unitPriceVal : normalizeId(unitPriceVal),
      gross_amount_inr:
        typeof get('gross_amount_inr') === 'number'
          ? (get('gross_amount_inr') as number)
          : normalizeId(get('gross_amount_inr')),
      discount_inr:
        typeof get('discount_inr') === 'number'
          ? (get('discount_inr') as number)
          : normalizeId(get('discount_inr') ?? 0),
      net_amount_inr:
        typeof get('net_amount_inr') === 'number'
          ? (get('net_amount_inr') as number)
          : normalizeId(get('net_amount_inr')),
      order_type: normalizeId(get('order_type')) || 'ROUTINE',
      source_file: filename,
      source_sheet: sheetName,
      row_number: excelRowNum,
      import_batch_id: batchId,
      import_timestamp: nowIso,
      data_quality_note: normalizeId(get('data_quality_note')),
      raw_payload: { ...row },
    };

    rawRecords.push(record);
  });

  return { rawRecords, rowErrors, rowWarnings };
}

export function parseStoreMasterSheet(rows: Record<string, unknown>[]): Store[] {
  return rows
    .filter((r) => normalizeId(r.store_id))
    .map((r) => ({
      store_id: normalizeId(r.store_id),
      store_name: normalizeId(r.store_name) || normalizeId(r.store_id),
      location: normalizeId(r.location),
      customer_segment: normalizeId(r.customer_segment),
    }));
}

export function parseProductMasterSheet(rows: Record<string, unknown>[]): Product[] {
  return rows
    .filter((r) => normalizeId(r.product_id))
    .map((r) => {
      const parsed = parseStrictNumber(r.list_price_inr);
      const price = parsed.ok && parsed.value >= 0 ? parsed.value : 0;
      return {
        product_id: normalizeId(r.product_id),
        product_name: normalizeId(r.product_name) || normalizeId(r.product_id),
        unit: normalizeId(r.unit) || 'Unit',
        list_price_inr: price,
        price_history: [{ effective_from: new Date().toISOString().slice(0, 10), price_inr: price }],
      };
    });
}

export function parseDailyReportSheet(
  rows: Record<string, unknown>[],
  filename: string,
  sheetName: string,
  batchId: string
): DailyReport[] {
  return rows
    .filter((r) => normalizeId(r.report_id) || (normalizeId(r.business_date) && normalizeId(r.store_id)))
    .map((r, idx) => {
      const statusRaw = normalizeId(r.report_status);
      const status: DailyReport['report_status'] =
        statusRaw === 'Missing' || statusRaw === 'Late' ? statusRaw : 'Received';
      const salesRaw = normalizeId(r.sales_status);
      const salesStatus: DailyReport['sales_status'] =
        salesRaw === 'Confirmed zero sales' || salesRaw === 'Unknown'
          ? salesRaw
          : status === 'Missing'
            ? 'Unknown'
            : 'Sales reported';

      const parsedBizDate = parseSaleDate(r.business_date);
      return {
        report_id: normalizeId(r.report_id) || `REP-IMP-${idx + 1}`,
        business_date: parsedBizDate.ok ? parsedBizDate.iso : normalizeId(r.business_date),
        store_id: normalizeId(r.store_id),
        source_file: normalizeId(r.source_file) || filename,
        source_sheet: sheetName,
        row_number: idx + 2,
        report_status: status,
        received_at: normalizeId(r.received_at),
        submission_deadline: normalizeId(r.submission_deadline),
        sales_status: salesStatus,
        notes: normalizeId(r.notes),
        import_batch_id: batchId,
      };
    });
}

export function parseSourceRegisterSheet(rows: Record<string, unknown>[]): SourceRegisterEntry[] {
  return rows
    .filter((r) => normalizeId(r.source_id) || normalizeId(r.source_name))
    .map((r, idx) => ({
      source_id: normalizeId(r.source_id) || `SRC_${idx + 1}`,
      source_name: normalizeId(r.source_name),
      data_type: normalizeId(r.data_type),
      frequency: normalizeId(r.frequency),
      owner_or_origin: normalizeId(r.owner_or_origin),
      workbook_location: normalizeId(r.workbook_location),
      notes: normalizeId(r.notes),
    }));
}

export function exportRowsToCsv(rows: Record<string, unknown>[], filename: string): void {
  const sanitized =
    rows.length > 0 ? rows.map(sanitizeRowForExport) : [{ notice: 'No records in scope' }];
  const ws = XLSX.utils.json_to_sheet(sanitized);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportSheetsToExcel(
  sheets: { name: string; rows: Record<string, unknown>[] }[],
  filename: string
): void {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const safeRows = sheet.rows.length > 0 ? sheet.rows.map(sanitizeRowForExport) : [{ notice: 'No records in scope' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function downloadSampleWorkbook(): void {
  const readMe = [
    {
      Section: 'RetailBrain AI — L0 Sample Workbook',
      Description: 'Fictional educational dataset for FreshLoaf Bakery (Patna, Bihar). Period: 30 Nov 2026 to 13 Dec 2026.',
    },
    {
      Section: 'Sheets Included',
      Description: 'Read_Me, Store_Master, Product_Master, Sales_Raw, Daily_Report_Log, Source_Register',
    },
    {
      Section: 'Key L0 Rules',
      Description: '1) Missing report is UNKNOWN, never zero. 2) Identical baskets with distinct IDs stay separate. 3) Re-uploaded exact duplicates require review. 4) COLLEGE_EVENT kept separate from routine retail.',
    },
  ];

  exportSheetsToExcel(
    [
      { name: 'Read_Me', rows: readMe },
      { name: 'Store_Master', rows: SAMPLE_STORES as unknown as Record<string, unknown>[] },
      {
        name: 'Product_Master',
        rows: SAMPLE_PRODUCTS.map((p) => ({
          product_id: p.product_id,
          product_name: p.product_name,
          unit: p.unit,
          list_price_inr: p.list_price_inr,
        })),
      },
      {
        name: 'Sales_Raw',
        rows: SAMPLE_RAW_SALES.map((r) => ({
          transaction_id: r.transaction_id,
          sale_date: r.sale_date,
          store_id: r.store_id,
          customer_id: r.customer_id,
          channel: r.channel,
          product_id: r.product_id,
          quantity: r.quantity,
          unit_price_inr: r.unit_price_inr,
          gross_amount_inr: r.gross_amount_inr,
          discount_inr: r.discount_inr,
          net_amount_inr: r.net_amount_inr,
          order_type: r.order_type,
          source_file: r.source_file,
          data_quality_note: r.data_quality_note,
        })),
      },
      {
        name: 'Daily_Report_Log',
        rows: buildSampleDailyReports() as unknown as Record<string, unknown>[],
      },
      {
        name: 'Source_Register',
        rows: SAMPLE_SOURCE_REGISTER as unknown as Record<string, unknown>[],
      },
    ],
    'FreshLoaf_RetailBrain_L0_Sample_Template.xlsx'
  );
}

export function downloadCustomCsvTemplate(): void {
  const rows = [
    {
      transaction_id: 'TXN-1001',
      sale_date: '2026-12-01',
      store_id: 'STORE_A',
      customer_id: 'CUST_01',
      channel: 'Counter',
      product_id: 'ITEM_01',
      quantity: 3,
      unit_price_inr: 50,
      gross_amount_inr: 150,
      discount_inr: 0,
      net_amount_inr: 150,
      order_type: 'ROUTINE',
      data_quality_note: '',
    },
    {
      transaction_id: 'TXN-1002',
      sale_date: '2026-12-01',
      store_id: 'STORE_B',
      customer_id: 'CUST_02',
      channel: 'Online',
      product_id: 'ITEM_02',
      quantity: 2,
      unit_price_inr: 75,
      gross_amount_inr: 150,
      discount_inr: 10,
      net_amount_inr: 140,
      order_type: 'ROUTINE',
      data_quality_note: '',
    },
    {
      transaction_id: 'TXN-1003',
      sale_date: '2026-12-02',
      store_id: 'STORE_A',
      customer_id: 'CUST_03',
      channel: 'Counter',
      product_id: 'ITEM_02',
      quantity: 4,
      unit_price_inr: 75,
      gross_amount_inr: 300,
      discount_inr: 0,
      net_amount_inr: 300,
      order_type: 'ROUTINE',
      data_quality_note: '',
    },
  ];
  exportRowsToCsv(rows, 'RetailBrain_Custom_Dataset_Template.csv');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
