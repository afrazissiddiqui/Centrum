import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, CUSTOM_ELEMENTS_SCHEMA, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { publicApiUrl } from '../../../config/api.config';
import { ApplicationFormService } from '../../../services/application-form.service';

type MappingTabKey = 'sap' | 'executive' | 'production' | 'assembly';

interface MappingTab {
  id: MappingTabKey;
  title: string;
  description: string;
  columns: string[];
}

interface MappingRow {
  id: string;
  tabType: MappingTabKey;
  code: string;
  source: string;
  assignment: string;
  commission?: number | string | null;
  assignmentValue: string;
  employeeId: string | null;
  assignedExecutive?: 'Yes' | 'No';
  isPersisted?: boolean;
  isDirty?: boolean;
  assignmentOptions: MappingEmployeeOption[];
  schemeCode?: string | null;
  totalSales?: number | null;
  affectedSales?: number | null;
  baseEffectiveDelivery?: number | null;
  periodDays?: number | null;
  presentDays?: number | null;
  perDayEffectiveDelivery?: number | null;
  wholesaleSales?: number | null;
  wholesaleCommission?: number | null;
  retailSales?: number | null;
  retailCommission?: number | null;
  branch: string;
  context: string;
  contextLabel: string;
  effectiveFrom: string;
  effectiveFromValue: string;
  effectiveTo?: string;
  effectiveToValue?: string;
  status: string;
  sapSlpCode: number | null;
  sapDocEntry: number | null;
  splitPercentage: number;
  meta: Record<string, unknown> | null;
}

interface MappingEmployeeOption {
  id: string;
  code: string;
  label: string;
  branch?: string;
}

interface CommissionSchemeOption {
  id: string | null;
  code: string;
  rate: number | null;
  rateMode: 'Percentage' | 'Fixed amount';
  wholesaleRate?: number | null;
  retailRate?: number | null;
  executive1Rate?: number | null;
  executive2Rate?: number | null;
}

const COMMISSION_MAPPING_SAVE_URL = publicApiUrl('commission-mapping-save');
const COMMISSION_MAPPING_VALIDATE_URL = publicApiUrl('commission-mapping-validate');
const COMMISSION_MAPPING_SYNC_SAP_URL = publicApiUrl('commission-mapping-sync-sap');
const COMMISSION_SCHEME_LIST_URL = publicApiUrl('commission-scheme-list');

@Component({
  selector: 'app-mapping-teams',
  standalone: true,
  imports: [CommonModule, FormsModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './mapping-teams.html',
  styleUrl: './mapping-teams.css',
})
export class MappingTeamsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly applicationFormService = inject(ApplicationFormService);
  private newExecutiveRowCounter = 0;
  private hasInitializedExecutiveDateRange = false;
  private assemblyEmployeesLoaded = false;
  private executiveSalesByBranch = new Map<string, number | null>();

  readonly tabs: MappingTab[] = [
    {
      id: 'sap',
      title: 'SAP Employee Mapping',
      description:
        'Explicitly link SAP Business One Sales Employees (OSLP) to Payroll Employee IDs before calculation.',
      columns: [
        'SAP SlpCode',
        'SAP Sales Employee',
        'Payroll Employee',
        'Total Sales',
        'Affected Sales',
        'Wholesale Sales',
        'Wholesale Comission',
        'Retail Sales',
        'Retail Comission',
        'Branch',
        'From Date',
        'To Date',
        'Status',
        'Actions',
      ],
    },
    {
      id: 'executive',
      title: 'Branch-Executive',
      description: 'Assign an executive pool to each branch and keep branch commission splits aligned.',
      columns: [
        'Branch',
        'Executive Pool',
        'Assigned Executive',
        'Total Sales',
        'Affected Sales',
        'From Date',
        'To Date',
        'Status',
        'Actions',
      ],
    },
    {
      id: 'production',
      title: 'Production Allocation',
      description: 'Reconcile finished-goods production quantities to their commission allocation teams.',
      columns: ['SAP ID', 'SAP Employees', 'Employees', 'FG Unit', 'Comission', 'From Date', 'To Date', 'Branch', 'Status'],
    },
    {
      id: 'assembly',
      title: 'Assembly Teams',
      description: 'Assign leads to assembly teams and verify team membership and allocation splits.',
      columns: ['SAP ID', 'SAP TEAMS', 'Employees', 'Total Delivery', 'Effective Delivery', 'From Date', 'To Date', 'Status'],
    },
  ];

  readonly selectedTab = signal<MappingTabKey>('sap');
  readonly selectedBranch = signal('All Branches');
  readonly notice = signal('');
  readonly isLoading = signal(true);
  readonly isSaving = signal(false);
  readonly isValidating = signal(false);
  readonly isFetchingSap = signal(false);
  readonly validationMessage = signal('');
  readonly validationWarnings = signal<string[]>([]);
  readonly validationResult = signal<'valid' | 'invalid' | null>(null);
  readonly loadError = signal('');
  readonly activePayrollSearch = signal('');
  readonly payrollEmployees = signal<MappingEmployeeOption[]>([]);
  readonly assemblyEmployees = signal<MappingEmployeeOption[]>([]);
  readonly isLoadingAssemblyEmployees = signal(false);
  readonly assemblyEmployeeLoadError = signal('');
  readonly commissionSchemes = signal<CommissionSchemeOption[]>([]);
  readonly commissionSchemeCodes = signal<Record<'sap' | 'executive' | 'production' | 'assembly', string>>({
    sap: '',
    executive: '',
    production: '',
    assembly: '',
  });
  readonly isLoadingCommissionSchemes = signal(true);
  readonly commissionSchemeLoadError = signal('');
  readonly sapFromDate = signal('2026-11-01');
  readonly sapToDate = signal('2026-12-03');
  readonly executiveFromDate = signal('');
  readonly executiveToDate = signal('');
  readonly productionFromDate = signal('');
  readonly productionToDate = signal('');
  readonly assemblyFromDate = signal('');
  readonly assemblyToDate = signal('');
  readonly branches = signal<string[]>([]);
  readonly rowsByTab = signal<Record<MappingTabKey, MappingRow[]>>({
    sap: [],
    executive: [],
    production: [],
    assembly: [],
  });

  readonly activeTab = computed(() => this.tabs.find((tab) => tab.id === this.selectedTab()) ?? this.tabs[0]);
  readonly selectedCommissionSchemeCode = computed(() => {
    const tab = this.selectedTab();
    return tab === 'sap' || tab === 'executive' || tab === 'production' || tab === 'assembly'
      ? this.commissionSchemeCodes()[tab]
      : '';
  });
  readonly selectedCommissionScheme = computed(
    () => this.commissionSchemes().find((scheme) => scheme.code === this.selectedCommissionSchemeCode()) ?? null,
  );
  readonly activeFromDate = computed(() => {
    if (this.selectedTab() === 'sap') {
      return this.sapFromDate();
    }
    if (this.selectedTab() === 'production') {
      return this.productionFromDate();
    }
    if (this.selectedTab() === 'assembly') {
      return this.assemblyFromDate();
    }
    return this.executiveFromDate();
  });
  readonly activeToDate = computed(() => {
    if (this.selectedTab() === 'sap') {
      return this.sapToDate();
    }
    if (this.selectedTab() === 'production') {
      return this.productionToDate();
    }
    if (this.selectedTab() === 'assembly') {
      return this.assemblyToDate();
    }
    return this.executiveToDate();
  });
  readonly visibleRows = computed(() => {
    const branch = this.selectedBranch();
    return this.rowsByTab()[this.selectedTab()].filter(
      (row) =>
        branch === 'All Branches' ||
        row.branch === branch ||
        (this.selectedTab() === 'executive' && row.id.startsWith('executive-new-') && !row.assignment),
    );
  });
  readonly mappingTotals = computed(() => {
    const sapRows = this.rowsByTab().sap;
    const mapped = sapRows.filter((row) => row.status === 'Mapped').length;
    return { total: sapRows.length, mapped, unmapped: sapRows.length - mapped };
  });
  readonly mappedSalespeople = computed(() => this.mappingTotals().mapped);

  ngOnInit(): void {
    this.loadMappings(undefined, true);
    this.loadCommissionSchemeCodes();
  }

  private loadCommissionSchemeCodes(): void {
    this.http.get<unknown>(COMMISSION_SCHEME_LIST_URL).subscribe({
      next: (response) => {
        if (
          !this.isRecord(response) ||
          response['status'] === false ||
          !Array.isArray(response['data']) ||
          !response['data'].every((item: unknown) => this.isRecord(item))
        ) {
          this.commissionSchemeLoadError.set('Commission schemes could not be loaded. The API response was invalid.');
          this.isLoadingCommissionSchemes.set(false);
          return;
        }

        const schemesByCode = new Map<string, CommissionSchemeOption>();
        for (const item of response['data'] as Record<string, unknown>[]) {
          const code = this.valueAsString(item['code']).trim();
          if (!code) {
            continue;
          }
          schemesByCode.set(code, {
            id: this.valueAsString(item['id']) || null,
            code,
            rate: this.valueAsNumberOrNull(item['rate']),
            rateMode: item['rate_mode'] === 'Fixed amount' ? 'Fixed amount' : 'Percentage',
            wholesaleRate: this.valueAsNumberOrNull(item['wholesale_rate']),
            retailRate: this.valueAsNumberOrNull(item['retail_rate']),
            executive1Rate: this.valueAsNumberOrNull(item['executive_1_rate']),
            executive2Rate: this.valueAsNumberOrNull(item['executive_2_rate']),
          });
        }
        const schemes = [...schemesByCode.values()].sort((left, right) => left.code.localeCompare(right.code));
        this.commissionSchemes.set(schemes);
        this.commissionSchemeCodes.update((codes) => ({
          sap: schemes.some((scheme) => scheme.code === codes.sap) ? codes.sap : '',
          executive: schemes.some((scheme) => scheme.code === codes.executive) ? codes.executive : '',
          production: schemes.some((scheme) => scheme.code === codes.production) ? codes.production : '',
          assembly: schemes.some((scheme) => scheme.code === codes.assembly) ? codes.assembly : '',
        }));
        this.commissionSchemeLoadError.set('');
        this.isLoadingCommissionSchemes.set(false);
      },
      error: () => {
        this.commissionSchemeLoadError.set('Unable to load commission schemes. Please try again later.');
        this.isLoadingCommissionSchemes.set(false);
      },
    });
  }

  private loadMappings(onComplete?: (loaded: boolean) => void, restoreSelectedScheme = false): void {
    this.isLoading.set(true);
    const activeTab = this.selectedTab();
    const requestSchemeCode = this.selectedCommissionSchemeCode();
    const params = new URLSearchParams();
    params.set('tab', activeTab);
    if (activeTab === 'production') {
      params.set('from_date', this.productionFromDate());
      params.set('to_date', this.productionToDate());
      if (requestSchemeCode) {
        params.set('scheme_code', requestSchemeCode);
      }
    } else {
      if (requestSchemeCode) {
        params.set('scheme_code', requestSchemeCode);
      }
      if (activeTab === 'sap') {
        params.set('from_date', this.sapFromDate());
        params.set('to_date', this.sapToDate());
      } else if (activeTab === 'executive') {
        params.set('from_date', this.executiveFromDate());
        params.set('to_date', this.executiveToDate());
      } else if (activeTab === 'assembly') {
        params.set('from_date', this.assemblyFromDate());
        params.set('to_date', this.assemblyToDate());
      }
    }
    const url = publicApiUrl(`commission-mapping-list?${params.toString()}`);
    this.http.get<unknown>(url).subscribe({
      next: (response) => {
        const mapped = this.mapMappingListResponse(response, activeTab);
        if (mapped === null) {
          this.loadError.set('Mappings could not be loaded. The API response was invalid.');
        } else {
          if (restoreSelectedScheme && mapped.schemeCode) {
            this.setCommissionSchemeCode(activeTab, mapped.schemeCode);
            if (mapped.schemeCode !== requestSchemeCode) {
              this.loadMappings(onComplete);
              return;
            }
          }
          const existingRows = this.rowsByTab();
          const nextRows = { ...existingRows };
          if (activeTab === 'executive' || mapped.rowsByTab.executive.length > 0) {
            this.executiveSalesByBranch = new Map(
              mapped.rowsByTab.executive.filter((row) => row.branch).map((row) => [row.branch, row.totalSales ?? null]),
            );
          }
          if (activeTab === 'sap') {
            nextRows.sap = mapped.rowsByTab.sap.map((row) => ({
              ...row,
              effectiveFromValue: this.sapFromDate(),
              effectiveFrom: this.formatEffectiveDate(this.sapFromDate()),
              effectiveToValue: this.sapToDate() || undefined,
              effectiveTo: this.sapToDate() ? this.formatEffectiveDate(this.sapToDate()) : '',
            }));
          }
          if (activeTab === 'executive' || mapped.rowsByTab.executive.length > 0) {
            const executiveRows = mapped.rowsByTab.executive;
            if (!this.hasInitializedExecutiveDateRange) {
              const fromDate = executiveRows.find((row) => row.effectiveFromValue)?.effectiveFromValue ?? '';
              const toDate = executiveRows.find((row) => row.effectiveToValue)?.effectiveToValue ?? '';
              if (activeTab === 'executive' || fromDate || toDate) {
                this.executiveFromDate.set(fromDate);
                this.executiveToDate.set(toDate);
                this.hasInitializedExecutiveDateRange = true;
              }
            }
            nextRows.executive = executiveRows.map((row) => ({
              ...row,
              effectiveFromValue: this.executiveFromDate(),
              effectiveFrom: this.formatEffectiveDate(this.executiveFromDate()),
              effectiveToValue: this.executiveToDate(),
              effectiveTo: this.executiveToDate() ? this.formatEffectiveDate(this.executiveToDate()) : '',
            }));
          }
          if (activeTab === 'assembly') {
            const assemblyRows = this.ensureAssemblyExecutiveRows(mapped.rowsByTab.assembly);
            if (!this.assemblyFromDate() && !this.assemblyToDate()) {
              this.assemblyFromDate.set(assemblyRows.find((row) => row.effectiveFromValue)?.effectiveFromValue ?? '');
              this.assemblyToDate.set(assemblyRows.find((row) => row.effectiveToValue)?.effectiveToValue ?? '');
            }
            nextRows.assembly = assemblyRows.map((row) => ({
              ...row,
              assignmentOptions: this.assemblyEmployeesLoaded ? this.assemblyEmployees() : row.assignmentOptions,
              effectiveFromValue: this.assemblyFromDate(),
              effectiveFrom: this.formatEffectiveDate(this.assemblyFromDate()),
              effectiveToValue: this.assemblyToDate() || undefined,
              effectiveTo: this.assemblyToDate() ? this.formatEffectiveDate(this.assemblyToDate()) : '',
            }));
          }
          if (activeTab === 'production') {
            const productionRows = mapped.rowsByTab.production;
            if (!this.productionFromDate() && !this.productionToDate()) {
              this.productionFromDate.set(
                productionRows.find((row) => row.effectiveFromValue)?.effectiveFromValue ?? '',
              );
              this.productionToDate.set(
                productionRows.find((row) => row.effectiveToValue)?.effectiveToValue ?? '',
              );
            }
            nextRows.production = productionRows.map((row) => ({
              ...row,
              effectiveFromValue: this.productionFromDate(),
              effectiveFrom: this.formatEffectiveDate(this.productionFromDate()),
              effectiveToValue: this.productionToDate() || undefined,
              effectiveTo: this.productionToDate() ? this.formatEffectiveDate(this.productionToDate()) : '',
            }));
          } else if (activeTab !== 'sap' && activeTab !== 'executive' && activeTab !== 'assembly') {
            nextRows[activeTab] = mapped.rowsByTab[activeTab];
          }
          this.rowsByTab.set(nextRows);
          this.payrollEmployees.set(mapped.payrollEmployees);
          this.branches.set(mapped.branches);
          this.loadError.set('');
        }
        this.isLoading.set(false);
        onComplete?.(mapped !== null);
      },
      error: () => {
        this.loadError.set('Unable to load mappings and teams. Please try again later.');
        this.isLoading.set(false);
        onComplete?.(false);
      },
    });
  }

  selectTab(tab: MappingTabKey): void {
    this.selectedTab.set(tab);
    this.activePayrollSearch.set('');
    this.notice.set('');
    this.clearValidationResult();
    this.loadMappings(undefined, true);
    if (tab === 'assembly') {
      this.loadAssemblyEmployees();
    }
  }

  private loadAssemblyEmployees(): void {
    if (this.assemblyEmployeesLoaded || this.isLoadingAssemblyEmployees()) {
      return;
    }

    this.isLoadingAssemblyEmployees.set(true);
    this.assemblyEmployeeLoadError.set('');
    this.applicationFormService.fetchEmployeeProfiles().subscribe({
      next: (records) => {
        const seenEmployees = new Set<string>();
        const employees = records.flatMap((record) => {
          const code = record.EmployeeCode.trim();
          const name = record.EmployeeName.trim();
          const id = record.apiId?.trim() || code;
          const label = [code, name].filter(Boolean).join(' · ');
          const key = code || id;
          if (!key || !label || seenEmployees.has(key)) {
            return [];
          }

          seenEmployees.add(key);
          return [{ id, code, label, ...(record.Branch ? { branch: record.Branch } : {}) }];
        });

        this.assemblyEmployees.set(employees);
        this.assemblyEmployeesLoaded = true;
        this.rowsByTab.update((rowsByTab) => ({
          ...rowsByTab,
          assembly: this.ensureAssemblyExecutiveRows(
            rowsByTab.assembly.map((row) => ({ ...row, assignmentOptions: employees })),
          ),
        }));
        this.isLoadingAssemblyEmployees.set(false);
      },
      error: (error: unknown) => {
        this.assemblyEmployeeLoadError.set(
          this.apiErrorMessage(error, 'Unable to load employees from Application Form. Please try again.'),
        );
        this.isLoadingAssemblyEmployees.set(false);
      },
    });
  }

  selectCommissionScheme(code: string): void {
    this.setCommissionSchemeCode(this.selectedTab(), code);
    this.loadMappings();
  }

  private setCommissionSchemeCode(tab: MappingTabKey, code: string): void {
    if (tab !== 'sap' && tab !== 'executive' && tab !== 'production' && tab !== 'assembly') {
      return;
    }
    this.commissionSchemeCodes.update((codes) => ({ ...codes, [tab]: code }));
  }

  updateAssignment(rowId: string, assignment: string): void {
    this.clearValidationResult();
    this.activePayrollSearch.set(rowId);
    const tab = this.selectedTab();
    const currentRows = this.rowsByTab()[tab];
    const rowIndex = currentRows.findIndex((row) => row.id === rowId);
    const visibleRows = this.visibleRows();
    const isLastVisibleRow = visibleRows[visibleRows.length - 1]?.id === rowId;
    const updatedRows = currentRows.map((row) =>
      row.id === rowId
        ? {
            ...this.updateRowAssignment(row, assignment),
            ...(tab === 'sap' ? { isDirty: assignment !== row.assignment } : {}),
          }
        : row,
    );
    const updatedRow = updatedRows.find((row) => row.id === rowId);
    if (
      tab === 'executive' &&
      (rowIndex === currentRows.length - 1 || isLastVisibleRow) &&
      updatedRow?.assignmentOptions.some((option) => option.label === assignment)
    ) {
      updatedRows.push(this.createEmptyExecutiveRow());
    }
    this.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      [tab]: updatedRows,
    }));
    if (updatedRow?.branch) {
      this.branches.update((branches) =>
        [...new Set([...branches, updatedRow.branch])].sort((a, b) => a.localeCompare(b)),
      );
    }
  }

  updateExecutivePool(rowId: string, pool: string): void {
    this.clearValidationResult();
    const employee = this.payrollEmployees().find((option) => option.label === pool);
    this.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      executive: rowsByTab.executive.map((row) =>
        row.id === rowId
          ? {
              ...row,
              source: pool,
              assignment: pool,
              assignmentValue: employee?.code ?? '',
              employeeId: employee?.id || null,
              branch: employee?.branch || row.branch,
              context: employee?.branch || row.context,
              contextLabel: employee?.branch || row.contextLabel,
              totalSales: this.salesForExecutiveBranch(employee?.branch || row.branch),
              assignedExecutive: pool ? 'Yes' : 'No',
              status: pool ? 'Mapped' : 'Unmapped',
            }
          : row,
      ),
    }));
  }

  removeUnsavedRow(rowId: string): void {
    const tab = this.selectedTab();
    const row = this.rowsByTab()[tab].find((item) => item.id === rowId);
    const canRemove = tab === 'sap' ? row?.isDirty === true : tab === 'executive' && row?.isPersisted !== true;
    if (!row || !canRemove) {
      return;
    }

    this.clearValidationResult();
    this.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      [tab]: rowsByTab[tab].filter((item) => item.id !== rowId),
    }));
  }

  updateAssignedExecutive(rowId: string, value: 'Yes' | 'No'): void {
    this.clearValidationResult();
    this.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      executive: rowsByTab.executive.map((row) =>
        row.id === rowId
          ? {
              ...row,
              assignedExecutive: value,
              status: value === 'Yes' && row.assignment ? 'Mapped' : 'Unmapped',
            }
          : row,
      ),
    }));
  }

  selectPayrollEmployee(rowId: string, option: MappingEmployeeOption): void {
    this.updateAssignment(rowId, option.label);
    this.activePayrollSearch.set('');
  }

  setExecutiveFromDate(value: string): void {
    const toDate = this.executiveToDate();
    this.updateDateRange('executive', value, toDate && value > toDate ? '' : toDate);
  }

  setExecutiveToDate(value: string): void {
    const fromDate = this.executiveFromDate();
    this.updateDateRange('executive', fromDate && value < fromDate ? '' : fromDate, value);
  }

  setActiveFromDate(value: string): void {
    const tab =
      this.selectedTab() === 'sap'
        ? 'sap'
        : this.selectedTab() === 'production'
          ? 'production'
          : this.selectedTab() === 'assembly'
            ? 'assembly'
            : 'executive';
    const toDate =
      tab === 'sap'
        ? this.sapToDate()
        : tab === 'production'
          ? this.productionToDate()
          : tab === 'assembly'
            ? this.assemblyToDate()
            : this.executiveToDate();
    this.updateDateRange(tab, value, toDate && value > toDate ? '' : toDate);
  }

  setActiveToDate(value: string): void {
    const tab =
      this.selectedTab() === 'sap'
        ? 'sap'
        : this.selectedTab() === 'production'
          ? 'production'
          : this.selectedTab() === 'assembly'
            ? 'assembly'
            : 'executive';
    const fromDate =
      tab === 'sap'
        ? this.sapFromDate()
        : tab === 'production'
          ? this.productionFromDate()
          : tab === 'assembly'
            ? this.assemblyFromDate()
            : this.executiveFromDate();
    this.updateDateRange(tab, fromDate && value < fromDate ? '' : fromDate, value);
  }

  filteredPayrollEmployees(row: MappingRow): MappingEmployeeOption[] {
    const query = row.assignment.trim().toLowerCase();
    const employees = this.selectedTab() === 'assembly' ? this.assemblyEmployees() : row.assignmentOptions;
    if (!query) {
      return employees.slice(0, 8);
    }
    return employees
      .filter((option) => `${option.label} ${option.code} ${option.id}`.toLowerCase().includes(query))
      .slice(0, 8);
  }

  saveMappings(): void {
    if (this.isSaving() || this.isValidating()) {
      return;
    }
    if (this.isLoading() || this.loadError()) {
      this.notice.set('Mappings cannot be saved until the list loads successfully.');
      return;
    }

    const rowsByTab = this.rowsByTab();
    const sortedExecutiveRows = [...rowsByTab.executive].sort((left, right) => {
      const leftBranch = left.branch.trim();
      const rightBranch = right.branch.trim();
      if (!leftBranch) {
        return rightBranch ? 1 : 0;
      }
      if (!rightBranch) {
        return -1;
      }
      return leftBranch.localeCompare(rightBranch, undefined, { sensitivity: 'base' });
    });
    const rowsToSave = { ...rowsByTab, executive: sortedExecutiveRows };
    this.rowsByTab.set(rowsToSave);

    const mappings = Object.entries(rowsToSave).flatMap(([tabType, rows]) =>
      rows
        .filter(
          (row) =>
            (tabType !== 'executive' || Boolean(row.assignment.trim())) &&
            (tabType !== 'assembly' ||
              !row.id.startsWith('assembly-executive-') ||
              Boolean(row.assignment.trim())),
        )
        .map((row) => this.toApiMapping(row, tabType as MappingTabKey)),
    );
    this.clearValidationResult();
    this.isSaving.set(true);
    this.notice.set('');
    this.http
      .post<unknown>(COMMISSION_MAPPING_SAVE_URL, {
        from_date: this.activeFromDate() || null,
        to_date: this.activeToDate() || null,
        mappings,
      })
      .subscribe({
        next: (response) => {
          this.isSaving.set(false);
          if (this.isRecord(response) && response['status'] === false) {
            this.notice.set(this.apiMessage(response) || 'Mapping changes could not be saved.');
            return;
          }
          this.rowsByTab.update((currentRows) => ({
            ...currentRows,
            sap: currentRows.sap.map((row) => ({ ...row, isDirty: false })),
            executive: currentRows.executive
              .filter((row) => Boolean(row.assignment.trim()))
              .map((row) => ({ ...row, isPersisted: true })),
          }));
          this.notice.set('Mapping changes saved successfully.');
        },
        error: (error: unknown) => {
          this.isSaving.set(false);
          this.notice.set(this.apiErrorMessage(error, 'Unable to save mapping changes. Please try again.'));
        },
      });
  }

  validateMappings(): void {
    if (this.isValidating() || this.isSaving()) {
      return;
    }

    this.clearValidationResult();
    this.isValidating.set(true);
    this.http.post<unknown>(COMMISSION_MAPPING_VALIDATE_URL, {}).subscribe({
      next: (response) => {
        this.isValidating.set(false);
        if (!this.isRecord(response)) {
          this.validationResult.set('invalid');
          this.validationMessage.set('Mapping validation returned an invalid response.');
          return;
        }

        const warnings = this.mapValidationWarnings(response['warnings']);
        const isValid = response['status'] !== false && response['valid'] === true && warnings.length === 0;
        this.validationWarnings.set(warnings);
        this.validationResult.set(isValid ? 'valid' : 'invalid');
        this.validationMessage.set(
          this.apiMessage(response) ||
            (isValid
              ? 'All SAP mappings are mapped.'
              : warnings.length
                ? 'Unmapped SAP mappings were found.'
                : 'Mapping validation failed.'),
        );
      },
      error: (error: unknown) => {
        this.isValidating.set(false);
        this.validationResult.set('invalid');
        this.validationMessage.set(this.apiErrorMessage(error, 'Unable to validate mappings. Please try again.'));
      },
    });
  }

  fetchSapData(): void {
    if (this.isFetchingSap()) {
      return;
    }

    this.isFetchingSap.set(true);
    this.notice.set('');
    this.http.post<unknown>(COMMISSION_MAPPING_SYNC_SAP_URL, {}).subscribe({
      next: (response) => {
        if (this.isRecord(response) && response['status'] === false) {
          this.isFetchingSap.set(false);
          this.notice.set(this.apiMessage(response) || 'SAP data could not be fetched.');
          return;
        }

        this.loadMappings((loaded) => {
          this.isFetchingSap.set(false);
          this.notice.set(
            loaded
              ? this.apiMessage(this.isRecord(response) ? response : {}) || 'SAP data fetched successfully.'
              : 'SAP data was fetched, but mappings and teams could not be refreshed.',
          );
        });
      },
      error: (error: unknown) => {
        this.isFetchingSap.set(false);
        this.notice.set(this.apiErrorMessage(error, 'Unable to fetch SAP data. Please try again.'));
      },
    });
  }

  exportSummary(): void {
    if (this.selectedTab() === 'assembly') {
      const rows = this.visibleRows().map((row) => [
        row.code,
        row.source,
        row.assignment || 'Unmapped',
        this.formatTotalSales(row.totalSales),
        this.formatAssemblyEffectiveDelivery(row.totalSales, row.affectedSales, row),
        row.effectiveFrom,
        row.effectiveTo ?? '',
        row.status,
      ]);
      const csv = [[...this.activeTab().columns], ...rows]
        .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
        .join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'commission-mapping-summary.csv';
      link.click();
      URL.revokeObjectURL(url);
      return;
    }
    if (this.selectedTab() === 'production') {
      const rows = this.visibleRows().map((row) => [
        row.code,
        row.source,
        row.assignment || 'Unmapped',
        row.context,
        row.effectiveFrom,
        row.effectiveTo ?? '',
        row.branch,
        row.status,
      ]);
      const csv = [[...this.activeTab().columns], ...rows]
        .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
        .join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'commission-mapping-summary.csv';
      link.click();
      URL.revokeObjectURL(url);
      return;
    }
    const isExecutive = this.selectedTab() === 'executive';
    const hasSalesColumns = this.selectedTab() === 'sap' || isExecutive;
    const rows = this.visibleRows().map((row) => [
      isExecutive ? row.branch : row.code,
      row.source,
      row.assignment || 'Unmapped',
      ...(hasSalesColumns
        ? [
            this.formatTotalSales(row.totalSales),
            this.formatAffectedSales(row.totalSales, row.affectedSales, row.schemeCode),
          ]
        : []),
      ...(this.selectedTab() === 'sap'
        ? [
            this.formatTotalSales(row.wholesaleSales),
            this.formatSchemeSalesCommission(
              row.wholesaleSales,
              row.wholesaleCommission,
              row.schemeCode,
              this.selectedCommissionScheme()?.wholesaleRate,
            ),
            this.formatTotalSales(row.retailSales),
            this.formatSchemeSalesCommission(
              row.retailSales,
              row.retailCommission,
              row.schemeCode,
              this.selectedCommissionScheme()?.retailRate,
            ),
          ]
        : []),
      ...(isExecutive ? [] : [row.context]),
      row.effectiveFrom,
      ...(this.selectedTab() === 'sap' || isExecutive ? [row.effectiveTo ?? ''] : []),
      row.status,
    ]);
    const csv = [[...this.activeTab().columns], ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'commission-mapping-summary.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  private mapMappingListResponse(response: unknown, activeTab: MappingTabKey): {
    rowsByTab: Record<MappingTabKey, MappingRow[]>;
    payrollEmployees: MappingEmployeeOption[];
    branches: string[];
    schemeCode: string;
  } | null {
    if (
      !this.isRecord(response) ||
      response['status'] === false ||
      !Array.isArray(response['data']) ||
      !response['data'].every((item: unknown) => this.isRecord(item)) ||
      !Array.isArray(response['employees']) ||
      !response['employees'].every((employee: unknown) => this.isRecord(employee))
    ) {
      return null;
    }

    const employeeById = new Map<string, MappingEmployeeOption>();
    const employeeByReference = new Map<string, MappingEmployeeOption>();
    const payrollEmployees = response['employees']
      .map((employee: Record<string, unknown>) => {
        const code = this.valueAsString(employee['code']);
        const name = this.valueAsString(employee['name']);
        const label = [code, name].filter(Boolean).join(' · ');
        const id = this.valueAsString(employee['id']);
        const branch = this.valueAsString(employee['branch_name']) || this.valueAsString(employee['branch']);
        const option = { id, code, label, ...(branch ? { branch } : {}) };
        if (id && label) {
          employeeById.set(id, option);
        }
        if (code && label) {
          employeeByReference.set(code, option);
        }
        if (name && label) {
          employeeByReference.set(name, option);
        }
        return option;
      })
      .filter(
        (employee: MappingEmployeeOption, index: number, employees: MappingEmployeeOption[]) =>
          Boolean(employee.label) && employees.findIndex((item) => item.label === employee.label) === index,
      );

    const rowsByTab: Record<MappingTabKey, MappingRow[]> = {
      sap: [],
      executive: [],
      production: [],
      assembly: [],
    };
    const branches = new Set<string>();
    for (const employee of payrollEmployees) {
      if (employee.branch) {
        branches.add(employee.branch);
      }
    }

    for (const item of response['data'] as Record<string, unknown>[]) {
      const tab = this.mapTabKey(item['tab_type']);
      const id = this.valueAsString(item['id']);
      if (!tab || !id) {
        return null;
      }

      const assignmentValue = this.valueAsString(item['assignment_value']);
      const employeeId = this.valueAsString(item['employee_id']);
      const assignedEmployee = employeeById.get(employeeId) || employeeByReference.get(assignmentValue);
      const responseBranch = this.valueAsString(item['branch']);
      const branch =
        tab === 'executive'
          ? responseBranch || assignedEmployee?.branch || ''
          : assignedEmployee?.branch || responseBranch;
      if (branch) {
        branches.add(branch);
      }
      const assignment = assignedEmployee?.label || assignmentValue;
      const assignmentOptions =
        tab === 'executive'
          ? payrollEmployees
          : assignment && !payrollEmployees.some((employee) => employee.label === assignment)
            ? [
                ...payrollEmployees,
                {
                  id: employeeId,
                  code: assignmentValue,
                  label: assignment,
                  branch,
                },
              ]
            : payrollEmployees;

      rowsByTab[tab].push({
        id,
        tabType: tab,
        code:
          tab === 'production'
            ? this.valueAsString(item['sap_id']) ||
              this.valueAsString(item['sapId']) ||
              this.valueAsString(item['code'])
            : tab === 'assembly'
              ? this.valueAsString(item['sap_id']) ||
                this.valueAsString(item['sapId']) ||
                this.valueAsString(item['code'])
            : this.valueAsString(item['code']) || this.valueAsString(item['sap_slp_code']),
        source:
          tab === 'production'
            ? this.valueAsString(item['sap_employees']) ||
              this.valueAsString(item['sapEmployees']) ||
              this.valueAsString(item['source_label'])
            : tab === 'assembly'
              ? this.valueAsString(item['sap_teams']) ||
                this.valueAsString(item['sapTeams']) ||
                this.valueAsString(item['sap_team']) ||
                this.valueAsString(item['source_label'])
            : this.valueAsString(item['source_label']),
        commission:
          tab === 'production'
            ? (this.valueAsNumberOrNull(item['commission']) ??
              this.valueAsNumberOrNull(item['comission']) ??
              this.valueAsNumberOrNull(item['commission_amount']) ??
              this.valueAsNumberOrNull(item['commission_value']) ??
              this.valueAsNumberOrNull(item['commission_rate']) ??
              (this.valueAsString(item['commission']) ||
                this.valueAsString(item['comission']) ||
                this.valueAsString(item['commission_amount']) ||
                this.valueAsString(item['commission_value']) ||
                this.valueAsString(item['commission_rate']) ||
                null))
            : null,
        assignment:
          tab === 'production'
            ? this.valueAsString(item['employees']) ||
              this.valueAsString(item['employee_names']) ||
              assignment
            : tab === 'assembly'
              ? this.valueAsString(item['employees']) ||
                this.valueAsString(item['employee_names']) ||
                assignment
            : assignment,
        assignmentValue,
        employeeId: employeeId || null,
        ...(tab === 'executive'
          ? {
              assignedExecutive: this.mapAssignedExecutive(item, Boolean(assignment)),
              isPersisted: true,
            }
          : {}),
        assignmentOptions,
        schemeCode: this.valueAsString(item['scheme_code']) || null,
        totalSales:
          tab === 'assembly'
            ? this.valueAsNumberOrNull(item['total_delivery']) ??
              this.valueAsNumberOrNull(item['totalDelivery']) ??
              this.mapTotalSales(item)
            : this.mapTotalSales(item),
        affectedSales:
          tab === 'assembly'
            ? this.valueAsNumberOrNull(item['effective_delivery']) ??
              this.valueAsNumberOrNull(item['effectiveDelivery']) ??
              this.valueAsNumberOrNull(item['affected_sales'])
            : this.valueAsNumberOrNull(item['affected_sales']),
        baseEffectiveDelivery:
          tab === 'assembly'
            ? this.valueAsNumberOrNull(item['base_effective_delivery'])
            : tab === 'executive'
              ? this.valueAsNumberOrNull(item['base_affected_sales'])
              : null,
        periodDays:
          tab === 'assembly' || tab === 'executive'
            ? this.valueAsNumberOrNull(item['period_days'])
            : null,
        presentDays:
          tab === 'assembly' || tab === 'executive'
            ? this.valueAsNumberOrNull(item['present_days'])
            : null,
        perDayEffectiveDelivery:
          tab === 'assembly'
            ? this.valueAsNumberOrNull(item['per_day_effective_delivery'])
            : tab === 'executive'
              ? this.valueAsNumberOrNull(item['per_day_affected_sales'])
              : null,
        wholesaleSales: this.mapNumberFromKeys(item, ['wholesale_sales', 'wholesaleSales']),
        wholesaleCommission: this.mapNumberFromKeys(item, [
          'wholesale_commission',
          'wholesale_comission',
          'wholesaleCommission',
          'wholesaleComission',
        ]),
        retailSales: this.mapNumberFromKeys(item, ['retail_sales', 'retailSales']),
        retailCommission: this.mapNumberFromKeys(item, [
          'retail_commission',
          'retail_comission',
          'retailCommission',
          'retailComission',
        ]),
        branch,
        context:
          tab === 'production'
            ? this.valueAsString(item['fg_unit']) ||
              this.valueAsString(item['fgUnit']) ||
              this.valueAsString(item['fg_units']) ||
              this.valueAsString(item['context_label']) ||
              branch
            : this.valueAsString(item['context_label']) || branch,
        contextLabel: this.valueAsString(item['context_label']),
        effectiveFromValue: this.valueAsString(item['effective_from']),
        effectiveFrom: this.formatEffectiveDate(this.valueAsString(item['effective_from'])),
        ...(this.valueAsString(item['effective_to'])
          ? {
              effectiveToValue: this.valueAsString(item['effective_to']),
              effectiveTo: this.formatEffectiveDate(this.valueAsString(item['effective_to'])),
            }
          : {}),
        status: this.valueAsString(item['status']) || (assignment ? 'Mapped' : 'Unmapped'),
        sapSlpCode: this.valueAsNumberOrNull(item['sap_slp_code']),
        sapDocEntry: this.valueAsNumberOrNull(item['sap_doc_entry']),
        splitPercentage: this.valueAsNumberOrNull(item['split_percentage']) ?? 100,
        meta: this.isRecord(item['meta']) ? item['meta'] : null,
      });
    }

    const executiveBranches = new Set(
      rowsByTab.executive.map((row) => row.branch || row.context).filter((branch) => Boolean(branch)),
    );
    for (const branch of [...branches].sort((a, b) => a.localeCompare(b))) {
      if (executiveBranches.has(branch)) {
        continue;
      }
      rowsByTab.executive.push({
        id: `executive-${encodeURIComponent(branch)}`,
        tabType: 'executive',
        code: branch,
        source: '',
        assignment: '',
        assignmentValue: '',
        employeeId: null,
        assignedExecutive: 'No',
        isPersisted: false,
        assignmentOptions: payrollEmployees,
        branch,
        context: branch,
        contextLabel: branch,
        effectiveFromValue: '',
        effectiveFrom: '',
        status: 'Unmapped',
        sapSlpCode: null,
        sapDocEntry: null,
        splitPercentage: 100,
        meta: null,
      });
    }

    return {
      rowsByTab,
      payrollEmployees,
      branches: [...branches].sort((a, b) => a.localeCompare(b)),
      schemeCode: this.valueAsString(rowsByTab[activeTab].find((row) => row.schemeCode)?.schemeCode),
    };
  }

  private mapTabKey(value: unknown): MappingTabKey | null {
    if (typeof value !== 'string') {
      return null;
    }
    const key = value.toLowerCase().replace(/[^a-z]/g, '');
    if (key === 'sap' || key === 'sapemployeemapping') {
      return 'sap';
    }
    if (key === 'executive' || key === 'branchexecutive') {
      return 'executive';
    }
    if (key === 'production' || key === 'productionallocation') {
      return 'production';
    }
    if (key === 'assembly' || key === 'assemblyteams') {
      return 'assembly';
    }
    return null;
  }

  private formatEffectiveDate(value: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return value;
    }
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${value}T00:00:00Z`));
  }

  private mapAssignedExecutive(item: Record<string, unknown>, hasAssignment: boolean): 'Yes' | 'No' {
    for (const key of ['assigned_executive', 'assignedExecutive', 'is_assigned']) {
      const value = item[key];
      if (value === null || value === undefined || value === '') {
        continue;
      }
      const normalized = String(value).trim().toLowerCase();
      if (normalized === 'yes' || normalized === '1' || normalized === 'true') {
        return 'Yes';
      }
      if (normalized === 'no' || normalized === '0' || normalized === 'false') {
        return 'No';
      }
    }
    return hasAssignment ? 'Yes' : 'No';
  }

  private mapTotalSales(item: Record<string, unknown>): number | null {
    const directKeys = ['total_sales', 'totalSales', 'sales_total', 'sales_amount', 'salesAmount', 'sales'];
    for (const key of directKeys) {
      if (item[key] !== null && item[key] !== undefined && item[key] !== '') {
        return this.valueAsNumberOrNull(item[key]);
      }
    }
    if (this.isRecord(item['meta'])) {
      for (const key of directKeys) {
        const meta = item['meta'];
        if (meta[key] !== null && meta[key] !== undefined && meta[key] !== '') {
          return this.valueAsNumberOrNull(meta[key]);
        }
      }
    }
    return null;
  }

  private mapNumberFromKeys(item: Record<string, unknown>, keys: string[]): number | null {
    for (const record of [item, this.isRecord(item['meta']) ? item['meta'] : null]) {
      if (!record) {
        continue;
      }
      for (const key of keys) {
        const value = this.valueAsNumberOrNull(record[key]);
        if (value !== null) {
          return value;
        }
      }
    }
    return null;
  }

  private salesForExecutiveBranch(branch: string): number | null {
    return this.executiveSalesByBranch.get(branch) ?? null;
  }

  formatTotalSales(value: number | null | undefined): string {
    if (value === null || value === undefined) {
      return '–';
    }
    return `PKR ${new Intl.NumberFormat('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value)}`;
  }

  formatAffectedSales(
    totalSales: number | null | undefined,
    affectedSales?: number | null,
    rowSchemeCode?: string | null,
  ): string {
    const scheme = this.selectedCommissionScheme();
    if (
      affectedSales !== null &&
      affectedSales !== undefined &&
      (!scheme || !rowSchemeCode || rowSchemeCode === scheme.code)
    ) {
      return this.formatTotalSales(affectedSales);
    }
    if (totalSales === null || totalSales === undefined || scheme?.rate === null || scheme?.rateMode !== 'Percentage') {
      return '–';
    }
    return this.formatTotalSales(Number(((totalSales * scheme.rate) / 100).toFixed(2)));
  }

  formatSchemeSalesCommission(
    sales: number | null | undefined,
    recordedCommission: number | null | undefined,
    rowSchemeCode: string | null | undefined,
    rate: number | null | undefined,
  ): string {
    const scheme = this.selectedCommissionScheme();
    if (
      recordedCommission !== null &&
      recordedCommission !== undefined &&
      (!scheme || !rowSchemeCode || rowSchemeCode === scheme.code)
    ) {
      return this.formatTotalSales(recordedCommission);
    }
    if (sales === null || sales === undefined || rate === null || rate === undefined) {
      return '–';
    }
    return this.formatTotalSales(Number(((sales * rate) / 100).toFixed(2)));
  }

  formatAssemblyEffectiveDelivery(
    totalDelivery: number | null | undefined,
    effectiveDelivery?: number | null,
    row?: MappingRow,
  ): string {
    if (
      row?.presentDays !== null &&
      row?.presentDays !== undefined &&
      effectiveDelivery !== null &&
      effectiveDelivery !== undefined
    ) {
      return this.formatTotalSales(effectiveDelivery);
    }

    const scheme = this.selectedCommissionScheme();
    if (!scheme) {
      return this.formatTotalSales(effectiveDelivery);
    }

    const calculated = this.calculateEffectiveDelivery(totalDelivery, scheme, row);
    if (calculated === null && effectiveDelivery !== null && effectiveDelivery !== undefined) {
      return this.formatTotalSales(effectiveDelivery);
    }
    return this.formatTotalSales(calculated);
  }

  assemblyEffectiveDeliveryTooltip(row: MappingRow): string {
    if (
      row.presentDays === null ||
      row.presentDays === undefined ||
      row.periodDays === null ||
      row.periodDays === undefined
    ) {
      return '';
    }
    const baseText =
      row.baseEffectiveDelivery !== null && row.baseEffectiveDelivery !== undefined
        ? ` | Base: ${this.formatTotalSales(row.baseEffectiveDelivery)}`
        : '';
    return `${row.presentDays} / ${row.periodDays} present days${baseText}`;
  }

  formatCommission(value: number | string | null | undefined): string {
    if (value === null || value === undefined || value === '') {
      return '–';
    }
    return String(value);
  }

  formatProductionCommission(
    fgUnit: string,
    existingCommission: number | string | null | undefined,
  ): string {
    const scheme = this.selectedCommissionScheme();
    if (!scheme) {
      return this.formatCommission(existingCommission);
    }

    const unitCount = this.valueAsNumberOrNull(fgUnit.replace(/,/g, '').trim());
    if (unitCount === null || scheme.rate === null) {
      return '–';
    }

    const commission =
      scheme.rateMode === 'Fixed amount' ? unitCount * scheme.rate : (unitCount * scheme.rate) / 100;
    return this.formatTotalSales(Number(commission.toFixed(2)));
  }

  private valueAsString(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private isAssemblyExecutiveRow(row: MappingRow | undefined): boolean {
    if (!row) {
      return false;
    }
    const code = row.code.trim().toUpperCase();
    const source = row.source.trim().toLowerCase();
    return code === 'EXEC-1' || code === 'EXEC-2' || source === 'executive-1' || source === 'executive-2';
  }

  private assemblyRateForRow(
    row: MappingRow | undefined,
    scheme: CommissionSchemeOption,
  ): number | null {
    if (row) {
      const code = row.code.trim().toUpperCase();
      const source = row.source.trim().toLowerCase();
      if (code === 'EXEC-1' || source === 'executive-1') {
        return scheme.executive1Rate ?? null;
      }
      if (code === 'EXEC-2' || source === 'executive-2') {
        return scheme.executive2Rate ?? null;
      }
    }
    return scheme.rate;
  }

  private calculateEffectiveDelivery(
    totalDelivery: number | null | undefined,
    scheme: CommissionSchemeOption,
    row?: MappingRow,
  ): number | null {
    const activeRate = this.assemblyRateForRow(row, scheme);
    if (totalDelivery === null || totalDelivery === undefined || activeRate === null) {
      return null;
    }

    const effectiveDelivery =
      scheme.rateMode === 'Fixed amount'
        ? totalDelivery * activeRate
        : (totalDelivery * activeRate) / 100;
    return Number(effectiveDelivery.toFixed(2));
  }

  private updateRowAssignment(row: MappingRow, assignment: string): MappingRow {
    const employees = row.tabType === 'assembly' ? this.assemblyEmployees() : row.assignmentOptions;
    const employee = employees.find((option) => option.label === assignment);
    const isMatchedEmployee = Boolean(employee);
    const branch = employee?.branch || row.branch;
    return {
      ...row,
      source: row.tabType === 'executive' ? assignment : row.source,
      assignment,
      assignmentValue: employee?.code ?? '',
      employeeId: employee?.id || null,
      assignedExecutive: row.tabType === 'executive' ? (isMatchedEmployee ? 'Yes' : 'No') : row.assignedExecutive,
      branch,
      ...(row.tabType === 'executive'
        ? {
            context: branch || row.context,
            contextLabel: branch || row.contextLabel,
            totalSales: this.salesForExecutiveBranch(branch || row.branch),
          }
        : {}),
      status: isMatchedEmployee ? 'Mapped' : 'Unmapped',
    };
  }

  private updateDateRange(
    tab: 'sap' | 'executive' | 'production' | 'assembly',
    fromDate: string,
    toDate: string,
  ): void {
    const fromDateSignal =
      tab === 'sap'
        ? this.sapFromDate
        : tab === 'production'
          ? this.productionFromDate
          : tab === 'assembly'
            ? this.assemblyFromDate
            : this.executiveFromDate;
    const toDateSignal =
      tab === 'sap'
        ? this.sapToDate
        : tab === 'production'
          ? this.productionToDate
          : tab === 'assembly'
            ? this.assemblyToDate
            : this.executiveToDate;
    fromDateSignal.set(fromDate);
    toDateSignal.set(toDate);
    this.clearValidationResult();
    this.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      [tab]: rowsByTab[tab].map((row) => ({
        ...row,
        effectiveFromValue: fromDate,
        effectiveFrom: this.formatEffectiveDate(fromDate),
        effectiveToValue: toDate || undefined,
        effectiveTo: toDate ? this.formatEffectiveDate(toDate) : '',
      })),
    }));
    if (tab === 'sap' || tab === 'executive' || tab === 'production') {
      this.loadMappings();
    }
  }

  private createEmptyExecutiveRow(): MappingRow {
    let id: string;
    do {
      id = `executive-new-${++this.newExecutiveRowCounter}`;
    } while (this.rowsByTab().executive.some((row) => row.id === id));

    return {
      id,
      tabType: 'executive',
      code: '',
      source: '',
      assignment: '',
      assignmentValue: '',
      employeeId: null,
      assignedExecutive: 'No',
      isPersisted: false,
      assignmentOptions: this.payrollEmployees(),
      branch: '',
      context: '',
      contextLabel: '',
      effectiveFrom: this.formatEffectiveDate(this.executiveFromDate()),
      effectiveFromValue: this.executiveFromDate(),
      effectiveTo: this.executiveToDate() ? this.formatEffectiveDate(this.executiveToDate()) : '',
      effectiveToValue: this.executiveToDate() || undefined,
      status: 'Unmapped',
      sapSlpCode: null,
      sapDocEntry: null,
      splitPercentage: 100,
      meta: null,
    };
  }

  private ensureAssemblyExecutiveRows(rows: MappingRow[]): MappingRow[] {
    const nextRows = [...rows];
    for (const name of ['Executive-1', 'Executive-2']) {
      const exists = nextRows.some(
        (row) => row.source.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
      );
      if (!exists) {
        nextRows.push(this.createAssemblyExecutiveRow(name));
      }
    }
    return nextRows;
  }

  private createAssemblyExecutiveRow(name: string): MappingRow {
    return {
      id: `assembly-${name.toLocaleLowerCase()}`,
      tabType: 'assembly',
      code: '',
      source: name,
      assignment: '',
      assignmentValue: '',
      employeeId: null,
      isPersisted: false,
      assignmentOptions: this.assemblyEmployeesLoaded ? this.assemblyEmployees() : [],
      branch: '',
      context: '',
      contextLabel: '',
      effectiveFrom: this.formatEffectiveDate(this.assemblyFromDate()),
      effectiveFromValue: this.assemblyFromDate(),
      effectiveTo: this.assemblyToDate() ? this.formatEffectiveDate(this.assemblyToDate()) : '',
      effectiveToValue: this.assemblyToDate() || undefined,
      status: 'Unmapped',
      totalSales: null,
      affectedSales: null,
      sapSlpCode: null,
      sapDocEntry: null,
      splitPercentage: 100,
      meta: null,
    };
  }

  private toApiMapping(row: MappingRow, tabType: MappingTabKey): Record<string, unknown> {
    const mapping: Record<string, unknown> = {
      id: this.apiIdentifier(row.id),
      tab_type: tabType,
      code: row.code,
      source_label: row.source,
      employee_id: row.employeeId ? this.apiIdentifier(row.employeeId) : null,
      assignment_value: row.assignmentValue,
      branch: row.branch,
      split_percentage: row.splitPercentage,
    };
    if (tabType === 'sap' || tabType === 'executive' || tabType === 'production') {
      const schemeCode = this.commissionSchemeCodes()[tabType];
      const scheme = this.commissionSchemes().find((option) => option.code === schemeCode) ?? null;
      mapping['scheme_code'] = schemeCode || null;
      mapping['scheme_id'] = scheme?.id ? this.apiIdentifier(scheme.id) : null;
      mapping['rate'] = scheme?.rate ?? null;
      mapping['rate_mode'] = scheme?.rateMode ?? null;
      mapping['total_sales'] = row.totalSales ?? null;
      mapping['affected_sales'] =
        tabType === 'executive' &&
        row.presentDays !== null &&
        row.presentDays !== undefined &&
        row.affectedSales !== null &&
        row.affectedSales !== undefined
          ? row.affectedSales
          : scheme?.rateMode === 'Percentage' &&
            scheme.rate !== null &&
            row.totalSales !== null &&
            row.totalSales !== undefined
              ? Number(((row.totalSales * scheme.rate) / 100).toFixed(2))
              : null;
    }
    if (tabType === 'assembly') {
      const schemeCode = this.commissionSchemeCodes().assembly;
      const scheme = this.commissionSchemes().find((option) => option.code === schemeCode) ?? null;
      mapping['scheme_code'] = schemeCode || null;
      mapping['scheme_id'] = scheme?.id ? this.apiIdentifier(scheme.id) : null;
      mapping['rate'] = scheme ? this.assemblyRateForRow(row, scheme) : null;
      mapping['rate_mode'] = scheme?.rateMode ?? null;
      mapping['total_delivery'] = row.totalSales ?? null;
      mapping['effective_delivery'] =
        row.presentDays !== null &&
        row.presentDays !== undefined &&
        row.affectedSales !== null &&
        row.affectedSales !== undefined
          ? row.affectedSales
          : scheme
            ? this.calculateEffectiveDelivery(row.totalSales, scheme, row)
            : (row.affectedSales ?? null);
    }
    if (tabType === 'executive') {
      mapping['assigned_executive'] = row.assignedExecutive ?? (row.assignment ? 'Yes' : 'No');
    }
    if (row.sapSlpCode !== null) {
      mapping['sap_slp_code'] = row.sapSlpCode;
    }
    if (row.sapDocEntry !== null) {
      mapping['sap_doc_entry'] = row.sapDocEntry;
    }
    if (row.contextLabel) {
      mapping['context_label'] = row.contextLabel;
    }
    if (row.effectiveFromValue) {
      mapping['effective_from'] = row.effectiveFromValue;
    }
    if (row.effectiveToValue) {
      mapping['effective_to'] = row.effectiveToValue;
    }
    if (row.meta) {
      mapping['meta'] = row.meta;
    }
    return mapping;
  }

  private apiIdentifier(value: string): number | string {
    const parsed = Number(value);
    return value.trim() !== '' && Number.isFinite(parsed) ? parsed : value;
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
    if (typeof response['message'] === 'string') {
      return response['message'];
    }
    if (this.isRecord(response['errors'])) {
      return Object.values(response['errors'])
        .flatMap((value) =>
          Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [],
        )
        .join(' ');
    }
    return '';
  }

  private mapValidationWarnings(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value
      .map((warning: unknown) => {
        if (typeof warning === 'string') {
          return warning;
        }
        if (this.isRecord(warning)) {
          const message = this.valueAsString(warning['message']) || this.valueAsString(warning['warning']);
          if (message) {
            return message;
          }
          const code = this.valueAsString(warning['code']);
          const source = this.valueAsString(warning['source_label']);
          return [code, source].filter(Boolean).join(' — ');
        }
        return '';
      })
      .filter(Boolean);
  }

  private clearValidationResult(): void {
    this.validationMessage.set('');
    this.validationWarnings.set([]);
    this.validationResult.set(null);
  }
}
