import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, CUSTOM_ELEMENTS_SCHEMA, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, concatMap, from, map, of, toArray } from 'rxjs';
import { apiUrl, publicApiUrl } from '../../../config/api.config';

interface CommissionEmployeeRecord {
  id: string;
  employeeCode: string;
  employee: string;
  branch: string;
  sales: number;
  executive: number;
  production: number;
  assembly: number;
  total: number;
  status: string;
}

interface CommissionDetail {
  id: string;
  document: string;
  category: string;
  scheme: string;
  base: string;
  rate: string;
  amount: number;
}

interface CommissionTotals {
  sales: number;
  executive: number;
  production: number;
  assembly: number;
  total: number;
}

interface CommissionRegisterSummary {
  approvedTotal: number | null;
  approvedCount: number | null;
  pendingTotal: number | null;
  pendingCount: number | null;
  rejectedTotal: number | null;
  rejectedCount: number | null;
  registerTotal: number | null;
}

interface PayrollPayableRecord {
  id: string;
  employeeCode: string;
  employee: string;
  branch: string;
  totalCommission: number;
  batchIds: string[];
  status: string | null;
}

const COMMISSION_REGISTER_PERIOD = '2026-11';

function monthDateRange(period: string): { fromDate: string; toDate: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) {
    return { fromDate: '', toDate: '' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    fromDate: `${period}-01`,
    toDate: `${period}-${String(lastDay).padStart(2, '0')}`,
  };
}

@Component({
  selector: 'app-commission-register',
  standalone: true,
  imports: [CommonModule, FormsModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './register.html',
  styleUrl: './register.css',
})
export class CommissionRegisterComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private registerRequestVersion = 0;
  private payableRequestVersion = 0;
  private detailsRequestVersion = 0;

  readonly period = signal(COMMISSION_REGISTER_PERIOD);
  readonly registerPeriod = signal(COMMISSION_REGISTER_PERIOD);
  readonly payablePeriod = signal(COMMISSION_REGISTER_PERIOD);
  readonly registerFromDate = signal(monthDateRange(COMMISSION_REGISTER_PERIOD).fromDate);
  readonly registerToDate = signal(monthDateRange(COMMISSION_REGISTER_PERIOD).toDate);
  readonly payableFromDate = signal(monthDateRange(COMMISSION_REGISTER_PERIOD).fromDate);
  readonly payableToDate = signal(monthDateRange(COMMISSION_REGISTER_PERIOD).toDate);
  readonly employees = signal<CommissionEmployeeRecord[]>([]);
  readonly summary = signal<CommissionRegisterSummary | null>(null);
  readonly payableRecords = signal<PayrollPayableRecord[]>([]);
  readonly payableStatusFilter = signal('ALL');
  readonly branches = signal<string[]>([]);
  readonly searchText = signal('');
  readonly statusFilter = signal('All Statuses');
  readonly selectedBranch = signal('All Branches');
  readonly selectedEmployeeId = signal<string | null>(null);
  readonly selectedDetails = signal<CommissionDetail[]>([]);
  readonly notice = signal('');
  readonly statusError = signal('');
  readonly statusUpdatingIds = signal<string[]>([]);
  readonly isApprovingAll = signal(false);
  readonly isLoading = signal(true);
  readonly loadError = signal('');
  readonly isLoadingDetails = signal(false);
  readonly detailError = signal('');
  readonly isLoadingPayables = signal(true);
  readonly payableError = signal('');

  readonly statuses = ['All Statuses', 'Pending', 'Approve', 'Rejected'];
  readonly statusOptions = ['Pending', 'Approve', 'Rejected'];
  readonly openStatusMenuId = signal<string | null>(null);

  readonly filteredEmployees = computed(() => {
    const query = this.searchText().trim().toLowerCase();
    const status = this.statusFilter();
    const branch = this.selectedBranch();
    return this.employees().filter(
      (record) =>
        (!query ||
          record.employee.toLowerCase().includes(query) ||
          record.employeeCode.toLowerCase().includes(query)) &&
        (status === 'All Statuses' || record.status === status) &&
        (branch === 'All Branches' || record.branch === branch),
    );
  });
  readonly approvableEmployees = computed(() =>
    this.filteredEmployees().filter((record) => record.status !== 'Approve'),
  );
  readonly filteredPayableRecords = computed(() => {
    const status = this.payableStatusFilter();
    if (status === 'ALL') {
      return this.payableRecords();
    }

    const employeeStatuses = new Map(this.employees().map((record) => [record.id, record.status]));
    return this.payableRecords().filter(
      (record) => (record.status ?? employeeStatuses.get(record.id)) === status,
    );
  });

  readonly totals = computed(() =>
    this.filteredEmployees().reduce<CommissionTotals>(
      (totals, record) => ({
        sales: totals.sales + record.sales,
        executive: totals.executive + record.executive,
        production: totals.production + record.production,
        assembly: totals.assembly + record.assembly,
        total: totals.total + this.employeeTotal(record),
      }),
      { sales: 0, executive: 0, production: 0, assembly: 0, total: 0 },
    ),
  );

  readonly registerTotal = computed(
    () =>
      this.summary()?.registerTotal ??
      this.employees().reduce((total, record) => total + this.employeeTotal(record), 0),
  );
  readonly approvedTotal = computed(
    () => this.summary()?.approvedTotal ?? this.totalForStatus('Approve'),
  );
  readonly pendingTotal = computed(
    () => this.summary()?.pendingTotal ?? this.totalForStatus('Pending'),
  );
  readonly rejectedTotal = computed(
    () => this.summary()?.rejectedTotal ?? this.totalForStatus('Rejected'),
  );
  readonly approvedCount = computed(
    () => this.summary()?.approvedCount ?? this.countForStatus('Approve'),
  );
  readonly pendingCount = computed(
    () => this.summary()?.pendingCount ?? this.countForStatus('Pending'),
  );
  readonly rejectedCount = computed(
    () => this.summary()?.rejectedCount ?? this.countForStatus('Rejected'),
  );
  readonly selectedEmployee = computed<CommissionEmployeeRecord | null>(
    () =>
      this.filteredEmployees().find((record) => record.id === this.selectedEmployeeId()) ??
      this.filteredEmployees()[0] ??
      null,
  );

  ngOnInit(): void {
    this.loadRegister();
    this.loadPayableCommissions();
  }

  setSearchText(value: string): void {
    this.searchText.set(value);
    this.refreshSelectedEmployee();
  }

  setStatusFilter(value: string): void {
    this.statusFilter.set(value);
    this.refreshSelectedEmployee();
    this.loadRegister();
  }

  setPayableStatusFilter(value: string): void {
    if (['ALL', 'Approve', 'Rejected'].includes(value)) {
      this.payableStatusFilter.set(value);
    }
  }

  setEmployeeStatus(record: CommissionEmployeeRecord, status: string): void {
    if (
      !this.statusOptions.includes(status) ||
      this.isApprovingAll() ||
      this.statusUpdatingIds().includes(record.id) ||
      record.status === status
    ) {
      return;
    }
    if (!record.employeeCode) {
      this.statusError.set(`Unable to update ${record.employee}'s commission status: employee code is missing.`);
      return;
    }
    const employeeId = Number(record.id);
    if (!Number.isSafeInteger(employeeId) || employeeId <= 0) {
      this.statusError.set(`Unable to update ${record.employee}'s commission status: employee ID is invalid.`);
      return;
    }
    const apiStatus = status === 'Rejected' ? 'Reject' : status;
    const url = publicApiUrl('commission-register-status');
    this.statusUpdatingIds.update((ids) => [...ids, record.id]);
    this.statusError.set('');
    this.http.post<unknown>(url, {
     employee_id: Number(record.id),
     employee_code: record.employeeCode,
      status: apiStatus,
      period: this.registerPeriod(),
     from_date: this.registerFromDate(),
     to_date: this.registerToDate(),
    }).subscribe({
      next: (response) => {
        this.finishStatusUpdate(record.id);
        if (this.isRecord(response) && response['status'] === false) {
          this.statusError.set(
            this.apiMessage(response) || `Unable to update ${record.employee}'s commission status.`,
          );
          return;
        }
        this.employees.update((records) =>
          records.map((item) => item.id === record.id ? { ...item, status } : item),
        );
        this.openStatusMenuId.set(null);
        this.notice.set(`${record.employee}'s commission status changed to ${status}.`);
        this.refreshSelectedEmployee();
        this.loadRegister();
        this.loadPayableCommissions();
      },
      error: (error: unknown) => {
        this.finishStatusUpdate(record.id);
        this.statusError.set(
          this.apiErrorMessage(error, `Unable to update ${record.employee}'s commission status.`),
        );
      },
    });
  }

  approveAllVisibleEmployees(): void {
    if (this.isApprovingAll() || this.isLoading() || this.statusUpdatingIds().length > 0) {
      return;
    }

    const records = this.approvableEmployees();
    if (!records.length) {
      return;
    }

    const eligibleRecords = records.filter((record) => {
      const employeeId = Number(record.id);
      return Boolean(record.employeeCode) && Number.isSafeInteger(employeeId) && employeeId > 0;
    });
    const failures = records
      .filter((record) => !eligibleRecords.includes(record))
      .map((record) =>
        `${record.employee}: ${record.employeeCode ? 'employee ID is invalid.' : 'employee code is missing.'}`,
      );

    if (!eligibleRecords.length) {
      this.statusError.set(`Unable to approve commissions. ${failures.join(' ')}`);
      return;
    }

    const period = this.registerPeriod();
    const fromDate = this.registerFromDate();
    const toDate = this.registerToDate();
    const url = publicApiUrl('commission-register-status');
    this.isApprovingAll.set(true);
    this.statusError.set('');
    this.statusUpdatingIds.update((ids) => [
      ...new Set([...ids, ...eligibleRecords.map((record) => record.id)]),
    ]);

    from(eligibleRecords)
      .pipe(
        concatMap((record) =>
          this.http
            .post<unknown>(url, {
              employee_id: Number(record.id),
              employee_code: record.employeeCode,
              status: 'Approve',
              period,
              from_date: fromDate,
              to_date: toDate,
            })
            .pipe(
              map((response) => ({
                record,
                error:
                  this.isRecord(response) && response['status'] === false
                    ? this.apiMessage(response) || `Unable to approve ${record.employee}.`
                    : null,
              })),
              catchError((error: unknown) =>
                of({
                  record,
                  error: this.apiErrorMessage(error, `Unable to approve ${record.employee}.`),
                }),
              ),
            ),
        ),
        toArray(),
      )
      .subscribe((results) => {
        const approvedIds = new Set<string>();
        for (const result of results) {
          if (result.error) {
            failures.push(`${result.record.employee}: ${result.error}`);
          } else {
            approvedIds.add(result.record.id);
          }
        }

        this.employees.update((employees) =>
          employees.map((record) =>
            approvedIds.has(record.id) ? { ...record, status: 'Approve' } : record,
          ),
        );
        this.statusUpdatingIds.update((ids) =>
          ids.filter((id) => !eligibleRecords.some((record) => record.id === id)),
        );
        this.isApprovingAll.set(false);
        this.statusError.set(
          failures.length
            ? `${failures.length} commission status update(s) failed. ${failures.join(' ')}`
            : '',
        );
        this.notice.set(
          `${approvedIds.size} employee(s) approved${failures.length ? '; see the error for unsuccessful updates' : '.'}`,
        );
        this.refreshSelectedEmployee();
        this.loadRegister();
        this.loadPayableCommissions();
      });
  }

  isEmployeeStatusUpdating(recordId: string): boolean {
    return this.statusUpdatingIds().includes(recordId);
  }

  toggleStatusMenu(recordId: string): void {
    this.openStatusMenuId.update((openId) => openId === recordId ? null : recordId);
  }

  setSelectedBranch(value: string): void {
    this.selectedBranch.set(value);
    this.refreshSelectedEmployee();
    this.loadRegister();
  }

  setPeriod(value: string): void {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
      return;
    }
    const dateRange = monthDateRange(value);
    if (
      value === this.period() &&
      this.registerPeriod() === value &&
      this.payablePeriod() === value &&
      this.registerFromDate() === dateRange.fromDate &&
      this.registerToDate() === dateRange.toDate &&
      this.payableFromDate() === dateRange.fromDate &&
      this.payableToDate() === dateRange.toDate
    ) {
      return;
    }

    this.period.set(value);
    this.registerPeriod.set(value);
    this.payablePeriod.set(value);
    this.registerFromDate.set(dateRange.fromDate);
    this.registerToDate.set(dateRange.toDate);
    this.payableFromDate.set(dateRange.fromDate);
    this.payableToDate.set(dateRange.toDate);
    this.employees.set([]);
    this.summary.set(null);
    this.branches.set([]);
    this.selectedEmployeeId.set(null);
    this.detailsRequestVersion++;
    this.selectedDetails.set([]);
    this.isLoadingDetails.set(false);
    this.detailError.set('');
    this.loadRegister();
    this.loadPayableCommissions();
  }

  setRegisterFromDate(value: string): void {
    if (!value) {
      return;
    }
    const toDate = this.registerToDate();
    const fromDate = toDate && value > toDate ? '' : value;
    this.registerFromDate.set(fromDate);
    if (fromDate) {
      const period = fromDate.slice(0, 7);
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
        this.registerPeriod.set(period);
      }
    }
    this.reloadRegisterForDateRange();
  }

  setRegisterToDate(value: string): void {
    if (!value) {
      return;
    }
    const fromDate = this.registerFromDate();
    this.registerToDate.set(fromDate && value < fromDate ? '' : value);
    this.reloadRegisterForDateRange();
  }

  setPayableFromDate(value: string): void {
    if (!value) {
      return;
    }
    const toDate = this.payableToDate();
    const fromDate = toDate && value > toDate ? '' : value;
    this.payableFromDate.set(fromDate);
    if (fromDate) {
      const period = fromDate.slice(0, 7);
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
        this.payablePeriod.set(period);
      }
    }
    this.loadPayableCommissions();
  }

  setPayableToDate(value: string): void {
    if (!value) {
      return;
    }
    const fromDate = this.payableFromDate();
    this.payableToDate.set(fromDate && value < fromDate ? '' : value);
    this.loadPayableCommissions();
  }

  selectEmployee(record: CommissionEmployeeRecord, scrollToDrillDown = false): void {
    this.selectedEmployeeId.set(record.id);
    this.loadEmployeeDetails(record);
    if (scrollToDrillDown) {
      this.scrollToDocumentDrillDown();
    }
  }

  employeeTotal(record: CommissionEmployeeRecord): number {
    return record.total;
  }

  formatPkr(amount: number): string {
    return amount.toLocaleString('en-US');
  }

  exportSummary(): void {
    this.downloadCsv('commission-register-summary.csv');
  }

  exportExcel(): void {
    this.downloadCsv('commission-register.xlsx.csv');
  }

  exportPdf(): void {
    const cleanup = () => document.body.classList.remove('commission-register-print');
    document.body.classList.add('commission-register-print');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
  }

  fetchSapData(): void {
    this.notice.set('SAP data fetch is a demo placeholder; no SAP connection is configured.');
  }

  private loadRegister(): void {
    const requestVersion = ++this.registerRequestVersion;
    const period = this.registerPeriod();
    const fromDate = this.registerFromDate();
    const toDate = this.registerToDate();
    this.isLoading.set(true);
    this.loadError.set('');
    const url = publicApiUrl(
      `commission-register-list?period=${encodeURIComponent(period)}` +
        `&branch=${encodeURIComponent(this.selectedBranch())}` +
        `&status=${encodeURIComponent(this.statusFilter())}` +
        `&from_date=${encodeURIComponent(fromDate)}` +
        `&to_date=${encodeURIComponent(toDate)}`,
    );
    this.http.get<unknown>(url).subscribe({
      next: (response) => {
        if (requestVersion !== this.registerRequestVersion) {
          return;
        }
        const mapped = this.mapRegisterListResponse(response);
        if (mapped === null) {
          this.loadError.set('Commission register could not be loaded. The API response was invalid.');
        } else {
          this.employees.set(mapped.records);
          this.summary.set(mapped.summary);
          this.branches.set(mapped.branches);
          this.loadError.set('');
          this.refreshSelectedEmployee();
        }
        this.isLoading.set(false);
      },
      error: (error: unknown) => {
        if (requestVersion !== this.registerRequestVersion) {
          return;
        }
        this.loadError.set(
          this.apiErrorMessage(error, 'Unable to load the commission register. Please try again later.'),
        );
        this.isLoading.set(false);
      },
    });
  }

  private loadEmployeeDetails(record: CommissionEmployeeRecord): void {
    const requestVersion = ++this.detailsRequestVersion;
    const fromDate = this.registerFromDate();
    const toDate = this.registerToDate();
    this.selectedDetails.set([]);
    this.detailError.set('');
    this.isLoadingDetails.set(true);
    const url = publicApiUrl(
      `commission-register-detail/${encodeURIComponent(record.id)}?period=${encodeURIComponent(this.registerPeriod())}` +
        `&from_date=${encodeURIComponent(fromDate)}&to_date=${encodeURIComponent(toDate)}`,
    );
    this.http.get<unknown>(url).subscribe({
      next: (response) => {
        if (requestVersion !== this.detailsRequestVersion) {
          return;
        }
        const details = this.mapRegisterDetailsResponse(response);
        if (details === null) {
          this.detailError.set('SAP document details could not be loaded. The API response was invalid.');
        } else {
          this.selectedDetails.set(details);
        }
        this.isLoadingDetails.set(false);
      },
      error: (error: unknown) => {
        if (requestVersion !== this.detailsRequestVersion) {
          return;
        }
        this.detailError.set(
          this.apiErrorMessage(error, 'Unable to load SAP document details. Please try again later.'),
        );
        this.isLoadingDetails.set(false);
      },
    });
  }

  private loadPayableCommissions(): void {
    const requestVersion = ++this.payableRequestVersion;
    const period = this.payablePeriod();
    const fromDate = this.payableFromDate();
    const toDate = this.payableToDate();
    this.isLoadingPayables.set(true);
    this.payableError.set('');
    const url = publicApiUrl(
      `commission-payable-for-payroll?period=${encodeURIComponent(period)}` +
        `&from_date=${encodeURIComponent(fromDate)}&to_date=${encodeURIComponent(toDate)}`,
    );
    this.http.get<unknown>(url).subscribe({
      next: (response) => {
        if (requestVersion !== this.payableRequestVersion) {
          return;
        }
        const records = this.mapPayableResponse(response);
        if (records === null) {
          this.payableError.set('Payable commissions could not be loaded. The API response was invalid.');
        } else {
          this.payableRecords.set(records);
        }
        this.isLoadingPayables.set(false);
      },
      error: (error: unknown) => {
        if (requestVersion !== this.payableRequestVersion) {
          return;
        }
        this.payableError.set(
          this.apiErrorMessage(error, 'Unable to load payable commissions. Please try again later.'),
        );
        this.isLoadingPayables.set(false);
      },
    });
  }

  private refreshSelectedEmployee(): void {
    const currentId = this.selectedEmployeeId();
    const nextEmployee =
      this.filteredEmployees().find((record) => record.id === currentId) ??
      this.filteredEmployees()[0] ??
      null;
    if (!nextEmployee) {
      this.selectedEmployeeId.set(null);
      this.detailsRequestVersion++;
      this.selectedDetails.set([]);
      this.isLoadingDetails.set(false);
      this.detailError.set('');
      return;
    }
    if (nextEmployee.id !== currentId) {
      this.selectEmployee(nextEmployee);
    }
  }

  private finishStatusUpdate(recordId: string): void {
    this.statusUpdatingIds.update((ids) => ids.filter((id) => id !== recordId));
  }

  private reloadRegisterForDateRange(): void {
    this.loadRegister();
    const employee = this.selectedEmployee();
    if (employee) {
      this.loadEmployeeDetails(employee);
    }
  }

  private scrollToDocumentDrillDown(): void {
    window.setTimeout(() => {
      const panel = document.getElementById('commission-document-drilldown');
      const heading = document.getElementById('drilldown-title');
      if (panel && typeof panel.scrollIntoView === 'function') {
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        if (typeof heading.focus === 'function') {
          heading.focus({ preventScroll: true });
        }
      }
    });
  }

  private mapRegisterListResponse(response: unknown): {
    records: CommissionEmployeeRecord[];
    summary: CommissionRegisterSummary | null;
    branches: string[];
  } | null {
    if (
      !this.isRecord(response) ||
      response['status'] === false ||
      !Array.isArray(response['data']) ||
      !response['data'].every((item: unknown) => this.isRecord(item))
    ) {
      return null;
    }

    const records = response['data']
      .map((item: Record<string, unknown>) => this.mapRegisterRecord(item))
      .filter((record: CommissionEmployeeRecord | null): record is CommissionEmployeeRecord =>
        record !== null,
      );
    if (records.length !== response['data'].length) {
      return null;
    }

    const rawSummary = this.isRecord(response['summary']) ? response['summary'] : null;
    const summary = rawSummary
      ? {
          approvedTotal: this.valueAsNumberOrNull(rawSummary['approved_total']) ??
            this.valueAsNumberOrNull(rawSummary['approve_total']),
          approvedCount: this.valueAsNumberOrNull(rawSummary['approved_count']) ??
            this.valueAsNumberOrNull(rawSummary['approve_count']),
          pendingTotal: this.valueAsNumberOrNull(rawSummary['pending_total']),
          pendingCount: this.valueAsNumberOrNull(rawSummary['pending_count']),
          rejectedTotal: this.valueAsNumberOrNull(rawSummary['rejected_total']),
          rejectedCount: this.valueAsNumberOrNull(rawSummary['rejected_count']),
          registerTotal: this.valueAsNumberOrNull(rawSummary['register_total']),
        }
      : null;

    return {
      records,
      summary,
      branches: [...new Set(records.map((record) => record.branch).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      ),
    };
  }

  private mapRegisterRecord(item: Record<string, unknown>): CommissionEmployeeRecord | null {
    const sales = this.valueAsNumberOrNull(item['sales']);
    const executive = this.valueAsNumberOrNull(item['executive']);
    const production = this.valueAsNumberOrNull(item['production']);
    const assembly = this.valueAsNumberOrNull(item['assembly']);
    const total = this.valueAsNumberOrNull(item['total']);
    const id = this.valueAsString(item['employee_id']);
    const employee = this.valueAsString(item['employee_name']);
    const status = this.normalizeStatus(this.valueAsString(item['status']));
    if (
      !id ||
      !employee ||
      !status ||
      sales === null ||
      executive === null ||
      production === null ||
      assembly === null ||
      total === null
    ) {
      return null;
    }

    return {
      id,
      employeeCode: this.valueAsString(item['employee_code']),
      employee,
      branch: this.valueAsString(item['branch']),
      sales,
      executive,
      production,
      assembly,
      total,
      status,
    };
  }

  private mapRegisterDetailsResponse(response: unknown): CommissionDetail[] | null {
    if (
      !this.isRecord(response) ||
      response['status'] === false ||
      !Array.isArray(response['data']) ||
      !response['data'].every((item: unknown) => this.isRecord(item))
    ) {
      return null;
    }

    const details = response['data'].map((item: Record<string, unknown>) => {
      const amount = this.valueAsNumberOrNull(item['commission_amount']);
      const id = this.valueAsString(item['id']);
      if (amount === null || !id) {
        return null;
      }
      return {
        id,
        document:
          this.valueAsString(item['sap_doc_label']) ||
          this.valueAsString(item['sap_doc_num']),
        category: this.valueAsString(item['category']),
        scheme: this.valueAsString(item['scheme_code']),
        base: this.valueAsString(item['base_label']),
        rate: this.valueAsString(item['rate_label']),
        amount,
      };
    });
    return details.some((detail) => detail === null)
      ? null
      : (details as CommissionDetail[]);
  }

  private mapPayableResponse(response: unknown): PayrollPayableRecord[] | null {
    if (
      !this.isRecord(response) ||
      response['status'] === false ||
      !Array.isArray(response['data']) ||
      !response['data'].every((item: unknown) => this.isRecord(item))
    ) {
      return null;
    }

    const records = response['data'].map((item: Record<string, unknown>) => {
      const id = this.valueAsString(item['employee_id']);
      const employee = this.valueAsString(item['employee_name']);
      const totalCommission = this.valueAsNumberOrNull(item['total_commission']);
      if (!id || !employee || totalCommission === null) {
        return null;
      }
      return {
        id,
        employeeCode: this.valueAsString(item['employee_code']),
        employee,
        branch: this.valueAsString(item['branch']),
        totalCommission,
        batchIds: this.valueAsStringArray(item['batch_ids']),
        status:
          typeof item['status'] === 'string' ? this.normalizeStatus(item['status']) : null,
      };
    });
    return records.some((record) => record === null)
      ? null
      : (records as PayrollPayableRecord[]);
  }

  private totalForStatus(status: string): number {
    return this.employees()
      .filter((record) => record.status === status)
      .reduce((total, record) => total + this.employeeTotal(record), 0);
  }

  private countForStatus(status: string): number {
    return this.employees().filter((record) => record.status === status).length;
  }

  private downloadCsv(fileName: string): void {
    const headers = ['Employee', 'Sales', 'Executive', 'Production', 'Assembly', 'Total (PKR)', 'Status'];
    const rows = this.filteredEmployees().map((record) => [
      record.employee,
      record.sales,
      record.executive,
      record.production,
      record.assembly,
      this.employeeTotal(record),
      record.status,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  }

  private valueAsString(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
  }

  private valueAsStringArray(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.map((item) => this.valueAsString(item)).filter(Boolean);
    }
    if (typeof value === 'string') {
      return value.split(',').map((item) => item.trim()).filter(Boolean);
    }
    return [];
  }

  private normalizeStatus(value: string): string {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'approve' || normalized === 'approved') {
      return 'Approve';
    }
    if (normalized === 'reject' || normalized === 'rejected') {
      return 'Rejected';
    }
    return 'Pending';
  }

  private valueAsNumberOrNull(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private apiErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && this.isRecord(error.error)) {
      const message = this.apiMessage(error.error);
      if (message) {
        return message;
      }
    }
    return fallback;
  }

  private apiMessage(response: Record<string, unknown>): string {
    return typeof response['message'] === 'string' ? response['message'] : '';
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
