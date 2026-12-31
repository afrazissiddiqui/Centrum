// @vitest-environment jsdom
import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { publicApiUrl } from '../config/api.config';
import { AuthService } from './auth.service';
import { LoanAdvanceService } from './loan-advance.service';

describe('LoanAdvanceService previous loans', () => {
  let service: LoanAdvanceService;
  let httpMock: HttpTestingController;

  beforeAll(() => {
    TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        LoanAdvanceService,
        { provide: AuthService, useValue: { getSessionUser: () => null } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(LoanAdvanceService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  afterAll(() => {
    TestBed.resetTestEnvironment();
  });

  it('uses the requested loan amount when the previous-loan balance is zero', () => {
    service.fetchLoanAdvances().subscribe();
    httpMock.expectOne(publicApiUrl('loan-advance-list')).flush([
      {
        id: 1,
        headerInfo: { employeeID: 'Emp-000000003', employeeName: 'MATEEN' },
        loanDetail: {
          loanAmount: '0.00',
          loanAmountDeductedTillNow: '0.00',
          loanBalance: '0.00',
          newLoanRequest: {
            loanType: 'Personal Loan',
            loanAmountRequested: '10000',
          },
        },
        status: 'posted',
      },
    ]);

    expect(service.getPreviousLoans('Emp-000000003')).toEqual([
      {
        type: 'Personal Loan',
        amount: 10000,
        paid: 0,
        balance: 10000,
        status: 'posted',
      },
    ]);
  });

  it('falls back to the stored loan amount when the requested amount is missing', () => {
    service.fetchLoanAdvances().subscribe();
    httpMock.expectOne(publicApiUrl('loan-advance-list')).flush([
      {
        id: 2,
        headerInfo: { employeeID: 'Emp-000000003', employeeName: 'MATEEN' },
        loanDetail: {
          loanAmount: '5000',
          loanAmountDeductedTillNow: '1000',
          loanBalance: '4000',
          newLoanRequest: {},
        },
        status: 'active',
      },
    ]);

    expect(service.getPreviousLoans('Emp-000000003')).toMatchObject([
      { amount: 5000, paid: 1000, balance: 4000, status: 'active' },
    ]);
  });

  it('combines concurrent outstanding loans into a 30000 balance', () => {
    service.fetchLoanAdvances().subscribe();
    httpMock.expectOne(publicApiUrl('loan-advance-list')).flush([
      {
        id: 3,
        headerInfo: { employeeID: 'Emp-000000003' },
        loanDetail: {
          loanBalance: '10000',
          newLoanRequest: {
            loanType: 'Personal Loan',
            loanAmountRequested: '10000',
            loanStartMonth: '2026-01',
            loanEndMonth: '2026-12',
          },
        },
      },
      {
        id: 4,
        headerInfo: { employeeID: 'Emp-000000003' },
        loanDetail: {
          loanBalance: '20000',
          newLoanRequest: {
            loanType: 'Personal Loan',
            loanAmountRequested: '20000',
            loanStartMonth: '2026-03',
            loanEndMonth: '2027-02',
          },
        },
      },
    ]);

    const previousLoans = service.getPreviousLoans('Emp-000000003', '2026-06-15');
    expect(previousLoans.map((loan) => loan.balance)).toEqual([10000, 20000]);
    expect(previousLoans.reduce((total, loan) => total + loan.balance, 0)).toBe(30000);
  });

  it('combines only outstanding balances active on the new loan start date', () => {
    service.fetchLoanAdvances().subscribe();
    httpMock.expectOne(publicApiUrl('loan-advance-list')).flush([
      {
        id: 5,
        headerInfo: { employeeID: 'Emp-000000003' },
        loanDetail: {
          loanBalance: '6000',
          loanAmountDeductedTillNow: '4000',
          newLoanRequest: {
            loanType: 'Personal Loan',
            loanAmountRequested: '10000',
            loanStartMonth: '2026-01',
            loanEndMonth: '2026-12',
          },
        },
      },
      {
        id: 6,
        headerInfo: { employeeID: 'Emp-000000003' },
        loanDetail: {
          loanBalance: '20000',
          newLoanRequest: {
            loanType: 'Personal Loan',
            loanAmountRequested: '20000',
            loanStartMonth: '2026-03',
            loanEndMonth: '2027-02',
          },
        },
      },
      {
        id: 7,
        headerInfo: { employeeID: 'Emp-000000003' },
        loanDetail: {
          loanBalance: '1000',
          newLoanRequest: {
            loanAmountRequested: '1000',
            loanStartMonth: '2025-01',
            loanEndMonth: '2026-07',
          },
        },
      },
      {
        id: 8,
        headerInfo: { employeeID: 'Emp-000000003' },
        loanDetail: {
          loanBalance: '0',
          loanAmountDeductedTillNow: '5000',
          newLoanRequest: {
            loanAmountRequested: '5000',
            loanStartMonth: '2026-01',
            loanEndMonth: '2026-12',
          },
        },
      },
    ]);

    const previousLoans = service.getPreviousLoans('Emp-000000003', '2026-08-01');
    expect(previousLoans.map((loan) => loan.balance)).toEqual([6000, 20000]);
    expect(previousLoans.reduce((total, loan) => total + loan.balance, 0)).toBe(26000);
  });
});
