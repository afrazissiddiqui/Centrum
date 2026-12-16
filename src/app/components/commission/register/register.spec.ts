import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { publicApiUrl } from '../../../config/api.config';
import { CommissionRegisterComponent } from './register';

const registerListUrl = (
  period = '2026-11',
  branch = 'All Branches',
  status = 'All Statuses',
  fromDate = '2026-11-01',
  toDate = '2026-11-30',
) =>
  publicApiUrl(
    `commission-register-list?period=${encodeURIComponent(period)}` +
      `&branch=${encodeURIComponent(branch)}&status=${encodeURIComponent(status)}` +
      `&from_date=${encodeURIComponent(fromDate)}&to_date=${encodeURIComponent(toDate)}`,
  );

const detailUrl = (
  employeeId: number | string,
  period = '2026-11',
  fromDate = '2026-11-01',
  toDate = '2026-11-30',
) =>
  publicApiUrl(
    `commission-register-detail/${encodeURIComponent(String(employeeId))}?period=${encodeURIComponent(period)}` +
      `&from_date=${encodeURIComponent(fromDate)}&to_date=${encodeURIComponent(toDate)}`,
  );

const payableListUrl = (
  period = '2026-11',
  fromDate = '2026-11-01',
  toDate = '2026-11-30',
  payoutMode = 'payroll',
) =>
  publicApiUrl(
    `commission-payable-for-payroll?period=${encodeURIComponent(period)}` +
      `&from_date=${encodeURIComponent(fromDate)}&to_date=${encodeURIComponent(toDate)}` +
      `&payout_mode=${encodeURIComponent(payoutMode)}`,
  );

const statusUpdateUrl = () => publicApiUrl('commission-register-status');
const payoutUrl = () => publicApiUrl('commission-register-payout');

describe('CommissionRegisterComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CommissionRegisterComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('loads the register, detail drill-down, and payroll payable data for the period', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    const registerRequest = httpMock.expectOne(registerListUrl());
    const payableRequest = httpMock.expectOne(payableListUrl());
    expect(registerRequest.request.method).toBe('GET');
    expect(payableRequest.request.method).toBe('GET');

    registerRequest.flush({
      status: true,
      period: '2026-11',
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          sales: 1000,
          executive: 200,
          production: 0,
          assembly: 0,
          total: 1200,
          status: 'Approved',
          approval_id: 50,
          payout_mode: 'claimed',
          payout_status: 'Claimed',
          payout_reference: 'VCH-50',
          is_locked: true,
          has_overlap: true,
          can_approve: false,
          can_claim: false,
          can_transfer_to_payroll: false,
          next_available_from_date: '2026-12-01',
          settled_ranges: [
            {
              id: 501,
              from_date: '2026-11-01',
              to_date: '2026-11-10',
              payout_mode: 'claimed',
              total_amount: 400,
              payout_reference: 'VCH-50',
            },
          ],
        },
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 500,
          executive: 0,
          production: 100,
          assembly: 0,
          total: 600,
          status: 'Pending',
        },
      ],
      summary: {
        posted_total: 0,
        posted_count: 0,
        approved_total: 1200,
        approved_count: 1,
        pending_total: 600,
        pending_count: 1,
        register_total: 1800,
        employees_count: 2,
        claimed_total: 1200,
        claimed_count: 1,
        payroll_transferred_total: 0,
        payroll_transferred_count: 0,
        awaiting_payout_action_total: 600,
        awaiting_payout_action_count: 1,
      },
    });

    const detailRequest = httpMock.expectOne(detailUrl(5));
    expect(detailRequest.request.method).toBe('GET');
    detailRequest.flush({
      status: true,
      period: '2026-11',
      employee: {
        employee_id: 5,
        employee_code: 'EMP-0005',
        employee_name: 'Employee Five',
        branch: 'DHA',
      },
      total: 1,
      data: [
        {
          id: 21,
          sap_doc_label: 'OINV #5001 · L0',
          category: 'Employee Sales',
          scheme_code: 'SCH-SLS-01',
          base_label: 'PKR 50,000',
          rate_label: '2%',
          commission_amount: 1000,
        },
      ],
    });
    payableRequest.flush({
      status: true,
      period: '2026-11',
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          total_commission: 1200,
          batch_ids: [4, 5],
        },
      ],
    });

    expect(component.employees().length).toBe(2);
    expect(component.registerTotal()).toBe(1800);
    expect(component.approvedTotal()).toBe(1200);
    expect(component.approvedCount()).toBe(1);
    expect(component.claimedTotal()).toBe(1200);
    expect(component.claimedCount()).toBe(1);
    expect(component.employees()[0].approvalId).toBe(50);
    expect(component.employees()[0].payoutMode).toBe('claimed');
    expect(component.employees()[0].payoutStatus).toBe('Claimed');
    expect(component.employees()[0].payoutReference).toBe('VCH-50');
    expect(component.employees()[0].isLocked).toBe(true);
    expect(component.employees()[0].hasOverlap).toBe(true);
    expect(component.employeeTotal(component.employees()[0])).toBe(800);
    expect(component.employees()[0].canApprove).toBe(false);
    expect(component.employees()[0].nextAvailableFromDate).toBe('2026-12-01');
    expect(component.employees()[0].settledRanges[0]).toEqual({
      id: '501',
      fromDate: '2026-11-01',
      toDate: '2026-11-10',
      payoutMode: 'claimed',
      totalAmount: 400,
      payoutReference: 'VCH-50',
    });
    expect(component.branches()).toEqual(['DHA', 'Johar Town']);
    expect(component.selectedDetails()).toEqual([
      {
        id: '21',
        document: 'OINV #5001 · L0',
        category: 'Employee Sales',
        scheme: 'SCH-SLS-01',
        base: 'PKR 50,000',
        rate: '2%',
        amount: 1000,
      },
    ]);
    expect(component.payableRecords()[0].batchIds).toEqual(['4', '5']);

    expect(component.statuses).toEqual([
      'All Statuses',
      'Pending',
      'Approve',
      'Rejected',
      'Claimed',
      'Transferred to Payroll',
    ]);
    expect(component.employees()[0].status).toBe('Approve');
    component.setEmployeeStatus(component.employees()[1], 'Rejected');
    const rejectRequest = httpMock.expectOne(statusUpdateUrl());
    expect(rejectRequest.request.method).toBe('POST');
    expect(rejectRequest.request.body).toEqual({
      employee_id: 9,
      employee_code: 'EMP-0009',
      status: 'Reject',
      period: '2026-11',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    });
    rejectRequest.flush({ status: true });
    expect(component.employees()[1].status).toBe('Rejected');

    const flushStatusRefresh = (status: string) => {
      httpMock.expectOne(registerListUrl()).flush({
        status: true,
        data: [
          {
            employee_id: 5,
            employee_code: 'EMP-0005',
            employee_name: 'Employee Five',
            branch: 'DHA',
            sales: 1000,
            executive: 200,
            production: 0,
            assembly: 0,
            total: 1200,
            status: 'Approved',
          },
          {
            employee_id: 9,
            employee_code: 'EMP-0009',
            employee_name: 'Employee Nine',
            branch: 'Johar Town',
            sales: 500,
            executive: 0,
            production: 100,
            assembly: 0,
            total: 600,
            status,
          },
        ],
      });
      httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });
    };
    flushStatusRefresh('Rejected');

    component.setEmployeeStatus(component.employees()[1], 'Pending');
    const pendingRequest = httpMock.expectOne(statusUpdateUrl());
    expect(pendingRequest.request.method).toBe('POST');
    expect(pendingRequest.request.body).toEqual({
      employee_id: 9,
      employee_code: 'EMP-0009',
      status: 'Pending',
      period: '2026-11',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    });
    pendingRequest.flush({ status: true });
    flushStatusRefresh('Pending');

    component.setStatusFilter('Pending');
    const nextDetailRequest = httpMock.expectOne(detailUrl(9));
    nextDetailRequest.flush({
      status: true,
      data: [],
    });
    httpMock.expectOne(registerListUrl('2026-11', 'All Branches', 'Pending')).flush({
      status: true,
      data: [
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 500,
          executive: 0,
          production: 100,
          assembly: 0,
          total: 600,
          status: 'Pending',
        },
      ],
    });
    expect(component.selectedEmployee()?.id).toBe('9');
    expect(component.selectedDetails()).toEqual([]);
  });

  it('reloads register, detail, and payable data for a selected period', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          sales: 1000,
          executive: 200,
          production: 0,
          assembly: 0,
          total: 1200,
          status: 'Approved',
        },
      ],
    });
    httpMock.expectOne(detailUrl(5)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });

    component.setPeriod('2026-10');

    httpMock
      .expectOne(
        registerListUrl('2026-10', 'All Branches', 'All Statuses', '2026-10-01', '2026-10-31'),
      )
      .flush({
        status: true,
        period: '2026-10',
        data: [
          {
            employee_id: 5,
            employee_code: 'EMP-0005',
            employee_name: 'Employee Five',
            branch: 'DHA',
            sales: 900,
            executive: 100,
            production: 0,
            assembly: 0,
            total: 1000,
            status: 'Approved',
          },
        ],
      });
    httpMock
      .expectOne(detailUrl(5, '2026-10', '2026-10-01', '2026-10-31'))
      .flush({ status: true, data: [] });
    httpMock
      .expectOne(payableListUrl('2026-10', '2026-10-01', '2026-10-31'))
      .flush({ status: true, data: [] });

    expect(component.period()).toBe('2026-10');
    expect(component.registerTotal()).toBe(1000);
    expect(component.isLoading()).toBe(false);
    expect(component.isLoadingPayables()).toBe(false);
  });

  it('keeps register and payroll date ranges independent', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[aria-label="Payable commissions from date"]')?.value,
    ).toBe('2026-11-01');
    expect(
      fixture.nativeElement.querySelector('[aria-label="Payable commissions to date"]')?.value,
    ).toBe('2026-11-30');
    expect(fixture.nativeElement.querySelector('[aria-label="From Date"]')?.value).toBe(
      '2026-11-01',
    );
    expect(fixture.nativeElement.querySelector('[aria-label="To Date"]')?.value).toBe('2026-11-30');

    httpMock.expectOne(registerListUrl()).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });

    component.setPayableFromDate('2026-10-05');

    httpMock.expectOne(payableListUrl('2026-10', '2026-10-05', '2026-11-30')).flush({
      status: true,
      period: '2026-10',
      data: [],
    });
    expect(component.registerFromDate()).toBe('2026-11-01');
    expect(component.registerToDate()).toBe('2026-11-30');

    component.setPayableToDate('2026-10-25');
    httpMock.expectOne(payableListUrl('2026-10', '2026-10-05', '2026-10-25')).flush({
      status: true,
      period: '2026-10',
      data: [],
    });
    expect(component.payableFromDate()).toBe('2026-10-05');
    expect(component.payableToDate()).toBe('2026-10-25');

    component.setRegisterFromDate('2026-10-01');
    httpMock
      .expectOne(
        registerListUrl('2026-10', 'All Branches', 'All Statuses', '2026-10-01', '2026-11-30'),
      )
      .flush({
        status: true,
        data: [],
      });
    component.setRegisterToDate('2026-10-31');
    httpMock
      .expectOne(
        registerListUrl('2026-10', 'All Branches', 'All Statuses', '2026-10-01', '2026-10-31'),
      )
      .flush({
        status: true,
        data: [],
      });
    expect(component.registerFromDate()).toBe('2026-10-01');
    expect(component.registerToDate()).toBe('2026-10-31');
    expect(component.payableFromDate()).toBe('2026-10-05');
    expect(component.payableToDate()).toBe('2026-10-25');
  });

  it('sorts payable commissions by clicking employee or employee code headers', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 10,
          employee_code: 'EMP-10',
          employee_name: 'Zoe',
          total_commission: 100,
          payout_mode: 'payroll',
        },
        {
          employee_id: 2,
          employee_code: 'EMP-2',
          employee_name: 'alice',
          total_commission: 100,
          payout_mode: 'payroll',
        },
        {
          employee_id: 1,
          employee_code: 'EMP-1',
          employee_name: 'Bob',
          total_commission: 100,
          payout_mode: 'payroll',
        },
      ],
    });

    expect(component.filteredPayableRecords().map((record) => record.employee)).toEqual([
      'alice',
      'Bob',
      'Zoe',
    ]);

    fixture.nativeElement
      .querySelector('[aria-label="Sort by Employee descending"]')
      .click();
    fixture.detectChanges();
    expect(component.filteredPayableRecords().map((record) => record.employee)).toEqual([
      'Zoe',
      'Bob',
      'alice',
    ]);

    fixture.nativeElement
      .querySelector('[aria-label="Sort by Employee Code ascending"]')
      .click();
    fixture.detectChanges();
    expect(component.filteredPayableRecords().map((record) => record.employeeCode)).toEqual([
      'EMP-1',
      'EMP-2',
      'EMP-10',
    ]);
    fixture.nativeElement
      .querySelector('[aria-label="Sort by Employee Code descending"]')
      .click();
    fixture.detectChanges();
    expect(component.filteredPayableRecords().map((record) => record.employeeCode)).toEqual([
      'EMP-10',
      'EMP-2',
      'EMP-1',
    ]);
  });

  it('reports list and payable API failures', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock
      .expectOne(registerListUrl())
      .flush('Unavailable', { status: 500, statusText: 'Server Error' });
    httpMock.expectOne(payableListUrl()).flush('Unavailable', {
      status: 503,
      statusText: 'Service Unavailable',
    });

    expect(component.isLoading()).toBe(false);
    expect(component.isLoadingPayables()).toBe(false);
    expect(component.loadError()).toBe(
      'Unable to load the commission register. Please try again later.',
    );
    expect(component.payableError()).toBe(
      'Unable to load payable commissions. Please try again later.',
    );
  });

  it('keeps the existing status and reports an error when a status update fails', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 500,
          executive: 0,
          production: 100,
          assembly: 0,
          total: 600,
          status: 'Pending',
        },
      ],
    });
    httpMock.expectOne(detailUrl(9)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });

    component.setEmployeeStatus(component.employees()[0], 'Approve');

    const statusRequest = httpMock.expectOne(statusUpdateUrl());
    expect(statusRequest.request.body).toEqual({
      employee_id: 9,
      employee_code: 'EMP-0009',
      status: 'Approve',
      period: '2026-11',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    });
    statusRequest.flush('Unavailable', { status: 500, statusText: 'Server Error' });

    expect(component.employees()[0].status).toBe('Pending');
    expect(component.statusError()).toBe("Unable to update Employee Nine's commission status.");
    expect(component.isEmployeeStatusUpdating('9')).toBe(false);
  });

  it('deducts settled amounts contained in the selected register date range', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 1000,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 1000,
          status: 'Approved',
          settled_ranges: [
            {
              id: 501,
              from_date: '2026-11-01',
              to_date: '2026-11-20',
              payout_mode: 'claimed',
              total_amount: 400,
            },
            {
              id: 502,
              from_date: '2026-11-21',
              to_date: '2026-11-30',
              payout_mode: 'payroll',
              total_amount: 500,
            },
          ],
        },
      ],
    });
    httpMock.expectOne(detailUrl(9)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });

    const record = component.employees()[0];
    expect(component.employeeTotal(record)).toBe(100);
    expect(component.employeeClaimedTotal(record)).toBe(400);
    expect(component.employeeTransferredTotal(record)).toBe(500);

    component.registerToDate.set('2026-11-20');
    expect(component.employeeTotal(record)).toBe(600);
    expect(component.employeeClaimedTotal(record)).toBe(400);
    expect(component.employeeTransferredTotal(record)).toBe(0);
  });

  it('prefers API-calculated range amounts and maps the fully settled flag', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 1000,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 1000,
          status: 'Approve',
          remaining_amount: 11,
          claimed_amount_in_range: 22,
          payroll_amount_in_range: 33,
          is_fully_settled: true,
          is_locked: false,
          has_overlap: false,
          can_claim: true,
          can_transfer_to_payroll: true,
          settled_ranges: [
            {
              id: 501,
              from_date: '2026-11-01',
              to_date: '2026-11-20',
              payout_mode: 'claimed',
              total_amount: 400,
            },
            {
              id: 502,
              from_date: '2026-11-21',
              to_date: '2026-11-30',
              payout_mode: 'payroll',
              total_amount: 500,
            },
          ],
        },
      ],
    });
    httpMock.expectOne(detailUrl(9)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });

    fixture.detectChanges();
    const record = component.employees()[0];
    expect(record.remainingAmount).toBe(11);
    expect(record.claimedAmountInRange).toBe(22);
    expect(record.payrollAmountInRange).toBe(33);
    expect(record.isFullySettled).toBe(true);
    expect(component.employeeTotal(record)).toBe(11);
    expect(component.employeeClaimedTotal(record)).toBe(22);
    expect(component.employeeTransferredTotal(record)).toBe(33);
    const tableHead = fixture.nativeElement.querySelector('.register-table thead');
    expect(tableHead?.textContent).toContain('Claimed');
    expect(tableHead?.textContent).toContain('Remaining');
    const rowCells = fixture.nativeElement.querySelectorAll(
      '.register-table tbody tr:first-child td',
    );
    expect(rowCells[6].textContent?.trim()).toBe('1,000');
    expect(rowCells[7].textContent?.trim()).toBe('22');
    expect(rowCells[8].textContent?.trim()).toBe('11');
    expect(fixture.nativeElement.querySelector('.overlap-warning')).toBeNull();
    expect(fixture.nativeElement.querySelector('.settled-info')?.textContent).toContain(
      '01-11-2026–20-11-2026 (Claimed)',
    );
    expect(fixture.nativeElement.querySelector('.status-select')?.disabled).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.payout-buttons button').length).toBe(2);
  });

  it('approves every visible employee and refreshes the register and payroll payables', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          sales: 1000,
          executive: 200,
          production: 0,
          assembly: 0,
          total: 1200,
          status: 'Pending',
        },
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 500,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 600,
          status: 'Approve',
          can_approve: true,
        },
      ],
    });
    httpMock.expectOne(detailUrl(5)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });

    component.approveAllVisibleEmployees();

    const requests = httpMock.match(statusUpdateUrl());
    expect(requests.length).toBe(1);
    expect(requests[0].request.body).toEqual({
      employee_id: 5,
      employee_code: 'EMP-0005',
      status: 'Approve',
      period: '2026-11',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    });
    requests[0].flush({ status: true });

    expect(component.employees()[0].status).toBe('Approve');
    expect(component.employees()[1].status).toBe('Approve');
    expect(component.isApprovingAll()).toBe(false);

    httpMock.expectOne(registerListUrl()).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, data: [] });
  });

  it('filters settlement history by payout mode', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;

    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          sales: 1000,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 1000,
          status: 'Approved',
        },
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          sales: 500,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 500,
          status: 'Rejected',
        },
      ],
    });
    httpMock.expectOne(detailUrl(5)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          total_commission: 1000,
          batch_ids: [1],
          status: 'Approved',
          payout_mode: 'payroll',
        },
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          total_commission: 500,
          batch_ids: [2],
          status: 'Rejected',
          payout_mode: 'claimed',
        },
      ],
    });

    expect(component.filteredPayableRecords().map((record) => record.id)).toEqual(['5']);
    component.setPayableStatusFilter('claimed');
    httpMock.expectOne(payableListUrl('2026-11', '2026-11-01', '2026-11-30', 'claimed')).flush({
      status: true,
      ranges: [
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          from_date: '2026-11-01',
          to_date: '2026-11-10',
          payout_mode: 'claimed',
          total_amount: 500,
          payout_reference: 'VCH-9',
          approval_id: 90,
        },
      ],
    });
    expect(component.filteredPayableRecords().map((record) => record.id)).toEqual(['9']);
    expect(component.payableRecords()[0].fromDate).toBe('2026-11-01');
    expect(component.payableRecords()[0].toDate).toBe('2026-11-10');
    expect(component.payableRecords()[0].payoutMode).toBe('claimed');
    expect(component.payableRecords()[0].payoutReference).toBe('VCH-9');
    expect(component.payableRecords()[0].approvalId).toBe(90);
    component.setPayableStatusFilter('all');
    httpMock.expectOne(payableListUrl('2026-11', '2026-11-01', '2026-11-30', 'all')).flush({
      status: true,
      ranges: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          branch: 'DHA',
          from_date: '2026-11-11',
          to_date: '2026-11-30',
          payout_mode: 'payroll',
          total_amount: 1000,
        },
        {
          employee_id: 9,
          employee_code: 'EMP-0009',
          employee_name: 'Employee Nine',
          branch: 'Johar Town',
          from_date: '2026-11-01',
          to_date: '2026-11-10',
          payout_mode: 'claimed',
          total_amount: 500,
        },
      ],
    });
    expect(component.filteredPayableRecords().length).toBe(2);
  });

  it('submits eligible payroll transfers and refreshes the register and settlement history', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          sales: 1000,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 1000,
          status: 'Approved',
          can_transfer_to_payroll: true,
        },
      ],
    });
    httpMock.expectOne(detailUrl(5)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, ranges: [] });

    void component.submitPayout('payroll', [component.employees()[0]]);
    const request = httpMock.expectOne(payoutUrl());
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      action: 'payroll',
      period: '2026-11',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
      employees: [{ employee_id: 5, employee_code: 'EMP-0005' }],
      payout_reference: null,
      remarks: null,
    });
    request.flush({ status: true });

    httpMock.expectOne(registerListUrl()).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, ranges: [] });
    expect(component.isPayoutSubmitting()).toBe(false);
    expect(component.notice()).toContain('transferred to payroll');
  });

  it('shows payout conflicts returned by a 422 response', () => {
    const fixture = TestBed.createComponent(CommissionRegisterComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne(registerListUrl()).flush({
      status: true,
      data: [
        {
          employee_id: 5,
          employee_code: 'EMP-0005',
          employee_name: 'Employee Five',
          sales: 1000,
          executive: 0,
          production: 0,
          assembly: 0,
          total: 1000,
          status: 'Approved',
          can_transfer_to_payroll: true,
        },
      ],
    });
    httpMock.expectOne(detailUrl(5)).flush({ status: true, data: [] });
    httpMock.expectOne(payableListUrl()).flush({ status: true, ranges: [] });

    void component.submitPayout('payroll', [component.employees()[0]]);
    httpMock
      .expectOne(payoutUrl())
      .flush(
        { message: 'Payout conflicts found.', conflicts: ['already settled'] },
        { status: 422, statusText: 'Unprocessable Entity' },
      );

    expect(component.statusError()).toContain('Payout conflicts found.');
    expect(component.statusError()).toContain('already settled');
  });
});
