import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AlertService } from '../../../../../services/alert.service';
import { ApplicationFormRecord, ApplicationFormService } from '../../../../../services/application-form.service';
import {
  LoanAdvancePayload,
  LoanAdvancePreviousLoan,
  LoanAdvanceRecord,
  LoanAdvanceService,
} from '../../../../../services/loan-advance.service';
import { formatApiErrorMessage } from '../../../../../utils/api-error.util';
import { formatBranchNameForDisplay } from '../../../../../utils/branch-name.util';

interface LoanEmployee {
  code: string;
  name: string;
  department: string;
  designation: string;
  branch: string;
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
  protected readonly employeeBranch = signal('');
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
  protected readonly previousLoans = signal<LoanAdvancePreviousLoan[]>([]);
  protected readonly saving = signal(false);
  protected readonly isEditing = signal(false);

  protected readonly previousLoanBalance = computed(() =>
    this.previousLoans().reduce((total, loan) => total + loan.balance, 0),
  );
  protected readonly totalLoanBalanceAfterRequest = computed(() =>
    this.previousLoanBalance() + this.toNumber(this.loanAmount()),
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
        const selectedEmployee = this.findEmployee(this.employeeCode(), true);
        if (selectedEmployee && !this.employeeBranch()) {
          this.employeeBranch.set(selectedEmployee.branch);
        }
      },
    });

    this.loanAdvanceService.fetchLoanAdvances().subscribe({
      next: () => this.loadPreviousLoans(),
      error: (error: unknown) => {
        this.alertService.error(
          'Previous Loans Load Failed',
          formatApiErrorMessage(error, 'Failed to load previous loan information.'),
        );
      },
    });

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

  protected onStartDateChange(value: string): void {
    this.startDate.set(value);
    this.loadPreviousLoans();
  }

  protected clearForm(): void {
    this.employeeCode.set('');
    this.employeeName.set('');
    this.employeeBranch.set('');
    this.department.set('');
    this.designation.set('');
    this.loanType.set('');
    this.loanAmount.set('');
    this.installmentAmount.set('');
    this.startDate.set('');
    this.remarks.set('');
    this.previousLoans.set([]);
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }

    if (!this.employeeCode().trim() || !this.employeeName().trim() || !this.loanType().trim() || !this.loanAmount().trim()) {
      void this.alertService.warning('Required Fields', 'Please select an employee and enter the loan type and loan amount.');
      return;
    }

    const payload = this.buildPayload('Submitted');
    this.saving.set(true);

    const request = this.editingId
      ? this.loanAdvanceService.updateLoanAdvance(this.editingId, payload)
      : this.loanAdvanceService.submitLoanAdvance(payload);

    request.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: () => {
        void this.alertService.success(
          'Application Submitted',
          'The loan application was submitted successfully.',
        );
      },
      error: (error: unknown) => {
        void this.alertService.error(
          'Submit Failed',
          formatApiErrorMessage(error, 'Failed to submit the loan application.'),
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
      branch: formatBranchNameForDisplay(
        record.Branch || record.detail?.personalInfo.branchLocation || '',
      ),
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
    this.employeeBranch.set(employee.branch);
    this.department.set(employee.department);
    this.designation.set(employee.designation);
    this.loadPreviousLoans();
  }

  private loadPreviousLoans(): void {
    this.previousLoans.set(
      this.loanAdvanceService.getPreviousLoans(
        this.employeeCode(),
        this.startDate() || this.getTodayDate(),
      ),
    );
  }

  private getTodayDate(): string {
    const today = new Date();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${today.getFullYear()}-${month}-${day}`;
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
    this.employeeBranch.set(
      formatBranchNameForDisplay(record.Location || record.HeaderInfo?.location || ''),
    );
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
        loanAmount: this.previousLoanBalance().toFixed(2),
        loanAmountDeductedTillNow: this.previousLoans()
          .reduce((total, loan) => total + loan.paid, 0)
          .toFixed(2),
        loanBalance: this.previousLoanBalance().toFixed(2),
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
