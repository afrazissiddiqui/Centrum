import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AlertService } from '../../../../../services/alert.service';
import { ApplicationFormRecord, ApplicationFormService } from '../../../../../services/application-form.service';
import {
  LoanAdvancePayload,
  LoanAdvanceRecord,
  LoanAdvanceService,
} from '../../../../../services/loan-advance.service';
import { formatApiErrorMessage } from '../../../../../utils/api-error.util';

interface LoanEmployee {
  code: string;
  name: string;
  department: string;
  designation: string;
}

interface PreviousLoan {
  type: string;
  amount: number;
  paid: number;
  balance: number;
  status: string;
}

@Component({
  selector: 'app-add-loan-advance',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './add-loan-advance.html',
  styleUrls: [
    '../../../Application-Form/create-job-requisition/create-job-requisition.css',
    './add-loan-advance.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddLoanAdvanceComponent implements OnInit {
  protected pageTitle = 'Add Loan/Advance';
  protected pageSubtitle = 'Apply for an employee loan and review existing loan balance.';

  protected readonly employees = signal<LoanEmployee[]>([]);
  protected readonly employeeCode = signal('');
  protected readonly employeeName = signal('');
  protected readonly department = signal('');
  protected readonly designation = signal('');
  protected readonly loanType = signal('');
  protected readonly loanAmount = signal('');
  protected readonly installmentAmount = signal('');
  protected readonly repaymentPeriod = computed(() => {
    const amount = this.toNumber(this.loanAmount());
    const installment = this.toNumber(this.installmentAmount());
    return amount > 0 && installment > 0 ? String(Math.ceil(amount / installment)) : '';
  });
  protected readonly startDate = signal('');
  protected readonly remarks = signal('');
  protected readonly previousLoans = signal<PreviousLoan[]>([]);
  protected readonly saving = signal(false);
  protected readonly isEditing = signal(false);

  protected readonly previousLoanBalance = computed(() =>
    this.previousLoans().reduce((total, loan) => total + loan.balance, 0),
  );

  private editingId: string | null = null;

  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly alertService: AlertService,
    private readonly loanAdvanceService: LoanAdvanceService,
    private readonly applicationFormService: ApplicationFormService,
  ) {}

  ngOnInit(): void {
    this.applicationFormService.fetchEmployeeProfiles().subscribe({
      next: () => {
        this.employees.set(
          this.applicationFormService
            .getApplicationRecords()
            .map((record) => this.mapEmployee(record))
            .filter((employee) => employee.code || employee.name),
        );
      },
    });

    this.loanAdvanceService.fetchLoanAdvances().subscribe();

    this.editingId = this.route.snapshot.paramMap.get('id');
    if (this.editingId) {
      this.isEditing.set(true);
      this.pageTitle = 'Update Loan/Advance';
      this.loadExistingRecord(this.editingId);
    }
  }

  protected back(): void {
    void this.router.navigateByUrl('/employee-action/loan-advance-form');
  }

  protected onEmployeeCodeChange(value: string): void {
    this.employeeCode.set(value);
    const employee = this.findEmployee(value, true);
    if (employee) {
      this.applyEmployee(employee);
    }
  }

  protected onEmployeeNameChange(value: string): void {
    this.employeeName.set(value);
    const employee = this.findEmployee(value, false);
    if (employee) {
      this.applyEmployee(employee);
    }
  }

  protected onLoanAmountInput(event: Event): void {
    this.loanAmount.set(this.getInputValue(event));
  }

  protected onInstallmentAmountInput(event: Event): void {
    this.installmentAmount.set(this.getInputValue(event));
  }

  protected clearForm(): void {
    this.employeeCode.set('');
    this.employeeName.set('');
    this.department.set('');
    this.designation.set('');
    this.loanType.set('');
    this.loanAmount.set('');
    this.installmentAmount.set('');
    this.startDate.set('');
    this.remarks.set('');
    this.previousLoans.set([]);
  }

  protected save(): void {
    this.submit(false);
  }

  protected submit(isSubmit = true): void {
    if (this.saving()) {
      return;
    }

    if (!this.employeeCode().trim() || !this.employeeName().trim() || !this.loanType().trim() || !this.loanAmount().trim()) {
      void this.alertService.warning('Required Fields', 'Please select an employee and enter the loan type and loan amount.');
      return;
    }

    const payload = this.buildPayload(isSubmit ? 'Submitted' : 'Saved');
    this.saving.set(true);

    const request = this.editingId
      ? this.loanAdvanceService.updateLoanAdvance(this.editingId, payload)
      : this.loanAdvanceService.submitLoanAdvance(payload);

    request.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: () => {
        void this.alertService.success(
          isSubmit ? 'Application Submitted' : 'Loan Saved',
          isSubmit ? 'The loan application was submitted successfully.' : 'The loan application was saved successfully.',
        );
      },
      error: (error: unknown) => {
        void this.alertService.error(
          'Save Failed',
          formatApiErrorMessage(error, 'Failed to save the loan application.'),
        );
      },
    });
  }

  protected formatAmount(value: number): string {
    return new Intl.NumberFormat('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }

  private mapEmployee(record: ApplicationFormRecord): LoanEmployee {
    return {
      code: record.EmployeeCode?.trim() || '',
      name: record.EmployeeName?.trim() || '',
      department: record.Department?.trim() || '',
      designation: record.Designation?.trim() || '',
    };
  }

  private findEmployee(value: string, byCode: boolean): LoanEmployee | undefined {
    const normalized = value.trim().toLowerCase();
    if (!normalized) {
      return undefined;
    }
    return this.employees().find((employee) =>
      byCode
        ? employee.code.trim().toLowerCase() === normalized
        : employee.name.trim().toLowerCase() === normalized,
    );
  }

  private applyEmployee(employee: LoanEmployee): void {
    this.employeeCode.set(employee.code);
    this.employeeName.set(employee.name);
    this.department.set(employee.department);
    this.designation.set(employee.designation);
    this.loadPreviousLoans();
  }

  private loadPreviousLoans(): void {
    const code = this.employeeCode().trim().toLowerCase();
    if (!code) {
      this.previousLoans.set([]);
      return;
    }

    const loans = this.loanAdvanceService.loans()
      .filter((loan) => String(loan.EmployeeID || '').trim().toLowerCase() === code)
      .map((loan) => {
        const amount = this.toNumber(
          loan.LoanDetail?.loanAmount ||
          loan.LoanAmountRequested ||
          loan.LoanDetail?.newLoanRequest?.loanAmountRequested,
        );
        const paid = this.toNumber(loan.LoanDetail?.loanAmountDeductedTillNow);
        const balance = this.toNumber(loan.LoanDetail?.loanBalance) || Math.max(amount - paid, 0);
        return {
          type: loan.LoanDetail?.newLoanRequest?.loanType || loan.LoanDetail?.previousLoanPurpose || 'Personal Loan',
          amount,
          paid,
          balance,
          status: loan.Status || 'Active',
        };
      })
      .filter((loan) => loan.amount > 0);

    this.previousLoans.set(loans);
  }

  private loadExistingRecord(id: string): void {
    const record = this.loanAdvanceService.findLoanById(id);
    if (record) {
      this.populateRecord(record);
    }
    this.loanAdvanceService.loadRecordForEdit(id).subscribe({
      next: (record) => {
        if (record) {
          this.populateRecord(record);
        }
      },
    });
  }

  private populateRecord(record: LoanAdvanceRecord): void {
    this.employeeCode.set(record.EmployeeID || record.HeaderInfo?.employeeID || '');
    this.employeeName.set(record.EmployeeName || record.HeaderInfo?.employeeName || '');
    this.department.set(record.Department || record.HeaderInfo?.department || '');
    this.designation.set(record.Designation || record.HeaderInfo?.designation || '');
    this.loanType.set(record.LoanDetail?.newLoanRequest?.loanType || 'Personal Loan');
    this.loanAmount.set(record.LoanAmountRequested || record.LoanDetail?.newLoanRequest?.loanAmountRequested || '');
    this.installmentAmount.set(
      record.LoanDetail?.newLoanRequest?.installmentAmount || record.LoanInstallmentAmount || '',
    );
    const recordedPeriod = record.NoOfInstallments || record.LoanDetail?.newLoanRequest?.noOfInstallments || '';
    if (!this.installmentAmount() && recordedPeriod) {
      const amount = this.toNumber(this.loanAmount());
      const months = this.toNumber(recordedPeriod);
      if (amount > 0 && months > 0) {
        this.installmentAmount.set(String(amount / months));
      }
    }
    this.startDate.set(record.LoanDetail?.newLoanRequest?.loanStartMonth || '');
    this.remarks.set(record.LoanDetail?.remarks || '');
    this.loadPreviousLoans();
  }

  private buildPayload(status: string): LoanAdvancePayload {
    const employee = this.employees().find((item) =>
      item.code.toLowerCase() === this.employeeCode().trim().toLowerCase(),
    );
    const months = this.repaymentPeriod().trim();
    const startDate = this.startDate().trim();

    return {
      headerInfo: {
        documentNo: '',
        employeeNature: '',
        department: this.department(),
        employeeID: this.employeeCode(),
        employmentType: '',
        designation: this.designation(),
        requestDate: '',
        employeeName: employee?.name || this.employeeName(),
        workGradeLevel: '',
        jobTitle: '',
        status,
        employeeCategory: '',
        reportingManager: '',
        location: '',
        joiningDate: '',
        yearsOfService: '',
        payrollMonth: '',
      },
      loanDetail: {
        existingLoan: this.previousLoans().length > 0 ? 'Yes' : 'No',
        loanAcquiredDate: '',
        installmentNumber: '',
        loanEndingDate: '',
        previousInstallmentAmount: '',
        previousLoanPurpose: this.previousLoans().map((loan) => loan.type).join(', '),
        loanAmount: this.formatAmount(this.previousLoanBalance()),
        loanAmountDeductedTillNow: this.formatAmount(
          this.previousLoans().reduce((total, loan) => total + loan.paid, 0),
        ),
        loanBalance: this.formatAmount(this.previousLoanBalance()),
        newLoanRequest: {
          purpose: this.remarks(),
          loanType: this.loanType(),
          loanAmountRequested: this.loanAmount(),
          installmentAmount: this.installmentAmount(),
          noOfInstallments: months,
          loanEndMonth: '',
          loanStartMonth: startDate,
          loanTenure: months,
          eligibleAmount: this.loanAmount(),
        },
        remarks: this.remarks(),
      },
      advanceDetail: {
        existingAdvance: 'No',
        advanceAcquiredDate: '',
        advanceEligibleAmount: '',
        previousAdvancePurpose: '',
        advanceRemarks: '',
        advanceAmount: '',
        advanceAmountToBeDeductedThisMonth: '',
        advanceBalance: '',
        newAdvanceRequest: {
          purpose: '',
          advanceAmountEligible: '',
          advanceAmountRequested: '',
        },
      },
      repaymentSchedule: {
        loanAmount: this.loanAmount(),
        tenure: months,
        installmentAmount: this.installmentAmount(),
        schedule: [],
        remarks: this.remarks(),
        repaymentStartDate: startDate,
        repaymentFrequency: 'Monthly',
        deductionAmount: this.installmentAmount(),
      },
    };
  }

  private toNumber(value: unknown): number {
    const parsed = Number.parseFloat(String(value ?? '').replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private getInputValue(event: Event): string {
    const target = event.currentTarget;
    if (!(target instanceof HTMLInputElement)) {
      throw new TypeError('Loan amount fields must be input elements.');
    }
    return target.value;
  }

}
