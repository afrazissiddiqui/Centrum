import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { AddLoanAdvanceComponent } from './add-loan-advance';

describe('AddLoanAdvanceComponent employee mapping', () => {
  it('resolves the selected employee branch for display', () => {
    const component = Object.create(AddLoanAdvanceComponent.prototype) as any;

    const employee = component.mapEmployee({
      EmployeeCode: 'EMP-047',
      EmployeeName: 'Example Employee',
      Department: 'Finance',
      Designation: 'Analyst',
      Branch: '1',
    });

    expect(employee.branch).toBe('DHA');
  });
});

describe('AddLoanAdvanceComponent payload', () => {
  it('sends prior loan amounts without thousands separators', () => {
    const component = Object.create(AddLoanAdvanceComponent.prototype) as any;
    Object.assign(component, {
      employees: () => [{ code: 'EMP-047', name: 'Example Employee' }],
      employeeCode: () => 'EMP-047',
      employeeName: () => 'Example Employee',
      department: () => 'Finance',
      designation: () => 'Analyst',
      previousLoans: () => [{ type: 'Salary Advance', amount: 12000, paid: 0, balance: 12000, status: 'active' }],
      previousLoanBalance: () => 12000,
      repaymentPeriod: () => '1',
      startDate: () => '',
      loanType: () => 'Salary Advance',
      loanAmount: () => '13000',
      installmentAmount: () => '13000',
      remarks: () => '',
    });

    const payload = component.buildPayload('Submitted');

    expect(payload.loanDetail.loanAmount).toBe('12000.00');
    expect(payload.loanDetail.loanBalance).toBe('12000.00');
    expect(payload.loanDetail.loanAmountDeductedTillNow).toBe('0.00');
  });

  it('sends the combined outstanding balance from active previous loans', () => {
    const component = Object.create(AddLoanAdvanceComponent.prototype) as any;
    Object.assign(component, {
      employees: () => [{ code: 'EMP-047', name: 'Example Employee' }],
      employeeCode: () => 'EMP-047',
      employeeName: () => 'Example Employee',
      department: () => 'Finance',
      designation: () => 'Analyst',
      previousLoans: () => [
        { type: 'Personal Loan', amount: 10000, paid: 4000, balance: 6000, status: 'active' },
        { type: 'Personal Loan', amount: 20000, paid: 0, balance: 20000, status: 'active' },
      ],
      previousLoanBalance: () => 26000,
      repaymentPeriod: () => '2',
      startDate: () => '2026-08-01',
      loanType: () => 'Personal Loan',
      loanAmount: () => '5000',
      installmentAmount: () => '2500',
      remarks: () => '',
    });

    const payload = component.buildPayload('Submitted');

    expect(payload.loanDetail.loanAmount).toBe('26000.00');
    expect(payload.loanDetail.loanBalance).toBe('26000.00');
    expect(payload.loanDetail.loanAmountDeductedTillNow).toBe('4000.00');
    expect(payload.loanDetail.newLoanRequest.loanAmountRequested).toBe('5000');
  });
});
