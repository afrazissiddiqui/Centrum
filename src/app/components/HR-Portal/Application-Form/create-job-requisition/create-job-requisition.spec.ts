import { ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ViewportScroller } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { CreateJobRequisitionComponent } from './create-job-requisition';
import { ApplicationFormService } from '../../../../services/application-form.service';
import { JobSpecificationService } from '../../../../services/job-specification.service';
import { GatePassItemMasterService } from '../../../gate-pass/gate-pass-item-master.service';
import { GatePassDepartmentService } from '../../../gate-pass/gate-pass-department.service';
import { AlertService } from '../../../../services/alert.service';

describe('CreateJobRequisitionComponent validation', () => {
  let component: CreateJobRequisitionComponent;
  let confirmLeaveRemoval: jasmine.Spy;

  beforeEach(() => {
    confirmLeaveRemoval = jasmine.createSpy('confirmWarning').and.resolveTo(false);
    component = new CreateJobRequisitionComponent(
      {} as Router,
      { snapshot: {} } as ActivatedRoute,
      { scrollToAnchor: () => undefined } as unknown as ViewportScroller,
      {
        fetchEmployeeProfileDetail: () => ({ subscribe: () => undefined }),
        fetchEmployeeRosterList: () => of([]),
        formatEmployeeUserId: () => '',
        getNextEmployeeCode: () => '1234',
        uploadEmployeeAttachment: jasmine.createSpy('uploadEmployeeAttachment').and.returnValue(of({
          type: 'Resume / CV',
          attachmentFor: 'Resume / CV',
          fileName: 'resume.pdf',
          fileUrl: 'https://example.test/resume.pdf',
          filePath: 'employee-attachments/15/resume.pdf',
        })),
        deleteEmployeeAttachment: jasmine.createSpy('deleteEmployeeAttachment').and.returnValue(of({
          status: true,
        })),
      } as unknown as ApplicationFormService,
      { fetchJobSpecificationsForApplication: () => ({ subscribe: () => undefined }) } as unknown as JobSpecificationService,
      { listAllocatableAssets: () => [] } as unknown as GatePassItemMasterService,
      { ensureLoaded: () => ({ subscribe: () => undefined }), departmentNames: () => [] } as unknown as GatePassDepartmentService,
      {
        warning: () => undefined,
        error: () => undefined,
        confirmWarning: confirmLeaveRemoval,
      } as unknown as AlertService,
      { markForCheck: () => undefined } as unknown as ChangeDetectorRef,
    );
  });

  it('keeps a Leave Management row when its removal is cancelled', async () => {
    (component as any).leaveManagementRows.set([
      { leaveType: 'Annual Leave', leavesAllocated: '10', leavesAvailed: '2' },
      { leaveType: 'Sick Leave', leavesAllocated: '5', leavesAvailed: '1' },
    ]);

    await (component as any).removeLeaveManagementRow(0);

    expect(confirmLeaveRemoval).toHaveBeenCalledWith(
      'Remove leave row?',
      'Are you sure you want to remove this leave row?',
      'Remove',
    );
    expect((component as any).leaveManagementRows()).toHaveSize(2);
  });

  it('removes a Leave Management row after confirmation', async () => {
    confirmLeaveRemoval.and.resolveTo(true);
    (component as any).leaveManagementRows.set([
      { leaveType: 'Annual Leave', leavesAllocated: '10', leavesAvailed: '2' },
      { leaveType: 'Sick Leave', leavesAllocated: '5', leavesAvailed: '1' },
    ]);

    await (component as any).removeLeaveManagementRow(0);

    expect((component as any).leaveManagementRows()).toEqual([
      { leaveType: 'Sick Leave', leavesAllocated: '5', leavesAvailed: '1' },
    ]);
  });

  it('keeps the Unannounced Leave row read-only and prevents removal or edits', async () => {
    const unannouncedRow = {
      leaveType: 'Unannounced Leave',
      leavesAllocated: '0',
      leavesAvailed: '3',
    };
    (component as any).leaveManagementRows.set([
      unannouncedRow,
      { leaveType: 'Annual Leave', leavesAllocated: '10', leavesAvailed: '2' },
    ]);

    await (component as any).removeLeaveManagementRow(0);
    (component as any).updateLeaveManagementRow(0, 'leavesAvailed', '99');

    expect(confirmLeaveRemoval).not.toHaveBeenCalled();
    expect((component as any).leaveManagementRows()[0]).toEqual(unannouncedRow);
  });

  it('includes Child Benefit in the remuneration payload', () => {
    (component as unknown as { allowancesApplicable: { set: (value: string) => void } }).allowancesApplicable.set('Yes');
    (component as unknown as { childBenefit: { set: (value: string) => void } }).childBenefit.set('2500');

    const remuneration = (component as unknown as {
      buildRemunerationPayload: () => { childBenefit: string };
    }).buildRemunerationPayload();

    expect(remuneration.childBenefit).toBe('2500');
  });

  it('includes Salary adjustment in the remuneration payload', () => {
    (component as unknown as { salaryAdjustment: { set: (value: string) => void } })
      .salaryAdjustment.set('3500');

    const remuneration = (component as unknown as {
      buildRemunerationPayload: () => { salaryAdjustment: string };
    }).buildRemunerationPayload();

    expect(remuneration.salaryAdjustment).toBe('3500');
  });

  it('includes Extra Rate Day in the remuneration payload', () => {
    (component as unknown as { extraRateDay: { set: (value: string) => void } }).extraRateDay.set('175.50');

    const remuneration = (component as unknown as {
      buildRemunerationPayload: () => { extraRateDay: string };
    }).buildRemunerationPayload();

    expect(remuneration.extraRateDay).toBe('175.50');
  });

  it('disables and clears allowance values when allowances are not applicable', () => {
    const allowanceComponent = component as any;
    allowanceComponent.childBenefit.set('2500');
    allowanceComponent.onAllowancesApplicableChange('No');

    const remuneration = allowanceComponent.buildRemunerationPayload();

    expect(remuneration.allowancesApplicable).toBe('No');
    expect(remuneration.childBenefit).toBe('');
    expect(allowanceComponent.areAllowancesEnabled()).toBeFalse();
  });

  it('does not require payment-related fields when submitting the application', () => {
    (component as unknown as { paymentMode: { set: (value: string) => void } }).paymentMode.set('Bank');
    (component as unknown as { validationSubmitted: { set: (value: boolean) => void } }).validationSubmitted.set(true);

    expect((component as unknown as { isRequiredMissing: (field: string) => boolean }).isRequiredMissing('paymentMode')).toBeFalse();
    expect((component as unknown as { isRequiredMissing: (field: string) => boolean }).isRequiredMissing('accountTitle')).toBeFalse();
    expect((component as unknown as { isRequiredMissing: (field: string) => boolean }).isRequiredMissing('bankName')).toBeFalse();
    expect((component as unknown as { isRequiredMissing: (field: string) => boolean }).isRequiredMissing('accountNo')).toBeFalse();
  });

  it('does not show mandatory-field validation when updating an employee profile', () => {
    const editableComponent = component as unknown as {
      editingApiId: { set: (value: string) => void };
      validationSubmitted: { set: (value: boolean) => void };
      shouldShowValidation: (field: string) => boolean;
      isRequiredMissing: (field: string) => boolean;
    };
    editableComponent.editingApiId.set('7');
    editableComponent.validationSubmitted.set(true);

    expect(editableComponent.shouldShowValidation('personName')).toBeFalse();
    expect(editableComponent.isRequiredMissing('personName')).toBeFalse();
  });

  it('does not require any application profile fields', () => {
    const profileComponent = component as unknown as {
      isMandatory: (field: string) => boolean;
      isRequiredMissing: (field: string) => boolean;
      validationSubmitted: { set: (value: boolean) => void };
    };
    profileComponent.validationSubmitted.set(true);

    expect(profileComponent.isMandatory('personName')).toBeFalse();
    expect(profileComponent.isMandatory('educationInstitute-0')).toBeFalse();
    expect(profileComponent.isMandatory('password')).toBeFalse();
    expect(profileComponent.isRequiredMissing('personName')).toBeFalse();
  });

  it('adds multiple selected files to the Others attachment payload', () => {
    const attachmentComponent = component as any;
    attachmentComponent.attachmentRows.set([
      {
        type: 'Others',
        fileName: '',
        fileUrl: '',
        files: [],
        uploadedFiles: [],
      },
    ]);
    const input = {
      files: [
        new File(['first'], 'first.pdf', { type: 'application/pdf' }),
        new File(['second'], 'second.pdf', { type: 'application/pdf' }),
      ],
      value: 'selected',
    } as unknown as HTMLInputElement;

    attachmentComponent.onAttachmentFileChange(0, { target: input } as unknown as Event);

    expect(input.value).toBe('');
    expect(attachmentComponent.buildAttachmentsPayload()).toEqual([
      { type: 'Others', fileName: 'first.pdf', fileUrl: '' },
      { type: 'Others', fileName: 'second.pdf', fileUrl: '' },
    ]);
  });

  it('preserves a saved Others filename when new files are selected', () => {
    const attachmentComponent = component as any;
    attachmentComponent.attachmentRows.set([
      {
        type: 'Others',
        fileName: 'saved.pdf',
        fileUrl: '',
        files: [new File(['new'], 'new.pdf', { type: 'application/pdf' })],
        uploadedFiles: [],
      },
    ]);

    expect(attachmentComponent.hasSeparateAttachmentFileName(attachmentComponent.attachmentRows()[0]))
      .toBeTrue();
    expect(attachmentComponent.buildAttachmentsPayload()).toEqual([
      { type: 'Others', fileName: 'saved.pdf', fileUrl: '' },
      { type: 'Others', fileName: 'new.pdf', fileUrl: '' },
    ]);
  });

  it('populates Advance from the selected job specification', () => {
    (component as any).populateFromJobSpecification({
      jobTitle: '',
      department: '',
      employmentCategory: '',
      employmentNature: '',
      employmentType: '',
      gradeWorkLevel: '',
      packagePerks: '',
      basicSalary: 0,
      advancePercentAllowed: '10000.00',
      fuelAllowance: 0,
      medicalAllowance: 0,
      qualifications: [],
    });

    expect((component as any).advancePercentAllowed()).toBe('10000.00');
  });

  it('allows the legacy code field to be edited in the login details form', async () => {
    await TestBed.configureTestingModule({
      imports: [CreateJobRequisitionComponent],
      providers: [
        { provide: Router, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
        { provide: ViewportScroller, useValue: { scrollToAnchor: () => undefined } },
        {
          provide: ApplicationFormService,
          useValue: {
            getNextEmployeeCode: () => '1234',
            formatEmployeeUserId: (value: string) => value,
            fetchEmployeeProfileDetail: () => of({ detail: null }),
            normalizeEmployeeCodeValue: (value: string) => value,
          },
        },
        {
          provide: JobSpecificationService,
          useValue: { fetchJobSpecificationsForApplication: () => of([]) },
        },
        {
          provide: GatePassItemMasterService,
          useValue: { listAllocatableAssets: () => [] },
        },
        {
          provide: GatePassDepartmentService,
          useValue: { ensureLoaded: () => of([]), departmentNames: () => [] },
        },
        { provide: AlertService, useValue: { warning: () => undefined, error: () => undefined } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CreateJobRequisitionComponent);
    fixture.detectChanges();

    const inputs = Array.from(fixture.nativeElement.querySelectorAll('input')) as HTMLInputElement[];
    const legacyInput = inputs.find((input) => input.placeholder === 'Legacy code');

    expect(legacyInput).toBeTruthy();
    expect(legacyInput?.hasAttribute('readonly')).toBeFalse();

    legacyInput!.value = 'EL-1025';
    legacyInput!.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect((fixture.componentInstance as any).legacyCode()).toBe('EL-1025');
  });

  it('restores the saved cost center when editing an application', () => {
    const record = {
      EmployeeCode: 'EMP-00000001',
      EmployeeName: 'Test Employee',
      Department: 'HR',
      EmployeeNature: '—',
      Designation: 'Developer',
      ReportingManager: '—',
      EmploymentType: '—',
      EmploymentStatus: 'Permanent',
      EmploymentCategory: '—',
      status: 'Permanent',
      detail: {
        personalInfo: {
          personName: 'Test Employee',
          firstName: 'Test',
          middleName: '',
          lastName: 'Employee',
          fatherOrHusbandName: '',
          gender: 'Male',
          maritalStatus: 'Single',
          dateOfBirth: '',
          nationality: 'Pakistani',
          religion: 'Islam',
          bloodGroup: '',
          nationalIdCardNo: '',
          incomeTaxNo: '',
          contactNumber: '',
          emergencyContactNumber: '',
          street: '',
          streetNo: '',
          buildingFloorRoom: '',
          city: '',
          state: '',
          country: 'Pakistan',
          zipCode: '',
          employmentNature: 'Permanent',
          employmentCategory: 'Permanent',
          employmentStatus: 'Permanent',
          departmentInAhcp: 'HR',
          designation: 'Developer',
          jobDescription: '',
          roleSalary: '',
          workGradeLevel: '',
          branchLocation: 'Karachi',
          costCenter: 'CC-124',
          reportingManager: '',
          remarks: '',
        },
        education: [],
        pastExperience: [],
        remuneration: {
          paymentMode: 'Bank',
          basicSalary: '',
          accountTitle: '',
          bankName: '',
          branchName: '',
          accountNo: '',
          accountType: '',
          effectiveDate: '',
          taxPercentage: '',
          dateOfJoining: '',
          advancePercentAllowed: '',
          loanAmountAllowed: '',
          maximumLoanCapacity: '',
          maximumAdvanceCapacity: '',
          allowancesApplicable: 'Yes',
          overTimeApplicable: 'No',
          eobiApplicable: 'Yes',
          providentApplicable: 'No',
          socialSecurityApplicable: 'No',
          fuelLimit: '',
          medicalAllowances: '',
          fuelAllowances: '',
          mobileAllowances: '',
          carAllowances: '',
          otherAllowances: '',
          leaveType: '',
          leaveDays: '',
          leavesAvailed: '',
          remainingLeaves: '',
          totalLeaves: '',
          gratuityBalance: '',
          grauity: '',
          leaveEligibilityCriteria: '',
          cashSalaryPercentage: '',
        },
        leaveManagement: [],
        hrSettings: {
          employeeMaster: '',
          salaryStructure: '',
          attendanceShiftManagement: 'No',
          loanAdvancesForm: '',
          requestStatus: 'Pending',
          leaveManagement: 'Enabled',
        },
        loginDetails: {
          employeeCode: 'EMP-00000001',
          legacyCode: '',
          employeeName: 'Test Employee',
          userId: '1',
          password: '',
          status: '1',
        },
        attachments: [],
        requisition: {
          copyExisting: false,
          reqId: '',
          internalJobTitle: 'Developer',
          hiringManager: '',
          recruiter: '',
          recruitmentCollaborator: '',
          requisitionAdministrator: '',
          recruitmentCoordinator: '',
          hrAdministrator: '',
          company: '',
          department: 'HR',
          division: '',
          location: 'Karachi',
          costCenter: 'CC-124',
        },
        assets: {
          assetAllocated: '',
          assetOitmCode: '',
          allocationStatus: '',
          allocationDate: '',
          allocationDateType: '',
        },
      },
    } as any;

    (component as any).populateFromRecord(record);

    expect((component as any).costCenter()).toBe('CC-124');
  });
});