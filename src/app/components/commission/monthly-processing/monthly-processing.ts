import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, CUSTOM_ELEMENTS_SCHEMA, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import {
  CommissionJeClaim,
  CommissionJePreviewResponse,
  CommissionJeRecord,
  CommissionJeService,
  JournalEntryStatus,
} from '../../../services/commission-je.service';

type JournalEntryTab = 'claims' | 'preview' | 'history';

@Component({
  selector: 'app-monthly-processing',
  standalone: true,
  imports: [CommonModule, FormsModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './monthly-processing.html',
  styleUrl: './monthly-processing.css',
})
export class MonthlyProcessingComponent implements OnInit {
  private readonly je = inject(CommissionJeService);

  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly selectedEmployee = signal<number | ''>('');
  readonly selectedBranch = signal('All Branches');
  readonly selectedCategory = signal('All Types');
  readonly selectedStatus = signal('unposted');
  readonly claimQuery = signal('');
  readonly activeTab = signal<JournalEntryTab>('claims');

  readonly claims = signal<CommissionJeClaim[]>([]);
  readonly selectedApprovalIds = signal<number[]>([]);
  readonly preview = signal<CommissionJePreviewResponse | null>(null);
  readonly history = signal<CommissionJeRecord[]>([]);
  readonly detail = signal<CommissionJeRecord | null>(null);
  readonly editingDraftId = signal<number | null>(null);
  readonly editingDraftDocNo = signal('');

  readonly documentDate = signal(this.today());
  readonly postingDate = signal(this.today());
  readonly dueDate = signal(this.today());
  readonly journalRemarks = signal('');
  readonly debitGlCode = signal('O10501001');
  readonly creditGlCode = signal('L20203003');

  readonly historyStatus = signal<JournalEntryStatus | 'all'>('all');
  readonly historyFrom = signal('');
  readonly historyTo = signal('');
  readonly historySearch = signal('');
  readonly historyPage = signal(1);
  readonly historyLastPage = signal(1);
  readonly historyTotal = signal(0);

  readonly isLoading = signal(false);
  readonly isHistoryLoading = signal(false);
  readonly isPreviewing = signal(false);
  readonly isSavingDraft = signal(false);
  readonly isPosting = signal(false);
  readonly isCancelling = signal(false);
  readonly isRetrying = signal(false);
  readonly notice = signal('');
  readonly noticeIsError = signal(false);
  readonly loadError = signal('');

  readonly branches = computed(() => [
    ...new Set(this.claims().map((claim) => claim.branch).filter((value): value is string => !!value)),
  ].sort());
  readonly employees = computed(() => {
    const map = new Map<number, string>();
    this.claims().forEach((claim) => {
      if (claim.employee_id != null) {
        map.set(claim.employee_id, `${claim.employee_code || ''} ${claim.employee_name || ''}`.trim());
      }
    });
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  });
  readonly selectedClaims = computed(() => {
    const ids = new Set(this.selectedApprovalIds());
    return this.claims().filter((claim) => ids.has(claim.approval_id));
  });
  readonly selectedAmount = computed(() =>
    this.selectedClaims().reduce((total, claim) => total + Number(claim.claimed_amount || 0), 0),
  );
  readonly visibleClaims = computed(() => {
    const query = this.claimQuery().trim().toLowerCase();
    return this.claims().filter((claim) =>
      !query ||
      claim.claim_no?.toLowerCase().includes(query) ||
      claim.employee_code?.toLowerCase().includes(query) ||
      claim.employee_name?.toLowerCase().includes(query),
    );
  });
  readonly isAllVisibleSelected = computed(() => {
    const selectable = this.visibleClaims().filter((claim) => claim.can_select);
    return selectable.length > 0 && selectable.every((claim) => this.selectedApprovalIds().includes(claim.approval_id));
  });

  ngOnInit(): void {
    this.loadClaims();
  }

  loadClaims(): void {
    this.isLoading.set(true);
    this.loadError.set('');
    this.je.getClaims({
      claim_status: this.selectedStatus(),
      from_date: this.dateFrom() || undefined,
      to_date: this.dateTo() || undefined,
      branch: this.selectedBranch() === 'All Branches' ? undefined : this.selectedBranch(),
      commission_type: this.selectedCategory() === 'All Types' ? undefined : this.categoryApiValue(),
      employee_id: this.selectedEmployee() || undefined,
      claim_no: this.claimQuery().trim() || undefined,
    }).subscribe({
      next: (response) => {
        const record = this.asRecord(response);
        const data = record ? record['data'] : null;
        const claims = Array.isArray(data) ? data.filter((item): item is CommissionJeClaim => this.isRecord(item)) as CommissionJeClaim[] : [];
        this.claims.set(claims);
        const ids = new Set(claims.filter((claim) => claim.can_select).map((claim) => claim.approval_id));
        this.selectedApprovalIds.update((selected) => selected.filter((id) => ids.has(id)));
        this.isLoading.set(false);
      },
      error: (error: unknown) => {
        this.isLoading.set(false);
        this.loadError.set(this.apiErrorMessage(error, 'Unable to load commission claims.'));
      },
    });
  }

  loadHistory(): void {
    this.isHistoryLoading.set(true);
    this.je.getHistory({
      status: this.historyStatus(),
      per_page: 20,
      page: this.historyPage(),
      from_date: this.historyFrom() || undefined,
      to_date: this.historyTo() || undefined,
      search: this.historySearch().trim() || undefined,
    }).subscribe({
      next: (response) => {
        const record = this.asRecord(response);
        const data = record?.['data'];
        this.history.set(Array.isArray(data) ? data as CommissionJeRecord[] : []);
        const meta = this.asRecord(record?.['meta']);
        this.historyLastPage.set(Number(meta?.['last_page'] || 1));
        this.historyTotal.set(Number(meta?.['total'] || 0));
        this.isHistoryLoading.set(false);
      },
      error: (error: unknown) => {
        this.isHistoryLoading.set(false);
        this.setNotice(this.apiErrorMessage(error, 'Unable to load posting history.'), true);
      },
    });
  }

  openHistory(): void {
    this.activeTab.set('history');
    this.loadHistory();
  }

  toggleClaim(id: number, event: Event): void {
    const target = event.target as HTMLInputElement;
    this.selectedApprovalIds.update((ids) => target.checked
      ? [...new Set([...ids, id])]
      : ids.filter((selected) => selected !== id));
  }

  toggleAllVisible(event: Event): void {
    const target = event.target as HTMLInputElement;
    const selectableIds = this.visibleClaims().filter((claim) => claim.can_select).map((claim) => claim.approval_id);
    this.selectedApprovalIds.update((ids) => target.checked
      ? [...new Set([...ids, ...selectableIds])]
      : ids.filter((id) => !selectableIds.includes(id)));
  }

  previewJe(): void {
    if (!this.selectedApprovalIds().length && !this.editingDraftId()) return;
    if (this.isPreviewing()) return;
    this.isPreviewing.set(true);
    this.je.preview(this.payload()).subscribe({
      next: (response) => {
        const preview = response as CommissionJePreviewResponse;
        this.preview.set(preview);
        this.syncHeader(preview.header);
        this.activeTab.set('preview');
        this.isPreviewing.set(false);
      },
      error: (error: unknown) => {
        this.isPreviewing.set(false);
        this.setNotice(this.apiErrorMessage(error, 'Unable to preview the journal entry.'), true);
      },
    });
  }

  saveDraft(): void {
    if ((!this.selectedApprovalIds().length && !this.editingDraftId()) || this.isSavingDraft()) return;
    this.isSavingDraft.set(true);
    const payload = this.editingDraftId() ? { ...this.payload(), id: this.editingDraftId()! } : this.payload();
    this.je.saveDraft(payload).subscribe({
      next: (response) => {
        const record = this.asRecord(response);
        const data = this.asRecord(record?.['data']);
        const documentNo = data ? String(data['document_no'] || '') : '';
        this.isSavingDraft.set(false);
        this.setNotice(documentNo ? `Draft ${documentNo} saved.` : 'Draft saved.');
        this.editingDraftId.set(documentNo ? Number(data?.['id'] || 0) || null : null);
        this.editingDraftDocNo.set(documentNo);
        this.loadClaims();
        this.loadHistory();
      },
      error: (error: unknown) => {
        this.isSavingDraft.set(false);
        this.setNotice(this.apiErrorMessage(error, 'Unable to save draft.'), true);
      },
    });
  }

  async postToSap(): Promise<void> {
    if ((!this.selectedApprovalIds().length && !this.editingDraftId()) || this.isPosting()) return;
    const result = await Swal.fire({
      title: 'Post Journal Voucher to SAP?',
      html: `Claims: <b>${this.editingDraftId() ? this.preview()?.claims?.length || 0 : this.selectedApprovalIds().length}</b><br>Total: <b>${this.formatPkr(this.preview() ? (this.preview()?.header.total_debit || 0) : this.selectedAmount())}</b><br>Posting Date: <b>${this.postingDate()}</b><br>Debit: <b>${this.debitGlCode()}</b> / Credit: <b>${this.creditGlCode()}</b>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Post to SAP',
    });
    if (!result.isConfirmed) return;

    this.isPosting.set(true);
    const payload = this.editingDraftId() ? { id: this.editingDraftId()! } : this.payload();
    this.je.post(payload).subscribe({
      next: (response) => {
        const record = this.asRecord(response);
        const data = this.asRecord(record?.['data']);
        const sapNo = data ? String(data['sap_je_number'] || data['document_no'] || '') : '';
        this.isPosting.set(false);
        this.setNotice(sapNo ? `SAP Journal Voucher ${sapNo} created.` : 'Posted to SAP.');
        this.cancelSelection();
        this.loadClaims();
        this.loadHistory();
      },
      error: (error: unknown) => {
        this.isPosting.set(false);
        this.setNotice(this.apiErrorMessage(error, 'Unable to post journal voucher.'), true);
      },
    });
  }

  viewDetail(record: CommissionJeRecord): void {
    this.je.getDetail(record.id).subscribe({
      next: (response) => {
        const recordResponse = this.asRecord(response);
        const data = this.asRecord(recordResponse?.['data']);
        this.detail.set(data as unknown as CommissionJeRecord);
      },
      error: (error: unknown) => this.setNotice(this.apiErrorMessage(error, 'Unable to load journal entry detail.'), true),
    });
  }

  editDraft(record: CommissionJeRecord): void {
    this.je.getDetail(record.id).subscribe({
      next: (response) => {
        const recordResponse = this.asRecord(response);
        const data = this.asRecord(recordResponse?.['data']);
        if (!data) return;
        this.editingDraftId.set(record.id);
        this.editingDraftDocNo.set(String(data['document_no'] || record.document_no));
        this.selectedApprovalIds.set(Array.isArray(data['claims']) ? (data['claims'] as CommissionJeClaim[]).map((claim) => claim.approval_id) : []);
        const header = this.asRecord(data['header']);
        this.documentDate.set(String(header?.['document_date'] || data['document_date'] || this.today()));
        this.postingDate.set(String(header?.['posting_date'] || data['posting_date'] || this.today()));
        this.dueDate.set(String(header?.['due_date'] || data['due_date'] || this.today()));
        this.journalRemarks.set(String(header?.['remarks'] || data['remarks'] || ''));
        this.preview.set({
          can_post: true,
          is_balanced: true,
          entry_type: 'journal_voucher',
          sap_object_type: 28,
          header: {
            document_no: this.editingDraftDocNo(),
            document_date: this.documentDate(),
            posting_date: this.postingDate(),
            due_date: this.dueDate(),
            remarks: this.journalRemarks(),
            total_debit: Number(data['total_debit'] || 0),
            total_credit: Number(data['total_credit'] || 0),
          },
          lines: Array.isArray(data['lines']) ? data['lines'] as CommissionJePreviewResponse['lines'] : [],
          claims: Array.isArray(data['claims']) ? data['claims'] as CommissionJeClaim[] : [],
          validation: { valid: true, sap_checked: true, errors: [], missing_gl_codes: [], missing_cost_centers: [] },
        });
        this.activeTab.set('preview');
      },
      error: (error: unknown) => this.setNotice(this.apiErrorMessage(error, 'Unable to edit draft.'), true),
    });
  }

  async retryRecord(record: CommissionJeRecord): Promise<void> {
    const result = await Swal.fire({ title: `Retry ${record.document_no}?`, icon: 'question', showCancelButton: true, confirmButtonText: 'Retry Posting' });
    if (!result.isConfirmed || this.isRetrying()) return;
    this.isRetrying.set(true);
    this.je.retry(record.id).subscribe({
      next: () => {
        this.isRetrying.set(false);
        this.setNotice(`${record.document_no} retry submitted.`);
        this.loadHistory();
        this.loadClaims();
      },
      error: (error: unknown) => {
        this.isRetrying.set(false);
        this.setNotice(this.apiErrorMessage(error, 'Unable to retry posting.'), true);
      },
    });
  }

  async cancelRecord(record: CommissionJeRecord): Promise<void> {
    const result = await Swal.fire({
      title: `Cancel ${record.document_no}?`,
      input: 'text',
      inputLabel: 'Remarks (optional)',
      showCancelButton: true,
      confirmButtonText: 'Cancel Entry',
    });
    if (!result.isConfirmed || this.isCancelling()) return;
    this.isCancelling.set(true);
    this.je.cancel(record.id, result.value || undefined).subscribe({
      next: () => {
        this.isCancelling.set(false);
        this.setNotice(`${record.document_no} cancelled.`);
        this.loadHistory();
        this.loadClaims();
      },
      error: (error: unknown) => {
        this.isCancelling.set(false);
        this.setNotice(this.apiErrorMessage(error, 'Unable to cancel journal entry.'), true);
      },
    });
  }

  cancelSelection(): void {
    this.selectedApprovalIds.set([]);
    this.preview.set(null);
    this.editingDraftId.set(null);
    this.editingDraftDocNo.set('');
  }

  refreshHistoryPage(delta: number): void {
    const page = Math.min(this.historyLastPage(), Math.max(1, this.historyPage() + delta));
    this.historyPage.set(page);
    this.loadHistory();
  }

  exportSummary(): void {
    const active = this.activeTab() === 'history' ? this.history().map((record) => [
      record.document_no, record.sap_je_number || '', record.posting_date || '', record.claims_count || 0,
      record.lines_count || 0, record.total_debit || 0, record.status,
    ]) : this.visibleClaims().map((claim) => [
      claim.claim_no, claim.employee_name || '', claim.branch || '', claim.cost_center || '',
      claim.commission_type || claim.commission_types?.join(' + ') || '', claim.claimed_amount,
      claim.posting_state, claim.sap_je_number || claim.document_no || '',
    ]);
    const header = this.activeTab() === 'history'
      ? ['Document No', 'SAP JV No', 'Posting Date', 'Claims', 'Lines', 'Total', 'Status']
      : ['Claim No', 'Employee', 'Branch', 'Cost Center', 'Type', 'Amount', 'Posting State', 'SAP JV No'];
    const csv = [header, ...active].map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = this.activeTab() === 'history' ? 'commission-je-history.csv' : 'commission-je-claims.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  formatPkr(value: number | null | undefined): string {
    return new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 }).format(Number(value || 0));
  }

  payload() {
    return {
      approval_ids: this.selectedApprovalIds(),
      posting_date: this.postingDate() || undefined,
      document_date: this.documentDate() || undefined,
      due_date: this.dueDate() || undefined,
      debit_gl_code: this.debitGlCode() || undefined,
      credit_gl_code: this.creditGlCode() || undefined,
      remarks: this.journalRemarks().trim() || undefined,
    };
  }

  private syncHeader(header: CommissionJePreviewResponse['header']): void {
    if (header.document_no) this.editingDraftDocNo.set(header.document_no);
    if (header.document_date) this.documentDate.set(header.document_date);
    if (header.posting_date) this.postingDate.set(header.posting_date);
    if (header.due_date) this.dueDate.set(header.due_date);
    if (header.remarks) this.journalRemarks.set(header.remarks);
  }

  private categoryApiValue(): string {
    const value = this.selectedCategory();
    if (value === 'Employee Sales') return 'sales';
    if (value === 'Executive') return 'executive';
    if (value === 'Production') return 'production';
    if (value === 'Assembly') return 'assembly';
    return value.toLowerCase();
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private setNotice(message: string, isError = false): void {
    this.notice.set(message);
    this.noticeIsError.set(isError);
  }

  private apiErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      const body = this.asRecord(error.error);
      const message = body?.['message'];
      if (typeof message === 'string' && message.trim()) return message;
      const errors = body?.['errors'];
      if (Array.isArray(errors) && errors.length) return errors.map((item) => String(item)).join(' ');
    }
    return fallback;
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    return this.isRecord(value) ? value : null;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
  }
}
