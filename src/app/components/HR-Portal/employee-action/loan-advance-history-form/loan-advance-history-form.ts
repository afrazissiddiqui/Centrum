import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ColumnResizeDirective } from '../../../../column-resize';
import { PageToolbarComponent } from '../../../page-toolbar/page-toolbar';
import { SidebarComponent, SidebarItem, SidebarSection } from '../../../sidebar/sidebar';
import { LoanAdvanceRecord, LoanAdvanceService } from '../../../../services/loan-advance.service';
import { AlertService } from '../../../../services/alert.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import { buildCompactPageNumbers } from '../../../../utils/pagination.util';
import { ShellbarSearchService } from '../../../../services/shellbar-search.service';
import { connectShellbarSearch } from '../../../../utils/shellbar-search-connect.util';
import { EMPLOYEE_ACTION_SIDEBAR_ITEMS, EMPLOYEE_ACTION_SIDEBAR_SECTIONS } from '../employee-action-sidebar';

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
      width: min(1120px, 96vw);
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
    :host .history-content-grid { display: grid; grid-template-columns: 2fr 1fr; gap: 10px; }
    :host .history-section-header {
      background: #075fa8; color: #fff; padding: 7px 10px; font-weight: 700; border-radius: 4px 4px 0 0;
    }
    :host .history-section-card { overflow: hidden; }
    :host .history-schedule { width: 100%; border-collapse: collapse; }
    :host .history-schedule th, :host .history-schedule td { border: 1px solid #dfe5ea; padding: 8px 10px; text-align: left; }
    :host .history-schedule th { background: #f4f7fb; font-weight: 700; }
    :host .history-remarks { width: calc(100% - 20px); min-height: 150px; margin: 10px; resize: vertical; border: 1px solid #d5dde6; border-radius: 4px; padding: 8px; }
    :host .history-detail-actions { display: flex; gap: 8px; padding: 10px 16px; border-top: 1px solid #ddd; justify-content: space-between; }
    :host .history-detail-actions button { border: 0; border-radius: 4px; padding: 8px 14px; color: #fff; font-weight: 700; cursor: pointer; }
    :host .history-detail-actions .print { background: #2c79b8; }
    :host .history-detail-actions .excel { background: #16833b; }
    :host .history-detail-actions .statement { background: #0b63ce; }
    :host .history-detail-actions .close { background: #edf2f7; color: #17365d; }
    @media (max-width: 900px) {
      :host .history-details-grid { grid-template-columns: 1fr 1fr; }
      :host .history-content-grid { grid-template-columns: 1fr; }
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
  readonly Math = Math;

  searchText = '';
  fromDate = '2025-01-01';
  toDate = '2026-12-31';
  departmentFilter = '';
  employeeFilter = '';
  transactionTypeFilter = 'All Types';
  sortColumn: 'DocumentNo' | 'EmployeeName' | 'RequestDate' | 'Status' = 'DocumentNo';
  sortDirection: 'asc' | 'desc' = 'asc';
  currentPage = 1;
  pageSize = 10;
  readonly pageSizeOptions = [5, 10, 20, 50];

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
      error: (error: unknown) => {
        this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load loan / advance history.'),
        );
      },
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
    list = list.filter((item) => this.isWithinDateRange(item.RequestDate));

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
    const balance = this.getAmount(record.LoanDetail?.loanBalance);
    if (balance > 0) {
      return this.formatAmount(balance);
    }
    return this.formatAmount(this.getAmount(record.AdvanceDetail?.advanceBalance));
  }

  getPaidAmount(record: LoanAdvanceRecord): string {
    const paid = this.getAmount(
      record.LoanDetail?.loanAmountDeductedTillNow ||
      record.AdvanceDetail?.advanceAmountToBeDeductedThisMonth,
    );
    if (paid > 0) {
      return this.formatAmount(paid);
    }

    const original = this.getAmount(
      record.LoanAmountRequested ||
      record.LoanDetail?.newLoanRequest?.loanAmountRequested ||
      record.AdvanceAmountRequested ||
      record.AdvanceDetail?.newAdvanceRequest?.advanceAmountRequested,
    );
    const balance = this.getAmount(record.LoanDetail?.loanBalance || record.AdvanceDetail?.advanceBalance);
    return this.formatAmount(Math.max(original - balance, 0));
  }

  getSchedule(record: LoanAdvanceRecord): Array<{ sr: number; dueDate: string; installment: string; paid: string; balance: string; status: string }> {
    const schedule = record.RepaymentSchedule?.schedule ?? [];
    if (schedule.length) {
      return schedule.map((row) => ({
        sr: row.sr,
        dueDate: row.month,
        installment: row.installment,
        paid: row.status?.toLowerCase() === 'paid' ? row.installment : '0.00',
        balance: row.balance,
        status: row.status,
      }));
    }

    const installment = this.getAmount(
      record.LoanInstallmentAmount ||
      record.DeductionAmount ||
      record.RepaymentSchedule?.installmentAmount,
    );
    const original = this.getAmount(
      record.LoanAmountRequested ||
      record.AdvanceAmountRequested ||
      record.RepaymentSchedule?.loanAmount,
    );
    const count = this.getAmount(record.NoOfInstallments || record.RepaymentSchedule?.tenure);
    if (installment <= 0 || original <= 0) {
      return [];
    }

    const installments = count > 0 ? Math.ceil(count) : Math.ceil(original / installment);
    let balance = original;
    const rows = [];
    const start = this.parseDate(record.RepaymentStartDate || record.RequestDate);
    for (let index = 1; index <= installments; index += 1) {
      const due = new Date(start);
      due.setMonth(due.getMonth() + index - 1);
      const amount = Math.min(installment, balance);
      balance = Math.max(balance - amount, 0);
      rows.push({
        sr: index,
        dueDate: this.formatDateInput(due),
        installment: this.formatAmount(amount),
        paid: '0.00',
        balance: this.formatAmount(balance),
        status: 'Pending',
      });
    }
    return rows;
  }

  viewRecord(record: LoanAdvanceRecord): void {
    this.selectedRecord.set(record);
    this.showDetail.set(true);
  }

  closeDetail(): void {
    this.showDetail.set(false);
    this.selectedRecord.set(null);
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
    this.fromDate = '2025-01-01';
    this.toDate = '2026-12-31';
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

  private isWithinDateRange(value: string): boolean {
    if (!value) {
      return true;
    }
    const date = this.parseDate(value);
    if (Number.isNaN(date.getTime())) {
      return true;
    }
    const from = this.parseDate(this.fromDate);
    const to = this.parseDate(this.toDate);
    if (!Number.isNaN(from.getTime()) && date < from) {
      return false;
    }
    if (!Number.isNaN(to.getTime()) && date > to) {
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

  private formatAmount(value: number): string {
    return new Intl.NumberFormat('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
}
