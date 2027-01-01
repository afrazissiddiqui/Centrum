import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { publicApiUrl } from '../../../config/api.config';
import { MappingTeamsComponent } from './mapping-teams';

const mappingListUrl = (fromDate = '2026-11-01', toDate = '2026-12-03', tab = 'sap', schemeCode = '') => {
  const params = new URLSearchParams();
  params.set('tab', tab);
  if (tab === 'production') {
    params.set('from_date', fromDate);
    params.set('to_date', toDate);
    if (schemeCode) {
      params.set('scheme_code', schemeCode);
    }
  } else {
    if (schemeCode) {
      params.set('scheme_code', schemeCode);
    }
    params.set('from_date', fromDate);
    params.set('to_date', toDate);
  }
  return publicApiUrl(`commission-mapping-list?${params.toString()}`);
};

const flushCommissionSchemes = (httpMock: HttpTestingController) => {
  httpMock.expectOne(publicApiUrl('commission-scheme-list')).flush({
    status: true,
    data: [
      {
        id: 101,
        code: 'SCH-SLS-DHA-01',
        rate: 3,
        rate_mode: 'Percentage',
        wholesale_rate: 2.5,
        retail_rate: 4,
      },
      { id: 102, code: 'SCH-EXEC-01', rate: 15, rate_mode: 'Percentage' },
    ],
  });
};

describe('MappingTeamsComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MappingTeamsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('loads mapping rows and payroll employee choices from the mapping list API', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();
    flushCommissionSchemes(httpMock);

    const request = httpMock.expectOne(mappingListUrl());
    expect(request.request.method).toBe('GET');
    request.flush({
      status: true,
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          sap_slp_code: 14,
          employee_id: 1004,
          assignment_value: 'Ali Raza',
          total_sales: 125000,
          wholesale_sales: 50000,
          retail_sales: 25000,
          branch: 'DHA',
          context_label: null,
          effective_from: '2026-11-01',
          status: 'Mapped',
        },
        {
          id: 3,
          tab_type: 'executive',
          code: 'DHA',
          source_label: 'DHA Executive Pool',
          employee_id: 1004,
          assignment_value: 'Ali Raza',
          total_sales: 8924315,
          branch: 'MB',
          context_label: 'MB',
          effective_from: '2026-11-01',
          status: 'Mapped',
        },
        {
          id: 4,
          tab_type: 'executive',
          code: 'DHA',
          total_sales: 1234567,
          branch: 'DHA',
        },
      ],
      employees: [
        { id: 1004, code: 'EMP-1004', name: 'Ali Raza', branch_id: '1', branch_name: 'DHA' },
        { id: 1011, code: 'EMP-1011', name: 'Ahmed Khan', branch_id: '1', branch_name: 'DHA' },
      ],
      summary: { total: 1, mapped: 1, unmapped: 0 },
    });

    expect(component.commissionSchemes().map((scheme) => scheme.code)).toEqual(['SCH-EXEC-01', 'SCH-SLS-DHA-01']);
    component.commissionSchemeCodes.set({ sap: 'SCH-EXEC-01', executive: '', production: '', assembly: '' });
    expect(component.formatAffectedSales(2261925)).toBe('PKR 339,288.75');
    expect(component.tabs.find((tab) => tab.id === 'executive')?.columns).toContain('Affected Sales');
    expect(component.rowsByTab().sap).toEqual([
      {
        id: '2',
        tabType: 'sap',
        code: 'SLP-14',
        source: 'Salesperson',
        assignment: 'EMP-1004 · Ali Raza',
        assignmentValue: 'Ali Raza',
        employeeId: '1004',
        schemeCode: null,
        totalSales: 125000,
        affectedSales: null,
        wholesaleSales: 50000,
        wholesaleCommission: null,
        retailSales: 25000,
        retailCommission: null,
        assignmentOptions: [
          { id: '1004', code: 'EMP-1004', label: 'EMP-1004 · Ali Raza', branch: 'DHA' },
          { id: '1011', code: 'EMP-1011', label: 'EMP-1011 · Ahmed Khan', branch: 'DHA' },
        ],
        branch: 'DHA',
        context: 'DHA',
        contextLabel: '',
        effectiveFrom: '01 Nov 2026',
        effectiveFromValue: '2026-11-01',
        effectiveTo: '03 Dec 2026',
        effectiveToValue: '2026-12-03',
        status: 'Mapped',
        sapSlpCode: 14,
        sapDocEntry: null,
        splitPercentage: 100,
        meta: null,
      },
    ]);
    expect(component.tabs.find((tab) => tab.id === 'sap')?.columns).toEqual([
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
    ]);
    component.commissionSchemeCodes.set({
      sap: 'SCH-SLS-DHA-01',
      executive: '',
      production: '',
      assembly: '',
    });
    expect(
      component.formatSchemeSalesCommission(
        50000,
        null,
        'SCH-SLS-DHA-01',
        component.selectedCommissionScheme()?.wholesaleRate,
      ),
    ).toBe('PKR 1,250.00');
    expect(
      component.formatSchemeSalesCommission(
        25000,
        null,
        'SCH-SLS-DHA-01',
        component.selectedCommissionScheme()?.retailRate,
      ),
    ).toBe('PKR 1,000.00');
    expect(component.rowsByTab().executive[0].totalSales).toBe(8924315);
    expect(component.rowsByTab().executive[0].assignmentOptions).toEqual(component.payrollEmployees());
    component.updateExecutivePool(component.rowsByTab().executive[0].id, 'EMP-1011 · Ahmed Khan');
    expect(component.rowsByTab().executive[0].source).toBe('EMP-1011 · Ahmed Khan');
    expect(component.rowsByTab().executive[0].status).toBe('Mapped');
    expect(component.rowsByTab().executive[0].branch).toBe('DHA');
    expect(component.rowsByTab().executive[0].totalSales).toBe(1234567);
    expect(component.branches()).toEqual(['DHA', 'MB']);
    expect(component.mappingTotals()).toEqual({ total: 1, mapped: 1, unmapped: 0 });
    expect(component.isLoading()).toBe(false);
    expect(component.loadError()).toBe('');
  });

  it('restores the saved scheme, loads scheme-filtered mappings, and saves SAP and Executive sales fields', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();
    httpMock.expectOne(publicApiUrl('commission-scheme-list')).flush({
      status: true,
      data: [
        { id: 103, code: 'SCH-SLS-DHA-01', rate: 7.5, rate_mode: 'Percentage' },
        { id: 104, code: 'SCH-EXEC-01', rate: 5, rate_mode: 'Percentage' },
      ],
    });

    const savedMappings = {
      status: true,
      scheme_code: 'SCH-SLS-DHA-01',
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          assignment_value: 'Ali Raza',
          total_sales: '3.33',
          affected_sales: '0.24',
          scheme_code: 'SCH-SLS-DHA-01',
          branch: 'DHA',
          effective_from: '2026-11-01',
        },
      ],
      employees: [],
    };

    httpMock.expectOne(mappingListUrl()).flush(savedMappings);
    const schemeFilteredRequest = httpMock.expectOne(
      mappingListUrl('2026-11-01', '2026-12-03', 'sap', 'SCH-SLS-DHA-01'),
    );
    schemeFilteredRequest.flush(savedMappings);

    expect(component.selectedCommissionSchemeCode()).toBe('SCH-SLS-DHA-01');
    expect(component.rowsByTab().sap[0].affectedSales).toBe(0.24);

    component.selectTab('executive');
    expect(component.selectedCommissionSchemeCode()).toBe('');
    const executiveListRequest = httpMock.expectOne(mappingListUrl('', '', 'executive'));
    const executiveMappings = {
      status: true,
      scheme_code: 'SCH-EXEC-01',
      data: [
        {
          id: 3,
          tab_type: 'executive',
          code: 'DHA',
          assignment_value: 'Executive Pool',
          total_sales: '50.00',
          affected_sales: '3.75',
          scheme_code: 'SCH-SLS-DHA-01',
          assigned_executive: 'No',
          branch: 'DHA',
          effective_from: '2026-11-01',
          effective_to: '2026-12-03',
        },
      ],
      employees: [],
    };
    executiveListRequest.flush(executiveMappings);
    component.selectCommissionScheme('SCH-EXEC-01');
    httpMock.expectOne(mappingListUrl('', '', 'executive', 'SCH-EXEC-01')).flush(executiveMappings);

    expect(component.rowsByTab().executive[0].assignedExecutive).toBe('No');
    component.selectedTab.set('sap');
    expect(
      component.formatAffectedSales(
        component.rowsByTab().sap[0].totalSales,
        component.rowsByTab().sap[0].affectedSales,
        component.rowsByTab().sap[0].schemeCode,
      ),
    ).toBe('PKR 0.24');
    component.selectedTab.set('executive');

    component.saveMappings();
    const saveRequest = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    expect('scheme_code' in saveRequest.request.body).toBe(false);
    expect(saveRequest.request.body.from_date).toBe('2026-11-01');
    expect(saveRequest.request.body.to_date).toBe('2026-12-03');
    const sapMapping = saveRequest.request.body.mappings.find(
      (mapping: Record<string, unknown>) => mapping['tab_type'] === 'sap',
    );
    expect(sapMapping?.['scheme_code']).toBe('SCH-SLS-DHA-01');
    expect(sapMapping?.['scheme_id']).toBe(103);
    expect(sapMapping?.['rate']).toBe(7.5);
    expect(sapMapping?.['rate_mode']).toBe('Percentage');
    expect(sapMapping?.['total_sales']).toBe(3.33);
    expect(sapMapping?.['affected_sales']).toBe(0.25);
    const executiveMapping = saveRequest.request.body.mappings.find(
      (mapping: Record<string, unknown>) => mapping['tab_type'] === 'executive',
    );
    expect(executiveMapping?.['scheme_code']).toBe('SCH-EXEC-01');
    expect(executiveMapping?.['scheme_id']).toBe(104);
    expect(executiveMapping?.['rate']).toBe(5);
    expect(executiveMapping?.['rate_mode']).toBe('Percentage');
    expect(executiveMapping?.['total_sales']).toBe(50);
    expect(executiveMapping?.['affected_sales']).toBe(2.5);
    expect(executiveMapping?.['assigned_executive']).toBe('No');
    saveRequest.flush({ status: true });

    component.selectedTab.set('executive');
    component.selectCommissionScheme('SCH-SLS-DHA-01');
    const dropdownRequest = httpMock.expectOne(mappingListUrl('', '', 'executive', 'SCH-SLS-DHA-01'));
    dropdownRequest.flush({
      status: true,
      scheme_code: 'SCH-SLS-DHA-01',
      data: [],
      employees: [],
    });
  });

  it('creates editable executive pool rows for branches without saved executive mappings', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          sap_slp_code: 14,
          employee_id: 1004,
          assignment_value: 'Ali Raza',
          branch: 'DHA',
          effective_from: '2026-11-01',
          status: 'Mapped',
        },
      ],
      employees: [
        { id: 1004, code: 'EMP-1004', name: 'Ali Raza', branch_name: 'DHA' },
        { id: 1011, code: 'EMP-1011', name: 'Ahmed Khan', branch_name: 'DHA' },
      ],
    });

    expect(component.rowsByTab().executive.length).toBe(1);
    expect(component.rowsByTab().executive[0].code).toBe('DHA');
    expect(component.rowsByTab().executive[0].assignmentOptions).toEqual(component.payrollEmployees());
  });

  it('reports a failed mapping list request instead of showing an empty list as successful', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush('Unavailable', {
      status: 500,
      statusText: 'Server Error',
    });

    expect(component.isLoading()).toBe(false);
    expect(component.loadError()).toBe('Unable to load mappings and teams. Please try again later.');
    expect(component.rowsByTab().sap).toEqual([]);
  });

  it('updates mapping status and mapped total when a payroll employee is assigned', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    component.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      sap: [
        {
          id: 'slp-14',
          tabType: 'sap',
          code: 'SLP-14',
          source: 'Salesperson',
          assignment: '',
          assignmentValue: '',
          employeeId: null,
          assignmentOptions: [{ id: '1017', code: 'EMP-1017', label: 'EMP-1017 · Sana Iqbal', branch: 'Lahore' }],
          branch: 'DHA',
          context: 'DHA',
          contextLabel: '',
          effectiveFrom: '01 Nov 2026',
          effectiveFromValue: '2026-11-01',
          status: 'Unmapped',
          sapSlpCode: 14,
          sapDocEntry: null,
          splitPercentage: 100,
          meta: null,
        },
      ],
    }));

    component.updateAssignment('slp-14', 'EMP-1017 · Sana Iqbal');

    expect(component.rowsByTab().sap[0].status).toBe('Mapped');
    expect(component.rowsByTab().sap[0].branch).toBe('Lahore');
    expect(component.branches()).toContain('Lahore');
    expect(component.mappedSalespeople()).toBe(1);
  });

  it('updates executive branch and sales when the selected employee changes branch', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    component.payrollEmployees.set([
      { id: '1017', code: 'EMP-1017', label: 'EMP-1017 · Sana Iqbal', branch: 'Lahore' },
    ]);
    component.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      executive: [
        {
          id: 'executive-DHA',
          tabType: 'executive',
          code: 'DHA',
          source: '',
          assignment: '',
          assignmentValue: '',
          employeeId: null,
          assignmentOptions: component.payrollEmployees(),
          branch: 'DHA',
          context: 'DHA',
          contextLabel: 'DHA',
          effectiveFrom: '',
          effectiveFromValue: '',
          status: 'Unmapped',
          sapSlpCode: null,
          sapDocEntry: null,
          splitPercentage: 100,
          meta: null,
        },
      ],
    }));

    component.selectTab('executive');
    httpMock.expectOne(mappingListUrl('', '', 'executive')).flush({
      status: true,
      data: [
        {
          id: 'executive-DHA',
          tab_type: 'executive',
          code: 'DHA',
          branch: 'DHA',
        },
        {
          id: 'executive-Lahore',
          tab_type: 'executive',
          code: 'Lahore',
          branch: 'Lahore',
          total_sales: 765432,
        },
      ],
      employees: [
        {
          id: 1017,
          code: 'EMP-1017',
          name: 'Sana Iqbal',
          branch_name: 'Lahore',
        },
      ],
    });
    component.updateAssignment('executive-Lahore', 'EMP-1017 · Sana Iqbal');

    expect(component.rowsByTab().executive[1].branch).toBe('Lahore');
    expect(component.rowsByTab().executive[1].context).toBe('Lahore');
    expect(component.rowsByTab().executive[1].contextLabel).toBe('Lahore');
    expect(component.rowsByTab().executive[1].totalSales).toBe(765432);
    expect(component.rowsByTab().executive.length).toBe(3);
    expect(component.rowsByTab().executive[2].assignment).toBe('');
    expect(component.rowsByTab().executive[2].branch).toBe('');
    expect(component.rowsByTab().executive[2].isPersisted).toBe(false);
    component.removeUnsavedRow(component.rowsByTab().executive[2].id);
    component.removeUnsavedRow('executive-Lahore');
    expect(component.rowsByTab().executive.length).toBe(2);

    component.setExecutiveFromDate('2026-12-01');
    httpMock.expectOne(mappingListUrl('2026-12-01', '', 'executive')).flush({
      status: true,
      data: [
        {
          id: 'executive-DHA',
          tab_type: 'executive',
          code: 'DHA',
          branch: 'DHA',
        },
      ],
      employees: [
        {
          id: 1017,
          code: 'EMP-1017',
          name: 'Sana Iqbal',
          branch_name: 'Lahore',
        },
      ],
    });
    component.setExecutiveToDate('2027-01-01');
    httpMock.expectOne(mappingListUrl('2026-12-01', '2027-01-01', 'executive')).flush({
      status: true,
      data: [
        {
          id: 'executive-DHA',
          tab_type: 'executive',
          code: 'DHA',
          branch: 'DHA',
        },
      ],
      employees: [
        {
          id: 1017,
          code: 'EMP-1017',
          name: 'Sana Iqbal',
          branch_name: 'Lahore',
        },
      ],
    });
    expect(component.rowsByTab().executive[0].effectiveFromValue).toBe('2026-12-01');
    expect(component.rowsByTab().executive[0].effectiveToValue).toBe('2027-01-01');
    expect(component.rowsByTab().executive[0].effectiveFrom).toBe('01 Dec 2026');
    expect(component.rowsByTab().executive[0].effectiveTo).toBe('01 Jan 2027');
    expect(component.rowsByTab().executive[1].effectiveFromValue).toBe('2026-12-01');
  });

  it('loads SAP mappings with the selected date range', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);

    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          sap_slp_code: 14,
          branch: 'DHA',
        },
      ],
      employees: [],
    });

    component.setActiveFromDate('2026-11-05');
    httpMock.expectOne(mappingListUrl('2026-11-05')).flush({
      status: true,
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          sap_slp_code: 14,
          branch: 'DHA',
        },
      ],
      employees: [],
    });
    expect(component.rowsByTab().sap[0].effectiveFromValue).toBe('2026-11-05');
    expect(component.rowsByTab().sap[0].effectiveToValue).toBe('2026-12-03');

    component.setActiveToDate('2026-12-10');
    httpMock.expectOne(mappingListUrl('2026-11-05', '2026-12-10')).flush({
      status: true,
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          sap_slp_code: 14,
          branch: 'DHA',
        },
      ],
      employees: [],
    });
    expect(component.rowsByTab().sap[0].effectiveToValue).toBe('2026-12-10');
  });

  it('searches and selects an Application Form employee for a production allocation', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({ status: true, data: [], employees: [] });

    component.selectTab('production');
    httpMock.expectOne(mappingListUrl('', '', 'production')).flush({
      status: true,
      data: [
        {
          id: 12,
          tab_type: 'production',
          sap_id: 'SAP-12',
          sap_employees: 'Production Staff',
          branch: 'DHA',
        },
      ],
      employees: [{ id: 1004, code: 'EMP-1004', name: 'Ali Raza', branch_name: 'DHA' }],
    });
    fixture.detectChanges();

    const employeeInput: HTMLInputElement | null = fixture.nativeElement.querySelector(
      'input[aria-label="Employee for SAP-12"]',
    );
    expect(employeeInput).not.toBeNull();

    component.updateAssignment('12', 'Ali');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.mapping-search-option')?.textContent).toContain(
      'EMP-1004 · Ali Raza',
    );

    component.selectPayrollEmployee('12', component.filteredPayrollEmployees(component.rowsByTab().production[0])[0]);
    expect(component.rowsByTab().production[0].assignment).toBe('EMP-1004 · Ali Raza');
    expect(component.rowsByTab().production[0].employeeId).toBe('1004');
    expect(component.rowsByTab().production[0].assignmentValue).toBe('EMP-1004');
  });

  it('calculates production commission using fixed and percentage scheme rates', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    component.selectedTab.set('production');
    component.commissionSchemes.set([
      { id: '1', code: 'SCH-PRD-ALL-01', rate: 5, rateMode: 'Fixed amount' },
      { id: '2', code: 'SCH-SLS-01', rate: 15, rateMode: 'Percentage' },
    ]);

    component.commissionSchemeCodes.update((codes) => ({ ...codes, production: 'SCH-PRD-ALL-01' }));
    expect(component.formatProductionCommission('147', null)).toBe('PKR 735.00');

    component.commissionSchemeCodes.update((codes) => ({ ...codes, production: 'SCH-SLS-01' }));
    expect(component.formatProductionCommission('147', null)).toBe('PKR 22.05');
  });

  it('calculates and saves Assembly effective delivery using the selected scheme rate', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne(publicApiUrl('commission-scheme-list')).flush({
      status: true,
      data: [{ id: 105, code: 'SCH-ASSEMBLY-01', rate: 12.5, rate_mode: 'Percentage' }],
    });
    httpMock.expectOne(mappingListUrl()).flush({ status: true, data: [], employees: [] });

    component.selectTab('assembly');
    httpMock.expectOne(publicApiUrl('employee-profile-list')).flush({
      status: true,
      data: [
        {
          id: 500,
          employee_code: 'EMP-0500',
          employee_name: 'Sara Ali',
          branch_location: 'DHA',
        },
      ],
    });
    const assemblyRows = {
      status: true,
      data: [
        {
          id: 20,
          tab_type: 'assembly',
          sap_id: 'SAP-20',
          sap_teams: 'Assembly Team A',
          total_delivery: 200,
          effective_delivery: 999,
        },
        {
          id: 21,
          tab_type: 'assembly',
          sap_id: 'SAP-21',
          sap_teams: 'Assembly Team B',
          total_delivery: 100,
        },
        {
          id: 22,
          tab_type: 'assembly',
          sap_id: 'SAP-22',
          sap_teams: 'Assembly Team C',
          total_delivery: 50,
        },
      ],
      employees: [],
    };
    httpMock.expectOne(mappingListUrl('', '', 'assembly')).flush(assemblyRows);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('select[aria-label="Commission Scheme Setup"]'),
    ).not.toBeNull();
    component.selectCommissionScheme('SCH-ASSEMBLY-01');
    httpMock
      .expectOne(mappingListUrl('', '', 'assembly', 'SCH-ASSEMBLY-01'))
      .flush(assemblyRows);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelectorAll('tbody tr')[1].classList.contains('mapping-row--search-up'),
    ).toBe(true);

    const employeeSearch = fixture.nativeElement.querySelector(
      'input[aria-label="Employee for SAP-20"]',
    ) as HTMLInputElement;
    expect(employeeSearch).not.toBeNull();
    employeeSearch.dispatchEvent(new Event('focus'));
    employeeSearch.value = 'Sara';
    employeeSearch.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const employeeOption = fixture.nativeElement.querySelector(
      '.mapping-search-option',
    ) as HTMLButtonElement;
    expect(employeeOption.textContent).toContain('EMP-0500 · Sara Ali');
    employeeOption.click();
    fixture.detectChanges();
    expect(component.rowsByTab().assembly[0].assignment).toBe('EMP-0500 · Sara Ali');
    expect(component.rowsByTab().assembly[0].employeeId).toBe('500');

    const deliveryCells: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll(
      'tbody tr td.numeric-cell',
    );
    expect(deliveryCells[0].textContent?.trim()).toBe('PKR 200.00');
    expect(deliveryCells[1].textContent?.trim()).toBe('PKR 25.00');

    component.saveMappings();
    const saveRequest = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    const assemblyMapping = saveRequest.request.body.mappings.find(
      (mapping: Record<string, unknown>) => mapping['tab_type'] === 'assembly',
    );
    expect(assemblyMapping?.['scheme_code']).toBe('SCH-ASSEMBLY-01');
    expect(assemblyMapping?.['scheme_id']).toBe(105);
    expect(assemblyMapping?.['total_delivery']).toBe(200);
    expect(assemblyMapping?.['effective_delivery']).toBe(25);
    expect(assemblyMapping?.['employee_id']).toBe(500);
    expect(assemblyMapping?.['assignment_value']).toBe('EMP-0500');
    saveRequest.flush({ status: true });
  });

  it('applies the selected production date range to every employee and saves it', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({ status: true, data: [], employees: [] });

    component.selectTab('production');
    const productionResponse = {
      status: true,
      data: [
        {
          id: 12,
          tab_type: 'production',
          sap_id: 'SAP-12',
          branch: 'DHA',
          effective_from: '2026-11-01',
          effective_to: '2026-11-30',
        },
        {
          id: 13,
          tab_type: 'production',
          sap_id: 'SAP-13',
          branch: 'DHA',
          effective_from: '2026-10-01',
          effective_to: '2026-10-31',
        },
      ],
      employees: [],
    };
    httpMock.expectOne(mappingListUrl('', '', 'production')).flush(productionResponse);

    component.selectCommissionScheme('SCH-PRD-ALL-01');
    httpMock
      .expectOne(mappingListUrl('2026-11-01', '2026-11-30', 'production', 'SCH-PRD-ALL-01'))
      .flush(productionResponse);

    component.setActiveFromDate('2026-11-05');
    httpMock
      .expectOne(mappingListUrl('2026-11-05', '2026-11-30', 'production'))
      .flush(productionResponse);
    component.setActiveToDate('2026-12-01');
    httpMock
      .expectOne(mappingListUrl('2026-11-05', '2026-12-01', 'production'))
      .flush(productionResponse);
    expect(component.rowsByTab().production.map((row) => [row.effectiveFromValue, row.effectiveToValue])).toEqual([
      ['2026-11-05', '2026-12-01'],
      ['2026-11-05', '2026-12-01'],
    ]);

    component.saveMappings();
    const request = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    expect(request.request.body.from_date).toBe('2026-11-05');
    expect(request.request.body.to_date).toBe('2026-12-01');
    expect(
      request.request.body.mappings.map((mapping: Record<string, unknown>) => [
        mapping['effective_from'],
        mapping['effective_to'],
      ]),
    ).toEqual([
      ['2026-11-05', '2026-12-01'],
      ['2026-11-05', '2026-12-01'],
    ]);
    request.flush({ status: true });
  });

  it('posts mapping edits with the selected payroll employee id', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          sap_slp_code: 14,
          employee_id: 1004,
          assignment_value: 'Ali Raza',
          branch: 'DHA',
          effective_from: '2026-11-01',
          status: 'Mapped',
        },
      ],
      employees: [
        { id: 1004, code: 'EMP-1004', name: 'Ali Raza' },
        { id: 1011, code: 'EMP-1011', name: 'Ahmed Khan' },
      ],
    });

    component.updateAssignment('2', 'EMP-1011 · Ahmed Khan');
    component.saveMappings();

    const request = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      from_date: '2026-11-01',
      to_date: '2026-12-03',
      mappings: [
        {
          id: 2,
          tab_type: 'sap',
          code: 'SLP-14',
          source_label: 'Salesperson',
          employee_id: 1011,
          assignment_value: 'EMP-1011',
          branch: 'DHA',
          split_percentage: 100,
          scheme_code: null,
          scheme_id: null,
          rate: null,
          rate_mode: null,
          total_sales: null,
          affected_sales: null,
          sap_slp_code: 14,
          effective_from: '2026-11-01',
          effective_to: '2026-12-03',
        },
      ],
    });
    request.flush({ status: true });

    expect(component.notice()).toBe('Mapping changes saved successfully.');
    expect(component.isSaving()).toBe(false);
  });

  it('allows removing an SAP mapping row after it has an unsaved edit', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [
        {
          id: 44,
          tab_type: 'sap',
          code: 'SLP-44',
          source_label: 'Salesperson',
          employee_id: 1004,
          assignment_value: 'EMP-1004',
          branch: 'DHA',
          status: 'Mapped',
        },
      ],
      employees: [
        { id: 1004, code: 'EMP-1004', name: 'Ali Raza' },
        { id: 1011, code: 'EMP-1011', name: 'Ahmed Khan' },
      ],
    });

    component.removeUnsavedRow('44');
    expect(component.rowsByTab().sap.length).toBe(1);

    component.updateAssignment('44', 'EMP-1011 · Ahmed Khan');
    expect(component.rowsByTab().sap[0].isDirty).toBe(true);

    component.removeUnsavedRow('44');
    expect(component.rowsByTab().sap).toEqual([]);
    component.saveMappings();
    const request = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    expect(request.request.body.mappings).toEqual([]);
    request.flush({ status: true });
  });

  it('sorts Branch-Executive rows by branch before saving', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [
        {
          id: 1,
          tab_type: 'executive',
          code: 'MB',
          branch: 'MB',
          assignment_value: 'Executive 1',
        },
        {
          id: 2,
          tab_type: 'executive',
          code: 'DHA',
          branch: 'DHA',
          assignment_value: 'Executive 2',
        },
      ],
      employees: [],
    });

    component.saveMappings();

    const request = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    expect(request.request.body.mappings.map((mapping: Record<string, unknown>) => mapping['branch'])).toEqual([
      'DHA',
      'MB',
    ]);
    expect(component.rowsByTab().executive.map((row) => row.branch)).toEqual(['DHA', 'MB']);
    request.flush({ status: true });
    expect(component.rowsByTab().executive.map((row) => row.branch)).toEqual(['DHA', 'MB']);
  });

  it('omits empty Executive Pool rows from save and clears them after a successful save', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [
        {
          id: 1,
          tab_type: 'executive',
          code: 'DHA',
          branch: 'DHA',
          assignment_value: 'Ali Raza',
          employee_id: 1004,
        },
        { id: 2, tab_type: 'executive', code: 'MB', branch: 'MB' },
      ],
      employees: [{ id: 1004, code: 'EMP-1004', name: 'Ali Raza' }],
    });

    component.saveMappings();
    const request = httpMock.expectOne(publicApiUrl('commission-mapping-save'));
    expect(request.request.body.mappings.map((mapping: Record<string, unknown>) => mapping['branch'])).toEqual(['DHA']);

    request.flush({ status: true });
    expect(component.rowsByTab().executive.map((row) => row.branch)).toEqual(['DHA']);
  });

  it('validates mappings with an empty request body and displays API warnings', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [],
      employees: [],
    });

    component.validateMappings();

    const request = httpMock.expectOne(publicApiUrl('commission-mapping-validate'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({});
    request.flush({
      status: true,
      valid: false,
      warnings: ['Unmapped SAP salesperson mapping exists.'],
    });

    expect(component.validationResult()).toBe('invalid');
    expect(component.validationMessage()).toBe('Unmapped SAP mappings were found.');
    expect(component.validationWarnings()).toEqual(['Unmapped SAP salesperson mapping exists.']);
    expect(component.isValidating()).toBe(false);
  });

  it('syncs SAP data and reloads mappings and teams', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [],
      employees: [],
    });

    component.fetchSapData();

    const syncRequest = httpMock.expectOne(publicApiUrl('commission-mapping-sync-sap'));
    expect(syncRequest.request.method).toBe('POST');
    expect(syncRequest.request.body).toEqual({});
    expect(component.isFetchingSap()).toBe(true);
    syncRequest.flush({ status: true });

    const refreshRequest = httpMock.expectOne(mappingListUrl());
    expect(refreshRequest.request.method).toBe('GET');
    refreshRequest.flush({
      status: true,
      data: [
        {
          id: 21,
          tab_type: 'sap',
          code: 'SLP-21',
          source_label: 'Salesperson',
          sap_slp_code: 21,
          assignment_value: '',
          branch: 'DHA',
        },
      ],
      employees: [],
    });

    expect(component.rowsByTab().sap[0].code).toBe('SLP-21');
    expect(component.notice()).toBe('SAP data fetched successfully.');
    expect(component.isFetchingSap()).toBe(false);
  });

  it('switches mapping tables with the selected category', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    expect(component.tabs.find((tab) => tab.id === 'production')?.columns).toContain('Comission');
    expect(component.tabs.find((tab) => tab.id === 'production')?.columns).not.toContain('Commission Scheme Setup');
    expect(component.formatCommission(null)).toBe('–');
    component.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      assembly: [
        {
          id: 'assembly-a',
          tabType: 'assembly',
          code: 'Team A',
          source: 'Assembly North',
          assignment: 'Bilal Siddiqui',
          assignmentValue: 'Bilal Siddiqui',
          employeeId: null,
          assignmentOptions: [{ id: '', code: 'Bilal Siddiqui', label: 'Bilal Siddiqui' }],
          branch: 'DHA',
          context: '8 members',
          contextLabel: '8 members',
          effectiveFrom: '01 Jan 2026',
          effectiveFromValue: '2026-01-01',
          status: 'Active',
          sapSlpCode: null,
          sapDocEntry: null,
          splitPercentage: 100,
          meta: null,
        },
      ],
    }));

    component.selectTab('assembly');
    httpMock.expectOne(mappingListUrl('', '', 'assembly')).flush({
      status: true,
      data: [
        {
          id: 'assembly-a',
          tab_type: 'assembly',
          code: 'Team A',
          source_label: 'Assembly North',
          employees: 'Bilal Siddiqui',
        },
      ],
      employees: [],
    });
    httpMock.expectOne(publicApiUrl('employee-profile-list')).flush({ status: true, data: [] });

    expect(component.activeTab().title).toBe('Assembly Teams');
    expect(component.visibleRows().length).toBe(3);
    expect(component.visibleRows().slice(-2).map((row) => row.source)).toEqual(['Executive-1', 'Executive-2']);
    expect(component.visibleRows().slice(-2).every((row) => row.status === 'Unmapped')).toBe(true);
  });
});
