import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  LoanAdvanceRecord,
  LoanScheduleData,
  LoanScheduleRow,
} from '../../../../services/loan-advance.service';
import { LoanAdvanceHistoryFormComponent } from './loan-advance-history-form';

describe('LoanAdvanceHistoryFormComponent schedule month filter', () => {
  function matchesScheduleMonth(
    selectedMonth: string,
    rows: Array<{ payroll_month: string; due_date: string }>,
  ): boolean {
    const component = Object.create(LoanAdvanceHistoryFormComponent.prototype) as LoanAdvanceHistoryFormComponent;
    Object.assign(component, {
      scheduleMonth: selectedMonth,
      scheduleFilterLoaded: true,
      scheduleCache: new Map([[7, { schedule: rows } as unknown as LoanScheduleData]]),
    });
    const matches = (
      component as unknown as {
        isWithinScheduleMonth: (record: LoanAdvanceRecord) => boolean;
      }
    ).isWithinScheduleMonth.bind(component);

    return matches({ Id: 7 } as unknown as LoanAdvanceRecord);
  }

  it('matches schedule rows in the selected month only', () => {
    expect(matchesScheduleMonth('2026-03', [
      { payroll_month: '2026-03', due_date: '2026-03-31' },
      { payroll_month: '2026-04', due_date: '2026-04-30' },
    ])).toBe(true);

    expect(matchesScheduleMonth('2026-03', [
      { payroll_month: '2026-04', due_date: '2026-04-30' },
    ])).toBe(false);
  });

  it('matches the month from a due date when payroll month is unavailable', () => {
    expect(matchesScheduleMonth('2026-03', [
      { payroll_month: '', due_date: '31-03-2026' },
    ])).toBe(true);
  });
});

describe('LoanAdvanceHistoryFormComponent schedule row details', () => {
  function createComponent(
    scheduleDocumentNo: string,
    selectedRow: LoanScheduleRow,
  ): LoanAdvanceHistoryFormComponent {
    const component = Object.create(LoanAdvanceHistoryFormComponent.prototype) as LoanAdvanceHistoryFormComponent;
    Object.assign(component, {
      scheduleData: () => ({ document_no: scheduleDocumentNo }),
      selectedScheduleRow: () => selectedRow,
      selectedGroupRecords: () => [],
    });
    return component;
  }

  it('prefers a row-specific form number over the schedule form number', () => {
    const row = {
      source_document_no: 'LA-00014',
      payroll_month: '2026-12',
      due_date: '2026-12-31',
      installment_amount: 6000,
      paid_amount: 0,
      balance: 6000,
      remarks: null,
    } as LoanScheduleRow;
    const component = createComponent('LA-00013', row);

    expect(component.getScheduleRemarks({} as LoanAdvanceRecord)).toContain(
      'Originating Loan/Advance Form: LA-00014',
    );
    expect(component.getScheduleRemarks({} as LoanAdvanceRecord)).toContain('Installment (PKR): 6,000.00');
  });

  it('uses the schedule form number when a row has no separate source form number', () => {
    const row = {
      payroll_month: '2026-12',
      due_date: '2026-12-31',
      installment_amount: 6000,
      paid_amount: 0,
      balance: 6000,
      remarks: null,
    } as LoanScheduleRow;
    const component = createComponent('LA-00013', row);

    expect(component.getScheduleRemarks({} as LoanAdvanceRecord)).toContain(
      'Originating Loan/Advance Form: LA-00013',
    );
  });

  it('carries the previous month balance into the next month Loan/Advance amount', () => {
    const firstRow = { sr: 1, balance: 75000 } as LoanScheduleRow;
    const secondRow = { sr: 2, balance: 45000 } as LoanScheduleRow;
    const component = Object.create(LoanAdvanceHistoryFormComponent.prototype) as LoanAdvanceHistoryFormComponent;
    Object.assign(component, {
      scheduleData: () => ({ original_amount: 105000, schedule: [firstRow, secondRow] }),
    });

    expect(component.getScheduleLoanAdvanceAmount({ LoanAmountRequested: '105000' } as LoanAdvanceRecord, firstRow))
      .toBe('105,000.00');
    expect(component.getScheduleLoanAdvanceAmount({ LoanAmountRequested: '105000' } as LoanAdvanceRecord, secondRow))
      .toBe('75,000.00');
  });
});

describe('LoanAdvanceHistoryFormComponent branch filter', () => {
  it('filters history rows and recalculates totals for the selected branch', () => {
    const component = Object.create(LoanAdvanceHistoryFormComponent.prototype) as LoanAdvanceHistoryFormComponent;
    Object.assign(component, {
      loanService: {
        loans: () => [
          {
            Id: 1,
            Location: '1',
            DocumentNo: 'LOAN-1',
            LoanAmountRequested: '1000',
            TotalPaidAmount: '100',
            RemainingBalance: '900',
            RequestDate: '',
          },
          {
            Id: 2,
            Location: 'Johar Town',
            DocumentNo: 'LOAN-2',
            LoanAmountRequested: '2000',
            TotalPaidAmount: '200',
            RemainingBalance: '1800',
            RequestDate: '',
          },
        ] as unknown as LoanAdvanceRecord[],
      },
      branchFilter: '1',
      departmentFilter: '',
      employeeFilter: '',
      transactionTypeFilter: 'All Types',
      documentFromDate: '',
      documentToDate: '',
      scheduleMonth: '',
      searchText: '',
      sortColumn: 'DocumentNo',
      sortDirection: 'asc',
      scheduleCache: new Map(),
      scheduleFilterLoaded: false,
    });

    expect(component.filteredList.map((record) => record.DocumentNo)).toEqual(['LOAN-1']);
    expect(component.totalPaidAmount).toBe(1000);
    expect(component.totalRecivedAmount).toBe(100);
    expect(component.totalRemainingBalance).toBe(900);
  });
});

describe('LoanAdvanceHistoryFormComponent loan-advance-list response', () => {
  it('uses the explicit salary advance type and requested advance amount', () => {
    const component = Object.create(LoanAdvanceHistoryFormComponent.prototype) as LoanAdvanceHistoryFormComponent;
    const record = {
      RequestType: 'Salary Advance',
      LoanAmountRequested: '105000',
      AdvanceAmountRequested: '105000',
      TotalPaidAmount: '30000',
      RemainingBalance: '75000',
      RepaymentStatus: 'partial',
    } as LoanAdvanceRecord;

    expect(component.getRequestType(record)).toBe('Advance');
    expect(component.getRequestedAmount(record)).toBe('105,000.00');
    expect(component.getPaidAmount(record)).toBe('30,000.00');
    expect(component.getBalance(record)).toBe('75,000.00');
    expect(component.getRepaymentStatus(record)).toBe('Partial');
  });
});

describe('LoanAdvanceHistoryFormComponent overlapping loan history', () => {
  function makeLoan(
    id: number,
    documentNo: string,
    requestDate: string,
    amount: number,
    paid: number,
    balance: number,
    employeeCode = '77',
  ): LoanAdvanceRecord {
    return {
      Id: id,
      DocumentNo: documentNo,
      EmployeeID: employeeCode,
      EmployeeName: 'Salman Hashmi',
      Department: 'Finance',
      RequestDate: requestDate,
      Status: 'Approved',
      ApprovalStatus: 'Approved',
      SapJeNumber: '',
      SapVoucherBatch: '',
      SapPostedAt: '',
      SapErrorMessage: '',
      TotalPaidAmount: String(paid),
      RemainingBalance: String(balance),
      RepaymentStatus: balance > 0 ? (paid > 0 ? 'partial' : 'unpaid') : 'settled',
      EmployeeNature: '',
      EmploymentType: '',
      Designation: '',
      WorkGradeLevel: '',
      JobTitle: '',
      EmployeeCategory: '',
      ReportingManager: '',
      Location: '',
      JoiningDate: '',
      YearsOfService: '',
      PayrollMonth: '',
      ExistingLoan: '',
      LoanAmountRequested: String(amount),
      LoanInstallmentAmount: '',
      NoOfInstallments: '',
      LoanPurpose: 'Personal loan',
      LoanEligibleAmount: '',
      ExistingAdvance: '',
      AdvanceAmountRequested: '',
      AdvancePurpose: '',
      AdvanceEligibleAmount: '',
      RepaymentStartDate: '',
      RepaymentFrequency: '',
      DeductionAmount: '',
      HeaderInfo: {} as LoanAdvanceRecord['HeaderInfo'],
      LoanDetail: {
        existingLoan: '',
        loanAcquiredDate: '',
        installmentNumber: '',
        loanEndingDate: '',
        previousInstallmentAmount: '',
        previousLoanPurpose: '',
        loanAmount: String(amount),
        loanAmountDeductedTillNow: String(paid),
        loanBalance: String(balance),
        newLoanRequest: {
          purpose: 'Personal loan',
          loanAmountRequested: String(amount),
          installmentAmount: '',
          noOfInstallments: '',
          loanEndMonth: '',
          loanStartMonth: '',
          loanTenure: '',
          eligibleAmount: '',
        },
        remarks: '',
      },
      AdvanceDetail: {} as LoanAdvanceRecord['AdvanceDetail'],
      RepaymentSchedule: {} as LoanAdvanceRecord['RepaymentSchedule'],
    };
  }

  function createComponent(
    loans: LoanAdvanceRecord[],
    scheduleCache: Map<number, LoanScheduleData>,
  ): LoanAdvanceHistoryFormComponent {
    const component = Object.create(LoanAdvanceHistoryFormComponent.prototype) as LoanAdvanceHistoryFormComponent;
    Object.assign(component, {
      loanService: { loans: () => loans },
      scheduleCache,
      departmentFilter: '',
      employeeFilter: '',
      transactionTypeFilter: 'All Types',
      branchFilter: '',
      documentFromDate: '',
      documentToDate: '',
      scheduleMonth: '',
      scheduleFilterLoaded: true,
      searchText: '',
      sortColumn: 'DocumentNo',
      sortDirection: 'asc',
    });
    return component;
  }

  it('reuses the filtered and grouped rows until filter inputs change', () => {
    const records = [
      makeLoan(25, 'LA-00025', '2026-11-01', 110000, 30000, 80000),
      makeLoan(65, 'LA-00065', '2026-12-29', 20000, 0, 20000),
    ];
    const component = createComponent(records, new Map());
    const firstResult = component.filteredList;

    expect(component.filteredList).toBe(firstResult);

    component.searchText = 'LA-00065';
    expect(component.filteredList).not.toBe(firstResult);
    expect(component.filteredList).toHaveLength(1);
  });

  it('merges loans for the same employee when the earlier loan still has a balance on the later loan date', () => {
    const earlier = makeLoan(25, 'LA-00025', '2026-11-01', 110000, 30000, 50000);
    const later = makeLoan(65, 'LA-00065', '2026-12-29', 20000, 0, 20000);
    const scheduleCache = new Map<number, LoanScheduleData>([
      [25, {
        schedule: [
          { due_date: '2026-11-30', payroll_month: '2026-11', balance: 80000 },
          { due_date: '2026-12-31', payroll_month: '2026-12', balance: 50000 },
        ],
      } as LoanScheduleData],
      [65, { schedule: [] } as unknown as LoanScheduleData],
    ]);
    const component = createComponent([earlier, later], scheduleCache);

    expect(component.filteredList).toHaveLength(1);
    expect(component.filteredList[0].DocumentNo).toBe('LA-00025, LA-00065');
    expect(component.filteredList[0].LoanAmountRequested).toBe('130000');
    expect(component.filteredList[0].TotalPaidAmount).toBe('30000');
    expect(component.filteredList[0].RemainingBalance).toBe('70000');
  });

  it('merges a same-employee advance into the existing monthly schedule and carries balances forward', () => {
    const earlier = makeLoan(25, 'LA-00025', '2026-11-01', 105000, 30000, 75000);
    const later = makeLoan(65, 'LA-00065', '2026-12-01', 20000, 0, 0);
    later.RequestType = 'Salary Advance';
    later.LoanAmountRequested = '0';
    later.AdvanceAmountRequested = '20000';
    const payrollRow = (
      sr: number,
      payrollMonth: string,
      dueDate: string,
      installment: number,
      paid: number,
      balance: number,
      status: string,
      source: string,
      payrollProcessingId: number | null,
    ): LoanScheduleRow => ({
      sr,
      payroll_month: payrollMonth,
      due_date: dueDate,
      installment_amount: installment,
      paid_amount: paid,
      balance,
      status,
      source,
      payroll_processing_id: payrollProcessingId,
      override_type: null,
      override_amount: null,
      remarks: null,
      editable: false,
    });
    const scheduleCache = new Map<number, LoanScheduleData>([
      [25, {
        original_amount: 105000,
        total_paid_amount: 30000,
        remaining_balance: 75000,
        schedule: [
          payrollRow(1, '2026-11', '2026-12-29', 30000, 30000, 75000, 'Paid', 'payroll', 30),
          payrollRow(2, '2026-12', '2026-12-01', 30000, 0, 45000, 'Pending', 'scheduled', null),
          payrollRow(3, '2027-01', '2027-01-01', 30000, 0, 15000, 'Pending', 'scheduled', null),
          payrollRow(4, '2027-02', '2027-02-01', 15000, 0, 0, 'Pending', 'scheduled', null),
        ],
      } as LoanScheduleData],
      [65, {
        original_amount: 20000,
        total_paid_amount: 0,
        remaining_balance: 0,
        schedule: [
          payrollRow(1, '2026-12', '2026-12-01', 20000, 0, 0, 'Pending', 'scheduled', null),
        ],
      } as LoanScheduleData],
    ]);
    const component = createComponent([earlier, later], scheduleCache);
    const groupedRecord = component.filteredList[0];
    const groupedRecords = (groupedRecord as LoanAdvanceRecord & {
      groupedRecords: LoanAdvanceRecord[];
    }).groupedRecords;
    const merged = (
      component as unknown as {
        buildMergedScheduleData: (records: LoanAdvanceRecord[]) => LoanScheduleData;
      }
    ).buildMergedScheduleData(groupedRecords);

    expect(component.filteredList).toHaveLength(1);
    expect(component.getRequestType(groupedRecord)).toBe('Loan/Advance');
    expect(merged.schedule.map((row) => row.payroll_month)).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(merged.schedule.map((row) => row.opening_balance)).toEqual([
      105000,
      95000,
      45000,
      15000,
    ]);
    expect(merged.schedule.map((row) => row.installment_amount)).toEqual([
      30000,
      50000,
      30000,
      15000,
    ]);
    expect(merged.schedule.map((row) => row.paid_amount)).toEqual([30000, 0, 0, 0]);
    expect(merged.schedule.map((row) => row.balance)).toEqual([75000, 45000, 15000, 0]);
    expect(merged.schedule[0].payroll_processing_id).toBe(30);
  });

  it('totals requested amounts when multiple advances for an employee are grouped', () => {
    const firstAdvance = makeLoan(25, 'LA-00025', '2026-11-01', 20000, 0, 20000);
    firstAdvance.RequestType = 'Salary Advance';
    firstAdvance.LoanAmountRequested = '0';
    firstAdvance.AdvanceAmountRequested = '20000';
    const nextAdvance = makeLoan(65, 'LA-00065', '2026-12-01', 10000, 0, 10000);
    nextAdvance.RequestType = 'Salary Advance';
    nextAdvance.LoanAmountRequested = '0';
    nextAdvance.AdvanceAmountRequested = '10000';
    const component = createComponent([firstAdvance, nextAdvance], new Map());
    const groupedRecord = component.filteredList[0];

    expect(component.filteredList).toHaveLength(1);
    expect(component.getRequestType(groupedRecord)).toBe('Advance');
    expect(component.getRequestedAmount(groupedRecord)).toBe('30,000.00');
  });

  it('keeps loans separate when the earlier loan was settled before the later request', () => {
    const earlier = makeLoan(25, 'LA-00025', '2026-11-01', 110000, 110000, 0);
    const later = makeLoan(65, 'LA-00065', '2026-12-29', 20000, 0, 20000);
    const scheduleCache = new Map<number, LoanScheduleData>([
      [25, {
        schedule: [
          { due_date: '2026-12-01', payroll_month: '2026-12', balance: 0 },
        ],
      } as LoanScheduleData],
    ]);
    const component = createComponent([earlier, later], scheduleCache);

    expect(component.filteredList.map((record) => record.DocumentNo)).toEqual([
      'LA-00025',
      'LA-00065',
    ]);
  });

  it('does not merge open loans belonging to different employee codes', () => {
    const firstEmployee = makeLoan(25, 'LA-00025', '2026-11-01', 110000, 30000, 80000, '77');
    const secondEmployee = makeLoan(65, 'LA-00065', '2026-12-29', 20000, 0, 20000, '78');
    const component = createComponent([firstEmployee, secondEmployee], new Map());

    expect(component.filteredList).toHaveLength(2);
  });

  it('includes the later loan document date in the grouped schedule remarks', () => {
    const earlier = makeLoan(25, 'LA-00025', '2026-11-01', 110000, 30000, 50000);
    const later = makeLoan(65, 'LA-00065', '2026-12-29', 20000, 0, 20000);
    const component = createComponent([earlier, later], new Map());
    const groupedRecord = component.filteredList[0];
    Object.assign(component, {
      selectedGroupRecords: () => [earlier, later],
      selectedScheduleRow: () => null,
    });

    expect(component.getScheduleRemarks(groupedRecord)).toContain(
      'Additional loan added on 29-12-2026: LA-00065',
    );
  });

  it('adds a non-editable schedule entry on the later loan document date', () => {
    const earlier = makeLoan(25, 'LA-00025', '2026-11-01', 110000, 30000, 50000);
    const later = makeLoan(65, 'LA-00065', '2026-12-29', 20000, 0, 20000);
    const scheduleCache = new Map<number, LoanScheduleData>([
      [25, {
        remaining_balance: 50000,
        schedule: [
          {
            sr: 1,
            payroll_month: '2026-11',
            due_date: '2026-11-30',
            installment_amount: 30000,
            paid_amount: 30000,
            balance: 80000,
            status: 'Paid',
          },
        ],
      } as unknown as LoanScheduleData],
      [65, {
        remaining_balance: 20000,
        schedule: [],
      } as unknown as LoanScheduleData],
    ]);
    const component = createComponent([earlier, later], scheduleCache);
    const buildMergedScheduleData = (
      component as unknown as {
        buildMergedScheduleData: (records: LoanAdvanceRecord[]) => LoanScheduleData;
      }
    ).buildMergedScheduleData.bind(component);

    const addedLoanRow = buildMergedScheduleData([earlier, later]).schedule.find(
      (row) => row.due_date === '29-12-2026',
    );

    expect(addedLoanRow?.source).toBe('new_loan');
    expect(addedLoanRow?.editable).toBe(false);
    expect(addedLoanRow?.balance).toBe(100000);
    expect(addedLoanRow?.remarks).toContain('Additional loan added on 29-12-2026: LA-00065');
  });
});
