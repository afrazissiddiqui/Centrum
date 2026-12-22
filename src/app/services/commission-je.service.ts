import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { publicApiUrl } from '../config/api.config';

export type ClaimPostingState = 'Unposted' | 'Draft' | 'Posted';
export type JournalEntryStatus = 'Draft' | 'Posted' | 'Failed' | 'Cancelled';

export interface CommissionJeClaim {
  approval_id: number;
  claim_no: string;
  employee_id?: number | null;
  employee_code?: string;
  employee_name?: string;
  branch?: string;
  cost_center?: string;
  commission_type?: string;
  commission_types?: string[];
  commission_period?: string;
  from_date?: string;
  to_date?: string;
  claimed_amount: number;
  posting_state: ClaimPostingState;
  can_select: boolean;
  sap_je_entry_id?: number | null;
  sap_je_number?: string;
  sap_voucher_batch?: string;
  document_no?: string;
}

export interface CommissionJeLine {
  line_num: number;
  gl_code: string;
  gl_name: string;
  branch?: string;
  cost_center?: string;
  debit: number;
  credit: number;
  memo?: string;
}

export interface CommissionJePreviewResponse {
  can_post: boolean;
  is_balanced: boolean;
  entry_type: string;
  sap_object_type: number;
  header: {
    document_no?: string;
    document_date?: string;
    posting_date?: string;
    due_date?: string;
    remarks?: string;
    total_debit: number;
    total_credit: number;
  };
  lines: CommissionJeLine[];
  claims: CommissionJeClaim[];
  validation: {
    valid: boolean;
    sap_checked: boolean;
    errors: string[];
    missing_gl_codes: string[];
    missing_cost_centers: string[];
  };
}

export interface CommissionJeRecord {
  id: number;
  document_no: string;
  status: JournalEntryStatus;
  sap_je_number?: string;
  sap_voucher_batch?: string;
  posting_date?: string;
  document_date?: string;
  due_date?: string;
  remarks?: string;
  total_debit: number;
  total_credit: number;
  lines_count?: number;
  claims_count?: number;
  sap_error_message?: string;
  header?: CommissionJePreviewResponse['header'];
  lines?: CommissionJeLine[];
  claims?: CommissionJeClaim[];
}

export interface JePayload {
  approval_ids?: number[];
  posting_date?: string;
  document_date?: string;
  due_date?: string;
  debit_gl_code?: string;
  credit_gl_code?: string;
  remarks?: string;
  id?: number;
}

@Injectable({ providedIn: 'root' })
export class CommissionJeService {
  private readonly http = inject(HttpClient);

  getClaims(params: Record<string, string | number | undefined>): Observable<unknown> {
    let query = new HttpParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '') query = query.set(key, String(value));
    });
    return this.http.get(publicApiUrl('commission-je-claims'), { params: query });
  }

  preview(payload: JePayload): Observable<unknown> {
    return this.http.post(publicApiUrl('commission-je-preview'), payload);
  }

  saveDraft(payload: JePayload): Observable<unknown> {
    return this.http.post(publicApiUrl('commission-je-draft'), payload);
  }

  post(payload: JePayload): Observable<unknown> {
    return this.http.post(publicApiUrl('commission-je-post'), payload);
  }

  retry(id: number): Observable<unknown> {
    return this.http.post(publicApiUrl(`commission-je-retry/${id}`), {});
  }

  getHistory(params: Record<string, string | number | undefined>): Observable<unknown> {
    let query = new HttpParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '') query = query.set(key, String(value));
    });
    return this.http.get(publicApiUrl('commission-je-history'), { params: query });
  }

  getDetail(id: number): Observable<unknown> {
    return this.http.get(publicApiUrl(`commission-je-detail/${id}`));
  }

  cancel(id: number, remarks?: string): Observable<unknown> {
    return this.http.post(publicApiUrl(`commission-je-cancel/${id}`), { remarks });
  }
}
