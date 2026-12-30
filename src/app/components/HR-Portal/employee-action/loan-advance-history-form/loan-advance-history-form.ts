import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ColumnResizeDirective } from '../../../../column-resize';
import { PageToolbarComponent } from '../../../page-toolbar/page-toolbar';
import { SidebarComponent, SidebarItem, SidebarSection } from '../../../sidebar/sidebar';
import {
  LoanAdvanceRecord,
  LoanAdvanceService,
  LoanOverridePayload,
  LoanScheduleData,
  LoanScheduleRow,
} from '../../../../services/loan-advance.service';
import { AlertService } from '../../../../services/alert.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import { buildCompactPageNumbers } from '../../../../utils/pagination.util';
import { ShellbarSearchService } from '../../../../services/shellbar-search.service';
import { connectShellbarSearch } from '../../../../utils/shellbar-search-connect.util';
import { EMPLOYEE_ACTION_SIDEBAR_ITEMS, EMPLOYEE_ACTION_SIDEBAR_SECTIONS } from '../employee-action-sidebar';
import {
  GL_ACCOUNT_BRANCH_OPTIONS,
  resolveBranchCode,
} from '../../../setup/gl-account-determination/gl-account-branch.options';
import { catchError, forkJoin, of } from 'rxjs';

@Component({
  selector: 'app-loan-advance-history-form',
  standalone: true,
  imports: [CommonModule, FormsModule, ColumnResizeDirective, SidebarComponent, PageToolbarComponent],
  templateUrl: './loan-advance-history-form.html',
  styleUrls: ['../../Application-Form/Application-Form.css'],
  styles: [`
    :host .table-scroll { overflow-x: auto; }
    :host .history-page { background: #f4f7fb; }
    :host .history-filter-bar {
      display: flex;
      align-items: flex-end;
      gap: 16px;
      padding: 14px 18px;
      background: #eef4fa;
      border-bottom: 1px solid #dce5ee;
      flex-wrap: wrap;
    }
    :host .history-filter {
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-width: 160px;
      font-size: 12px;
      font-weight: 600;
    }
    :host .history-filter input, :host .history-filter select {
      height: 34px;
      border: 1px solid #b9c8da;
      border-radius: 4px;
      background: #fff;
      padding: 0 9px;
    }
    :host .history-filter-actions { display: flex; gap: 8px; align-items: center; padding-bottom: 1px; }
    :host .history-filter-actions button {
      height: 34px;
      border: 0;
      border-radius: 4px;
      padding: 0 14px;
      font-weight: 600;
      cursor: pointer;
    }
    :host .history-search { background: #0b63ce; color: #fff; }
    :host .history-reset { background: #fff; color: #17365d; border: 1px solid #b9c8da !important; }
    :host .mountain-table { width: 100%; min-width: 1180px; table-layout: auto; }
    :host .mountain-table th, :host .mountain-table td {
      min-width: 120px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    :host .mountain-table th:first-child, :host .mountain-table td:first-child {
      min-width: 40px;
      width: 40px;
    }
    :host .mountain-table tfoot td {
      background: #eef4fa;
      font-weight: 700;
      border-top: 2px solid #b9c8da;
    }
    :host .history-total-summary {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 12px;
      flex: 0 0 auto;
      margin-bottom: 8px;
      padding: 10px 12px;
      border: 1px solid #b9c8da;
      border-radius: 6px;
      background: #eef4fa;
      transition: box-shadow 0.2s ease, transform 0.2s ease;
    }
    :host .history-total-summary:hover {
      transform: translateY(-1px);
      box-shadow: 0 3px 10px rgba(27, 52, 82, 0.12);
    }
    :host .history-total-summary__title {
      margin-right: auto;
      color: #17365d;
    }
    :host .history-total-summary__item {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 150px;
      color: #33465d;
      font-size: 11px;
    }
    :host .history-total-summary__item strong {
      color: #17365d;
      font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
    :host .mountain-table th:last-child, :host .mountain-table td:last-child {
      position: sticky;
      right: 0;
      z-index: 11;
      background: #fff;
      border-left: 1px solid #eee;
    }
    :host .history-detail-modal {
      position: fixed;
      z-index: 1001;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      width: min(1360px, 96vw);
      max-height: 92vh;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      background: #fff;
      border: 1px solid #b9c4d0;
      border-radius: 8px;
      box-shadow: 0 12px 40px rgba(27, 52, 82, .28);
    }
    :host .history-detail-modal .js-modal-body { overflow-y: auto; padding: 12px 16px 16px; }
    :host .history-details-grid {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr 0.8fr;
      gap: 10px;
      margin-bottom: 12px;
    }
    :host .history-person-card, :host .history-info-card, :host .history-status-card,
    :host .history-section-card {
      border: 1px solid #d8e0e8;
      border-radius: 5px;
      background: #fff;
    }
    :host .history-person-card { display: flex; align-items: center; gap: 12px; padding: 14px; }
    :host .history-avatar {
      width: 54px; height: 54px; border-radius: 50%; background: #cbd8e6;
      display: flex; align-items: center; justify-content: center; color: #6b7f96; font-size: 28px;
    }
    :host .history-person-card strong, :host .history-info-card strong { display: block; margin-bottom: 7px; }
    :host .history-person-card span, :host .history-info-card span { display: block; margin: 3px 0; font-size: 12px; }
    :host .history-info-card { padding: 12px 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; }
    :host .history-status-card { display: flex; flex-direction: column; align-items: center; justify-content: center; background: #effaf4; color: #16823a; font-weight: 700; }
    :host .history-status-icon { width: 34px; height: 34px; border-radius: 50%; background: #21a65a; color: #fff; display: grid; place-items: center; font-size: 20px; }
    :host .history-status-card span { margin-top: 6px; }
    :host .history-status-card strong { font-size: 16px; }
    :host .history-content-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(260px, 1fr); gap: 10px; }
    :host .history-section-header {
      background: #075fa8; color: #fff; padding: 7px 10px; font-weight: 700; border-radius: 4px 4px 0 0;
    }
    :host .history-section-card { overflow: hidden; }
    :host .history-schedule-wrap { overflow-x: auto; }
    :host .history-schedule { width: 100%; min-width: 920px; border-collapse: collapse; }
    :host .history-schedule th, :host .history-schedule td { border: 1px solid #dfe5ea; padding: 8px 10px; text-align: left; }
    :host .history-schedule th { background: #f4f7fb; font-weight: 700; white-space: nowrap; }
    :host .history-schedule th:nth-child(2), :host .history-schedule td:nth-child(2) { min-width: 135px; }
    :host .history-schedule th:nth-child(3), :host .history-schedule td:nth-child(3) { min-width: 145px; }
    :host .history-schedule th:nth-child(4), :host .history-schedule td:nth-child(4),
    :host .history-schedule th:nth-child(5), :host .history-schedule td:nth-child(5) { min-width: 125px; }
    :host .history-schedule tbody tr { cursor: pointer; }
    :host .history-schedule tbody tr:hover { background: #f0f7ff; }
    :host .history-schedule tbody tr.history-schedule-row-selected { background: #e6f2ff; }
    :host .history-schedule .history-schedule-amount {
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    :host .history-remarks { width: calc(100% - 20px); min-height: 150px; margin: 10px; resize: vertical; border: 1px solid #d5dde6; border-radius: 4px; padding: 8px; }
    :host .history-detail-actions { display: flex; gap: 8px; padding: 10px 16px; border-top: 1px solid #ddd; justify-content: space-between; }
    :host .history-detail-actions button { border: 0; border-radius: 4px; padding: 8px 14px; color: #fff; font-weight: 700; cursor: pointer; }
    :host .history-detail-actions .print { background: #2c79b8; }
    :host .history-detail-actions .excel { background: #16833b; }
    :host .history-detail-actions .statement { background: #0b63ce; }
    :host .history-detail-actions .close { background: #edf2f7; color: #17365d; }
    @media (max-width: 900px) {
      :host .history-details-grid { grid-template-columns: 1fr 1fr; }
      :host .history-content-grid { grid-template-columns: minmax(0, 1fr); }
    }
    @media (max-width: 720px) {
      :host .history-total-summary { justify-content: flex-start; flex-wrap: wrap; gap: 10px 16px; }
      :host .history-total-summary__title { flex-basis: 100%; }
      :host .history-total-summary__item { min-width: 130px; }
    }
  `],
})
export class LoanAdvanceHistoryFormComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly shellbarSearch = inject(ShellbarSearchService);

  readonly sidebarItems: SidebarItem[] = EMPLOYEE_ACTION_SIDEBAR_ITEMS;
  readonly sidebarSections: SidebarSection[] = EMPLOYEE_ACTION_SIDEBAR_SECTIONS;
  readonly activeSidebarItemId = 'loan-advance-history-form';
  readonly sidebarCollapsed = signal(false);
  readonly selectedRecord = signal<LoanAdvanceRecord | null>(null);
  readonly showDetail = signal(false);
  readonly scheduleLoading = signal(false);
  readonly scheduleError = signal('');
  readonly scheduleData = signal<LoanScheduleData | null>(null);
  readonly selectedScheduleRow = signal<LoanScheduleRow | null>(null);
  readonly showOverrideModal = signal(false);
  readonly overrideSaving = signal(false);
  readonly overrideMonth = signal('');
  readonly overrideType = signal<'full_settlement' | 'specific_amount' | 'skip_month' | 'clear'>('specific_amount');
  readonly overrideAmount = signal<string>('');
  readonly overrideRemarks = signal('');
  readonly Math = Math;
  private readonly scheduleCache = new Map<number, LoanScheduleData>();
  private scheduleFilterLoaded = false;
  scheduleFilterLoading = false;

  searchText = '';
  documentFromDate = '2025-01-01';
  documentToDate = '2026-12-31';
  scheduleMonth = '';
  branchFilter = '';
  departmentFilter = '';
  employeeFilter = '';
  transactionTypeFilter = 'All Types';
  sortColumn: 'DocumentNo' | 'EmployeeName' | 'RequestDate' | 'Status' = 'DocumentNo';
  sortDirection: 'asc' | 'desc' = 'asc';
  currentPage = 1;
  pageSize = 10;
  readonly pageSizeOptions = [5, 10, 20, 50];
  readonly branchOptions = GL_ACCOUNT_BRANCH_OPTIONS;

  constructor(
    private readonly loanService: LoanAdvanceService,
    private readonly alertService: AlertService,
  ) {}

  ngOnInit(): void {
    connectShellbarSearch(this.shellbarSearch, this.destroyRef, {
      getSearchText: () => this.searchText,
      setSearchText: (value) => { this.searchText = value; },
      onSearchChange: () => this.onSearchChange(),
    });

    this.loanService.fetchLoanAdvances().subscribe({
      next: (records) => this.loadScheduleFilterData(records),
      error: (error: unknown) => {
        this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load loan / advance history.'),
        );
      },
    });
  }

  private loadScheduleFilterData(records: LoanAdvanceRecord[]): void {
    if (records.length === 0) {
      this.scheduleFilterLoaded = true;
      this.scheduleFilterLoading = false;
      return;
    }

    this.scheduleFilterLoading = true;
    forkJoin(records.map((record) =>
      this.loanService.fetchLoanSchedule(record.Id).pipe(
        catchError(() => of(null)),
      ),
    )).subscribe((responses) => {
      responses.forEach((response, index) => {
        if (response?.data) {
          this.scheduleCache.set(records[index].Id, response.data);
        }
      });
      this.scheduleFilterLoaded = true;
      this.scheduleFilterLoading = false;
    });
  }

  get historyList(): LoanAdvanceRecord[] {
    return this.loanService.loans();
  }

  get departments(): string[] {
    return [...new Set(this.historyList.map((item) => item.Department).filter((value) => !!value.trim()))].sort();
  }

  get employees(): LoanAdvanceRecord[] {
    const unique = new Map<string, LoanAdvanceRecord>();
    for (const item of this.historyList) {
      const key = `${item.EmployeeID}|${item.EmployeeName}`;
      if (!unique.has(key)) {
        unique.set(key, item);
      }
    }
    return [...unique.values()].sort((a, b) => a.EmployeeName.localeCompare(b.EmployeeName));
  }

  get filteredList(): LoanAdvanceRecord[] {
    let list = [...this.historyList];
    if (this.departmentFilter) {
      list = list.filter((item) => item.Department === this.departmentFilter);
    }
    if (this.employeeFilter) {
      list = list.filter((item) =>
        `${item.EmployeeID}|${item.EmployeeName}` === this.employeeFilter,
      );
    }
    if (this.transactionTypeFilter !== 'All Types') {
      list = list.filter((item) => this.getRequestType(item) === this.transactionTypeFilter);
    }
    if (this.branchFilter) {
      list = list.filter((item) => resolveBranchCode(item.Location ?? '') === this.branchFilter);
    }
    list = list.filter((item) => this.isWithinDocumentDateRange(item.RequestDate));
    list = list.filter((item) => this.isWithinScheduleMonth(item));

    const search = this.searchText.trim().toLowerCase();
    if (search) {
      list = list.filter((item) =>
        [
          item.DocumentNo,
          item.EmployeeID,
          item.EmployeeName,
          item.Department,
          item.RequestDate,
          item.Status,
          this.getRequestType(item),
          this.getRequestedAmount(item),
        ].join(' ').toLowerCase().includes(search),
      );
    }

    list.sort((a, b) => {
      const valueA = String(a[this.sortColumn] ?? '');
      const valueB = String(b[this.sortColumn] ?? '');
      return this.sortDirection === 'asc'
        ? valueA.localeCompare(valueB)
        : valueB.localeCompare(valueA);
    });
    return list;
  }

  get paginatedList(): LoanAdvanceRecord[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredList.slice(start, start + this.pageSize);
  }

  get totalPaidAmount(): number {
    return this.filteredList.reduce(
      (total, record) => total + this.getAmount(this.getRequestedAmount(record)),
      0,
    );
  }

  get totalRecivedAmount(): number {
    return this.filteredList.reduce(
      (total, record) => total + this.getAmount(this.getPaidAmount(record)),
      0,
    );
  }

  get totalRemainingBalance(): number {
    return this.filteredList.reduce(
      (total, record) => total + this.getAmount(this.getBalance(record)),
      0,
    );
  }

  get totalPages(): number {
    return Math.ceil(this.filteredList.length / this.pageSize);
  }

  get pages(): number[] {
    return buildCompactPageNumbers(this.totalPages, this.currentPage);
  }

  getRequestType(record: LoanAdvanceRecord): string {
    const loanAmount = this.getAmount(
      record.LoanAmountRequested ||
      record.LoanDetail?.newLoanRequest?.loanAmountRequested ||
      record.LoanDetail?.loanAmount,
    );
    return loanAmount > 0 ? 'Loan' : 'Advance';
  }

  getRequestedAmount(record: LoanAdvanceRecord): string {
    const loanAmount = this.getAmount(
      record.LoanAmountRequested ||
      record.LoanDetail?.newLoanRequest?.loanAmountRequested ||
      record.LoanDetail?.loanAmount,
    );
    if (loanAmount > 0) {
      return this.formatAmount(loanAmount);
    }
    return this.formatAmount(this.getAmount(
      record.AdvanceAmountRequested ||
      record.AdvanceDetail?.newAdvanceRequest?.advanceAmountRequested ||
      record.AdvanceDetail?.advanceAmount,
    ));
  }

  getBalance(record: LoanAdvanceRecord): string {
    const raw = (record.RemainingBalance ?? '').trim();
    if (raw !== '' && raw !== '—') {
      return this.formatAmount(this.getAmount(raw));
    }
    const original = this.getAmount(
      record.LoanAmountRequested ||
      record.LoanDetail?.newLoanRequest?.loanAmountRequested ||
      record.AdvanceAmountRequested ||
      record.AdvanceDetail?.newAdvanceRequest?.advanceAmountRequested,
    );
    const paid = this.getAmount(record.TotalPaidAmount);
    return this.formatAmount(Math.max(original - paid, 0));
  }

  getPaidAmount(record: LoanAdvanceRecord): string {
    return this.formatAmount(this.getAmount(record.TotalPaidAmount));
  }

  getRepaymentStatus(record: LoanAdvanceRecord): string {
    const status = (record.RepaymentStatus ?? '').trim().toLowerCase();
    if (status === 'settled') return 'Settled';
    if (status === 'partial') return 'Partial';
    return 'Unpaid';
  }

  getModalOriginalAmount(record: LoanAdvanceRecord): string {
    const live = this.scheduleData();
    if (live) return this.formatAmount(live.original_amount);
    return this.getRequestedAmount(record);
  }

  getModalPaidAmount(record: LoanAdvanceRecord): string {
    const live = this.scheduleData();
    if (live) return this.formatAmount(live.total_paid_amount);
    return this.getPaidAmount(record);
  }

  getModalRemainingBalance(record: LoanAdvanceRecord): string {
    const live = this.scheduleData();
    if (live) return this.formatAmount(live.remaining_balance);
    return this.getBalance(record);
  }

  getModalRepaymentStatus(record: LoanAdvanceRecord): string {
    const live = this.scheduleData();
    const raw = live ? live.repayment_status : record.RepaymentStatus;
    const status = (raw ?? '').trim().toLowerCase();
    if (status === 'settled') return 'Settled';
    if (status === 'partial') return 'Partial';
    return 'Unpaid';
  }

  getScheduleRows(): LoanScheduleRow[] {
    return this.scheduleData()?.schedule ?? [];
  }

  selectScheduleRow(row: LoanScheduleRow): void {
    this.selectedScheduleRow.set(row);
  }

  getScheduleSourceDocumentNo(record: LoanAdvanceRecord, row: LoanScheduleRow): string {
    return (
      row.source_document_no?.trim() ||
      row.document_no?.trim() ||
      this.scheduleData()?.document_no?.trim() ||
      record.DocumentNo?.trim() ||
      record.HeaderInfo?.documentNo?.trim() ||
      '—'
    );
  }

  getScheduleRemarks(record: LoanAdvanceRecord): string {
    const formRemarks = this.formatDetail(
      record.LoanPurpose || record.AdvancePurpose || record.RepaymentSchedule?.remarks,
    );
    const row = this.selectedScheduleRow();
    if (!row) {
      return formRemarks;
    }

    return [
      `Originating Loan/Advance Form: ${this.getScheduleSourceDocumentNo(record, row)}`,
      `Month / Due Date: ${this.formatDetail(row.payroll_month)} / ${this.formatDetail(row.due_date)}`,
      `Installment (PKR): ${this.formatAmount(row.installment_amount)}`,
      `Paid (PKR): ${this.formatAmount(row.paid_amount)}`,
      `Balance (PKR): ${this.formatAmount(row.balance)}`,
      `Line Remarks: ${this.formatDetail(row.remarks ?? undefined)}`,
      `Form Remarks: ${formRemarks}`,
    ].join('\n');
  }

  formatSourceLabel(row: LoanScheduleRow): string {
    if (row.source === 'payroll' && row.payroll_processing_id) {
      return `Payroll #${row.payroll_processing_id}`;
    }
    if (row.source === 'full_settlement') return 'Full Settlement';
    if (row.source === 'specific_amount') return 'Override';
    if (row.source === 'skip_month') return 'Skipped';
    return 'Scheduled';
  }

  getFirstPendingRow(): LoanScheduleRow | undefined {
    return this.getScheduleRows().find((row) => row.editable && row.status !== 'Paid');
  }

  viewRecord(record: LoanAdvanceRecord): void {
    this.selectedRecord.set(record);
    this.scheduleData.set(null);
    this.selectedScheduleRow.set(null);
    this.scheduleError.set('');
    this.scheduleLoading.set(true);
    this.showDetail.set(true);

    this.loanService.fetchLoanSchedule(record.Id).subscribe({
      next: (res) => {
        this.scheduleData.set(res.data);
        this.scheduleCache.set(record.Id, res.data);
        this.scheduleLoading.set(false);
      },
      error: (error: unknown) => {
        this.scheduleError.set(formatApiErrorMessage(error, 'Failed to load repayment schedule.'));
        this.scheduleLoading.set(false);
      },
    });
  }

  openOverrideModal(row: LoanScheduleRow, presetType?: 'full_settlement' | 'specific_amount' | 'skip_month'): void {
    this.overrideMonth.set(row.payroll_month);
    const chosen = presetType ?? row.override_type ?? 'specific_amount';
    this.overrideType.set(chosen);
    this.overrideAmount.set(
      chosen === 'specific_amount'
        ? String(row.override_amount ?? row.installment_amount ?? '')
        : '',
    );
    this.overrideRemarks.set(row.remarks ?? '');
    this.showOverrideModal.set(true);
  }

  openQuickFullSettlement(): void {
    const firstPending = this.getFirstPendingRow();
    if (!firstPending) {
      return;
    }
    this.openOverrideModal(firstPending, 'full_settlement');
  }

  closeOverrideModal(): void {
    this.showOverrideModal.set(false);
  }

  submitOverride(): void {
    const record = this.selectedRecord();
    if (!record || this.overrideSaving()) {
      return;
    }

    const type = this.overrideType();
    const payload: LoanOverridePayload = {
      payroll_month: this.overrideMonth(),
      override_type: type,
      remarks: this.overrideRemarks().trim() || null,
    };

    if (type === 'specific_amount') {
      const amt = this.getAmount(this.overrideAmount());
      const maxRem = this.scheduleData()?.remaining_balance ?? 0;
      if (amt <= 0) {
        this.alertService.warning('Invalid Amount', 'Please enter an amount greater than 0.');
        return;
      }
      if (amt > maxRem) {
        this.alertService.warning(
          'Exceeds Balance',
          `Amount (PKR ${this.formatAmount(amt)}) cannot exceed remaining balance (PKR ${this.formatAmount(maxRem)}).`,
        );
        return;
      }
      payload.override_amount = amt;
    }

    this.overrideSaving.set(true);
    this.loanService.saveLoanOverride(record.Id, payload).subscribe({
      next: (res) => {
        this.overrideSaving.set(false);
        this.scheduleData.set(res.data);
        this.scheduleCache.set(record.Id, res.data);
        this.showOverrideModal.set(false);
        this.alertService.success('Updated', res.message || 'Repayment plan updated.');
        this.loanService.fetchLoanAdvances().subscribe();
      },
      error: (error: unknown) => {
        this.overrideSaving.set(false);
        this.alertService.error(
          'Update Failed',
          formatApiErrorMessage(error, 'Failed to save monthly override.'),
        );
      },
    });
  }

  closeDetail(): void {
    this.showDetail.set(false);
    this.showOverrideModal.set(false);
    this.selectedRecord.set(null);
    this.scheduleData.set(null);
    this.scheduleError.set('');
  }

  sortData(column: 'DocumentNo' | 'EmployeeName' | 'RequestDate' | 'Status'): void {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDirection = 'asc';
    }
  }

  onSearchChange(): void {
    this.shellbarSearch.syncQuery(this.searchText);
    this.currentPage = 1;
  }

  applyFilters(): void {
    this.currentPage = 1;
  }

  resetFilters(): void {
    this.documentFromDate = '2025-01-01';
    this.documentToDate = '2026-12-31';
    this.scheduleMonth = '';
    this.branchFilter = '';
    this.departmentFilter = '';
    this.employeeFilter = '';
    this.transactionTypeFilter = 'All Types';
    this.searchText = '';
    this.currentPage = 1;
  }

  setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }

  onPageSizeChange(): void {
    this.currentPage = 1;
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update((state) => !state);
  }

  formatDetail(value: string | undefined): string {
    const text = (value ?? '').trim();
    return text && text !== '—' ? text : '—';
  }

  private isWithinScheduleMonth(record: LoanAdvanceRecord): boolean {
    if (!this.scheduleMonth) {
      return true;
    }
    if (!this.scheduleFilterLoaded) {
      return true;
    }

    const schedule = this.scheduleCache.get(record.Id);
    if (!schedule?.schedule?.length) {
      return false;
    }

    return schedule.schedule.some((row) =>
      this.isValueInScheduleMonth(row.due_date) ||
      this.isValueInScheduleMonth(row.payroll_month),
    );
  }

  private isValueInScheduleMonth(value: string): boolean {
    const text = (value ?? '').trim();
    if (!text) {
      return false;
    }

    const monthMatch = text.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
    if (monthMatch) {
      return `${monthMatch[1]}-${monthMatch[2].padStart(2, '0')}` === this.scheduleMonth;
    }

    const date = this.parseDate(text);
    if (Number.isNaN(date.getTime())) {
      return false;
    }

    const dateMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return dateMonth === this.scheduleMonth;
  }

  private isWithinDocumentDateRange(value: string): boolean {
    return this.isWithinRange(value, this.documentFromDate, this.documentToDate);
  }

  private isWithinRange(value: string, fromValue: string, toValue: string): boolean {
    if (!value) {
      return true;
    }
    const date = this.parseDate(value);
    if (Number.isNaN(date.getTime())) {
      return true;
    }
    const from = fromValue.trim() ? this.parseDate(fromValue) : null;
    const to = toValue.trim() ? this.parseDate(toValue) : null;
    if (from && !Number.isNaN(from.getTime()) && date < from) {
      return false;
    }
    if (to && !Number.isNaN(to.getTime()) && date > to) {
      return false;
    }
    return true;
  }

  private parseDate(value: string): Date {
    const text = (value ?? '').trim();
    if (!text) {
      return new Date(0);
    }
    const parts = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:.*)$/);
    if (parts) {
      return new Date(Number(parts[3]), Number(parts[2]) - 1, Number(parts[1]));
    }
    return new Date(text);
  }

  private formatDateInput(date: Date): string {
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${day}-${month}-${date.getFullYear()}`;
  }

  private getAmount(value: unknown): number {
    const parsed = Number.parseFloat(String(value ?? '').replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }

  formatAmount(value: number): string {
    return new Intl.NumberFormat('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
}
