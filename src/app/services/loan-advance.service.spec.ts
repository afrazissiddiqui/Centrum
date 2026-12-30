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

  it('sums separate loan requests for the same employee without reusing the prior-loan balance', () => {
    service.fetchLoanAdvances().subscribe();
    httpMock.expectOne(publicApiUrl('loan-advance-list')).flush([
      {
        id: 1,
        headerInfo: { employeeID: 'USER-1' },
        loanDetail: {
          newLoanRequest: { loanType: 'Personal Loan', loanAmountRequested: '10000' },
        },
        status: 'active',
      },
      {
        id: 2,
        headerInfo: { employeeID: 'USER-1' },
        loanDetail: {
          loanAmount: '10000',
          loanBalance: '10000',
          loanAmountDeductedTillNow: '0',
          newLoanRequest: { loanType: 'Personal Loan', loanAmountRequested: '20000' },
        },
        status: 'active',
      },
    ]);

    expect(
      service.getPreviousLoans('user-1').reduce((total, loan) => total + loan.balance, 0),
    ).toBe(30000);
  });

  it('subtracts payments from the matching loan before summing the employee balance', () => {
    service.fetchLoanAdvances().subscribe();
    httpMock.expectOne(publicApiUrl('loan-advance-list')).flush([
      {
        id: 1,
        headerInfo: { employeeID: 'USER-1' },
        loanDetail: {
          loanAmount: '0',
          loanAmountDeductedTillNow: '4000',
          loanBalance: '6000',
          existingLoan: 'No',
          newLoanRequest: { loanType: 'Personal Loan', loanAmountRequested: '10000' },
        },
        status: 'active',
      },
      {
        id: 2,
        headerInfo: { employeeID: 'USER-1' },
        loanDetail: {
          existingLoan: 'Yes',
          loanAmount: '6000',
          loanBalance: '6000',
          loanAmountDeductedTillNow: '4000',
          newLoanRequest: { loanType: 'Personal Loan', loanAmountRequested: '20000' },
        },
        status: 'active',
      },
    ]);

    expect(
      service.getPreviousLoans('USER-1').reduce((total, loan) => total + loan.balance, 0),
    ).toBe(26000);
  });
});
