import type {
  DailyReport,
  Product,
  QualityReviewItem,
  SalesRecordRaw,
  SalesRecordValidated,
  Store,
  ValidationIssue,
  ValidationStatus,
} from '../types/retail';

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function normalizeId(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function parseStrictNumber(val: unknown): { ok: boolean; value: number } {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? { ok: true, value: val } : { ok: false, value: NaN };
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/[₹,\s]/g, '').trim();
    if (!cleaned) return { ok: false, value: NaN };
    const num = Number(cleaned);
    return Number.isFinite(num) ? { ok: true, value: num } : { ok: false, value: NaN };
  }
  return { ok: false, value: NaN };
}

/**
 * Parses ISO dates (YYYY-MM-DD), DD/MM/YYYY, DD-MM-YYYY, DD-MMM-YYYY, or Excel serial numbers.
 * Never guesses ambiguous formats silently if invalid.
 */
export function parseSaleDate(val: unknown): { ok: boolean; iso: string } {
  if (val === null || val === undefined) return { ok: false, iso: '' };

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Excel serial date (days since 1899-12-30)
    const utcDays = Math.floor(val - 25569);
    const utcMs = utcDays * 86400 * 1000;
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return { ok: true, iso: d.toISOString().slice(0, 10) };
    }
  }

  const str = String(val).trim();
  if (!str) return { ok: false, iso: '' };

  // ISO YYYY-MM-DD (also supports ISO timestamps like YYYY-MM-DDTHH:mm:ssZ)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return {
        ok: true,
        iso: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return { ok: false, iso: '' };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return {
        ok: true,
        iso: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return { ok: false, iso: '' };
  }

  // DD-MMM-YYYY (e.g. 30-Nov-2026 or 30 Nov 2026)
  const months: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };
  const dMmmY = /^(\d{1,2})[\s-]+([A-Za-z]{3})[\s-]+(\d{4})$/.exec(str);
  if (dMmmY) {
    const d = Number(dMmmY[1]);
    const m = months[dMmmY[2].toLowerCase()];
    const y = Number(dMmmY[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return {
        ok: true,
        iso: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return { ok: false, iso: '' };
  }

  return { ok: false, iso: '' };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function formatDateDisplay(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || 'Invalid date';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatInr(amount: number): string {
  if (!Number.isFinite(amount)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Deterministic validation engine converting immutable SalesRecordRaw[] into
 * SalesRecordValidated[] and QualityReviewItem[] while preserving previous user decisions.
 */
export function validateDataset(
  rawSales: SalesRecordRaw[],
  stores: Store[],
  products: Product[],
  dailyReports: DailyReport[],
  existingValidated: SalesRecordValidated[] = [],
  existingReviews: QualityReviewItem[] = []
): {
  validatedSales: SalesRecordValidated[];
  reviewItems: QualityReviewItem[];
} {
  const storeIds = new Set(stores.map((s) => normalizeId(s.store_id)));
  const productMap = new Map(products.map((p) => [normalizeId(p.product_id), p]));
  const prevByRawId = new Map(existingValidated.map((v) => [v.raw_record_id, v]));
  const prevReviewById = new Map(existingReviews.map((r) => [r.id, r]));

  const validatedSales: SalesRecordValidated[] = [];
  const reviewItems: QualityReviewItem[] = [];

  // Track exact duplicate signatures: all key identity & financial fields match
  const exactSignatureGroups = new Map<string, string[]>();
  // Track basket similarity signatures: date + store + product + qty + channel + net
  const basketSignatureGroups = new Map<string, { rawId: string; txnId: string; custId: string }[]>();
  // Track transaction-level discount duplication check
  const txnDiscountLines = new Map<string, { rawId: string; discount: number }[]>();

  // First pass: parse & validate individual fields and build grouping keys
  const prelim = rawSales.map((raw) => {
    const prev = prevByRawId.get(raw.raw_record_id);
    const issues: ValidationIssue[] = [];

    const txnId = normalizeId(raw.transaction_id);
    const storeId = normalizeId(raw.store_id);
    const productId = normalizeId(raw.product_id);
    const customerId = normalizeId(raw.customer_id);
    const channel = normalizeId(raw.channel) || 'Unknown';
    const orderType = normalizeId(raw.order_type) || 'ROUTINE';

    // Check required fields
    if (!txnId) {
      issues.push({
        code: 'MISSING_REQUIRED_FIELD',
        severity: 'ERROR',
        field: 'transaction_id',
        message: 'Missing transaction_id.',
      });
    }
    if (!storeId) {
      issues.push({
        code: 'MISSING_REQUIRED_FIELD',
        severity: 'ERROR',
        field: 'store_id',
        message: 'Missing store_id.',
      });
    } else if (!storeIds.has(storeId)) {
      issues.push({
        code: 'UNKNOWN_STORE_ID',
        severity: 'ERROR',
        field: 'store_id',
        message: `Store ID "${storeId}" not found in Store Master.`,
      });
    }

    if (!productId) {
      issues.push({
        code: 'MISSING_REQUIRED_FIELD',
        severity: 'ERROR',
        field: 'product_id',
        message: 'Missing product_id.',
      });
    } else if (!productMap.has(productId)) {
      issues.push({
        code: 'UNKNOWN_PRODUCT_ID',
        severity: 'ERROR',
        field: 'product_id',
        message: `Product ID "${productId}" not found in Product Master.`,
      });
    }

    const dateRes = parseSaleDate(raw.raw_sale_date || raw.sale_date);
    if (!dateRes.ok) {
      issues.push({
        code: 'INVALID_DATE',
        severity: 'ERROR',
        field: 'sale_date',
        message: `Invalid or missing sale_date "${raw.raw_sale_date || raw.sale_date}".`,
      });
    }

    const qtyRes = parseStrictNumber(raw.quantity);
    const unitPriceRes = parseStrictNumber(raw.unit_price_inr);
    const grossBlank =
      raw.gross_amount_inr === '' ||
      raw.gross_amount_inr === null ||
      raw.gross_amount_inr === undefined;
    const grossRes = grossBlank ? { ok: true, value: NaN } : parseStrictNumber(raw.gross_amount_inr);
    const discountRes =
      raw.discount_inr === '' || raw.discount_inr === null || raw.discount_inr === undefined
        ? { ok: true, value: 0 }
        : parseStrictNumber(raw.discount_inr);
    const netBlank =
      raw.net_amount_inr === '' ||
      raw.net_amount_inr === null ||
      raw.net_amount_inr === undefined;
    const netRes = netBlank ? { ok: true, value: NaN } : parseStrictNumber(raw.net_amount_inr);

    if (!qtyRes.ok || qtyRes.value <= 0) {
      issues.push({
        code: qtyRes.ok && qtyRes.value <= 0 ? 'NEGATIVE_VALUE' : 'INVALID_NUMBER',
        severity: 'ERROR',
        field: 'quantity',
        message: `Invalid quantity "${raw.quantity}". Must be a positive number.`,
      });
    }
    if (!unitPriceRes.ok || unitPriceRes.value < 0) {
      issues.push({
        code: unitPriceRes.ok && unitPriceRes.value < 0 ? 'NEGATIVE_VALUE' : 'INVALID_NUMBER',
        severity: 'ERROR',
        field: 'unit_price_inr',
        message: `Invalid unit price "${raw.unit_price_inr}".`,
      });
    }
    if (!discountRes.ok || discountRes.value < 0) {
      issues.push({
        code: discountRes.ok && discountRes.value < 0 ? 'NEGATIVE_VALUE' : 'INVALID_NUMBER',
        severity: 'ERROR',
        field: 'discount_inr',
        message: `Invalid discount "${raw.discount_inr}".`,
      });
    }

    const qty = qtyRes.ok ? qtyRes.value : 0;
    const unitPrice = unitPriceRes.ok ? unitPriceRes.value : 0;
    const discount = discountRes.ok ? discountRes.value : 0;
    const computedGross = round2(qty * unitPrice);
    const gross = !grossBlank && grossRes.ok ? round2(grossRes.value) : computedGross;
    const computedNet = round2(gross - discount);
    const net = !netBlank && netRes.ok ? round2(netRes.value) : computedNet;

    if (!grossBlank && !grossRes.ok) {
      issues.push({
        code: 'INVALID_NUMBER',
        severity: 'ERROR',
        field: 'gross_amount_inr',
        message: `Invalid gross_amount_inr "${raw.gross_amount_inr}".`,
      });
    } else if (!grossBlank && grossRes.ok && qtyRes.ok && unitPriceRes.ok && Math.abs(gross - computedGross) > 0.01) {
      issues.push({
        code: 'ARITHMETIC_GROSS_MISMATCH',
        severity: 'ERROR',
        field: 'gross_amount_inr',
        message: `Gross amount ₹${gross} does not equal quantity (${qty}) × unit price (₹${unitPrice}) = ₹${computedGross}.`,
      });
    }

    if (!netBlank && !netRes.ok) {
      issues.push({
        code: 'INVALID_NUMBER',
        severity: 'ERROR',
        field: 'net_amount_inr',
        message: `Invalid net_amount_inr "${raw.net_amount_inr}".`,
      });
    } else if (!netBlank && netRes.ok && (grossBlank || grossRes.ok) && discountRes.ok && Math.abs(net - round2(gross - discount)) > 0.01) {
      issues.push({
        code: 'ARITHMETIC_NET_MISMATCH',
        severity: 'ERROR',
        field: 'net_amount_inr',
        message: `Net amount ₹${net} does not equal gross (₹${gross}) − discount (₹${discount}) = ₹${round2(gross - discount)}.`,
      });
    }

    // Check against current master list price (informational warning only, never alters historical unit price)
    const masterProduct = productMap.get(productId);
    if (masterProduct && unitPriceRes.ok && Math.abs(unitPrice - masterProduct.list_price_inr) > 0.01) {
      issues.push({
        code: 'PRICE_VARIANCE_FROM_MASTER',
        severity: 'WARNING',
        field: 'unit_price_inr',
        message: `Line unit price ₹${unitPrice} differs from current master list price ₹${masterProduct.list_price_inr}. Historical price preserved.`,
      });
    }

    if (orderType === 'COLLEGE_EVENT') {
      issues.push({
        code: 'COLLEGE_EVENT_ORDER',
        severity: 'INFO',
        field: 'order_type',
        message: 'College event institutional order. Included in total sales and tracked separately from routine retail demand.',
      });
    }

    // Grouping signatures
    if (txnId && dateRes.ok && storeId && productId) {
      const exactSig = [
        txnId,
        dateRes.iso,
        storeId,
        customerId,
        channel,
        productId,
        qty,
        unitPrice,
        gross,
        discount,
        net,
      ].join('|');
      const group = exactSignatureGroups.get(exactSig) ?? [];
      group.push(raw.raw_record_id);
      exactSignatureGroups.set(exactSig, group);

      const basketSig = [dateRes.iso, storeId, channel, productId, qty, net].join('|');
      const bGroup = basketSignatureGroups.get(basketSig) ?? [];
      bGroup.push({ rawId: raw.raw_record_id, txnId, custId: customerId });
      basketSignatureGroups.set(basketSig, bGroup);

      if (discount > 0) {
        const dGroup = txnDiscountLines.get(txnId) ?? [];
        dGroup.push({ rawId: raw.raw_record_id, discount });
        txnDiscountLines.set(txnId, dGroup);
      }
    }

    return {
      raw,
      prev,
      issues,
      txnId,
      saleDate: dateRes.ok ? dateRes.iso : raw.raw_sale_date || raw.sale_date,
      storeId,
      customerId,
      channel,
      productId,
      qty,
      unitPrice,
      gross,
      discount,
      net,
      orderType,
    };
  });

  // Identify exact duplicate subsequent rows (index > 0 in each exactSig group)
  const exactDuplicateFollowUps = new Map<string, string[]>();
  for (const ids of exactSignatureGroups.values()) {
    if (ids.length > 1) {
      for (let i = 1; i < ids.length; i++) {
        exactDuplicateFollowUps.set(ids[i], ids);
      }
    }
  }

  // Identify similar distinct baskets (same basketSig, different txnId or customerId)
  const similarDistinctIds = new Map<string, { rawId: string; txnId: string; custId: string }[]>();
  for (const entries of basketSignatureGroups.values()) {
    const distinctTxns = new Set(entries.map((e) => e.txnId));
    if (distinctTxns.size > 1) {
      for (const e of entries) {
        similarDistinctIds.set(e.rawId, entries);
      }
    }
  }

  // Track created group reviews so we don't duplicate review cards for pairs
  const seenBasketPairs = new Set<string>();
  const seenDiscountTxns = new Set<string>();

  for (const item of prelim) {
    const { raw, prev, issues } = item;
    const dupGroup = exactDuplicateFollowUps.get(raw.raw_record_id);
    if (dupGroup) {
      issues.push({
        code: 'EXACT_DUPLICATE_CANDIDATE',
        severity: 'WARNING',
        message: `Exact duplicate candidate of ${dupGroup[0]} (same transaction ID, date, store, customer, product, quantity, and amounts).`,
        relatedRecordIds: dupGroup,
      });
    }

    const simGroup = similarDistinctIds.get(raw.raw_record_id);
    if (simGroup && !dupGroup) {
      issues.push({
        code: 'SIMILAR_DISTINCT_BASKET',
        severity: 'INFO',
        message: `Identical basket to another transaction (${simGroup
          .filter((s) => s.rawId !== raw.raw_record_id)
          .map((s) => `${s.txnId}/${s.custId || 'walk-in'}`)
          .join(', ')}), but distinct transaction/customer IDs.`,
        relatedRecordIds: simGroup.map((s) => s.rawId),
      });
    }

    // Multi-line transaction discount warning if identical non-zero discount repeated across distinct lines
    const txnDiscountsRaw = txnDiscountLines.get(item.txnId);
    const txnDiscounts = txnDiscountsRaw?.filter((d) => !exactDuplicateFollowUps.has(d.rawId));
    if (item.discount > 0 && txnDiscounts && txnDiscounts.length > 1) {
      const sameDiscounts = txnDiscounts.every((d) => d.discount === txnDiscounts[0].discount);
      if (sameDiscounts) {
        issues.push({
          code: 'TRANSACTION_DISCOUNT_WARNING',
          severity: 'WARNING',
          field: 'discount_inr',
          message: `Transaction ${item.txnId} has ₹${item.discount} discount on multiple lines. Verify transaction discount is not double-counted.`,
        });
      }
    }

    // Determine validation status & included_in_totals while honoring previous human decisions
    const hasError = issues.some((i) => i.severity === 'ERROR');
    const isDupCandidate = Boolean(dupGroup);
    const hasWarning = issues.some((i) => i.severity === 'WARNING');

    let userDecision = prev?.user_decision ?? 'PENDING';
    let validationStatus: ValidationStatus = 'VALID';
    let includedInTotals = true;

    if (prev && prev.user_decision !== 'PENDING') {
      // Respect prior human decision unless a brand-new hard error appeared
      if (prev.user_decision === 'EXCLUDED_DUPLICATE') {
        validationStatus = 'EXCLUDED';
        includedInTotals = false;
      } else if (prev.user_decision === 'KEPT_SEPARATE') {
        validationStatus = hasError ? 'ERROR' : 'VALID';
        includedInTotals = !hasError;
      } else if (prev.user_decision === 'ACCEPTED' || prev.user_decision === 'CORRECTED') {
        validationStatus = hasError ? 'ERROR' : 'VALID';
        includedInTotals = !hasError;
      } else if (prev.user_decision === 'NEEDS_INVESTIGATION') {
        validationStatus = 'UNRESOLVED';
        includedInTotals = false;
      }
    } else {
      if (hasError) {
        validationStatus = 'ERROR';
        includedInTotals = false;
      } else if (isDupCandidate) {
        validationStatus = 'DUPLICATE_CANDIDATE';
        includedInTotals = false; // Conservative: exclude pending duplicate candidate until human confirms
      } else if (hasWarning) {
        validationStatus = 'WARNING';
        includedInTotals = true;
      } else {
        validationStatus = 'VALID';
        includedInTotals = true;
      }
    }

    // Apply any stored manual field corrections from previous decision
    const validatedRecord: SalesRecordValidated = {
      raw_record_id: raw.raw_record_id,
      transaction_id: prev?.user_decision === 'CORRECTED' ? prev.transaction_id : item.txnId,
      sale_date: prev?.user_decision === 'CORRECTED' ? prev.sale_date : item.saleDate,
      store_id: prev?.user_decision === 'CORRECTED' ? prev.store_id : item.storeId,
      customer_id: prev?.user_decision === 'CORRECTED' ? prev.customer_id : item.customerId,
      channel: prev?.user_decision === 'CORRECTED' ? prev.channel : item.channel,
      product_id: prev?.user_decision === 'CORRECTED' ? prev.product_id : item.productId,
      quantity: prev?.user_decision === 'CORRECTED' ? prev.quantity : item.qty,
      unit_price_inr: prev?.user_decision === 'CORRECTED' ? prev.unit_price_inr : item.unitPrice,
      gross_amount_inr: prev?.user_decision === 'CORRECTED' ? prev.gross_amount_inr : item.gross,
      discount_inr: prev?.user_decision === 'CORRECTED' ? prev.discount_inr : item.discount,
      net_amount_inr: prev?.user_decision === 'CORRECTED' ? prev.net_amount_inr : item.net,
      order_type: prev?.user_decision === 'CORRECTED' ? prev.order_type : item.orderType,
      source_file: raw.source_file,
      source_sheet: raw.source_sheet,
      row_number: raw.row_number,
      import_batch_id: raw.import_batch_id,
      import_timestamp: raw.import_timestamp,
      data_quality_note: raw.data_quality_note,
      validation_status: validationStatus,
      user_decision: userDecision,
      issues,
      included_in_totals: includedInTotals,
      audit_timestamp: prev?.audit_timestamp,
      decision_reason: prev?.decision_reason,
    };

    validatedSales.push(validatedRecord);

    // Build Review Queue items
    if (dupGroup) {
      const revId = `rev_dup_${raw.raw_record_id}`;
      const prevRev = prevReviewById.get(revId);
      reviewItems.push({
        id: revId,
        raw_record_id: raw.raw_record_id,
        related_record_ids: dupGroup,
        category: 'EXACT_DUPLICATE_CANDIDATE',
        severity: 'HIGH',
        title: `Exact duplicate candidate: ${item.txnId} (${raw.source_file} row ${raw.row_number})`,
        evidence: `Matches ${dupGroup[0]} across transaction_id (${item.txnId}), date (${item.saleDate}), store (${item.storeId}), customer (${item.customerId || '—'}), product (${item.productId}), qty (${item.qty}), and net ₹${item.net}.`,
        why_flagged: 'Repeated upload or duplicate row detected with identical identity and financial fields. Raw row is preserved; currently excluded from verified totals pending review.',
        suggested_action: 'Accept to confirm as duplicate and keep excluded from analytical totals, or Reject if genuinely separate.',
        status: prevRev?.status ?? 'PENDING',
        decision_note: prevRev?.decision_note ?? '',
        updated_at: prevRev?.updated_at ?? raw.import_timestamp,
      });
    }

    if (simGroup && !dupGroup) {
      const pairKey = simGroup.map((s) => s.rawId).sort().join('::');
      if (!seenBasketPairs.has(pairKey)) {
        seenBasketPairs.add(pairKey);
        const revId = `rev_sim_${pairKey}`;
        const prevRev = prevReviewById.get(revId);
        reviewItems.push({
          id: revId,
          raw_record_id: simGroup[0].rawId,
          related_record_ids: simGroup.map((s) => s.rawId),
          category: 'SIMILAR_DISTINCT_BASKET',
          severity: 'INFO',
          title: `Similar baskets with distinct IDs (${simGroup.map((s) => s.txnId).join(' & ')})`,
          evidence: `Both rows are ${item.saleDate} at ${item.storeId} (${item.channel}) for ${item.qty} × ${item.productId} (₹${item.net}), but have distinct transaction IDs (${simGroup.map((s) => s.txnId).join(', ')}) and customer IDs (${simGroup.map((s) => s.custId || 'walk-in').join(', ')}).`,
          why_flagged: 'Rule check: Two customers buying identical baskets are NOT duplicates merely because quantities and items match.',
          suggested_action: 'Accept to verify keeping both transactions as separate valid sales.',
          status: prevRev?.status ?? 'ACCEPTED',
          decision_note: prevRev?.decision_note ?? 'Distinct transaction_id and customer_id verified; retained as separate sales.',
          updated_at: prevRev?.updated_at ?? raw.import_timestamp,
        });
      }
    }

    if (item.orderType === 'COLLEGE_EVENT') {
      const revId = `rev_event_${raw.raw_record_id}`;
      const prevRev = prevReviewById.get(revId);
      reviewItems.push({
        id: revId,
        raw_record_id: raw.raw_record_id,
        related_record_ids: [raw.raw_record_id],
        category: 'COLLEGE_EVENT_ORDER',
        severity: 'INFO',
        title: `College event bulk order: ${item.txnId} (₹${item.net})`,
        evidence: `${item.saleDate} at ${item.storeId}: ${item.qty} units of ${item.productId}, gross ₹${item.gross}, discount ₹${item.discount}, net ₹${item.net}. Note: ${raw.data_quality_note || 'Classified as COLLEGE_EVENT'}.`,
        why_flagged: 'Large non-routine event order can skew daily average retail demand if not analysed separately.',
        suggested_action: 'Keep included in total sales and tagged as COLLEGE_EVENT for separate routine vs event reporting.',
        status: prevRev?.status ?? 'ACCEPTED',
        decision_note: prevRev?.decision_note ?? 'Retained in total sales and segmented as COLLEGE_EVENT.',
        updated_at: prevRev?.updated_at ?? raw.import_timestamp,
      });
    }

    if (hasError) {
      const errIssues = issues.filter((i) => i.severity === 'ERROR');
      const firstCode = errIssues[0]?.code;
      const cat =
        firstCode === 'ARITHMETIC_GROSS_MISMATCH' || firstCode === 'ARITHMETIC_NET_MISMATCH'
          ? 'ARITHMETIC_MISMATCH'
          : firstCode === 'INVALID_DATE'
            ? 'INVALID_DATE'
            : firstCode === 'UNKNOWN_STORE_ID'
              ? 'UNKNOWN_STORE'
              : firstCode === 'UNKNOWN_PRODUCT_ID'
                ? 'UNKNOWN_PRODUCT'
                : firstCode === 'MISSING_REQUIRED_FIELD'
                  ? 'MISSING_VALUE'
                  : 'INVALID_NUMBER';

      const revId = `rev_err_${raw.raw_record_id}`;
      const prevRev = prevReviewById.get(revId);
      reviewItems.push({
        id: revId,
        raw_record_id: raw.raw_record_id,
        related_record_ids: [raw.raw_record_id],
        category: cat,
        severity: 'HIGH',
        title: `Validation error on ${item.txnId || raw.raw_record_id} (${raw.source_file} row ${raw.row_number})`,
        evidence: errIssues.map((e) => e.message).join(' '),
        why_flagged: 'Record failed deterministic schema or arithmetic verification and is currently excluded from verified totals.',
        suggested_action: 'Correct the validated record in Data Workspace or mark Needs Investigation.',
        status: prevRev?.status ?? 'PENDING',
        decision_note: prevRev?.decision_note ?? '',
        updated_at: prevRev?.updated_at ?? raw.import_timestamp,
      });
    }

    if (
      item.discount > 0 &&
      txnDiscounts &&
      txnDiscounts.length > 1 &&
      txnDiscounts.every((d) => d.discount === txnDiscounts[0].discount) &&
      !seenDiscountTxns.has(item.txnId)
    ) {
      seenDiscountTxns.add(item.txnId);
      const revId = `rev_disc_${item.txnId}`;
      const prevRev = prevReviewById.get(revId);
      reviewItems.push({
        id: revId,
        raw_record_id: raw.raw_record_id,
        related_record_ids: txnDiscounts.map((d) => d.rawId),
        category: 'ARITHMETIC_MISMATCH',
        severity: 'MEDIUM',
        title: `Verify multi-line discount on ${item.txnId}`,
        evidence: `Discount of ₹${item.discount} appears on ${txnDiscounts.length} lines of transaction ${item.txnId}.`,
        why_flagged: 'Transaction-level discounts must not be counted multiple times across line items.',
        suggested_action: 'Confirm whether ₹' + item.discount + ' is per-line or a duplicated transaction-level discount.',
        status: prevRev?.status ?? 'PENDING',
        decision_note: prevRev?.decision_note ?? '',
        updated_at: prevRev?.updated_at ?? raw.import_timestamp,
      });
    }
  }

  // Daily report completeness items (Missing vs Confirmed zero)
  for (const rep of dailyReports) {
    if (rep.report_status === 'Missing' || rep.sales_status === 'Unknown') {
      const revId = `rev_rep_missing_${rep.report_id}`;
      const prevRev = prevReviewById.get(revId);
      reviewItems.push({
        id: revId,
        raw_record_id: rep.report_id,
        related_record_ids: [rep.report_id],
        category: 'MISSING_REPORT',
        severity: 'HIGH',
        title: `Missing daily report: ${rep.store_id} on ${formatDateDisplay(rep.business_date)}`,
        evidence: `Report ${rep.report_id} (${rep.source_file || 'no file submitted'}) has status "${rep.report_status}" and sales_status "${rep.sales_status}". ${rep.notes}`,
        why_flagged: 'A missing report means sales for this store-date are UNKNOWN — never zero. Analytical totals for any period covering this report are incomplete.',
        suggested_action: 'Obtain and import the missing daily report, or log investigation status.',
        status: prevRev?.status ?? 'PENDING',
        decision_note: prevRev?.decision_note ?? '',
        updated_at: prevRev?.updated_at ?? new Date().toISOString(),
      });
    } else if (rep.sales_status === 'Confirmed zero sales') {
      const revId = `rev_rep_zero_${rep.report_id}`;
      const prevRev = prevReviewById.get(revId);
      reviewItems.push({
        id: revId,
        raw_record_id: rep.report_id,
        related_record_ids: [rep.report_id],
        category: 'ZERO_SALES_REPORT',
        severity: 'INFO',
        title: `Confirmed zero-sales report: ${rep.store_id} on ${formatDateDisplay(rep.business_date)}`,
        evidence: `Report ${rep.report_id} received at ${rep.received_at || 'recorded'} confirms ₹0 sales. Notes: ${rep.notes}`,
        why_flagged: 'Explicitly confirmed zero sales is valid evidence of ₹0 revenue (distinct from a missing report).',
        suggested_action: 'No exclusion needed; keep documented as verified ₹0 day.',
        status: prevRev?.status ?? 'ACCEPTED',
        decision_note: prevRev?.decision_note ?? 'Confirmed zero sales verified by submitted daily report.',
        updated_at: prevRev?.updated_at ?? new Date().toISOString(),
      });
    }
  }

  return { validatedSales, reviewItems };
}
