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
