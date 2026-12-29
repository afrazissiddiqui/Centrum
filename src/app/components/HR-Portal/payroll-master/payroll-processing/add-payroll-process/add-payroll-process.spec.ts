import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AddPayrollProcessComponent } from './add-payroll-process';
import { AHCP_API_BASE_URL, publicApiUrl } from '../../../../../config/api.config';
import { ApplicationFormRecord, ApplicationFormService } from '../../../../../services/application-form.service';
import { AlertService } from '../../../../../services/alert.service';
import { AuthService } from '../../../../../services/auth.service';
import { AttendanceManagementService } from '../../../../../services/attendance-management.service';
import { LoanAdvanceService } from '../../../../../services/loan-advance.service';
import { PayrollProcessingService } from '../../../../../services/payroll-processing.service';
import {
  computeBasicSalary,
  computeGratuity,
  computeGrossSalaryPayable,
  computeGrossSalaryBreakdown,
  computeAdvanceBalance,
  computeMedicalAllowance,
  computeNetPaid,
  computeNetPayable,
  computeOvertimeAmount,
  computeOvertimeRate,
  computePayableAmount,
  computePayrollCounting,
  computeRatePerDay,
} from '../../payroll-setup/payroll-setup.service';
import { PayrollSetupService } from '../../payroll-setup/payroll-setup.service';
import { sumSubmittedOvertimeHours } from '../payroll-overtime.util';
import { selectPayrollEmployeesForSubmission } from '../payroll-employee-selection.util';

describe('AddPayrollProcessComponent profile mapping', () => {
  it('keeps saved payroll rows visible in edit mode when the saved branch is selected', () => {
    TestBed.configureTestingModule({
      imports: [AddPayrollProcessComponent],
      providers: [
        { provide: HttpClient, useValue: {} },
        { provide: ApplicationFormService, useValue: {} },
        { provide: AlertService, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: AttendanceManagementService, useValue: {} },
        { provide: LoanAdvanceService, useValue: {} },
        { provide: PayrollSetupService, useValue: { minimumWage: signal(0) } },
        { provide: PayrollProcessingService, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: ActivatedRoute, useValue: {} },
      ],
    });

    const component = TestBed.createComponent(AddPayrollProcessComponent).componentInstance;
    const employee: ApplicationFormRecord = {
      EmployeeCode: 'EMP-001',
      EmployeeName: 'Example Employee',
      Department: 'Finance',
      EmployeeNature: '',
      Designation: 'Accountant',
      ReportingManager: '',
      EmploymentType: '',
      EmploymentStatus: '',
      EmploymentCategory: '',
      status: '',
      apiId: 'EMP-001',
    };

    component.editingPayrollId.set('42');
    component.selectedBranch.set('DHA');
    component.employeeSummaries.set([employee]);

    expect(component.filteredEmployeeSummaries()).toEqual([employee]);
  });

  it('loads commission for the selected payroll period and applies it to employee rows', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    const get = vi.fn(() =>
      of({
        status: true,
        period: '2026-11',
        total_payable: 2012324.1,
        data: [
          {
            employee_id: 2,
            employee_code: '6',
            employee_name: 'Employee Six',
            branch: 'Johar Town',
            total_commission: 339288.75,
            batch_ids: ['REG-1'],
          },
        ],
      }),
    );
    Object.assign(component, {
      http: { get },
      selectedYear: () => 2026,
      selectedMonth: () => 11,
      commissionRequestVersion: 0,
      payrollCommissionByEmployee: new Map(),
      rowCache: signal(
        new Map([
          [
            '1',
            {
              apiId: '6',
              employeeCode: '6',
              commission: 0,
            },
          ],
        ]),
      ),
      recalculateRow: (row: unknown) => row,
      alertService: { error: vi.fn() },
      cdr: { markForCheck: vi.fn() },
    });

    component.loadPayrollCommissions();

    expect(get).toHaveBeenCalledWith(
      publicApiUrl(
        'commission-payable-for-payroll?period=2026-11',
        AHCP_API_BASE_URL,
      ),
    );
    expect(component.rowCache().get('1').commission).toBe(339288.75);
  });

  it('submits payroll with processedBy 0 when no session user ID is available', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    const addPayrollProcessing = vi.fn(() => of({}));
    Object.assign(component, {
      authService: { getSessionUser: () => null },
      loggedInUserId: () => '—',
      saving: { set: vi.fn() },
      editingPayrollId: () => null,
      existingPayrollRecord: () => null,
      payrollProcessingService: { addPayrollProcessing },
      buildPayload: (_rows: unknown, processedBy: number) => ({ header: { processedBy } }),
      alertService: { success: vi.fn() },
      router: { navigateByUrl: vi.fn() },
    });

    component.submitPayrollRows([]);

    expect(addPayrollProcessing).toHaveBeenCalledWith({ header: { processedBy: 0 } });
  });

  it('updates the existing payroll and retains its processedBy when no session user ID is available', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    const updatePayrollProcessing = vi.fn(() => of({}));
    Object.assign(component, {
      authService: { getSessionUser: () => null },
      loggedInUserId: () => '—',
      editingPayrollId: () => '12',
      existingPayrollRecord: () => ({ Header: { processedBy: 7 } }),
      saving: { set: vi.fn() },
      payrollProcessingService: { updatePayrollProcessing },
      buildPayload: (_rows: unknown, processedBy: number) => ({ header: { processedBy } }),
      alertService: { success: vi.fn() },
      back: vi.fn(),
    });

    component.submitPayrollRows([]);

    expect(updatePayrollProcessing).toHaveBeenCalledWith('12', { header: { processedBy: 7 } });
  });

  it('submits the visible Advance value in the saved payroll advance field', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    Object.assign(component, {
      monthOptions: [{ value: 1, label: 'January' }],
      selectedMonth: () => 1,
      selectedYear: () => 2026,
      remarks: () => '',
      selectedBranch: () => 'DHA',
      existingPayrollRecord: () => null,
      branchOptions: [{ code: 'DHA', name: 'DHA' }],
      getSelectedPayrollMonth: () => '2026-01',
      ratePerDayForRow: () => 0,
      absentAmountForRow: () => 0,
      grossPayableForRow: () => 0,
      paymentForEwdForRow: () => 0,
      netPayableAfterTaxForRow: () => 0,
      netPaidForRow: () => 0,
    });

    const payload = component.buildPayload([{ loanAdvForm: 5000, loanAdjustment: 0 }], 1);

    expect(payload.details[0].advance).toBe(5000);
    expect(payload.details[0].loanAdvForm).toBe(5000);
  });

  it('uses loan history values for Advance and Deductions, with profile fallbacks', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    Object.assign(component, {
      parseAmount: (value: string | number) => Number(value) || 0,
      applicationFormService: { formatFuelLimitForForm: () => '' },
      overtimeRecords: () => [],
      getSelectedPayrollMonth: () => '2026-11',
      payrollCommissionByEmployee: new Map(),
      resolveLastMonthGrossSalary: () => 0,
      isYesFlag: () => false,
      resolvePayrollOriginalAmount: () => 0,
      resolvePayrollLoanAdjustment: () => 0,
      resolvePayrollAdvanceDeduction: () => 1200,
      approvalForEmployee: () => false,
      recalculateRow: (row: unknown) => row,
    });

    const record = {
      EmployeeCode: 'EMP-001',
      EmployeeName: 'Test Employee',
      Department: 'HR',
      EmployeeNature: '',
      Designation: '',
      ReportingManager: '',
      EmploymentType: '',
      EmploymentStatus: '',
      EmploymentCategory: '',
      status: '',
      apiId: '1',
      detail: {
        personalInfo: { costCenter: '', designation: '', branchLocation: '', workGradeLevel: '' },
        requisition: { costCenter: '' },
        loginDetails: { userId: '' },
        remuneration: {
          basicSalary: '50000',
          paymentMode: 'Bank',
          cashSalaryPercentage: '0',
          taxPercentage: '100',
          advancePercentAllowed: '10000.00',
          maximumLoanCapacity: '25000.00',
          childBenefit: '4500.75',
          fuelLimit: '',
          fuelAllowances: '',
          mobileAllowances: '',
          carAllowances: '',
          otherAllowances: '',
          dateOfJoining: '',
          overTimeApplicable: '1',
          allowancesApplicable: '',
          eobiApplicable: '125.5',
          providentApplicable: '',
          totalLeaves: '',
        },
      },
    } as unknown as ApplicationFormRecord;

    const row = component.mapRecordToRow(record);

    expect(row.loanAdvForm).toBe(10000);
    expect(row.deductions).toBe(1200);
    expect(row.childBenefits).toBe(4500.75);
    expect(row.rateExtraDay).toBe(125.5);
    expect(row.extraWorkingDay).toBe(1);

    component.resolvePayrollOriginalAmount = () => 12500;
    component.resolvePayrollLoanAdjustment = () => 2500;
    const rowWithLoanHistory = component.mapRecordToRow(record);

    expect(rowWithLoanHistory.loanAdvForm).toBe(12500);
    expect(rowWithLoanHistory.deductions).toBe(2500);
  });

  it('resolves the original loan amount instead of a zero previous-loan balance', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    const loanRecord = {
      Id: 1,
      LoanDetail: {
        loanAmount: '0.00',
        newLoanRequest: { loanAmountRequested: '10000' },
      },
      LoanAmountRequested: '10000',
      AdvanceDetail: { advanceAmount: '', newAdvanceRequest: { advanceAmountRequested: '' } },
      AdvanceAmountRequested: '',
      RepaymentSchedule: { loanAmount: '10000' },
    };
    Object.assign(component, {
      findLoanAdvanceRecord: (_code: string, salaryAdvance: boolean) =>
        salaryAdvance ? undefined : loanRecord,
      parseAmount: (value: string | number) => Number(value) || 0,
    });

    expect(component.resolvePayrollOriginalAmount('Emp-000000003')).toBe(10000);
  });

  it('matches loan history by employee code when another employee has the same name', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    const records = [
      {
        Id: 2,
        EmployeeID: 'EMP-002',
        EmployeeName: 'Alex Smith',
        PayrollMonth: '2026-11',
        LoanDetail: {
          existingLoan: '',
          loanAmount: '',
          loanAmountDeductedTillNow: '',
          newLoanRequest: { loanAmountRequested: '20000', installmentAmount: '' },
        },
        AdvanceDetail: { existingAdvance: '', advanceAmount: '', advanceAmountToBeDeductedThisMonth: '', newAdvanceRequest: { advanceAmountRequested: '' } },
        LoanAmountRequested: '20000',
        LoanInstallmentAmount: '',
        RepaymentSchedule: { loanAmount: '', installmentAmount: '', deductionAmount: '' },
        HeaderInfo: { employeeID: 'EMP-002', employeeName: 'Alex Smith', payrollMonth: '2026-11' },
      },
      {
        Id: 1,
        EmployeeID: 'EMP-001',
        EmployeeName: 'Alex Smith',
        PayrollMonth: '2026-11',
        LoanDetail: {
          existingLoan: '',
          loanAmount: '',
          loanAmountDeductedTillNow: '',
          newLoanRequest: { loanAmountRequested: '10000', installmentAmount: '' },
        },
        AdvanceDetail: { existingAdvance: '', advanceAmount: '', advanceAmountToBeDeductedThisMonth: '', newAdvanceRequest: { advanceAmountRequested: '' } },
        LoanAmountRequested: '10000',
        LoanInstallmentAmount: '',
        RepaymentSchedule: { loanAmount: '', installmentAmount: '', deductionAmount: '' },
        HeaderInfo: { employeeID: 'EMP-001', employeeName: 'Alex Smith', payrollMonth: '2026-11' },
      },
    ];
    Object.assign(component, {
      loanAdvanceService: { loans: () => records },
      selectedYear: () => 2026,
      selectedMonth: () => 11,
    });

    expect(component.findLoanAdvanceRecord('EMP-001', false)?.Id).toBe(1);
  });
});

describe('employee information panel resize', () => {
  it('resizes the employee panel by pointer drag within the available width', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    const layout = {
      clientWidth: 1000,
      getBoundingClientRect: () => ({ left: 100 }),
    };
    const setPointerCapture = vi.fn();
    Object.assign(component, {
      employeeInfoPanelWidth: { set: vi.fn(), update: vi.fn() },
      tableLayout: () => ({ nativeElement: layout }),
    });

    component.onEmployeeInfoResizePointerDown({
      currentTarget: { setPointerCapture },
      pointerId: 1,
      preventDefault: vi.fn(),
    });
    component.onEmployeeInfoResizePointerMove({ clientX: 450 });

    expect(setPointerCapture).toHaveBeenCalledWith(1);
    expect(component.employeeInfoPanelWidth.set).toHaveBeenCalledWith(350);
  });

  it('supports keyboard resizing and clamps the minimum panel width', () => {
    const component = Object.create(AddPayrollProcessComponent.prototype) as any;
    let width = 205;
    Object.assign(component, {
      employeeInfoPanelWidth: {
        update: (update: (current: number) => number) => {
          width = update(width);
        },
      },
      tableLayout: () => ({ nativeElement: { clientWidth: 1000 } }),
    });
    const preventDefault = vi.fn();

    component.onEmployeeInfoResizeKeydown({ key: 'ArrowLeft', preventDefault });

    expect(width).toBe(200);
    expect(preventDefault).toHaveBeenCalled();
  });
});

describe('computeOvertimeRate', () => {
  it('calculates the hourly rate by dividing gross salary by 26 days and 8 hours', () => {
    expect(computeOvertimeRate(30000)).toBe(144.23);
  });

  it('returns zero for non-positive gross salary', () => {
    expect(computeOvertimeRate(0)).toBe(0);
    expect(computeOvertimeRate(-30000)).toBe(0);
  });

  it('calculates overtime pay from the hourly rate and overtime hours', () => {
    expect(computeOvertimeAmount(computeOvertimeRate(30000), 5)).toBe(721.15);
  });
});

describe('computeRatePerDay', () => {
  it('divides gross salary by 30', () => {
    expect(computeRatePerDay(90000)).toBe(3000);
  });
});

describe('sumSubmittedOvertimeHours', () => {
  it('sums only submitted hours for the selected employee and payroll month', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          overtime_hours: 2.5,
          flag: '1',
        },
      },
      {
        id: '2',
        values: {
          employeeCode: 'emp-001',
          overtimeDate: '2026-10-15',
          overtimeHours: '1.5',
          flag: 1,
        },
      },
      {
        id: '3',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-09-30',
          overtime_hours: 8,
          flag: '1',
        },
      },
      {
        id: '4',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-20',
          overtime_hours: 4,
          flag: '0',
        },
      },
      {
        id: '5',
        values: {
          employee_code: 'EMP-002',
          overtime_date: '2026-10-20',
          overtime_hours: 7,
          flag: '1',
        },
      },
    ];

    expect(sumSubmittedOvertimeHours(records, ['EMP-001'], '2026-10')).toBe(4);
  });
});

describe('selectPayrollEmployeesForSubmission', () => {
  it('submits all employees when none are approved', () => {
    const employees = [
      { id: 1, approved: false },
      { id: 2, approved: false },
    ];

    expect(selectPayrollEmployeesForSubmission(employees, (employee) => employee.approved))
      .toEqual(employees);
  });

  it('submits only approved employees when at least one is approved', () => {
    const employees = [
      { id: 1, approved: true },
      { id: 2, approved: false },
    ];

    expect(selectPayrollEmployeesForSubmission(employees, (employee) => employee.approved))
      .toEqual([employees[0]]);
  });
});

describe('computeGrossSalaryBreakdown', () => {
  it('splits hybrid salary between cash and bank based on percentages', () => {
    const result = computeGrossSalaryBreakdown(100000, 'Hybrid', 40, 60);

    expect(result.grossSalaryInCash).toBe(40000);
    expect(result.grossSalaryInBank).toBe(60000);
  });

  it('treats cash-only and bank-only payroll as full allocation to one side', () => {
    expect(computeGrossSalaryBreakdown(100000, 'Cash', '', '')).toEqual({
      grossSalaryInCash: 100000,
      grossSalaryInBank: 0,
    });

    expect(computeGrossSalaryBreakdown(100000, 'Bank', '', '')).toEqual({
      grossSalaryInCash: 0,
      grossSalaryInBank: 100000,
    });

    expect(computeGrossSalaryBreakdown(100000, 'Bank Salary', '', '')).toEqual({
      grossSalaryInCash: 0,
      grossSalaryInBank: 100000,
    });

    expect(computeGrossSalaryBreakdown(100000, 'Cash Salary', '', '')).toEqual({
      grossSalaryInCash: 100000,
      grossSalaryInBank: 0,
    });
  });

  it('derives basic salary as gross salary in bank divided by 110 times 100', () => {
    const bankGross = computeGrossSalaryBreakdown(15000, 'Bank', '', '').grossSalaryInBank;
    expect(computeBasicSalary(bankGross)).toBeCloseTo((bankGross / 110) * 100, 2);
  });

  it('derives medical allowance as gross salary in bank divided by 110 times 10', () => {
    const bankGross = computeGrossSalaryBreakdown(15000, 'Bank', '', '').grossSalaryInBank;
    const medicalAllowance = computeMedicalAllowance(bankGross);

    expect(medicalAllowance).toBeCloseTo(1363.64, 2);
  });

  it('uses bank gross rather than total hybrid gross for medical allowance', () => {
    const breakdown = computeGrossSalaryBreakdown(1092000, 'Hybrid', 50, 50);

    expect(breakdown.grossSalaryInBank).toBe(546000);
    expect(computeMedicalAllowance(breakdown.grossSalaryInBank)).toBeCloseTo(49636.36, 2);
    expect(computeMedicalAllowance(1092000)).toBeCloseTo(99272.73, 2);
  });

  it('uses the bank gross for basic salary regardless of the payment mode', () => {
    for (const [mode, cashPercentage, bankPercentage] of [
      ['Bank', '', ''],
      ['Cash', '', ''],
      ['Hybrid', 40, 60],
    ] as const) {
      const breakdown = computeGrossSalaryBreakdown(
        100000,
        mode,
        cashPercentage,
        bankPercentage,
      );

      expect(computeBasicSalary(breakdown.grossSalaryInBank)).toBeCloseTo(
        (breakdown.grossSalaryInBank / 110) * 100,
        2,
      );
    }
  });

  it('uses bank gross as the gratuity calculation base', () => {
    const breakdown = computeGrossSalaryBreakdown(1092000, 'Hybrid', 50, 50);
    const asOf = new Date('2025-01-01T00:00:00');

    expect(computeGratuity(breakdown.grossSalaryInBank, '2024-01-01', asOf)).toBeCloseTo(45500, 2);
    expect(computeGratuity(1092000, '2024-01-01', asOf)).toBeCloseTo(91000, 2);
  });
});

describe('computeNetPayable', () => {
  it('calculates gross payable without medical allowance in earnings', () => {
    expect(
      computeNetPayable({
        basicSalary: 100000,
        medicalAllowance: 10000,
        fuelAllowance: 5000,
        mobileAllowance: 2000,
        carAllowance: 3000,
        otherAllowances: 1000,
        bonus: 4000,
        overtime: 6000,
        providentFund: 8000,
        eobi: 1000,
        arrears: 7000,
        gratuity: 2500,
        loanInstallment: 3000,
        otherDeductions: 1500,
      }),
    ).toBe(117000);
  });
});

describe('computeGrossSalaryPayable', () => {
  it('adds the requested earnings and deducts employee contributions and adjustments', () => {
    expect(
      computeGrossSalaryPayable({
        grossSalaryInBank: 100000,
        childBenefits: 0,
        fuelAllowance: 5000,
        mobileAllowance: 2000,
        carAllowance: 3000,
        otherAllowances: 1000,
        bonus: 4000,
        overtime: 6000,
        arrears: 7000,
        providentFund: 8000,
        eobiEmployee: 1000,
        loanDeduction: 3000,
        advanceDeduction: 1500,
        lateAttendanceDeduction: 500,
      }),
    ).toBe(114000);
  });

  it('rounds to two decimals and does not return a negative payable', () => {
    const amounts = {
      grossSalaryInBank: 100.127,
      childBenefits: 0,
      fuelAllowance: 0,
      mobileAllowance: 0,
      carAllowance: 0,
      otherAllowances: 0,
      bonus: 0,
      overtime: 0,
      arrears: 0,
      providentFund: 0,
      eobiEmployee: 0,
      loanDeduction: 0,
      advanceDeduction: 0,
      lateAttendanceDeduction: 0,
    };
    expect(computeGrossSalaryPayable(amounts)).toBe(100.13);
    expect(computeGrossSalaryPayable({ ...amounts, providentFund: 200 })).toBe(0);
  });

  it('includes child benefits in payable earnings', () => {
    expect(
      computeGrossSalaryPayable({
        grossSalaryInBank: 1000,
        childBenefits: 250,
        fuelAllowance: 0,
        mobileAllowance: 0,
        carAllowance: 0,
        otherAllowances: 0,
        bonus: 0,
        overtime: 0,
        arrears: 0,
        providentFund: 0,
        eobiEmployee: 0,
        loanDeduction: 0,
        advanceDeduction: 0,
        lateAttendanceDeduction: 0,
      }),
    ).toBe(1250);
  });

  it('includes commission in payable earnings', () => {
    expect(
      computeGrossSalaryPayable({
        grossSalaryInBank: 1000,
        childBenefits: 0,
        commission: 300,
        fuelAllowance: 0,
        mobileAllowance: 0,
        carAllowance: 0,
        otherAllowances: 0,
        bonus: 0,
        overtime: 0,
        arrears: 0,
        providentFund: 0,
        eobiEmployee: 0,
        loanDeduction: 0,
        advanceDeduction: 0,
        lateAttendanceDeduction: 0,
      }),
    ).toBe(1300);
  });
});

describe('computePayableAmount', () => {
  it('subtracts the absent amount from gross salary', () => {
    expect(computePayableAmount(80000, 5000)).toBe(75000);
  });
});

describe('computeNetPaid', () => {
  it('subtracts deductions and adds EWD payment and child benefits to payable amount', () => {
    expect(computeNetPaid(75000, 5000, 1200, 250)).toBe(71450);
  });

  it('rounds net paid to two decimal places', () => {
    expect(computeNetPaid(1000.125, 10.001, 25.555, 5.005)).toBe(1020.68);
  });
});

describe('computePayrollCounting', () => {
  it('rounds net paid down when the last digit is five or less', () => {
    expect(computePayrollCounting(12345)).toBe(12340);
    expect(computePayrollCounting(12345.01)).toBe(12350);
  });

  it('rounds net paid up when the last digit is greater than five', () => {
    expect(computePayrollCounting(12346)).toBe(12350);
  });

  it('uses Excel MOD behavior for negative values', () => {
    expect(computePayrollCounting(-14)).toBe(-10);
    expect(computePayrollCounting(-16)).toBe(-20);
  });
});

describe('computeAdvanceBalance', () => {
  it('subtracts the entered deduction from the advance and allows a negative balance', () => {
    expect(computeAdvanceBalance(10000, 2500)).toBe(7500);
    expect(computeAdvanceBalance(1000, 1500)).toBe(-500);
  });

  it('does not return a negative payable amount', () => {
    expect(computePayableAmount(5000, 8000)).toBe(0);
  });
});
