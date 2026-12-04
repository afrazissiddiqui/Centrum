import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { publicApiUrl } from '../../../config/api.config';
import { MappingTeamsComponent } from './mapping-teams';

const mappingListUrl = (fromDate = '2026-11-01', toDate = '2026-12-03', tab = 'sap') =>
  publicApiUrl(
    `commission-mapping-list?${tab === 'sap' ? '' : `tab=${encodeURIComponent(tab)}&`}` +
      `from_date=${encodeURIComponent(fromDate)}&to_date=${encodeURIComponent(toDate)}`,
  );

const flushCommissionSchemes = (httpMock: HttpTestingController) => {
  httpMock.expectOne(publicApiUrl('commission-scheme-list')).flush({
    status: true,
    data: [
      { code: 'SCH-SLS-DHA-01', rate: 3, rate_mode: 'Percentage' },
      { code: 'SCH-EXEC-01', rate: 15, rate_mode: 'Percentage' },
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

    expect(component.commissionSchemes().map((scheme) => scheme.code)).toEqual([
      'SCH-EXEC-01',
      'SCH-SLS-DHA-01',
    ]);
    component.selectedCommissionSchemeCode.set('SCH-EXEC-01');
    expect(component.formatAffectedSales(2261925)).toBe('PKR 339,288.75');
    expect(component.tabs.find((tab) => tab.id === 'executive')?.columns)
      .toContain('Affected Sales');
    expect(component.rowsByTab().sap).toEqual([
      {
        id: '2',
        tabType: 'sap',
        code: 'SLP-14',
        source: 'Salesperson',
        assignment: 'EMP-1004 · Ali Raza',
        assignmentValue: 'Ali Raza',
        employeeId: '1004',
        totalSales: 125000,
        assignmentOptions: [
          { id: '1004', code: 'EMP-1004', label: 'EMP-1004 · Ali Raza', branch: 'DHA' },
          { id: '1011', code: 'EMP-1011', label: 'EMP-1011 · Ahmed Khan', branch: 'DHA' },
        ],
        branch: 'DHA',
        context: 'DHA',
        contextLabel: '',
        effectiveFrom: '01 Nov 2026',
        effectiveFromValue: '2026-11-01',
        status: 'Mapped',
        sapSlpCode: 14,
        sapDocEntry: null,
        splitPercentage: 100,
        meta: null,
      },
    ]);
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
      sap: [{
        id: 'slp-14',
        tabType: 'sap',
        code: 'SLP-14',
        source: 'Salesperson',
        assignment: '',
        assignmentValue: '',
        employeeId: null,
        assignmentOptions: [
          { id: '1017', code: 'EMP-1017', label: 'EMP-1017 · Sana Iqbal', branch: 'Lahore' },
        ],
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
      }],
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
      executive: [{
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
      }],
    }));

    component.selectTab('executive');
    httpMock.expectOne(mappingListUrl('', '', 'executive')).flush({
      status: true,
      data: [{
        id: 'executive-DHA',
        tab_type: 'executive',
        code: 'DHA',
        branch: 'DHA',
      }, {
        id: 'executive-Lahore',
        tab_type: 'executive',
        code: 'Lahore',
        branch: 'Lahore',
        total_sales: 765432,
      }],
      employees: [{
        id: 1017,
        code: 'EMP-1017',
        name: 'Sana Iqbal',
        branch_name: 'Lahore',
      }],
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
      data: [{
        id: 'executive-DHA',
        tab_type: 'executive',
        code: 'DHA',
        branch: 'DHA',
      }],
      employees: [{
        id: 1017,
        code: 'EMP-1017',
        name: 'Sana Iqbal',
        branch_name: 'Lahore',
      }],
    });
    component.setExecutiveToDate('2027-01-01');
    httpMock.expectOne(mappingListUrl('2026-12-01', '2027-01-01', 'executive')).flush({
      status: true,
      data: [{
        id: 'executive-DHA',
        tab_type: 'executive',
        code: 'DHA',
        branch: 'DHA',
      }],
      employees: [{
        id: 1017,
        code: 'EMP-1017',
        name: 'Sana Iqbal',
        branch_name: 'Lahore',
      }],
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
      data: [{
        id: 2,
        tab_type: 'sap',
        code: 'SLP-14',
        source_label: 'Salesperson',
        sap_slp_code: 14,
        branch: 'DHA',
      }],
      employees: [],
    });

    component.setActiveFromDate('2026-11-05');
    httpMock.expectOne(mappingListUrl('2026-11-05')).flush({
      status: true,
      data: [{
        id: 2,
        tab_type: 'sap',
        code: 'SLP-14',
        source_label: 'Salesperson',
        sap_slp_code: 14,
        branch: 'DHA',
      }],
      employees: [],
    });
    expect(component.rowsByTab().sap[0].effectiveFromValue).toBe('2026-11-05');
    expect(component.rowsByTab().sap[0].effectiveToValue).toBe('2026-12-03');

    component.setActiveToDate('2026-12-10');
    httpMock.expectOne(mappingListUrl('2026-11-05', '2026-12-10')).flush({
      status: true,
      data: [{
        id: 2,
        tab_type: 'sap',
        code: 'SLP-14',
        source_label: 'Salesperson',
        sap_slp_code: 14,
        branch: 'DHA',
      }],
      employees: [],
    });
    expect(component.rowsByTab().sap[0].effectiveToValue).toBe('2026-12-10');
  });

  it('posts mapping edits with the selected payroll employee id', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    flushCommissionSchemes(httpMock);
    httpMock.expectOne(mappingListUrl()).flush({
      status: true,
      data: [{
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
      }],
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
      mappings: [{
        id: 2,
        tab_type: 'sap',
        code: 'SLP-14',
        source_label: 'Salesperson',
        employee_id: 1011,
        assignment_value: 'EMP-1011',
        branch: 'DHA',
        split_percentage: 100,
        sap_slp_code: 14,
        effective_from: '2026-11-01',
      }],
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
      data: [{
        id: 44,
        tab_type: 'sap',
        code: 'SLP-44',
        source_label: 'Salesperson',
        employee_id: 1004,
        assignment_value: 'EMP-1004',
        branch: 'DHA',
        status: 'Mapped',
      }],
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
    expect(
      request.request.body.mappings.map((mapping: Record<string, unknown>) => mapping['branch']),
    ).toEqual(['DHA', 'MB']);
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
    expect(request.request.body.mappings.map((mapping: Record<string, unknown>) => mapping['branch']))
      .toEqual(['DHA']);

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

    const syncRequest = httpMock.expectOne(
      publicApiUrl('commission-mapping-sync-sap'),
    );
    expect(syncRequest.request.method).toBe('POST');
    expect(syncRequest.request.body).toEqual({});
    expect(component.isFetchingSap()).toBe(true);
    syncRequest.flush({ status: true });

    const refreshRequest = httpMock.expectOne(mappingListUrl());
    expect(refreshRequest.request.method).toBe('GET');
    refreshRequest.flush({
      status: true,
      data: [{
        id: 21,
        tab_type: 'sap',
        code: 'SLP-21',
        source_label: 'Salesperson',
        sap_slp_code: 21,
        assignment_value: '',
        branch: 'DHA',
      }],
      employees: [],
    });

    expect(component.rowsByTab().sap[0].code).toBe('SLP-21');
    expect(component.notice()).toBe('SAP data fetched successfully.');
    expect(component.isFetchingSap()).toBe(false);
  });

  it('switches mapping tables with the selected category', () => {
    const fixture = TestBed.createComponent(MappingTeamsComponent);
    const component = fixture.componentInstance;
    component.rowsByTab.update((rowsByTab) => ({
      ...rowsByTab,
      assembly: [{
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
      }],
    }));

    component.selectTab('assembly');

    expect(component.activeTab().title).toBe('Assembly Teams');
    expect(component.visibleRows().length).toBe(1);
  });
});
