import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, CUSTOM_ELEMENTS_SCHEMA, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, concatMap, finalize, forkJoin, from, map, MonoTypeOperatorFunction, Observable, of, retry, Subscription, switchMap, tap, throwError, timer, toArray } from 'rxjs';
import { ApplicationFormBranchOption, ApplicationFormDetail, ApplicationFormRecord, ApplicationFormService, canonicalizeEmployeeCodeValue, EmployeeProfileAddPayload, EmployeeRosterAddPayload, EmployeeRosterListRecord } from '../../../services/application-form.service';
import { AlertService } from '../../../services/alert.service';
import {
  AttendanceDailyRecord,
  AttendanceManagementService,
  formatPunchTime as formatAttendancePunchTime,
} from '../../../services/attendance-management.service';
import {
  LeaveApplicationAddPayload,
  LeaveApplicationRecord,
  LeaveApplicationService,
} from '../../../services/leave-application.service';
import { LeaveTypeService } from '../../../services/leave-type.service';
import { PublicHolidayService } from '../../../services/public-holiday.service';
import { formatApiErrorMessage } from '../../../utils/api-error.util';
import { resolveBranchNameFromBplId } from '../../../utils/branch-name.util';
import { countUnannouncedLeaveDaysForYear } from '../../../utils/unannounced-leave-count.util';
import { PageToolbarComponent } from '../../page-toolbar/page-toolbar';
import { WorkstationRecord, WorkstationService } from '../../../services/workstation.service';
import { PayrollMasterLayoutService } from '../../HR-Portal/payroll-master/payroll-master-layout.service';
import { GL_ACCOUNT_BRANCH_OPTIONS } from '../gl-account-determination/gl-account-branch.options';

type ShiftCode = string;
export type MonthHalf = 'First Half' | 'Second Half' | 'Whole Month';
const UNANNOUNCED_LEAVE_TYPE = 'Unannounced Leave';
const UNANNOUNCED_LEAVE_DESCRIPTION = 'Unannounced-Leave For (S.A.Y)';
const BRANCH_ROSTER_TEMPLATE_PREFIX = 'branch-roster-template:v1:';
const ROSTER_BRANCH_OPTIONS = GL_ACCOUNT_BRANCH_OPTIONS.map((branch) => branch.name);
const ROSTER_WEEKDAY_INDEX: Record<string, number> = {
  SUN: 0,
  SUNDAY: 0,
  MON: 1,
  MONDAY: 1,
  TUE: 2,
  TUESDAY: 2,
  WED: 3,
  WEDNESDAY: 3,
  THU: 4,
  THURSDAY: 4,
  FRI: 5,
  FRIDAY: 5,
  SAT: 6,
  SATURDAY: 6,
};
const ROSTER_WEEKDAYS = [
  { label: 'Monday', index: 1 },
  { label: 'Tuesday', index: 2 },
  { label: 'Wednesday', index: 3 },
  { label: 'Thursday', index: 4 },
  { label: 'Friday', index: 5 },
  { label: 'Saturday', index: 6 },
  { label: 'Sunday', index: 0 },
] as const;

interface RosterDay {
  date: number;
  weekday: string;
  isToday: boolean;
  isHoliday: boolean;
}

interface BranchHoliday {
  date: number;
  weekday: string;
  label: string;
}

interface RosterEmployee extends ApplicationFormRecord {
  hub: string;
  role: string;
  shifts: ShiftCode[];
}

interface ShiftDetailDialog {
  employee: RosterEmployee;
  dayIndex: number;
  dayDate: number;
  shift: ShiftCode;
  attendance: AttendanceDailyRecord | null;
  loading: boolean;
  error: string | null;
}

interface UnannouncedLeavePostResult {
  results: Array<{ dateRange: string[]; error: unknown | null }>;
  successfulDates: string[];
}

interface UnpaidLeaveReportRow {
  employee: RosterEmployee;
  dates: string[];
  pendingDates: string[];
  leaveType: string;
  status: string;
  pending: boolean;
}

interface UnannouncedLeaveProfileUpdateResult {
  profileUpdated: boolean;
  profileError: unknown | null;
}

interface UnannouncedLeaveProfileSyncResult {
  updatedEmployee: RosterEmployee | null;
  profileError: unknown | null;
}

interface EmployeeRosterProfileFlagUpdateResult {
  profileFlagUpdated: boolean;
  profileFlagError: unknown | null;
}

interface BranchSchedulePostResult {
  employee: RosterEmployee;
  rows: EmployeeRosterAddPayload['data'];
  rosterPosted: boolean;
  rosterError: unknown | null;
  profileUpdated: boolean;
  profileError: unknown | null;
}

interface UnannouncedLeaveFormNumberSequence {
  value: number;
}

function isRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return /too many attempts|too many requests/i.test(String(error ?? ''));
  }
  const failure = error as { status?: unknown; message?: unknown; error?: unknown };
  const responseBody =
    failure.error && typeof failure.error === 'object'
      ? (failure.error as Record<string, unknown>)
      : null;
  const message = [
    failure.message,
    responseBody?.['message'],
    responseBody?.['error'],
  ].map((value) => String(value ?? '')).join(' ');
  return failure.status === 429 || /too many attempts|too many requests/i.test(message);
}

function isDuplicateFormNumberError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /form number.*(already been taken|already exists|duplicate)|duplicate.*form number/i.test(message);
}

function retryRateLimitedRequest<T>(): MonoTypeOperatorFunction<T> {
  return retry({
    count: 5,
    delay: (error: unknown, retryCount: number) =>
      isRateLimitError(error)
        ? timer(Math.min(30_000, 1_000 * 2 ** (retryCount - 1)))
        : throwError(() => error),
  });
}

function firstAvailableHeaderValue(...values: unknown[]): string {
  return values
    .map((value) => String(value ?? '').trim())
    .find((value) => value && !['—', '-', 'n/a', 'null', 'undefined'].includes(value.toLowerCase()))
    ?? 'Not specified';
}

interface EmployeeRosterLoadIndex {
  recordsByEmployee: Map<string, EmployeeRosterListRecord>;
  assignedEmployeeCodes: Set<string>;
  shiftsByMonth: Map<string, Map<string, ShiftCode[]>>;
  recordsByMonth: Map<string, Map<string, Map<number, EmployeeRosterListRecord>>>;
  templatesByBranch: Map<string, BranchRosterTemplate>;
}

interface BranchRosterTemplate {
  createdAt: number;
  sourceMonth: string;
  shifts: ShiftCode[];
}

interface EmployeeRosterProfileIndex {
  profilesByCode: Map<string, ApplicationFormRecord>;
  unassignedEmployees: ApplicationFormRecord[];
}

export function findUnassignedEmployees(
  employees: ApplicationFormRecord[],
  roster: EmployeeRosterListRecord[],
): ApplicationFormRecord[] {
  const assignedEmployeeCodes = new Set<string>();
  for (const rosterEntry of roster) {
    const employeeCode = normalizeEmployeeCodeForRoster(rosterEntry.employee_id);
    if (employeeCode) {
      assignedEmployeeCodes.add(employeeCode);
    }
  }

  return findUnassignedEmployeesForCodes(employees, assignedEmployeeCodes);
}

function findUnassignedEmployeesForCodes(
  employees: ApplicationFormRecord[],
  assignedEmployeeCodes: Set<string>,
): ApplicationFormRecord[] {
  const seenEmployeeCodes = new Set<string>();
  const unassignedEmployees: ApplicationFormRecord[] = [];
  for (const employee of employees) {
    const employeeCode = normalizeEmployeeCodeForRoster(employee.EmployeeCode);
    if (
      employeeShiftIsApplicable(employee) &&
      employeeCode &&
      !assignedEmployeeCodes.has(employeeCode) &&
      !seenEmployeeCodes.has(employeeCode)
    ) {
      seenEmployeeCodes.add(employeeCode);
      unassignedEmployees.push(employee);
    }
  }
  return unassignedEmployees;
}

function employeeShiftIsApplicable(employee: ApplicationFormRecord): boolean {
  const rawApplicability = (employee as ApplicationFormRecord & { EmployeeShiftApplicable?: unknown }).EmployeeShiftApplicable;
  const normalized = String(rawApplicability ?? '').trim().toLowerCase();
  const explicitlyApplicable = rawApplicability === true || ['true', 'yes', '1'].includes(normalized)
    ? true
    : rawApplicability === false || ['false', 'no', '0'].includes(normalized)
      ? false
      : undefined;
  if (explicitlyApplicable !== undefined) {
    return explicitlyApplicable;
  }
  const hrSetting = employee.detail?.hrSettings?.attendanceShiftManagement;
  return String(hrSetting ?? '').trim().toLowerCase() === 'yes';
}

export function employeeShiftIsNotApplicable(employee: ApplicationFormRecord): boolean {
  const rawApplicability = (employee as ApplicationFormRecord & { EmployeeShiftApplicable?: unknown }).EmployeeShiftApplicable;
  const normalized = String(rawApplicability ?? '').trim().toLowerCase();
  if (rawApplicability === false || ['false', 'no', '0'].includes(normalized)) {
    return true;
  }
  if (rawApplicability === true || ['true', 'yes', '1'].includes(normalized)) {
    return false;
  }
  return String(employee.detail?.hrSettings?.attendanceShiftManagement ?? '').trim().toLowerCase() === 'no';
}

function buildEmployeeRosterProfileIndex(
  profiles: ApplicationFormRecord[],
  assignedEmployeeCodes: Set<string>,
): EmployeeRosterProfileIndex {
  const profilesByCode = new Map<string, ApplicationFormRecord>();
  const seenUnassignedCodes = new Set<string>();
  const unassignedEmployees: ApplicationFormRecord[] = [];
  for (const profile of profiles) {
    const employeeCode = normalizeEmployeeCodeForRoster(profile.EmployeeCode);
    const shiftApplicable = employeeShiftIsApplicable(profile);
    profilesByCode.set(employeeCode, profile);
    if (
      shiftApplicable &&
      employeeCode &&
      !assignedEmployeeCodes.has(employeeCode) &&
      !seenUnassignedCodes.has(employeeCode)
    ) {
      seenUnassignedCodes.add(employeeCode);
      unassignedEmployees.push(profile);
    }
  }
  return { profilesByCode, unassignedEmployees };
}

function normalizeEmployeeCodeForRoster(value: string | null | undefined): string {
  const normalized = canonicalizeEmployeeCodeValue(String(value ?? '')).trim().toLowerCase();
  const empPrefixed = normalized.match(/^emp[-\s]?(\d+)$/)?.[1];
  if (empPrefixed) {
    return `emp-${empPrefixed.padStart(8, '0')}`;
  }
  return /^\d+$/.test(normalized) ? `num-${normalized.padStart(8, '0')}` : normalized;
}

export function rosterEmployeeEntries(
  recordsByEmployee: Map<string, EmployeeRosterListRecord>,
  profilesByCode: Map<string, ApplicationFormRecord>,
): Array<{
  employeeCode: string;
  record: EmployeeRosterListRecord | undefined;
  profile: ApplicationFormRecord | undefined;
}> {
  const employeeCodes = new Set([...recordsByEmployee.keys(), ...profilesByCode.keys()]);
  return Array.from(employeeCodes)
    .filter((employeeCode) => Boolean(employeeCode))
    .map((employeeCode) => ({
      employeeCode,
      record: recordsByEmployee.get(employeeCode),
      profile: profilesByCode.get(employeeCode),
    }));
}

export function findRosterRecordForEmployeeAndDate(
  records: EmployeeRosterListRecord[],
  employeeId: string,
  shiftDate: string,
): EmployeeRosterListRecord | undefined {
  const employeeCode = normalizeEmployeeCodeForRoster(employeeId);
  const targetDate = rosterDateParts(shiftDate);
  if (!employeeCode || !targetDate) {
    return undefined;
  }

  const matchingRecords = records.filter((record) => {
    const recordDate = rosterDateParts(record.shift_date);
    return normalizeEmployeeCodeForRoster(record.employee_id) === employeeCode &&
      recordDate?.year === targetDate.year &&
      recordDate.monthIndex === targetDate.monthIndex &&
      recordDate.dayIndex === targetDate.dayIndex;
  });

  return matchingRecords.reduce<EmployeeRosterListRecord | undefined>(
    (latest, record) => !latest || compareRosterRecordVersion(latest, record) <= 0 ? record : latest,
    undefined,
  );
}

export function rosterBranchName(value: string | null | undefined): string {
  const branch = String(value ?? '').trim();
  return resolveBranchNameFromBplId(branch);
}

export function matchesRosterBranch(
  employeeBranch: string,
  selectedBranch: string,
  branchOptions: readonly ApplicationFormBranchOption[] = [],
): boolean {
  if (!selectedBranch || selectedBranch === ALL_BRANCHES_FILTER) {
    return true;
  }

  const selectedOption = branchOptions.find((branch) => branch.id === selectedBranch);
  const selectedName = selectedOption?.name ?? selectedBranch;
  const normalize = (value: string): string =>
    value.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  return normalize(employeeBranch) === normalize(selectedBranch) ||
    normalize(rosterBranchName(employeeBranch)) === normalize(rosterBranchName(selectedName));
}

export function rosterApplicationRecord(
  record: EmployeeRosterListRecord,
  profile?: ApplicationFormRecord,
): ApplicationFormRecord {
  const profileDepartment = String(profile?.Department ?? '').trim();
  return {
    ...profile,
    EmployeeCode: profile?.EmployeeCode || record.employee_id,
    EmployeeName: profile?.EmployeeName || record.employee_name || record.employee_id,
    Department: profileDepartment && profileDepartment !== '—' ? profileDepartment : record.department,
    EmployeeNature: profile?.EmployeeNature || '',
    Designation: profile?.Designation || record.designation || record.role,
    ReportingManager: profile?.ReportingManager || '',
    EmploymentType: profile?.EmploymentType || '',
    EmploymentStatus: record.employment_status,
    EmploymentCategory: profile?.EmploymentCategory || '',
    status: profile?.status || '',
  };
}

const NO_DEPARTMENT_FILTER = '__no_department__';
const ALL_BRANCHES_FILTER = 'All Branches';

export function filterUnassignedEmployees(
  employees: ApplicationFormRecord[],
  searchText: string,
  departmentFilter: string,
  branchFilter = ALL_BRANCHES_FILTER,
): ApplicationFormRecord[] {
  const query = searchText.trim().toLowerCase();
  return employees.filter((employee) => {
    const department = String(employee.Department ?? '').trim();
    const branch = rosterBranchName(
      employee.detail?.personalInfo?.branchLocation || employee.detail?.requisition?.location,
    );
    const matchesDepartment = !departmentFilter ||
      (departmentFilter === NO_DEPARTMENT_FILTER
        ? !department
        : department.toLowerCase() === departmentFilter.toLowerCase());
    const matchesBranch = matchesRosterBranch(branch, branchFilter);
    const matchesSearch = !query ||
      [
        employee.EmployeeName,
        employee.EmployeeCode,
        employee.ExtEmpNo,
        employee.detail?.loginDetails?.legacyCode,
        employee.Designation,
        department,
      ]
        .some((value) => String(value ?? '').toLowerCase().includes(query));
    return matchesDepartment && matchesBranch && matchesSearch;
  });
}

function isAssignedRosterShift(shift: string): boolean {
  const normalized = shift.trim().toLowerCase();
  return normalized !== '' && normalized !== '+' && normalized !== 'null' && normalized !== 'undefined';
}

export function hasSpecificRosterBranch(selectedBranch: string): boolean {
  const branch = selectedBranch.trim().toLowerCase();
  return Boolean(branch) && branch !== ALL_BRANCHES_FILTER.toLowerCase();
}

export function branchRosterScheduleDays(
  days: readonly RosterDay[],
  shifts: readonly ShiftCode[],
): Array<{ day: RosterDay; shift: ShiftCode }> {
  return days.flatMap((day) => {
    const weekdayIndex = rosterWeekdayIndex(day.weekday);
    const shift = weekdayIndex === undefined ? '+' : shifts[weekdayIndex] ?? '+';
    return isAssignedRosterShift(shift) ? [{ day, shift }] : [];
  });
}

export function rosterDaysForWeekdayRange<T extends { weekday: string }>(
  days: readonly T[],
  fromDay: string,
  toDay: string,
): T[] {
  const includedWeekdays = new Set(rosterWeekdayRange(fromDay, toDay));
  if (!includedWeekdays.size) {
    return [];
  }

  return days.filter((day) => {
    const weekday = rosterWeekdayIndex(day.weekday);
    return weekday !== undefined && includedWeekdays.has(weekday);
  });
}

function rosterWeekdayRange(fromDay: string, toDay: string): number[] {
  const firstDay = rosterWeekdayIndex(fromDay);
  const lastDay = rosterWeekdayIndex(toDay);
  if (firstDay === undefined || lastDay === undefined) {
    return [];
  }

  const weekdays: number[] = [];
  for (let weekday = firstDay; ; weekday = (weekday + 1) % 7) {
    weekdays.push(weekday);
    if (weekday === lastDay) {
      break;
    }
  }

  return weekdays;
}

export function applyRosterWorkstationWeekdayRange(
  currentShifts: readonly ShiftCode[],
  selectedWeekday: number,
  shift: ShiftCode,
  fromDay = '',
  toDay = '',
): ShiftCode[] {
  const configuredWeekdays = shift === '+' ? [] : rosterWeekdayRange(fromDay, toDay);
  const targetWeekdays = new Set(configuredWeekdays.length ? configuredWeekdays : [selectedWeekday]);
  return currentShifts.map((currentShift, index) =>
    targetWeekdays.has(index) ? shift : currentShift,
  );
}

export function applyRosterShiftForDate(
  currentShifts: readonly ShiftCode[],
  dayDate: number,
  shift: ShiftCode,
): ShiftCode[] {
  return currentShifts.map((currentShift, index) =>
    index === dayDate - 1 ? shift : currentShift,
  );
}

function rosterWeekdayIndex(value: string): number | undefined {
  return ROSTER_WEEKDAY_INDEX[value.trim().toUpperCase()];
}

interface RosterDateParts {
  year: number;
  monthIndex: number;
  dayIndex: number;
}

function rosterDateParts(shiftDate: string): RosterDateParts | null {
  const isoDate = shiftDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  const date = isoDate
    ? new Date(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]))
    : new Date(shiftDate);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return {
    year: date.getFullYear(),
    monthIndex: date.getMonth(),
    dayIndex: date.getDate() - 1,
  };
}

function rosterMonthKey(monthLabel: string): string {
  const [monthName, yearText] = monthLabel.split(' ');
  const year = Number(yearText);
  const monthIndex = new Date(`${monthName} 1, ${year}`).getMonth();
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function rosterMonthDayCount(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month, 0).getDate();
}

export function rosterDayIndexForMonth(shiftDate: string, monthLabel: string): number | null {
  const [monthName, yearText] = monthLabel.split(' ');
  const targetYear = Number(yearText);
  const targetMonth = new Date(`${monthName} 1, ${targetYear}`).getMonth();
  const date = rosterDateParts(shiftDate);
  if (!date || date.year !== targetYear || date.monthIndex !== targetMonth) {
    return null;
  }

  return date.dayIndex;
}

export function indexRosterShifts(
  records: EmployeeRosterListRecord[],
): Map<string, Map<string, ShiftCode[]>> {
  return buildEmployeeRosterLoadIndex(records).shiftsByMonth;
}

export function indexRequestedLeaveDates(
  applications: LeaveApplicationRecord[],
  monthLabel: string,
): Set<string> {
  const monthKey = rosterMonthKey(monthLabel);
  const monthStart = `${monthKey}-01`;
  const monthEnd = `${monthKey}-${String(rosterMonthDayCount(monthKey)).padStart(2, '0')}`;
  const leaveDateKeys = new Set<string>();

  for (const application of applications) {
    if (/reject|deny|cancel|void|deleted/i.test(application.RequestStatus)) {
      continue;
    }
    const employeeCode = normalizeEmployeeCodeForRoster(application.EmployeeId);
    const fromDate = normalizeLeaveDate(application.FromDate) || normalizeLeaveDate(application.ToDate);
    const toDate = normalizeLeaveDate(application.ToDate) || fromDate;
    if (!employeeCode || !fromDate || !toDate || fromDate > toDate || toDate < monthStart || fromDate > monthEnd) {
      continue;
    }

    const firstDate = fromDate > monthStart ? fromDate : monthStart;
    const lastDate = toDate < monthEnd ? toDate : monthEnd;
    const [firstYear, firstMonth, firstDay] = firstDate.split('-').map(Number);
    const [lastYear, lastMonth, lastDay] = lastDate.split('-').map(Number);
    const cursor = new Date(Date.UTC(firstYear, firstMonth - 1, firstDay));
    const end = Date.UTC(lastYear, lastMonth - 1, lastDay);
    while (cursor.getTime() <= end) {
      const date = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}-${String(cursor.getUTCDate()).padStart(2, '0')}`;
      leaveDateKeys.add(`${employeeCode}|${date}`);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  return leaveDateKeys;
}

export function rosterPaidLeaveDays(
  leaveDateKeys: ReadonlySet<string>,
  employeeCode: string,
): number {
  return rosterPaidLeaveDates(leaveDateKeys, employeeCode).length;
}

export function rosterPaidLeaveDates(
  leaveDateKeys: ReadonlySet<string>,
  employeeCode: string,
): string[] {
  const keyPrefix = `${normalizeEmployeeCodeForRoster(employeeCode)}|`;
  return Array.from(leaveDateKeys)
    .filter((key) => key.startsWith(keyPrefix))
    .map((key) => key.slice(keyPrefix.length))
    .sort();
}

function normalizeLeaveDate(value: string): string {
  const isoDate = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return isoDate?.[1] ?? '';
}

function leaveApplicationCoversDate(application: LeaveApplicationRecord, date: string): boolean {
  const fromDate = normalizeLeaveDate(application.FromDate);
  const toDate = normalizeLeaveDate(application.ToDate);
  return fromDate && toDate
    ? fromDate <= date && date <= toDate
    : normalizeLeaveDate(application.RequestDate) === date;
}

export function unannouncedLeaveDatesNotCoveredByApplications(
  employeeCode: string,
  dates: string[],
  applications: LeaveApplicationRecord[],
): string[] {
  const employeeKey = normalizeEmployeeCodeForRoster(employeeCode);
  return dates.filter((date) => !applications.some((application) =>
    normalizeEmployeeCodeForRoster(application.EmployeeId) === employeeKey &&
    normalizeLeaveType(application.LeaveType) !== normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE) &&
    !/reject|deny|cancel|void|deleted/i.test(application.RequestStatus) &&
    leaveApplicationCoversDate(application, date),
  ));
}

function buildEmployeeRosterLoadIndex(records: EmployeeRosterListRecord[]): EmployeeRosterLoadIndex {
  const recordsByEmployee = new Map<string, EmployeeRosterListRecord>();
  const assignedEmployeeCodes = new Set<string>();
  const recordsByMonth = new Map<string, Map<string, Map<number, EmployeeRosterListRecord>>>();
  const templatesByBranch = new Map<string, BranchRosterTemplate>();
  for (const record of records) {
    const employeeCode = normalizeEmployeeCodeForRoster(record.employee_id);
    const template = parseBranchRosterTemplate(record.note);
    if (template) {
      const branchKey = normalizeRosterBranchKey(record.hub);
      const currentTemplate = templatesByBranch.get(branchKey);
      if (branchKey && (!currentTemplate || template.createdAt > currentTemplate.createdAt)) {
        templatesByBranch.set(branchKey, template);
      }
    }
    if (employeeCode) {
      assignedEmployeeCodes.add(employeeCode);
      if (!recordsByEmployee.has(employeeCode)) {
        recordsByEmployee.set(employeeCode, record);
      }
    }
    if (!isAssignedRosterShift(record.shift)) {
      continue;
    }
    const date = rosterDateParts(record.shift_date);
    if (!date) {
      continue;
    }
    const monthKey = `${date.year}-${String(date.monthIndex + 1).padStart(2, '0')}`;
    let employeesByDay = recordsByMonth.get(monthKey);
    if (!employeesByDay) {
      employeesByDay = new Map();
      recordsByMonth.set(monthKey, employeesByDay);
    }
    let latestRecordByDay = employeesByDay.get(employeeCode);
    if (!latestRecordByDay) {
      latestRecordByDay = new Map();
      employeesByDay.set(employeeCode, latestRecordByDay);
    }
    const current = latestRecordByDay.get(date.dayIndex);
    if (!current || compareRosterRecordVersion(current, record) <= 0) {
      latestRecordByDay.set(date.dayIndex, record);
    }
  }

  const shiftIndex = new Map<string, Map<string, ShiftCode[]>>();
  for (const [monthKey, employeesByDay] of recordsByMonth) {
    const monthShifts = new Map<string, ShiftCode[]>();
    const daysInMonth = rosterMonthDayCount(monthKey);
    for (const [employeeCode, latestRecordByDay] of employeesByDay) {
      const shifts = Array.from({ length: daysInMonth }, () => '+');
      for (const [dayIndex, record] of latestRecordByDay) {
        shifts[dayIndex] = record.shift;
      }
      monthShifts.set(employeeCode, shifts);
    }
    shiftIndex.set(monthKey, monthShifts);
  }

  return {
    recordsByEmployee,
    assignedEmployeeCodes,
    shiftsByMonth: shiftIndex,
    recordsByMonth,
    templatesByBranch,
  };
}

export function rosterShiftsForEmployeeMonth(
  records: EmployeeRosterListRecord[],
  employeeCode: string,
  monthLabel: string,
  branch = '',
  today = new Date(),
): ShiftCode[] {
  return rosterShiftsFromIndex(
    buildEmployeeRosterLoadIndex(records),
    employeeCode,
    monthLabel,
    branch,
    today,
  );
}

function rosterShiftsFromIndex(
  rosterIndex: EmployeeRosterLoadIndex,
  employeeCode: string,
  monthLabel: string,
  branch = '',
  today = new Date(),
): ShiftCode[] {
  const monthKey = rosterMonthKey(monthLabel);
  const [year, month] = monthKey.split('-').map(Number);
  const dayCount = rosterMonthDayCount(monthKey);
  const shifts = Array.from({ length: dayCount }, () => '+');
  const template = rosterIndex.templatesByBranch.get(normalizeRosterBranchKey(branch));

  if (template) {
    for (let day = 1; day <= dayCount; day++) {
      const date = `${monthKey}-${String(day).padStart(2, '0')}`;
      if (isRosterDateBeforeToday(date, today)) {
        continue;
      }
      const weekday = new Date(year, month - 1, day).getDay();
      const shift = template.shifts[weekday] ?? '+';
      if (isAssignedRosterShift(shift)) {
        shifts[day - 1] = shift;
      }
    }
  }

  const employeeKey = normalizeEmployeeCodeForRoster(employeeCode);
  const latestRecordByDay = rosterIndex.recordsByMonth
    .get(monthKey)
    ?.get(employeeKey);

  let lastAssignedShift = latestAssignedShiftBeforeMonth(rosterIndex, employeeKey, monthKey);
  for (let dayIndex = 0; dayIndex < dayCount; dayIndex++) {
    const date = `${monthKey}-${String(dayIndex + 1).padStart(2, '0')}`;
    const isPastDate = isRosterDateBeforeToday(date, today);
    const record = latestRecordByDay?.get(dayIndex);
    let recordedShift = '';
    if (record) {
      const templateRecord = parseBranchRosterTemplate(record.note);
      const weekday = new Date(year, month - 1, dayIndex + 1).getDay();
      if (templateRecord) {
        const matchesTemplate = record.shift === (templateRecord.shifts[weekday] ?? '+');
        if (!matchesTemplate || isPastDate) {
          recordedShift = record.shift;
        }
      } else {
        recordedShift = record.shift;
      }
    }

    if (recordedShift) {
      shifts[dayIndex] = recordedShift;
    } else if (isPastDate && lastAssignedShift) {
      shifts[dayIndex] = lastAssignedShift;
    }

    if (isPastDate && isAssignedRosterShift(shifts[dayIndex])) {
      lastAssignedShift = shifts[dayIndex];
    }
  }

  return shifts;
}

function latestAssignedShiftBeforeMonth(
  rosterIndex: EmployeeRosterLoadIndex,
  employeeKey: string,
  monthKey: string,
): ShiftCode {
  let latestDate = '';
  let latestShift = '';
  for (const [recordMonth, employees] of rosterIndex.recordsByMonth) {
    if (recordMonth >= monthKey) {
      continue;
    }
    const recordsByDay = employees.get(employeeKey);
    if (!recordsByDay) {
      continue;
    }
    for (const [dayIndex, record] of recordsByDay) {
      const date = `${recordMonth}-${String(dayIndex + 1).padStart(2, '0')}`;
      if (date > latestDate) {
        latestDate = date;
        latestShift = record.shift;
      }
    }
  }
  return latestShift;
}

export function branchRosterTemplateNote(
  shifts: readonly ShiftCode[],
  createdAt = Date.now(),
  sourceMonth = '',
): string {
  return `${BRANCH_ROSTER_TEMPLATE_PREFIX}${JSON.stringify({
    createdAt,
    sourceMonth,
    shifts: Array.from({ length: 7 }, (_, index) => shifts[index] ?? '+'),
  })}`;
}

export function latestBranchRosterTemplate(
  records: readonly EmployeeRosterListRecord[],
  branch: string,
): BranchRosterTemplate | null {
  const branchKey = normalizeRosterBranchKey(branch);
  if (!branchKey) {
    return null;
  }
  let latest: { createdAt: number; sourceMonth: string; shifts: ShiftCode[] } | null = null;
  for (const record of records) {
    if (normalizeRosterBranchKey(record.hub) !== branchKey) {
      continue;
    }
    const template = parseBranchRosterTemplate(record.note);
    if (template && (!latest || template.createdAt > latest.createdAt)) {
      latest = template;
    }
  }
  return latest;
}

function parseBranchRosterTemplate(
  note: string | null | undefined,
): { createdAt: number; sourceMonth: string; shifts: ShiftCode[] } | null {
  if (!note?.startsWith(BRANCH_ROSTER_TEMPLATE_PREFIX)) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(note.slice(BRANCH_ROSTER_TEMPLATE_PREFIX.length));
    if (
      typeof value !== 'object' ||
      value === null ||
      !('createdAt' in value) ||
      typeof value.createdAt !== 'number' ||
      !('shifts' in value) ||
      !Array.isArray(value.shifts)
    ) {
      return null;
    }
    return {
      createdAt: value.createdAt,
      sourceMonth: 'sourceMonth' in value && typeof value.sourceMonth === 'string'
        ? value.sourceMonth
        : '',
      shifts: value.shifts.map((shift) => String(shift ?? '+')),
    };
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

function normalizeRosterBranchKey(branch: string): string {
  return (rosterBranchName(branch) || branch).trim().toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
}

function compareRosterRecordVersion(
  left: EmployeeRosterListRecord,
  right: EmployeeRosterListRecord,
): number {
  const leftTimestamp = Date.parse(left.updated_at || left.created_at || '');
  const rightTimestamp = Date.parse(right.updated_at || right.created_at || '');
  if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp) && leftTimestamp !== rightTimestamp) {
    return leftTimestamp - rightTimestamp;
  }

  const leftId = Number(left.id);
  const rightId = Number(right.id);
  if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
    return leftId - rightId;
  }

  return 0;
}

export function rosterPeriodForDate(date: Date): { monthLabel: string; monthHalf: MonthHalf } {
  return {
    monthLabel: date.toLocaleString('en-US', { month: 'long', year: 'numeric' }),
    monthHalf: date.getDate() <= 15 ? 'First Half' : 'Second Half',
  };
}

export function rosterDaysForMonthHalf<T extends { date: number }>(days: T[], monthHalf: MonthHalf): T[] {
  if (monthHalf === 'Whole Month') {
    return days;
  }
  return days.filter((day) => monthHalf === 'First Half' ? day.date <= 15 : day.date > 15);
}

export function rosterDaysOffCount(
  shifts: ShiftCode[],
  workstations: WorkstationRecord[] = [],
): number {
  const dayOffLabels = new Set(['off', 'day off', 'scheduled day off']);
  const workstationDayOff = new Map<string, boolean>();
  for (const workstation of workstations) {
    const isDayOff = [workstation.shift, workstation.name, workstation.description]
      .some((value) => dayOffLabels.has(value.trim().toLowerCase()));
    for (const value of [workstation.code, String(workstation.id), workstation.shift, workstation.name, workstation.description]) {
      const key = value.trim().toLowerCase();
      if (key && !workstationDayOff.has(key)) {
        workstationDayOff.set(key, isDayOff);
      }
    }
  }

  return shifts.filter((shift) => {
    const normalizedShift = shift.trim().toLowerCase();
    return dayOffLabels.has(normalizedShift) || workstationDayOff.get(normalizedShift) === true;
  }).length;
}

export function isRosterDateInFuture(date: string, today = new Date()): boolean {
  const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateParts) {
    return false;
  }
  const rosterDate = new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]));
  const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return rosterDate > todayDate;
}

function isRosterDateBeforeToday(date: string, today = new Date()): boolean {
  const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateParts) {
    return false;
  }
  const rosterDate = new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]));
  const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return rosterDate < todayDate;
}

export function isScheduledShiftAbsent(
  shift: ShiftCode,
  attendance: AttendanceDailyRecord | null | undefined,
  date: string,
  workstations: WorkstationRecord[] = [],
  today = new Date(),
): boolean {
  return isAssignedRosterShift(shift) &&
    isRosterDateBeforeToday(date, today) &&
    rosterDaysOffCount([shift], workstations) === 0 &&
    !attendance?.PunchIn &&
    !attendance?.PunchOut;
}

export function rosterUnannouncedLeaveDates(
  employeeCode: string,
  shifts: ShiftCode[],
  dates: string[],
  attendance: ReadonlyMap<string, AttendanceDailyRecord>,
  workstations: WorkstationRecord[] = [],
  today = new Date(),
  publicHolidayDates: Iterable<string> = [],
): string[] {
  const normalizedEmployeeCode = employeeCode.toLowerCase();
  const holidaySet = new Set(Array.from(publicHolidayDates, (value) => value.trim()).filter(Boolean));
  return dates.filter((date, index) => {
    if (holidaySet.has(date)) {
      return false;
    }
    return isScheduledShiftAbsent(
      shifts[index] ?? '+',
      attendance.get(`${normalizedEmployeeCode}|${date}`),
      date,
      workstations,
      today,
    );
  });
}

export function nonShiftUnannouncedLeaveDates(
  employeeCode: string,
  dates: string[],
  attendance: ReadonlyMap<string, AttendanceDailyRecord>,
  publicHolidayDates: Iterable<string> = [],
  today = new Date(),
): string[] {
  const normalizedEmployeeCode = employeeCode.toLowerCase();
  const holidaySet = new Set(Array.from(publicHolidayDates, (value) => value.trim()).filter(Boolean));
  return dates.filter((date) => {
    const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const isSunday = dateParts
      ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])).getDay() === 0
      : false;
    if (holidaySet.has(date) || isSunday || !isRosterDateBeforeToday(date, today)) {
      return false;
    }
    const dailyAttendance = attendance.get(`${normalizedEmployeeCode}|${date}`);
    return !dailyAttendance?.PunchIn && !dailyAttendance?.PunchOut;
  });
}

export function trackedEmployeeUnannouncedLeaveDates(
  employee: Pick<ApplicationFormRecord, 'EmployeeCode'> & Partial<{ shifts: ShiftCode[] }>,
  dates: string[],
  attendance: ReadonlyMap<string, AttendanceDailyRecord>,
  workstations: WorkstationRecord[] = [],
  today = new Date(),
  publicHolidayDates: Iterable<string> = [],
): string[] {
  if (!employeeShiftIsApplicable(employee as ApplicationFormRecord)) {
    return nonShiftUnannouncedLeaveDates(
      employee.EmployeeCode,
      dates,
      attendance,
      publicHolidayDates,
      today,
    );
  }

  return rosterUnannouncedLeaveDates(
    employee.EmployeeCode,
    employee.shifts ?? [],
    dates,
    attendance,
    workstations,
    today,
    publicHolidayDates,
  );
}

export function rosterUnannouncedLeaveDateRange(dates: string[]): string[] {
  return [...new Set(dates)].sort();
}

export function rosterUnannouncedLeaveBalance(
  detail: ApplicationFormDetail | undefined,
  additionalDays = 0,
): { totalLeaves: number; leavesAvailed: number; remainingLeaves: number } {
  const normalizedType = normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE);
  const leaveRow = detail?.leaveManagement.find(
    (row) => normalizeLeaveType(row.leaveType) === normalizedType,
  );
  const remunerationMatchesType =
    normalizeLeaveType(detail?.remuneration?.leaveType) === normalizedType;
  const totalLeaves = parseLeaveBalanceValue(
    leaveRow?.leavesAllocated ?? (remunerationMatchesType ? detail?.remuneration?.leaveDays : undefined),
  );
  const leavesAvailed = parseLeaveBalanceValue(
    leaveRow?.leavesAvailed ?? (remunerationMatchesType ? detail?.remuneration?.leavesAvailed : undefined),
  ) + additionalDays;
  return {
    totalLeaves,
    leavesAvailed,
    remainingLeaves: totalLeaves - leavesAvailed,
  };
}

export function rosterUnannouncedLeaveApplicationBalance(
  detail: ApplicationFormDetail | undefined,
  additionalDays = 0,
): { totalLeaves: number; leavesAvailed: number; remainingLeaves: number } {
  const balance = rosterUnannouncedLeaveBalance(detail, additionalDays);
  return { ...balance, remainingLeaves: Math.max(0, balance.remainingLeaves) };
}

export function applyRosterUnannouncedLeaveCount(
  detail: ApplicationFormDetail,
  additionalDays: number,
): ApplicationFormDetail {
  if (additionalDays <= 0) {
    return detail;
  }
  const balance = rosterUnannouncedLeaveBalance(detail, additionalDays);
  const leaveManagement = [...detail.leaveManagement];
  const existingIndex = leaveManagement.findIndex(
    (row) => normalizeLeaveType(row.leaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE),
  );
  const updatedRow = {
    leaveType: UNANNOUNCED_LEAVE_TYPE,
    leavesAllocated: String(balance.totalLeaves),
    leavesAvailed: String(balance.leavesAvailed),
    remainingLeave: String(balance.remainingLeaves),
  };
  if (existingIndex < 0) {
    leaveManagement.push(updatedRow);
  } else {
    leaveManagement[existingIndex] = updatedRow;
  }
  return {
    ...detail,
    unannouncedLeaves: String(
      parseLeaveBalanceValue(detail.unannouncedLeaves) + additionalDays,
    ),
    leaveManagement,
  };
}

export function reconcileRosterUnannouncedLeaveCount(
  detail: ApplicationFormDetail,
  recordedDays: number,
): ApplicationFormDetail {
  const currentCount = parseLeaveBalanceValue(detail.unannouncedLeaves);
  const targetCount = Math.max(0, recordedDays);
  const leaveManagement = [...detail.leaveManagement];
  const existingIndex = leaveManagement.findIndex(
    (row) => normalizeLeaveType(row.leaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE),
  );
  const existingRow = existingIndex >= 0 ? leaveManagement[existingIndex] : undefined;
  const remunerationMatchesType =
    normalizeLeaveType(detail.remuneration?.leaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE);
  const totalLeaves = parseLeaveBalanceValue(
    existingRow?.leavesAllocated ??
      (remunerationMatchesType ? detail.remuneration?.leaveDays : undefined),
  );
  const leavesAvailed = targetCount;
  const remainingLeave = totalLeaves - leavesAvailed;
  if (
    targetCount === currentCount &&
    existingRow &&
    parseLeaveBalanceValue(existingRow.leavesAvailed) === leavesAvailed &&
    parseLeaveBalanceValue(existingRow.remainingLeave) === remainingLeave
  ) {
    return detail;
  }

  const updatedRow = {
    leaveType: UNANNOUNCED_LEAVE_TYPE,
    leavesAllocated: String(totalLeaves),
    leavesAvailed: String(leavesAvailed),
    remainingLeave: String(remainingLeave),
  };
  if (existingIndex < 0) {
    leaveManagement.push(updatedRow);
  } else {
    leaveManagement[existingIndex] = updatedRow;
  }
  return {
    ...detail,
    unannouncedLeaves: String(targetCount),
    leaveManagement,
  };
}

export function rosterUnannouncedLeaveDaysForYear(
  applications: LeaveApplicationRecord[],
  employeeCode: string,
  year: number,
  today = new Date(),
): number {
  return countUnannouncedLeaveDaysForYear(applications, employeeCode, year, today);
}

export function rosterUnannouncedAbsenceDatesForYear(
  employeeCode: string,
  shiftsByMonth: ReadonlyMap<string, ReadonlyMap<string, ShiftCode[]>>,
  attendance: ReadonlyMap<string, AttendanceDailyRecord>,
  workstations: WorkstationRecord[],
  today = new Date(),
): string[] {
  const employeeKey = normalizeEmployeeCodeForRoster(employeeCode);
  const attendanceKey = employeeCode.toLowerCase();
  const year = today.getFullYear();
  const dates: string[] = [];
  const cursor = new Date(year, 0, 1);
  const todayDate = new Date(year, today.getMonth(), today.getDate());

  while (cursor <= todayDate) {
    const date = `${year}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    const monthKey = date.slice(0, 7);
    const shifts = shiftsByMonth.get(monthKey)?.get(employeeKey);
    const shift = shifts?.[cursor.getDate() - 1] ?? '+';
    if (isScheduledShiftAbsent(
      shift,
      attendance.get(`${attendanceKey}|${date}`),
      date,
      workstations,
      today,
    )) {
      dates.push(date);
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return dates;
}

function normalizeLeaveType(value: string | undefined): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z]/g, '');
}

function parseLeaveBalanceValue(value: string | number | undefined): number {
  const parsed = Number.parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function rosterShiftOptions(workstations: WorkstationRecord[]) {
  const options = workstations
    .map((workstation) => {
      const code = rosterWorkstationCode(workstation, workstations);
      const description = workstation.description.trim() || workstation.name.trim() || workstation.shift.trim();
      return {
        code,
        title: `${description} (${code})`,
        className: 'dynamic',
      };
    })
    .filter((option) => option.code);
  const uniqueOptions = options.filter(
    (option, index, allOptions) => allOptions.findIndex((item) => item.code.toLowerCase() === option.code.toLowerCase()) === index,
  );

  return [
    ...uniqueOptions,
    { code: 'OFF', title: 'Scheduled Day Off', className: 'off' },
  ];
}

function rosterWorkstationCode(
  workstation: WorkstationRecord,
  workstations: WorkstationRecord[],
): string {
  const baseCode = workstation.code.trim() || String(workstation.id).trim() || workstation.shift.trim();
  const duplicateCode = workstations.some((item) =>
    item !== workstation &&
    (item.code.trim() || String(item.id).trim() || item.shift.trim()).toLowerCase() === baseCode.toLowerCase(),
  );
  return duplicateCode ? String(workstation.id).trim() || baseCode : baseCode;
}

function findWorkstationForRosterShift(
  shift: ShiftCode,
  workstations: WorkstationRecord[],
): WorkstationRecord | undefined {
  const normalizedShift = shift.trim().toLowerCase();
  return workstations.find((workstation) =>
    rosterWorkstationCode(workstation, workstations).toLowerCase() === normalizedShift ||
    [workstation.code, String(workstation.id), workstation.shift, workstation.name, workstation.description]
      .some((value) => value.trim().toLowerCase() === normalizedShift),
  );
}

export function rosterShiftInitial(shift: ShiftCode, workstations: WorkstationRecord[]): string {
  const normalizedShift = shift.trim();
  if (!normalizedShift || normalizedShift === '+' || ['OFF', 'HOL', 'L'].includes(normalizedShift.toUpperCase())) {
    return normalizedShift;
  }

  const lowerShift = normalizedShift.toLowerCase();
  const workstationIndex = workstations.findIndex((item) =>
    [item.code, String(item.id), item.shift, item.name, item.description]
      .some((value) => value.trim().toLowerCase() === lowerShift),
  );
  return workstationIndex >= 0
    ? rosterShiftLetter(workstationIndex)
    : normalizedShift;
}

function rosterShiftLetter(index: number): string {
  let value = index + 1;
  let label = '';

  while (value > 0) {
    value--;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }

  return label;
}

@Component({
  selector: 'app-employee-roster',
  imports: [CommonModule, FormsModule, PageToolbarComponent],
  templateUrl: './employee-roster.html',
  styleUrl: './employee-roster.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class EmployeeRosterComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly payrollLayout = inject(PayrollMasterLayoutService);
  private readonly employeeService = inject(ApplicationFormService);
  private readonly attendanceService = inject(AttendanceManagementService);
  private readonly alertService = inject(AlertService);
  private readonly initialCalendarPeriod = rosterPeriodForDate(new Date());
  readonly workstationService = inject(WorkstationService);
  private readonly leaveApplicationService = inject(LeaveApplicationService);
  private readonly leaveTypeService = inject(LeaveTypeService);
  private readonly publicHolidayService = inject(PublicHolidayService);
  readonly unpaidLeaveOnly = this.route.snapshot.data['unpaidLeaveOnly'] === true;

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly employees = signal<RosterEmployee[]>([]);
  readonly branchOptions = signal<ApplicationFormBranchOption[]>([]);
  readonly selectedBranch = signal(ALL_BRANCHES_FILTER);
  readonly leaveApplications = signal<LeaveApplicationRecord[]>([]);
  readonly requestedLeaveDateKeys = computed(() =>
    indexRequestedLeaveDates(this.leaveApplications(), this.monthLabel()),
  );
  readonly employeePaidLeaveDays = computed(() => {
    const leaveDateKeys = this.requestedLeaveDateKeys();
    return new Map(
      this.employees().map((employee) => [
        employee.EmployeeCode,
        rosterPaidLeaveDays(leaveDateKeys, employee.EmployeeCode),
      ]),
    );
  });
  readonly unassignedEmployees = signal<ApplicationFormRecord[]>([]);
  readonly unassignedSearchText = signal('');
  readonly unassignedDepartmentFilter = signal('');
  readonly unassignedBranchFilter = signal(ALL_BRANCHES_FILTER);
  readonly unassignedCalendarEmployee = signal<RosterEmployee | null>(null);
  readonly unassignedSelectedShift = signal<ShiftCode | null>(null);
  readonly editingRosterCalendar = signal(false);
  private calendarOriginalShifts: ShiftCode[] = [];
  private rosterRecords: EmployeeRosterListRecord[] = [];
  private rosterLoadIndex?: EmployeeRosterLoadIndex;
  private rosterShiftIndex = new Map<string, Map<string, ShiftCode[]>>();
  private originalRosterShifts = new Map<string, string[]>();
  readonly monthLabel = signal(this.initialCalendarPeriod.monthLabel);
  readonly selectedMonthHalf = signal<MonthHalf>(this.initialCalendarPeriod.monthHalf);
  readonly selectedCell = signal<{ employeeCode: string; day: number } | null>(null);
  readonly shiftDetailDialog = signal<ShiftDetailDialog | null>(null);
  readonly employeeSummaryDialog = signal<RosterEmployee | null>(null);
  readonly paidLeaveDatesDialog = signal<{ employee: RosterEmployee; dates: string[] } | null>(null);
  readonly syncingUnannouncedLeaveProfile = signal(false);
  readonly confirmingUnannouncedLeave = signal(false);
  readonly postingUnannouncedLeave = signal(false);
  readonly postedUnannouncedLeaveDateKeys = signal(new Set<string>());
  readonly publicHolidayDatesLoaded = signal(false);
  readonly employeeUnannouncedLeaveDates = computed(() => {
    const employee = this.employeeSummaryDialog();
    if (!employee || !this.rosterAttendanceLoaded() || !this.publicHolidayDatesLoaded()) {
      return [];
    }
    const publicHolidayDates = this.publicHolidayDatesForMonth(this.monthLabel());
    const dates = this.fullMonthDays().map((day) => this.rosterDate(day.date));
    if (!employeeShiftIsApplicable(employee as ApplicationFormRecord)) {
      return nonShiftUnannouncedLeaveDates(
        employee.EmployeeCode,
        dates,
        this.rosterAttendance(),
        publicHolidayDates,
        new Date(),
      );
    }
    return rosterUnannouncedLeaveDates(
      employee.EmployeeCode,
      this.monthlyShifts(employee),
      dates,
      this.rosterAttendance(),
      this.workstationService.workstations(),
      new Date(),
      publicHolidayDates,
    );
  });
  readonly pendingUnannouncedLeaveDates = computed(() => {
    const employee = this.employeeSummaryDialog();
    if (!employee) {
      return [];
    }
    const postedDates = this.postedUnannouncedLeaveDateKeys();
    const keyPrefix = `${employee.EmployeeCode.toLowerCase()}|`;
    return this.employeeUnannouncedLeaveDates().filter(
      (date) => !postedDates.has(`${keyPrefix}${date}`),
    );
  });
  readonly shiftDialog = signal<{ employee: RosterEmployee; dayIndex: number; dayDate: number; shift: ShiftCode } | null>(null);
  readonly shiftDialogPosition = signal({ top: 0, left: 0 });
  readonly shiftDialogDragging = signal(false);
  private shiftDialogDrag: { pointerId: number; startX: number; startY: number; startTop: number; startLeft: number } | null = null;
  private shiftDetailRequestId = 0;
  private unannouncedLeaveSyncRequestId = 0;
  private rosterAttendanceRequestId = 0;
  private rosterAttendanceRequest?: Subscription;
  private readonly publicHolidayDatesByMonth = new Map<string, Set<string>>();
  private publicHolidayRequest?: Subscription;
  private employeeProfiles: ApplicationFormRecord[] = [];
  readonly rosterAttendance = signal(new Map<string, AttendanceDailyRecord>());
  readonly rosterAttendanceLoading = signal(false);
  readonly rosterAttendanceLoaded = signal(false);
  readonly hasChanges = signal(false);
  readonly selectedEmployees = signal(new Set<string>());
  readonly conflictsVisible = signal(true);
  readonly workstationLoading = signal(false);
  readonly workstationLegendOpen = signal(false);
  readonly branchHolidaysOpen = signal(false);
  readonly branchScheduleOpen = signal(false);
  readonly branchScheduleBranch = signal<ApplicationFormBranchOption | null>(null);
  readonly branchScheduleTargets = signal<RosterEmployee[]>([]);
  readonly branchScheduleShifts = signal<ShiftCode[]>([]);
  readonly rosterWeekdays = ROSTER_WEEKDAYS;
  readonly branchSchedulePosting = signal(false);
  readonly branchScheduleProgress = signal({ processed: 0, total: 0, posted: 0, failed: 0 });
  readonly branchScheduleFailures = signal<Array<{ employeeName: string; message: string }>>([]);
  readonly branchScheduleProfileWarnings = signal<Array<{ employeeName: string; message: string }>>([]);
  readonly branchScheduleProgressPercent = computed(() => {
    const progress = this.branchScheduleProgress();
    return progress.total ? Math.round((progress.processed / progress.total) * 100) : 0;
  });
  readonly unpaidLeaveReportOpen = signal(false);
  readonly unpaidLeaveReportMonth = signal(this.monthLabel());
  readonly unpaidLeaveFromDate = signal(this.localDateString(new Date()).slice(0, 8) + '01');
  readonly unpaidLeaveToDate = signal(this.localDateString(new Date(
    new Date().getFullYear(),
    new Date().getMonth() + 1,
    0,
  )));
  readonly unpaidLeaveDepartmentFilter = signal('');
  readonly unpaidLeaveEmployeeFilter = signal('');
  readonly unpaidLeaveTypeFilter = signal('');
  readonly unpaidLeavePage = signal(1);
  readonly unpaidLeavePageSize = signal(10);
  readonly unpaidLeaveDetails = signal<UnpaidLeaveReportRow | null>(null);
  readonly unpaidLeaveReportAttendance = signal(new Map<string, AttendanceDailyRecord>());
  readonly unpaidLeaveReportLoading = signal(false);
  readonly unpaidLeaveReportLoaded = signal(false);
  readonly unpaidLeaveReportError = signal('');
  readonly unpaidLeaveReportSearch = signal('');
  private unpaidLeaveReportRequestId = 0;
  private unpaidLeaveReportRequest?: Subscription;
  readonly unassignedDialogOpen = signal(false);
  readonly unpaidLeaveReportEmployees = computed<RosterEmployee[]>(() => {
    const employeesByCode = new Map(
      this.employees().map((employee) => [
        normalizeEmployeeCodeForRoster(employee.EmployeeCode),
        employee,
      ]),
    );

    for (const profile of this.employeeService.getApplicationRecords()) {
      const employeeCode = normalizeEmployeeCodeForRoster(profile.EmployeeCode);
      if (!employeeCode || employeesByCode.has(employeeCode)) {
        continue;
      }

      employeesByCode.set(employeeCode, {
        ...profile,
        hub:
          profile.detail?.personalInfo.branchLocation ||
          profile.detail?.requisition.location ||
          '',
        role: profile.Designation || '',
        shifts: [],
      });
    }

    return Array.from(employeesByCode.values());
  });
  readonly monthlyUnannouncedLeaveReport = computed(() => {
    this.publicHolidayDatesLoaded();
    if (!this.unpaidLeaveReportLoaded()) {
      return [];
    }
    const dates = this.unpaidLeaveReportDates();
    const postedApplications = this.leaveApplications().filter((application) =>
      normalizeLeaveType(application.LeaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE) &&
      !/reject|cancel|void|deleted/i.test(application.RequestStatus),
    );
    const locallyPostedDates = this.postedUnannouncedLeaveDateKeys();
    const publicHolidayDates = new Set(
      dates.flatMap((date) => this.publicHolidayDatesForMonth(this.monthLabelForDate(date))),
    );
    return this.unpaidLeaveReportEmployees()
      .filter((employee) => !this.unpaidLeaveOnly || employeeShiftIsNotApplicable(employee))
      .map((employee) => ({
        employee,
        dates: unannouncedLeaveDatesNotCoveredByApplications(
          employee.EmployeeCode,
          dates.filter((date) => employeeShiftIsApplicable(employee as ApplicationFormRecord)
            ? rosterUnannouncedLeaveDates(
              employee.EmployeeCode,
              this.unpaidLeaveReportShifts(employee, this.monthLabelForDate(date)),
              [date],
              this.unpaidLeaveReportAttendance(),
              this.workstationService.workstations(),
              new Date(),
              publicHolidayDates,
            ).length > 0
            : nonShiftUnannouncedLeaveDates(
              employee.EmployeeCode,
              [date],
              this.unpaidLeaveReportAttendance(),
              publicHolidayDates,
              new Date(),
            ).length > 0),
          this.leaveApplications(),
        ),
      }))
      .filter((entry) => entry.dates.length > 0)
      .map((entry) => {
        const employeeKey = normalizeEmployeeCodeForRoster(entry.employee.EmployeeCode);
        return {
          ...entry,
          pendingDates: entry.dates.filter((date) =>
            !postedApplications.some((application) =>
              normalizeEmployeeCodeForRoster(application.EmployeeId) === employeeKey &&
              this.leaveApplicationCoversDate(application, date),
            ) &&
            !locallyPostedDates.has(`${entry.employee.EmployeeCode.toLowerCase()}|${date}`),
          ),
        };
      })
      .sort((left, right) => left.employee.EmployeeName.localeCompare(right.employee.EmployeeName));
  });
  readonly unpaidLeaveReportRows = computed<UnpaidLeaveReportRow[]>(() =>
    this.monthlyUnannouncedLeaveReport().map((entry) => {
      const requestStatus = entry.dates
        .map((date) => this.findUnannouncedLeaveApplication(entry.employee.EmployeeCode, date)?.RequestStatus.trim())
        .find((status): status is string => !!status && !/submitted/i.test(status));
      const pending = entry.pendingDates.length > 0;
      return {
        employee: entry.employee,
        dates: entry.dates,
        pendingDates: entry.pendingDates,
        leaveType: UNANNOUNCED_LEAVE_TYPE,
        pending,
        status: pending ? 'Unexcused' : requestStatus || 'Pending Response',
      };
    }),
  );
  readonly unpaidLeaveDepartmentOptions = computed(() =>
    [...new Set(this.unpaidLeaveReportRows()
      .map(({ employee }) => String(employee.Department ?? '').trim())
      .filter(Boolean))]
      .sort((left, right) => left.localeCompare(right)),
  );
  readonly filteredUnpaidLeaveReportRows = computed(() => {
    const department = this.unpaidLeaveDepartmentFilter().trim().toLowerCase();
    const employeeId = this.unpaidLeaveEmployeeFilter().trim().toLowerCase();
    const leaveType = this.unpaidLeaveTypeFilter();
    const query = this.unpaidLeaveReportSearch().trim().toLowerCase();
    return this.unpaidLeaveReportRows().filter(({ employee, status, leaveType: rowLeaveType }) =>
      (!department || String(employee.Department ?? '').toLowerCase() === department) &&
      (!employeeId || employee.EmployeeCode.toLowerCase().includes(employeeId)) &&
      (!leaveType || normalizeLeaveType(rowLeaveType) === normalizeLeaveType(leaveType)) &&
      (!query || [employee.EmployeeName, employee.EmployeeCode, employee.Department, status]
        .some((value) => String(value ?? '').toLowerCase().includes(query))),
    );
  });
  readonly paginatedUnpaidLeaveReportRows = computed(() => {
    const rows = this.filteredUnpaidLeaveReportRows();
    const pageSize = this.unpaidLeavePageSize();
    const page = Math.min(this.unpaidLeavePage(), this.unpaidLeaveTotalPages());
    const start = (page - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  });
  readonly unpaidLeaveTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredUnpaidLeaveReportRows().length / this.unpaidLeavePageSize())),
  );
  readonly unpaidLeavePendingCount = computed(() =>
    this.unpaidLeaveReportRows().reduce((total, row) => total + row.pendingDates.length, 0),
  );
  readonly unpaidLeaveTotalDays = computed(() =>
    this.unpaidLeaveReportRows().reduce((total, row) => total + row.dates.length, 0),
  );
  readonly unpaidLeavePendingExplanationCount = computed(() =>
    this.unpaidLeaveReportRows().filter((row) => row.status === 'Pending Response').length,
  );
  readonly unpaidLeaveTodayCount = computed(() => {
    const today = this.localDateString(new Date());
    return this.unpaidLeaveReportRows().filter((row) => row.dates.includes(today)).length;
  });
  readonly unpaidLeaveRepeatCount = computed(() => {
    return this.unpaidLeaveReportRows().filter((row) => row.dates.length > 1).length;
  });
  readonly selectedUnpaidLeaveRowCount = computed(() =>
    this.filteredUnpaidLeaveReportRows().filter(({ employee, pending }) =>
      pending && this.selectedUnpaidLeaveEmployees().has(employee.EmployeeCode),
    ).reduce((total, row) => total + row.pendingDates.length, 0),
  );
  readonly allUnpaidLeaveRowsSelected = computed(() => {
    const selectableRows = this.filteredUnpaidLeaveReportRows().filter((row) => row.pending);
    return selectableRows.length > 0 &&
      selectableRows.every(({ employee }) => this.selectedUnpaidLeaveEmployees().has(employee.EmployeeCode));
  });
  readonly filteredUnpaidLeaveReport = computed(() => {
    const query = this.unpaidLeaveReportSearch().trim().toLowerCase();
    if (!query) {
      return this.monthlyUnannouncedLeaveReport();
    }
    return this.monthlyUnannouncedLeaveReport().filter(({ employee }) =>
      [employee.EmployeeName, employee.EmployeeCode, employee.Department]
        .some((value) => String(value ?? '').toLowerCase().includes(query)),
    );
  });
  readonly monthlyUnannouncedLeaveTotalDays = computed(() =>
    this.filteredUnpaidLeaveReport().reduce((total, entry) => total + entry.dates.length, 0),
  );
  readonly selectedUnpaidLeaveEmployees = signal(new Set<string>());
  readonly unpaidLeaveReportPosting = signal(false);
  readonly unpaidLeaveReportProgress = signal({ completed: 0, total: 0 });
  readonly unpaidLeaveReportProgressPercent = computed(() => {
    const progress = this.unpaidLeaveReportProgress();
    return progress.total ? Math.round((progress.completed / progress.total) * 100) : 0;
  });
  readonly selectableUnpaidLeaveReportEntries = computed(() =>
    this.filteredUnpaidLeaveReport().filter((entry) => entry.pendingDates.length > 0),
  );
  readonly selectedUnpaidLeaveReportEntries = computed(() => {
    const selected = this.selectedUnpaidLeaveEmployees();
    return this.monthlyUnannouncedLeaveReport().filter(
      (entry) => entry.pendingDates.length > 0 && selected.has(entry.employee.EmployeeCode),
    );
  });
  readonly allUnpaidLeaveReportEmployeesSelected = computed(() => {
    const selectableEntries = this.selectableUnpaidLeaveReportEntries();
    const selected = this.selectedUnpaidLeaveEmployees();
    return selectableEntries.length > 0 &&
      selectableEntries.every(({ employee }) => selected.has(employee.EmployeeCode));
  });
  readonly shiftOptions = computed(() => rosterShiftOptions(this.workstationService.workstations()));
  readonly unassignedBranchOptions = [ALL_BRANCHES_FILTER, ...ROSTER_BRANCH_OPTIONS];
  readonly unassignedDepartmentOptions = computed(() => {
    const departments = [...new Set(
      this.unassignedEmployees()
        .map((employee) => String(employee.Department ?? '').trim())
        .filter(Boolean),
    )].sort((left, right) => left.localeCompare(right));
    const options = [
      { value: '', label: 'All Departments' },
      ...departments.map((department) => ({ value: department, label: department })),
    ];
    if (this.unassignedEmployees().some((employee) => !String(employee.Department ?? '').trim())) {
      options.push({ value: NO_DEPARTMENT_FILTER, label: 'No department' });
    }
    return options;
  });

  readonly visibleDays = computed<RosterDay[]>(() => {
    const [monthName, yearText] = this.monthLabel().split(' ');
    const year = Number(yearText);
    const monthIndex = new Date(`${monthName} 1, ${year}`).getMonth();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const monthHalf = this.selectedMonthHalf();
    const today = new Date();

    const days = Array.from({ length: daysInMonth }, (_, index) => {
      const date = index + 1;
      const day = new Date(year, monthIndex, date);
      return {
        date,
        weekday: day.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
        isToday:
          today.getFullYear() === year &&
          today.getMonth() === monthIndex &&
          today.getDate() === date,
        isHoliday: day.getDay() === 0 || day.getDay() === 6,
      };
    });
    return rosterDaysForMonthHalf(days, monthHalf);
  });

  readonly fullMonthDays = computed<RosterDay[]>(() => {
    const [monthName, yearText] = this.monthLabel().split(' ');
    const year = Number(yearText);
    const monthIndex = new Date(`${monthName} 1, ${year}`).getMonth();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const today = new Date();

    return Array.from({ length: daysInMonth }, (_, index) => {
      const date = index + 1;
      const day = new Date(year, monthIndex, date);
      return {
        date,
        weekday: day.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
        isToday:
          today.getFullYear() === year &&
          today.getMonth() === monthIndex &&
          today.getDate() === date,
        isHoliday: day.getDay() === 0 || day.getDay() === 6,
      };
    });
  });

  readonly branchHolidays = computed<BranchHoliday[]>(() => {
    const [monthName, yearText] = this.monthLabel().split(' ');
    const year = Number(yearText);
    const monthIndex = new Date(`${monthName} 1, ${year}`).getMonth();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

    return Array.from({ length: daysInMonth }, (_, index) => {
      const date = new Date(year, monthIndex, index + 1);
      const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
      return {
        date: index + 1,
        weekday,
        label: weekday === 'Sunday' ? 'Weekly holiday' : 'Weekend holiday',
      };
    }).filter((holiday) => holiday.weekday === 'Saturday' || holiday.weekday === 'Sunday');
  });

  readonly filteredEmployees = computed(() =>
    this.employees().filter((employee) =>
      matchesRosterBranch(employee.hub, this.selectedBranch(), this.branchOptions()),
    ),
  );
  readonly canPostBranchSchedule = computed(() =>
    hasSpecificRosterBranch(this.selectedBranch()),
  );
  readonly branchScheduleEmployees = computed<RosterEmployee[]>(() => {
    const branch = this.selectedBranch();
    if (!hasSpecificRosterBranch(branch)) {
      return [];
    }

    const branchOptions = this.branchOptions();
    const employeesByCode = new Map<string, RosterEmployee>();
    for (const employee of this.employees()) {
      const employeeBranch =
        employee.detail?.personalInfo.branchLocation ||
        employee.detail?.requisition.location ||
        employee.hub;
      const employeeCode = normalizeEmployeeCodeForRoster(employee.EmployeeCode);
      if (
        employeeCode &&
        matchesRosterBranch(employeeBranch, branch, branchOptions)
      ) {
        employeesByCode.set(employeeCode, employee);
      }
    }

    for (const [index, profile] of this.unassignedEmployees().entries()) {
      const employeeBranch =
        profile.detail?.personalInfo.branchLocation ||
        profile.detail?.requisition.location ||
        profile.Branch ||
        '';
      const employeeCode = normalizeEmployeeCodeForRoster(profile.EmployeeCode);
      if (
        employeeCode &&
        !employeesByCode.has(employeeCode) &&
        matchesRosterBranch(employeeBranch, branch, branchOptions)
      ) {
        employeesByCode.set(employeeCode, {
          ...this.toRosterEmployee(profile, index),
          hub: rosterBranchName(employeeBranch) || employeeBranch,
          shifts: this.rosterShiftsForMonth(profile.EmployeeCode, employeeBranch),
        });
      }
    }

    return Array.from(employeesByCode.values());
  });
  readonly branchScheduleHasAssignedDays = computed(() =>
    branchRosterScheduleDays(
      this.fullMonthDays().filter((day) => !this.isPastRosterDate(day.date)),
      this.branchScheduleShifts(),
    ).length > 0,
  );

  readonly filteredUnassignedEmployees = computed(() => {
    return filterUnassignedEmployees(
      this.unassignedEmployees(),
      this.unassignedSearchText(),
      this.unassignedDepartmentFilter(),
      this.unassignedBranchFilter(),
    );
  });

  readonly totalEmployees = computed(() => this.employees().length);
  readonly morningCount = computed(() => this.employees().filter((employee) => employee.shifts.some((shift) => this.shiftName(shift) === 'Morning')).length);
  readonly eveningCount = computed(() => this.employees().filter((employee) => employee.shifts.some((shift) => this.shiftName(shift) === 'Evening')).length);
  readonly nightCount = computed(() => this.employees().filter((employee) => employee.shifts.some((shift) => this.shiftName(shift) === 'Night')).length);
  readonly unassignedCount = computed(() => this.unassignedEmployees().length);
  readonly employeeDaysOff = computed(() => {
    const workstations = this.workstationService.workstations();
    return new Map(
      this.employees().map((employee) => [
        employee.EmployeeCode,
        rosterDaysOffCount(employee.shifts, workstations),
      ]),
    );
  });

  readonly allVisibleSelected = computed(() => {
    const visible = this.filteredEmployees();
    const selected = this.selectedEmployees();
    return visible.length > 0 && visible.every((employee) => selected.has(employee.EmployeeCode));
  });

  ngOnInit(): void {
    this.loadBranchOptions();
    this.loadWorkstations();
    this.loadEmployees();
  }

  togglePayrollSidebar(): void {
    if (this.unpaidLeaveOnly) {
      this.payrollLayout.toggleSidebar();
    }
  }

  private loadWorkstations(): void {
    if (this.workstationLoading()) {
      return;
    }
    this.workstationLoading.set(true);
    this.workstationService.fetchWorkstations().pipe(finalize(() => this.workstationLoading.set(false))).subscribe({
      error: (error: unknown) => {
        this.alertService.error('Shift Load Failed', formatApiErrorMessage(error, 'Could not load workstation shifts.'));
      },
    });
  }

  private loadBranchOptions(): void {
    this.employeeService.fetchCommissionBranches().subscribe({
      next: (branches) => this.branchOptions.set(branches),
      error: (error: unknown) => {
        this.alertService.error(
          'Branch Load Failed',
          formatApiErrorMessage(error, 'Could not load branch options.'),
        );
      },
    });
  }

  openWorkstationLegend(): void {
    this.workstationLegendOpen.set(true);
  }

  closeWorkstationLegend(): void {
    this.workstationLegendOpen.set(false);
  }

  openUnpaidLeaveReport(): void {
    const monthKey = rosterMonthKey(this.monthLabel());
    this.setUnpaidLeaveDateRange(
      `${monthKey}-01`,
      `${monthKey}-${String(rosterMonthDayCount(monthKey)).padStart(2, '0')}`,
    );
    this.unpaidLeaveReportSearch.set('');
    this.unpaidLeaveDepartmentFilter.set('');
    this.unpaidLeaveEmployeeFilter.set('');
    this.unpaidLeaveTypeFilter.set('');
    this.unpaidLeavePage.set(1);
    this.selectedUnpaidLeaveEmployees.set(new Set());
    this.unpaidLeaveReportOpen.set(true);
    this.preloadUnpaidLeavePublicHolidays();
    this.loadUnpaidLeaveReportAttendance();
  }

  closeUnpaidLeaveReport(): void {
    this.unpaidLeaveReportOpen.set(false);
    this.selectedUnpaidLeaveEmployees.set(new Set());
    this.unpaidLeaveReportRequestId++;
    this.unpaidLeaveReportRequest?.unsubscribe();
    if (this.unpaidLeaveOnly) {
      void this.router.navigateByUrl('/payroll-master/attendance-managment');
    }
    this.unpaidLeaveReportRequest = undefined;
    this.unpaidLeaveReportLoading.set(false);
  }

  changeUnpaidLeaveReportMonth(offset: number): void {
    const date = new Date(`${this.unpaidLeaveFromDate()}T00:00:00`);
    date.setMonth(date.getMonth() + offset);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    this.setUnpaidLeaveDateRange(
      `${monthKey}-01`,
      `${monthKey}-${String(new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()).padStart(2, '0')}`,
    );
    this.selectedUnpaidLeaveEmployees.set(new Set());
    this.unpaidLeavePage.set(1);
    this.preloadUnpaidLeavePublicHolidays();
    this.loadUnpaidLeaveReportAttendance();
  }

  applyUnpaidLeaveFilters(): void {
    const fromDate = this.unpaidLeaveFromDate();
    const toDate = this.unpaidLeaveToDate();
    if (!fromDate || !toDate || fromDate > toDate) {
      this.alertService.warning('Invalid Date Range', 'Choose a valid start and end date for the unpaid leave report.');
      return;
    }
    this.setUnpaidLeaveDateRange(fromDate, toDate);
    this.unpaidLeavePage.set(1);
    this.selectedUnpaidLeaveEmployees.set(new Set());
    this.preloadUnpaidLeavePublicHolidays();
    this.loadUnpaidLeaveReportAttendance();
  }

  clearUnpaidLeaveFilters(): void {
    const monthKey = rosterMonthKey(this.unpaidLeaveReportMonth());
    this.setUnpaidLeaveDateRange(
      `${monthKey}-01`,
      `${monthKey}-${String(rosterMonthDayCount(monthKey)).padStart(2, '0')}`,
    );
    this.unpaidLeaveDepartmentFilter.set('');
    this.unpaidLeaveEmployeeFilter.set('');
    this.unpaidLeaveTypeFilter.set('');
    this.unpaidLeaveReportSearch.set('');
    this.unpaidLeavePage.set(1);
    this.selectedUnpaidLeaveEmployees.set(new Set());
    this.preloadUnpaidLeavePublicHolidays();
    this.loadUnpaidLeaveReportAttendance();
  }

  setUnpaidLeavePage(page: number): void {
    this.unpaidLeavePage.set(Math.max(1, Math.min(page, this.unpaidLeaveTotalPages())));
  }

  viewUnpaidLeaveDetails(row: UnpaidLeaveReportRow): void {
    this.unpaidLeaveDetails.set(row);
  }

  closeUnpaidLeaveDetails(): void {
    this.unpaidLeaveDetails.set(null);
  }

  async postUnpaidLeaveRow(row: UnpaidLeaveReportRow): Promise<void> {
    if (!row.pending) {
      return;
    }
    this.selectedUnpaidLeaveEmployees.set(new Set([row.employee.EmployeeCode]));
    await this.postSelectedUnpaidLeaveReportEmployees();
  }

  formatUnpaidLeaveDate(date: string): string {
    const parsedDate = new Date(`${date}T00:00:00`);
    return Number.isNaN(parsedDate.getTime())
      ? date
      : parsedDate.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
  }

  formatUnpaidLeaveDates(dates: string[]): string {
    return dates.map((date) => this.formatUnpaidLeaveDate(date)).join(', ');
  }

  private setUnpaidLeaveDateRange(fromDate: string, toDate: string): void {
    this.unpaidLeaveFromDate.set(fromDate);
    this.unpaidLeaveToDate.set(toDate);
    this.unpaidLeaveReportMonth.set(this.monthLabelForDate(fromDate));
  }

  private unpaidLeaveReportDates(): string[] {
    const fromDate = this.unpaidLeaveFromDate();
    const toDate = this.unpaidLeaveToDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) {
      return [];
    }

    const cursor = new Date(`${fromDate}T00:00:00`);
    const end = new Date(`${toDate}T00:00:00`);
    const dates: string[] = [];
    while (cursor <= end) {
      dates.push(this.localDateString(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
  }

  private monthLabelForDate(date: string): string {
    const parsedDate = new Date(`${date.slice(0, 7)}-01T00:00:00`);
    return Number.isNaN(parsedDate.getTime())
      ? this.unpaidLeaveReportMonth()
      : parsedDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  }

  private preloadUnpaidLeavePublicHolidays(): void {
    for (const date of this.unpaidLeaveReportDates()) {
      this.publicHolidayDatesForMonth(this.monthLabelForDate(date));
    }
  }

  private leaveApplicationCoversDate(application: LeaveApplicationRecord, date: string): boolean {
    return leaveApplicationCoversDate(application, date);
  }

  private findUnannouncedLeaveApplication(
    employeeCode: string,
    date: string,
  ): LeaveApplicationRecord | undefined {
    const employeeKey = normalizeEmployeeCodeForRoster(employeeCode);
    return this.leaveApplications().find((application) =>
      normalizeEmployeeCodeForRoster(application.EmployeeId) === employeeKey &&
      normalizeLeaveType(application.LeaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE) &&
      !/reject|cancel|void|deleted/i.test(application.RequestStatus) &&
      this.leaveApplicationCoversDate(application, date),
    );
  }

  toggleUnpaidLeaveReportEmployee(employeeCode: string, checked: boolean): void {
    this.selectedUnpaidLeaveEmployees.update((selected) => {
      const next = new Set(selected);
      if (checked) {
        next.add(employeeCode);
      } else {
        next.delete(employeeCode);
      }
      return next;
    });
  }

  toggleAllUnpaidLeaveReportEmployees(checked: boolean): void {
    const visibleCodes = this.selectableUnpaidLeaveReportEntries()
      .map(({ employee }) => employee.EmployeeCode);
    this.selectedUnpaidLeaveEmployees.update((selected) => {
      const next = new Set(selected);
      for (const employeeCode of visibleCodes) {
        if (checked) {
          next.add(employeeCode);
        } else {
          next.delete(employeeCode);
        }
      }
      return next;
    });
  }

  toggleAllUnpaidLeaveReportRows(checked: boolean): void {
    const employeeCodes = new Set(
      this.filteredUnpaidLeaveReportRows()
        .filter((row) => row.pending)
        .map(({ employee }) => employee.EmployeeCode),
    );
    this.selectedUnpaidLeaveEmployees.update((selected) => {
      const next = new Set(selected);
      for (const employeeCode of employeeCodes) {
        if (checked) {
          next.add(employeeCode);
        } else {
          next.delete(employeeCode);
        }
      }
      return next;
    });
  }

  private loadUnpaidLeaveReportAttendance(): void {
    this.unpaidLeaveReportRequest?.unsubscribe();
    const requestId = ++this.unpaidLeaveReportRequestId;
    this.unpaidLeaveReportAttendance.set(new Map());
    this.unpaidLeaveReportLoaded.set(false);
    this.unpaidLeaveReportError.set('');
    const employees = this.unpaidLeaveReportEmployees();
    if (!employees.length) {
      this.unpaidLeaveReportLoaded.set(true);
      this.unpaidLeaveReportLoading.set(false);
      return;
    }

    const fromDate = this.unpaidLeaveFromDate();
    const toDate = this.unpaidLeaveToDate();
    if (!fromDate || !toDate || fromDate > toDate) {
      this.unpaidLeaveReportLoading.set(false);
      this.unpaidLeaveReportError.set('Choose a valid date range before loading attendance.');
      return;
    }
    this.unpaidLeaveReportLoading.set(true);
    this.unpaidLeaveReportRequest = this.attendanceService
      .fetchRosterAttendance(employees, fromDate, toDate)
      .pipe(finalize(() => {
        if (requestId === this.unpaidLeaveReportRequestId) {
          this.unpaidLeaveReportLoading.set(false);
        }
      }))
      .subscribe({
        next: (attendance) => {
          if (requestId !== this.unpaidLeaveReportRequestId) {
            return;
          }
          this.unpaidLeaveReportAttendance.set(attendance);
          this.unpaidLeaveReportLoaded.set(true);
        },
        error: (error: unknown) => {
          if (requestId !== this.unpaidLeaveReportRequestId) {
            return;
          }
          this.unpaidLeaveReportError.set(
            formatApiErrorMessage(error, `Could not load attendance for ${this.unpaidLeaveReportMonth()}.`),
          );
        },
      });
  }

  openBranchHolidays(): void {
    this.branchHolidaysOpen.set(true);
  }

  closeBranchHolidays(): void {
    this.branchHolidaysOpen.set(false);
  }

  openBranchScheduleDialog(): void {
    if (!hasSpecificRosterBranch(this.selectedBranch())) {
      this.alertService.validation('Select a specific branch before posting a branch roster.');
      return;
    }
    if (this.hasChanges()) {
      this.alertService.validation('Save roster changes before posting a branch roster.');
      return;
    }

    const targets = this.branchScheduleEmployees();
    if (!targets.length) {
      this.alertService.validation('No available employees were found for the selected branch.');
      return;
    }

    const branchId = this.selectedBranch();
    const branch = this.branchOptions().find((option) => option.id === branchId);
    this.branchScheduleBranch.set({
      id: branchId,
      name: branch?.name ?? branchId,
    });
    this.branchScheduleTargets.set(targets);
    this.branchScheduleShifts.set(
      this.rosterLoadIndex?.templatesByBranch.get(
        normalizeRosterBranchKey(branch?.name ?? branchId),
      )?.shifts ??
      Array.from({ length: 7 }, () => '+'),
    );
    this.branchScheduleProgress.set({ processed: 0, total: targets.length, posted: 0, failed: 0 });
    this.branchScheduleFailures.set([]);
    this.branchScheduleProfileWarnings.set([]);
    this.branchScheduleOpen.set(true);
  }

  closeBranchScheduleDialog(): void {
    if (this.branchSchedulePosting()) {
      return;
    }
    this.branchScheduleOpen.set(false);
  }

  setBranchScheduleShift(dayIndex: number, shift: ShiftCode): void {
    if (this.branchSchedulePosting()) {
      return;
    }
    const workstation = findWorkstationForRosterShift(
      shift,
      this.workstationService.workstations(),
    );
    this.branchScheduleShifts.update((shifts) =>
      applyRosterWorkstationWeekdayRange(
        shifts,
        dayIndex,
        shift,
        workstation?.fromDay,
        workstation?.toDay,
      ),
    );
  }

  async postBranchSchedule(): Promise<void> {
    if (this.branchSchedulePosting()) {
      return;
    }

    const branch = this.branchScheduleBranch();
    const targets = this.branchScheduleTargets();
    if (!branch || !hasSpecificRosterBranch(branch.id) || !targets.length) {
      this.alertService.validation('Select a specific branch with available employees before posting.');
      return;
    }
    if (this.hasChanges()) {
      this.alertService.validation('Save roster changes before posting a branch roster.');
      return;
    }

    const monthDays = this.fullMonthDays().filter((day) => !this.isPastRosterDate(day.date));
    const assignedDays = branchRosterScheduleDays(monthDays, this.branchScheduleShifts());
    if (!assignedDays.length) {
      this.alertService.validation('Select a shift for at least one day before posting.');
      return;
    }

    const unassignedDayCount = monthDays.length - assignedDays.length;
    if (
      unassignedDayCount > 0 &&
      !(await this.alertService.confirmWarning(
        'Unassigned days remain',
        `${unassignedDayCount} day(s) have no shift. Continue to post only the selected shifts for all ${targets.length} employees in ${branch.name}?`,
        'Post selected shifts',
      ))
    ) {
      return;
    }

    const unassignedCodes = new Set(
      this.unassignedEmployees().map((employee) =>
        normalizeEmployeeCodeForRoster(employee.EmployeeCode),
      ),
    );
    const missingProfile = targets.find((employee) =>
      unassignedCodes.has(normalizeEmployeeCodeForRoster(employee.EmployeeCode)) &&
      (!employee.apiId?.trim() || !employee.detail),
    );
    if (missingProfile) {
      this.alertService.validation(
        `Profile details for ${missingProfile.EmployeeName} are unavailable. Reload the employee list and try again.`,
      );
      return;
    }

    const templateNote = branchRosterTemplateNote(
      this.branchScheduleShifts(),
      Date.now(),
      rosterMonthKey(this.monthLabel()),
    );
    const batches = targets.map((employee) => ({
      employee,
      rows: assignedDays.map(({ day, shift }) => ({
        employee_id: this.toApiEmployeeId(employee.EmployeeCode),
        shift_date: this.rosterDate(day.date),
        shift: this.toApiShift(shift),
        role: employee.role,
        hub: branch.name,
        note: templateNote,
      })),
    }));

    this.branchScheduleProgress.set({
      processed: 0,
      total: batches.length,
      posted: 0,
      failed: 0,
    });
    this.branchScheduleFailures.set([]);
    this.branchScheduleProfileWarnings.set([]);
    this.branchSchedulePosting.set(true);
    this.saving.set(true);

    from(batches)
      .pipe(
        concatMap(({ employee, rows }) => {
          const employeeCode = normalizeEmployeeCodeForRoster(employee.EmployeeCode);
          const result: BranchSchedulePostResult = {
            employee,
            rows,
            rosterPosted: false,
            rosterError: null,
            profileUpdated: false,
            profileError: null,
          };
          return this.saveRosterRows(rows).pipe(
            concatMap(() => {
              const rosterPostedResult = { ...result, rosterPosted: true };
              if (!unassignedCodes.has(employeeCode)) {
                return of(rosterPostedResult);
              }

              const profileId = employee.apiId?.trim();
              const detail = employee.detail;
              if (!profileId || !detail) {
                return of({
                  ...rosterPostedResult,
                  profileError: new Error('Employee profile details are unavailable.'),
                });
              }

              const profilePayload: EmployeeProfileAddPayload = {
                ...this.employeeService.buildFlatEmployeeProfilePayload(detail),
                flag: '1',
              };
              return this.employeeService.updateEmployeeProfile(profileId, profilePayload).pipe(
                map(() => ({ ...rosterPostedResult, profileUpdated: true })),
                catchError((profileError: unknown) => of({ ...rosterPostedResult, profileError })),
              );
            }),
            catchError((rosterError: unknown) => of({ ...result, rosterError })),
            tap((postResult) => {
              const rosterFailed = !postResult.rosterPosted;
              this.branchScheduleProgress.update((progress) => ({
                ...progress,
                processed: progress.processed + 1,
                posted: progress.posted + (rosterFailed ? 0 : 1),
                failed: progress.failed + (rosterFailed ? 1 : 0),
              }));

              if (rosterFailed) {
                this.branchScheduleFailures.update((failures) => [
                  ...failures,
                  {
                    employeeName: employee.EmployeeName,
                    message: formatApiErrorMessage(
                      postResult.rosterError,
                      'Could not post this employee roster.',
                    ),
                  },
                ]);
                return;
              }

              this.syncRosterRecords(rows);
              const updatedShifts = this.rosterShiftsForMonth(employee.EmployeeCode, branch.name);
              for (const { day, shift } of assignedDays) {
                updatedShifts[day.date - 1] = shift;
              }
              const updatedEmployee = {
                ...employee,
                hub: branch.name,
                shifts: updatedShifts,
              };
              this.employees.update((employees) => {
                const employeeCode = normalizeEmployeeCodeForRoster(employee.EmployeeCode);
                const exists = employees.some((item) =>
                  normalizeEmployeeCodeForRoster(item.EmployeeCode) === employeeCode,
                );
                return exists
                  ? employees.map((item) =>
                    normalizeEmployeeCodeForRoster(item.EmployeeCode) === employeeCode
                      ? updatedEmployee
                      : item,
                  )
                  : [...employees, updatedEmployee];
              });
              this.originalRosterShifts.set(employee.EmployeeCode, [...updatedShifts]);
              this.unassignedEmployees.update((employees) =>
                employees.filter((item) =>
                  normalizeEmployeeCodeForRoster(item.EmployeeCode) !==
                  normalizeEmployeeCodeForRoster(employee.EmployeeCode),
                ),
              );

              if (unassignedCodes.has(employeeCode) && !postResult.profileUpdated) {
                this.branchScheduleProfileWarnings.update((warnings) => [
                  ...warnings,
                  {
                    employeeName: employee.EmployeeName,
                    message: formatApiErrorMessage(
                      postResult.profileError,
                      'The roster was posted, but the employee profile flag could not be updated.',
                    ),
                  },
                ]);
              }
            }),
          );
        }),
        finalize(() => {
          this.branchSchedulePosting.set(false);
          this.saving.set(false);
        }),
      )
      .subscribe({
        complete: () => {
          const progress = this.branchScheduleProgress();
          const profileWarnings = this.branchScheduleProfileWarnings().length;
          if (progress.failed) {
            const details = [
              `${progress.posted} of ${progress.total} employee rosters posted`,
              `${progress.failed} roster post(s) failed`,
              profileWarnings ? `${profileWarnings} profile update(s) failed` : '',
            ].filter(Boolean).join('; ');
            this.alertService.error('Branch Roster Partially Posted', details);
            return;
          }

          if (profileWarnings) {
            this.alertService.error(
              'Roster Posted, Profile Update Failed',
              `All ${progress.posted} employee rosters were posted, but ${profileWarnings} profile update(s) failed.`,
            );
            return;
          }

          this.alertService.success(
            'Branch Roster Posted',
            `The weekday schedule for ${branch.name} was saved and will recur in future months. ${progress.posted} employees were updated.`,
          );
          this.branchScheduleOpen.set(false);
        },
        error: (error: unknown) => {
          this.alertService.error(
            'Branch Roster Post Failed',
            formatApiErrorMessage(error, 'Could not post the branch roster.'),
          );
        },
      });
  }

  loadEmployees(): void {
    this.loading.set(true);
    forkJoin({
      roster: this.employeeService.fetchEmployeeRosterList(),
      profiles: this.employeeService.fetchEmployeeProfiles(),
      leaveApplications: this.leaveApplicationService.fetchLeaveApplications().pipe(
        catchError((error: unknown) => {
          this.alertService.error(
            'Leave Applications Load Failed',
            formatApiErrorMessage(error, 'Leave dates could not be loaded for the roster.'),
          );
          return of([] as LeaveApplicationRecord[]);
        }),
      ),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ roster, profiles, leaveApplications }: {
          roster: EmployeeRosterListRecord[];
          profiles: ApplicationFormRecord[];
          leaveApplications: LeaveApplicationRecord[];
        }) => {
          this.leaveApplications.set(leaveApplications);
          this.rosterRecords = roster;
          const rosterIndex = buildEmployeeRosterLoadIndex(roster);
          this.rosterLoadIndex = rosterIndex;
          const profileIndex = buildEmployeeRosterProfileIndex(
            profiles,
            rosterIndex.assignedEmployeeCodes,
          );
          this.rosterShiftIndex = rosterIndex.shiftsByMonth;
          const rosterEmployees = this.toRosterEmployees(
            rosterIndex.recordsByEmployee,
            profileIndex.profilesByCode,
          );
          this.employees.set(rosterEmployees);
          this.originalRosterShifts = new Map(
            rosterEmployees.map((employee) => [employee.EmployeeCode, [...employee.shifts]]),
          );
          this.unassignedEmployees.set(profileIndex.unassignedEmployees);
          if (this.unpaidLeaveOnly) {
            this.openUnpaidLeaveReport();
          } else {
            this.loadRosterAttendance();
          }
        },
        error: (error) => {
          this.alertService.error(
            'Roster Load Failed',
            formatApiErrorMessage(error, 'Could not load roster employees and shifts.'),
          );
        },
      });
  }

  openUnassignedDialog(): void {
    this.unassignedSearchText.set('');
    this.unassignedDepartmentFilter.set('');
    this.unassignedBranchFilter.set(ALL_BRANCHES_FILTER);
    this.unassignedDialogOpen.set(true);
  }

  closeUnassignedDialog(): void {
    this.unassignedDialogOpen.set(false);
    this.unassignedSearchText.set('');
    this.unassignedDepartmentFilter.set('');
    this.unassignedBranchFilter.set(ALL_BRANCHES_FILTER);
  }

  openEmployeeSummary(employee: RosterEmployee): void {
    this.employeeSummaryDialog.set(employee);
    this.syncEmployeeProfileFromPostedUnannouncedLeave(employee);
  }

  closeEmployeeSummary(): void {
    this.employeeSummaryDialog.set(null);
  }

  openPaidLeaveDates(employee: RosterEmployee): void {
    this.paidLeaveDatesDialog.set({
      employee,
      dates: rosterPaidLeaveDates(this.requestedLeaveDateKeys(), employee.EmployeeCode),
    });
  }

  closePaidLeaveDates(): void {
    this.paidLeaveDatesDialog.set(null);
  }

  updateShiftsFromEmployeeSummary(): void {
    const employee = this.employeeSummaryDialog();
    if (!employee) {
      return;
    }
    this.closeEmployeeSummary();
    this.openEmployeeCalendar(employee);
  }

  async postEmployeeUnannouncedLeave(): Promise<void> {
    const employee = this.employeeSummaryDialog();
    if (!employee || this.confirmingUnannouncedLeave() || this.postingUnannouncedLeave()) {
      return;
    }
    if (this.syncingUnannouncedLeaveProfile()) {
      this.alertService.warning(
        'Unannounced Leave Sync In Progress',
        'Wait for the year-to-date leave count to finish syncing before posting additional leave.',
      );
      return;
    }
    if (!this.rosterAttendanceLoaded()) {
      this.alertService.warning('Attendance Not Ready', 'Wait for the selected month attendance to load before posting leave.');
      return;
    }
    const dates = this.pendingUnannouncedLeaveDates();
    if (!dates.length) {
      this.alertService.warning('No New Leave Dates', 'There are no unposted unannounced leave dates for this employee in the selected month.');
      return;
    }
    if (!employee.apiId?.trim() || !employee.detail) {
      this.alertService.error('Employee Profile Missing', 'Could not update the employee leave balance because profile details are unavailable.');
      return;
    }

    const firstDate = dates[0];
    const lastDate = dates[dates.length - 1];
    this.confirmingUnannouncedLeave.set(true);
    let confirmed: boolean;
    try {
      confirmed = await this.alertService.confirmWarning(
        'Post Unannounced Leave?',
        `Create one Unannounced Leave request for ${employee.EmployeeName} covering ${firstDate} to ${lastDate}, with ${dates.length} detected leave day(s)?`,
        'Post Leave Request',
      );
    } finally {
      this.confirmingUnannouncedLeave.set(false);
    }
    if (!confirmed) {
      return;
    }

    this.postingUnannouncedLeave.set(true);
    this.submitUnannouncedLeaveDates(employee, dates).pipe(
      switchMap((postResult) =>
        this.updateProfileAfterPostedUnannouncedLeave(employee, postResult.successfulDates).pipe(
          map((profileResult) => ({ ...postResult, ...profileResult })),
        ),
      ),
      finalize(() => this.postingUnannouncedLeave.set(false)),
    ).subscribe({
      next: ({ results, successfulDates, profileUpdated, profileError }) => {
        const failedRanges = results.filter((result) => result.error !== null);
        if (!successfulDates.length) {
          const firstError = failedRanges[0]?.error;
          this.alertService.error(
            'Leave Posting Failed',
            formatApiErrorMessage(firstError, 'No unannounced leave applications could be posted.'),
          );
          return;
        }
        if (!profileUpdated) {
          this.alertService.error(
            'Leave Balance Update Failed',
            `The leave application(s) for ${successfulDates.length} day(s) were posted, but the employee profile could not be updated. ${formatApiErrorMessage(profileError, 'Retry the profile update before posting more leave.')}`,
          );
          return;
        }
        if (failedRanges.length) {
          const failedRangeLabels = failedRanges
            .map(({ dateRange, error }) =>
              `${dateRange[0]} to ${dateRange[dateRange.length - 1]}: ${formatApiErrorMessage(error, 'The request was rejected.')}`,
            )
            .join(', ');
          this.alertService.error(
            'Some Leave Dates Were Not Posted',
            `${successfulDates.length} day(s) were posted and recorded. Failed date range(s): ${failedRangeLabels}.`,
          );
          return;
        }
        this.alertService.success(
          'Unannounced Leave Posted',
          `${successfulDates.length} day(s) were posted and recorded for ${employee.EmployeeName}.`,
        );
      },
      error: (error: unknown) => {
        this.alertService.error(
          'Unannounced Leave Setup Failed',
          formatApiErrorMessage(error, 'Could not load or create the Unannounced Leave type.'),
        );
      },
    });
  }

  async postSelectedUnpaidLeaveReportEmployees(): Promise<void> {
    if (this.unpaidLeaveReportPosting()) {
      return;
    }
    if (this.unpaidLeaveReportLoading() || !this.unpaidLeaveReportLoaded()) {
      this.alertService.warning('Attendance Not Ready', 'Wait for the selected month report to finish loading before posting leave.');
      return;
    }

    const selectedEntries = this.selectedUnpaidLeaveReportEntries();
    if (!selectedEntries.length) {
      this.alertService.warning('No Employees Selected', 'Select at least one employee with unposted unannounced leave dates.');
      return;
    }
    const totalDays = selectedEntries.reduce((total, entry) => total + entry.pendingDates.length, 0);
    this.unpaidLeaveReportPosting.set(true);
    let confirmed = false;
    try {
      confirmed = await this.alertService.confirmWarning(
        'Post Unannounced Leave?',
        `Create one leave request for each of ${selectedEntries.length} selected employee(s), covering ${totalDays} unposted leave day(s) in ${this.unpaidLeaveReportMonth()}?`,
        'Post Selected Leave',
      );
    } finally {
      this.unpaidLeaveReportPosting.set(false);
    }
    if (!confirmed) {
      return;
    }

    this.unpaidLeaveReportProgress.set({ completed: 0, total: selectedEntries.length });
    const formNumberSequence = { value: Date.now() % 10_000 };
    this.unpaidLeaveReportPosting.set(true);
    this.ensureUnannouncedLeaveType().pipe(
      switchMap((leaveType) =>
        from(selectedEntries).pipe(
          concatMap(({ employee, pendingDates }) => {
            if (!employee.apiId?.trim() || !employee.detail) {
              return of({
                employee,
                successfulDates: [],
                postingError: new Error('Employee profile details are unavailable.'),
                profileError: null,
              });
            }
            return this.submitUnannouncedLeaveDates(
              employee,
              pendingDates,
              formNumberSequence,
              leaveType,
              false,
            ).pipe(
              switchMap((postResult) => {
                const successfulDates = postResult.successfulDates;
                const postingError = postResult.results.find((result) => result.error !== null)?.error ?? null;
                if (!successfulDates.length) {
                  return of({ employee, successfulDates, postingError, profileError: null });
                }
                return this.updateProfileAfterPostedUnannouncedLeave(employee, successfulDates).pipe(
                  map((profileResult) => ({
                    employee,
                    successfulDates,
                    postingError,
                    profileError: profileResult.profileError,
                  })),
                );
              }),
              catchError((postingError: unknown) => of({
                employee,
                successfulDates: [],
                postingError,
                profileError: null,
              })),
            );
          }),
          tap(() =>
            this.unpaidLeaveReportProgress.update((progress) => ({
              ...progress,
              completed: progress.completed + 1,
            })),
          ),
          toArray(),
        ),
      ),
      finalize(() => this.unpaidLeaveReportPosting.set(false)),
    ).subscribe({
      next: (results) => {
        const successfulResults = results.filter((result) => result.successfulDates.length > 0);
        const failedResults = results.filter((result) => result.postingError !== null);
        const profileFailures = results.filter((result) => result.profileError !== null);
        const successfulCodes = new Set(successfulResults.map(({ employee }) => employee.EmployeeCode));
        if (successfulResults.length > 0) {
          this.refreshRosterLeaveApplications();
        }
        this.selectedUnpaidLeaveEmployees.update((selected) =>
          new Set(Array.from(selected).filter((employeeCode) => !successfulCodes.has(employeeCode))),
        );

        const failures = [
          ...failedResults.map(({ employee, postingError }) =>
            `${employee.EmployeeName}: ${formatApiErrorMessage(postingError, 'The request was rejected.')}`,
          ),
          ...profileFailures.map(({ employee, profileError }) =>
            `${employee.EmployeeName}: the leave request was posted, but the profile balance was not updated. ${formatApiErrorMessage(profileError, 'Could not update the employee profile.')}`,
          ),
        ];
        if (failures.length) {
          const successfulDays = successfulResults.reduce((total, result) => total + result.successfulDates.length, 0);
          this.alertService.error(
            'Unannounced Leave Posting Completed with Issues',
            `${successfulResults.length} request(s) for ${successfulDays} day(s) posted. Issues:\n${failures.join('\n')}`,
          );
        } else {
          const postedDays = successfulResults.reduce((total, result) => total + result.successfulDates.length, 0);
          this.alertService.success(
            'Unannounced Leave Posted',
            `${successfulResults.length} request(s) for ${postedDays} day(s) were posted successfully.`,
          );
        }
      },
      error: (error: unknown) => {
        this.alertService.error(
          'Unannounced Leave Posting Failed',
          formatApiErrorMessage(error, 'Could not post selected unannounced leave requests.'),
        );
      },
    });
  }

  private ensureUnannouncedLeaveType(): Observable<string> {
    return this.leaveTypeService.fetchLeaveTypes().pipe(
      retryRateLimitedRequest(),
      switchMap((leaveTypes) => {
        const leaveTypeExists = leaveTypes.some((leaveType) =>
          [leaveType.name, leaveType.code]
            .some((value) => normalizeLeaveType(value) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE)),
        );
        return leaveTypeExists
          ? of(UNANNOUNCED_LEAVE_TYPE)
          : this.leaveTypeService.addLeaveType({
              name: UNANNOUNCED_LEAVE_TYPE,
              code: UNANNOUNCED_LEAVE_TYPE,
              description: UNANNOUNCED_LEAVE_DESCRIPTION,
              status: 1,
            }).pipe(retryRateLimitedRequest(), map(() => UNANNOUNCED_LEAVE_TYPE));
      }),
    );
  }

  private submitUnannouncedLeaveDates(
    employee: RosterEmployee,
    dates: string[],
    formNumberSequence: UnannouncedLeaveFormNumberSequence = { value: Date.now() % 10_000 },
    knownLeaveType?: string,
    refreshLeaveListAfterPost = true,
  ): Observable<UnannouncedLeavePostResult> {
    const dateRange = rosterUnannouncedLeaveDateRange(dates);
    const leaveType$ = knownLeaveType ? of(knownLeaveType) : this.ensureUnannouncedLeaveType();
    return leaveType$.pipe(
      switchMap((leaveType) => {
        const postWithAvailableFormNumber = (duplicateAttempts: number): Observable<unknown | null> => {
          const sequence = formNumberSequence.value;
          formNumberSequence.value = (sequence + 1) % 10_000;
          const payload = this.buildUnannouncedLeavePayload(employee, leaveType, dateRange, sequence, 0);
          return this.leaveApplicationService.addLeaveApplication(payload).pipe(
            map(() => null),
            retryRateLimitedRequest(),
            catchError((error: unknown) => {
              if (isDuplicateFormNumberError(error) && duplicateAttempts < 3) {
                return postWithAvailableFormNumber(duplicateAttempts + 1);
              }
              return of(error);
            }),
          );
        };

        return postWithAvailableFormNumber(0).pipe(
          map((error) => {
            const result = { dateRange, error };
            const results = [result];
            const successfulDates = result.error === null ? dateRange : [];
            this.postedUnannouncedLeaveDateKeys.update((current) => {
              const next = new Set(current);
              for (const date of successfulDates) {
                next.add(`${employee.EmployeeCode.toLowerCase()}|${date}`);
              }
              return next;
            });
            if (successfulDates.length && refreshLeaveListAfterPost) {
              this.refreshRosterLeaveApplications();
            }
            return { results, successfulDates };
          }),
        );
      }),
    );
  }

  private updateProfileAfterPostedUnannouncedLeave(
    employee: RosterEmployee,
    successfulDates: string[],
  ): Observable<UnannouncedLeaveProfileUpdateResult> {
    if (!successfulDates.length) {
      return of({ profileUpdated: false, profileError: null });
    }
    const updatedDetail = applyRosterUnannouncedLeaveCount(employee.detail!, successfulDates.length);
    const updatedEmployee = { ...employee, detail: updatedDetail };
    const profilePayload = this.employeeService.buildFlatEmployeeProfilePayload(updatedDetail);
    return this.employeeService.updateEmployeeProfile(employee.apiId!, profilePayload).pipe(
      retryRateLimitedRequest(),
      map(() => {
        this.employeeService.upsertApplicationRecord(updatedEmployee);
        this.employees.update((employees) =>
          employees.map((item) =>
            item.EmployeeCode === employee.EmployeeCode ? updatedEmployee : item,
          ),
        );
        if (this.employeeSummaryDialog()?.EmployeeCode === employee.EmployeeCode) {
          this.employeeSummaryDialog.set(updatedEmployee);
        }
        return { profileUpdated: true, profileError: null };
      }),
      catchError((profileError: unknown) => of({
        profileUpdated: false,
        profileError,
      })),
    );
  }

  openUnassignedCalendar(employee: ApplicationFormRecord): void {
    this.closeUnassignedDialog();
    this.loadWorkstations();
    this.editingRosterCalendar.set(false);
    this.calendarOriginalShifts = [];
    const rosterEmployee = this.toRosterEmployee(employee, 0);
    const hub = rosterBranchName(
      employee.detail?.personalInfo?.branchLocation || employee.detail?.requisition?.location,
    ) || 'Lahore HO';
    this.unassignedCalendarEmployee.set({
      ...rosterEmployee,
      hub,
      shifts: this.rosterShiftsForMonth(employee.EmployeeCode, hub),
    });
    this.unassignedSelectedShift.set(null);
  }

  openEmployeeCalendar(employee: RosterEmployee): void {
    this.loadWorkstations();
    const shifts = this.rosterShiftsForMonth(employee.EmployeeCode, employee.hub);
    this.editingRosterCalendar.set(true);
    this.calendarOriginalShifts = [...shifts];
    this.unassignedCalendarEmployee.set({ ...employee, shifts });
    this.unassignedSelectedShift.set(null);
  }

  closeUnassignedCalendar(): void {
    this.unassignedCalendarEmployee.set(null);
    this.unassignedSelectedShift.set(null);
    this.editingRosterCalendar.set(false);
    this.calendarOriginalShifts = [];
  }

  selectUnassignedShift(shift: ShiftCode): void {
    this.unassignedSelectedShift.set(shift);
  }

  assignUnassignedDay(dayIndex: number): void {
    const day = this.fullMonthDays()[dayIndex];
    if (!day) {
      return;
    }
    if (this.isPastRosterDate(day.date)) {
      this.alertService.validation('Past roster dates cannot be changed.');
      return;
    }
    const shift = this.unassignedSelectedShift();
    if (!shift) {
      this.alertService.validation('Select a shift first.');
      return;
    }
    this.unassignedCalendarEmployee.update((employee) => {
      if (!employee) {
        return employee;
      }
      return {
        ...employee,
        shifts: applyRosterShiftForDate(employee.shifts, day.date, shift),
      };
    });
  }

  async submitUnassignedCalendar(): Promise<void> {
    const employee = this.unassignedCalendarEmployee();
    const days = this.fullMonthDays()
      .map((day, index) => ({ day, index }))
      .filter(({ day }) => !this.isPastRosterDate(day.date));
    if (this.editingRosterCalendar()) {
      await this.submitExistingEmployeeCalendar(employee, days);
      return;
    }

    if (!employee) {
      return;
    }

    const profileId = employee.apiId?.trim();
    const profileDetail = employee.detail;
    if (!profileId || !profileDetail) {
      this.alertService.validation('Employee profile details are unavailable. Reload the employee list and try again.');
      return;
    }

    const assignedDays = days.filter(({ index }) =>
      this.isAssignedShift(this.shiftForFullMonth(employee, index)),
    );
    if (!assignedDays.length) {
      this.alertService.validation('Assign at least one shift before submitting.');
      return;
    }
    const unassignedCount = days.length - assignedDays.length;
    if (
      unassignedCount > 0 &&
      !(await this.alertService.confirmWarning(
        'Unassigned shifts remain',
        `${unassignedCount} day(s) have no shift. Continue to post the assigned shifts and leave the other days unassigned?`,
        'Post assigned shifts',
      ))
    ) {
      return;
    }

    const branchTemplate = latestBranchRosterTemplate(this.rosterRecords, employee.hub);
    const templateNote = branchTemplate
      ? branchRosterTemplateNote(
        branchTemplate.shifts,
        branchTemplate.createdAt,
        branchTemplate.sourceMonth,
      )
      : null;
    const payload: EmployeeRosterAddPayload = {
      data: assignedDays.map(({ day, index }) => {
        const shift = this.shiftForFullMonth(employee, index);
        const weekday = rosterWeekdayIndex(day.weekday);
        const isTemplateShift = branchTemplate &&
          weekday !== undefined &&
          shift === branchTemplate.shifts[weekday];
        return {
          employee_id: this.toApiEmployeeId(employee.EmployeeCode),
          shift_date: this.rosterDate(day.date),
          shift: this.toApiShift(shift),
          role: employee.role,
          hub: employee.hub,
          note: isTemplateShift ? templateNote : null,
        };
      }),
    };
    const profilePayload: EmployeeProfileAddPayload = {
      ...this.employeeService.buildFlatEmployeeProfilePayload(profileDetail),
      flag: '1',
    };

    this.saving.set(true);
    this.saveRosterRows(payload.data)
      .pipe(
        concatMap(() => this.employeeService.updateEmployeeProfile(profileId, profilePayload).pipe(
          map((): EmployeeRosterProfileFlagUpdateResult => ({
            profileFlagUpdated: true,
            profileFlagError: null,
          })),
          catchError((profileFlagError: unknown) => of({
            profileFlagUpdated: false,
            profileFlagError,
          })),
        )),
      )
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (result) => {
          this.employees.update((employees) => [
            ...employees.filter((item) => item.EmployeeCode !== employee.EmployeeCode),
            employee,
          ]);
          this.syncRosterRecords(payload.data);
          this.originalRosterShifts.set(employee.EmployeeCode, [...employee.shifts]);
          this.unassignedEmployees.update((employees) =>
            employees.filter((item) => item.EmployeeCode !== employee.EmployeeCode),
          );
          this.closeUnassignedCalendar();
          if (result.profileFlagUpdated) {
            this.alertService.success('Roster Submitted', `${employee.EmployeeName} was added for ${this.monthLabel()}.`);
          } else {
            this.alertService.error(
              'Roster Submitted, Profile Update Failed',
              formatApiErrorMessage(
                result.profileFlagError,
                'The roster was submitted, but the employee profile flag could not be updated.',
              ),
            );
          }
        },
        error: (error: unknown) => {
          this.alertService.error('Roster Submit Failed', formatApiErrorMessage(error, 'Could not submit employee roster.'));
        },
      });
  }

  private async submitExistingEmployeeCalendar(
    employee: RosterEmployee | null,
    days: Array<{ day: RosterDay; index: number }>,
  ): Promise<void> {
    if (!employee) {
      return Promise.resolve();
    }
    const assignedDays = days.filter(({ day, index }) =>
      !this.isPastRosterDate(day.date) &&
      this.isAssignedShift(this.shiftForFullMonth(employee, index)),
    );
    const changedDays = assignedDays.filter(({ index }) =>
      this.shiftForFullMonth(employee, index) !== this.calendarOriginalShifts[index],
    );
    if (!changedDays.length) {
      this.closeUnassignedCalendar();
      return Promise.resolve();
    }

    const unassignedCount = days.length - assignedDays.length;
    if (
      unassignedCount > 0 &&
      !(await this.alertService.confirmWarning(
        'Unassigned shifts remain',
        `${unassignedCount} day(s) have no shift. Continue to save the assigned shift changes and leave the other days unassigned?`,
        'Save assigned shifts',
      ))
    ) {
      return;
    }

    const payload: EmployeeRosterAddPayload = {
      data: changedDays.map(({ day, index }) => ({
        employee_id: this.toApiEmployeeId(employee.EmployeeCode),
        shift_date: this.rosterDate(day.date),
        shift: this.toApiShift(this.shiftForFullMonth(employee, index)),
        role: employee.role,
        hub: employee.hub || 'Lahore HO',
        note: null,
      })),
    };

    this.saving.set(true);
    this.saveRosterRows(payload.data)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.syncRosterRecords(payload.data);
          this.employees.update((employees) => employees.map((item) =>
            item.EmployeeCode === employee.EmployeeCode
              ? { ...item, shifts: [...employee.shifts] }
              : item,
          ));
          this.originalRosterShifts.set(employee.EmployeeCode, [...employee.shifts]);
          this.hasChanges.set(false);
          this.closeUnassignedCalendar();
          this.alertService.success('Roster Updated', `${employee.EmployeeName}'s shifts were updated.`);
        },
        error: (error: unknown) => {
          this.alertService.error(
            'Roster Update Failed',
            formatApiErrorMessage(error, 'Could not update employee shifts.'),
          );
        },
      });
  }

  private rosterShiftsForMonth(
    employeeCode: string,
    branch = '',
    monthLabel = this.monthLabel(),
  ): ShiftCode[] {
    const rosterIndex = this.rosterLoadIndex ?? buildEmployeeRosterLoadIndex(this.rosterRecords);
    return rosterShiftsFromIndex(
      rosterIndex,
      employeeCode,
      monthLabel,
      branch,
    );
  }

  isPastRosterDate(dayDate: number): boolean {
    return isRosterDateBeforeToday(this.rosterDate(dayDate));
  }

  private publicHolidayDatesForMonth(monthLabel: string): string[] {
    const monthKey = rosterMonthKey(monthLabel);
    const cachedDates = this.publicHolidayDatesByMonth.get(monthKey);
    if (cachedDates) {
      return Array.from(cachedDates);
    }

    if (!this.publicHolidayRequest) {
      this.publicHolidayRequest = this.publicHolidayService.fetchPublicHolidays().subscribe({
        next: (holidays) => {
          const nextMap = new Map<string, Set<string>>();
          for (const holiday of holidays) {
            const key = holiday.date.slice(0, 7);
            if (!nextMap.has(key)) {
              nextMap.set(key, new Set());
            }
            nextMap.get(key)!.add(holiday.date);
          }
          this.publicHolidayDatesByMonth.clear();
          for (const [key, dates] of nextMap.entries()) {
            this.publicHolidayDatesByMonth.set(key, dates);
          }
          this.publicHolidayDatesLoaded.set(true);
          this.publicHolidayRequest = undefined;
        },
        error: () => {
          this.publicHolidayDatesLoaded.set(true);
          this.publicHolidayRequest = undefined;
        },
      });
    }

    const loadedDates = this.publicHolidayDatesByMonth.get(monthKey);
    if (loadedDates) {
      return Array.from(loadedDates);
    }

    const monthDates = new Set<string>();
    for (const [key, dates] of this.publicHolidayDatesByMonth.entries()) {
      if (key.startsWith(`${monthKey.slice(0, 4)}-`) && key === monthKey) {
        for (const date of dates) {
          if (date.startsWith(`${monthKey}-`)) {
            monthDates.add(date);
          }
        }
      }
    }
    return Array.from(monthDates);
  }

  private loadRosterAttendance(): void {
    this.rosterAttendanceRequest?.unsubscribe();
    const requestId = ++this.rosterAttendanceRequestId;
    const employees = this.employees();
    if (!employees.length) {
      this.rosterAttendance.set(new Map());
      this.rosterAttendanceLoaded.set(true);
      this.rosterAttendanceLoading.set(false);
      return;
    }

    const monthKey = rosterMonthKey(this.monthLabel());
    const lastDay = rosterMonthDayCount(monthKey);
    this.rosterAttendance.set(new Map());
    this.rosterAttendanceLoaded.set(false);
    this.rosterAttendanceLoading.set(true);
    this.rosterAttendanceRequest = this.attendanceService
      .fetchRosterAttendance(employees, `${monthKey}-01`, `${monthKey}-${String(lastDay).padStart(2, '0')}`)
      .pipe(finalize(() => {
        if (requestId === this.rosterAttendanceRequestId) {
          this.rosterAttendanceLoading.set(false);
        }
      }))
      .subscribe({
        next: (attendance) => {
          if (requestId !== this.rosterAttendanceRequestId) {
            return;
          }
          this.rosterAttendance.set(attendance);
          this.rosterAttendanceLoaded.set(true);
        },
        error: (error: unknown) => {
          if (requestId === this.rosterAttendanceRequestId) {
            this.alertService.error(
              'Attendance Load Failed',
              formatApiErrorMessage(error, 'Could not load attendance for the selected month.'),
            );
          }
        },
      });
  }

  isRosterDayAbsent(employee: RosterEmployee, dayDate: number, shift: ShiftCode): boolean {
    if (shift.trim().toUpperCase() === 'L' || !this.rosterAttendanceLoaded()) {
      return false;
    }
    const date = this.rosterDate(dayDate);
    const attendance = this.rosterAttendance().get(`${employee.EmployeeCode.toLowerCase()}|${date}`);
    return isScheduledShiftAbsent(shift, attendance, date, this.workstationService.workstations());
  }

  private shiftDetailRosterAttendance(detail: ShiftDetailDialog): AttendanceDailyRecord | null {
    if (!this.rosterAttendanceLoaded()) {
      return detail.attendance;
    }
    const date = this.rosterDate(detail.dayDate);
    return this.rosterAttendance().get(`${detail.employee.EmployeeCode.toLowerCase()}|${date}`) ?? null;
  }

  shiftDetailAttendanceStatus(detail: ShiftDetailDialog): string {
    if (detail.loading) {
      return 'Loading…';
    }
    if (detail.error) {
      return 'Unavailable';
    }
    if (rosterDaysOffCount([detail.shift], this.workstationService.workstations()) > 0) {
      return 'Scheduled Day Off';
    }
    if (!isAssignedRosterShift(detail.shift)) {
      return 'Unassigned';
    }
    const date = this.rosterDate(detail.dayDate);
    const attendance = this.shiftDetailRosterAttendance(detail);
    if (isScheduledShiftAbsent(detail.shift, attendance, date, this.workstationService.workstations())) {
      return 'Absent';
    }
    if (isRosterDateInFuture(date) &&
      !attendance?.PunchIn && !attendance?.PunchOut) {
      return 'Scheduled';
    }
    return attendance?.AttendanceStatus ?? 'Present';
  }

  shiftDetailIsAbsent(detail: ShiftDetailDialog): boolean {
    return !detail.loading &&
      !detail.error &&
      isScheduledShiftAbsent(
        detail.shift,
        this.shiftDetailRosterAttendance(detail),
        this.rosterDate(detail.dayDate),
        this.workstationService.workstations(),
      );
  }

  private buildUnannouncedLeavePayload(
    employee: RosterEmployee,
    leaveType: string,
    dateRange: string[],
    sequence: number,
    previouslyPostedDays: number,
  ): LeaveApplicationAddPayload {
    const detail = employee.detail!;
    const personalInfo = detail.personalInfo;
    const requestDate = this.localDateString(new Date());
    const suffix = ((sequence % 10_000) + 10_000) % 10_000;
    const balance = rosterUnannouncedLeaveApplicationBalance(detail, previouslyPostedDays);
    const firstDate = dateRange[0];
    const lastDate = dateRange[dateRange.length - 1];
    return {
      headerInfo: {
        formNumber: `LR-${requestDate.slice(0, 4)}-${String(suffix).padStart(4, '0')}`,
        employeeId: employee.EmployeeCode,
        employeeName: employee.EmployeeName,
        employeeCategory: personalInfo.employmentCategory || employee.EmploymentCategory,
        employmentNature: personalInfo.employmentNature || employee.EmployeeNature,
        employmentType: employee.EmploymentType,
        workGradeLevel: firstAvailableHeaderValue(
          personalInfo.workGradeLevel,
          personalInfo.roleSalary,
          detail.hrSettings.salaryStructure,
        ),
        department: employee.Department || personalInfo.departmentInAhcp,
        jobTitle: personalInfo.designation || employee.Designation,
        location: firstAvailableHeaderValue(
          personalInfo.branchLocation,
          detail.requisition.location,
          employee.hub,
        ),
      },
      leaveRequest: {
        requestDate,
        leaveType,
        causeOfLeave: 'Unannounced absence',
        fromDate: firstDate,
        toDate: lastDate,
        totalLeaveDaysRequested: dateRange.length,
        requestStatus: 'Submitted',
        remarks: 'Generated from unannounced absence confirmed in Employee Roster.',
      },
      leaveBalanceInformation: balance,
    };
  }

  private localDateString(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private refreshRosterLeaveApplications(): void {
    this.leaveApplicationService.fetchLeaveApplications().pipe(
      retryRateLimitedRequest(),
    ).subscribe({
      next: (applications) => this.leaveApplications.set(applications),
      error: (error: unknown) => {
        this.alertService.error(
          'Leave Applications Refresh Failed',
          formatApiErrorMessage(error, 'Leave dates could not be refreshed for the roster.'),
        );
      },
    });
  }

  private syncEmployeeProfileFromPostedUnannouncedLeave(employee: RosterEmployee): void {
    if (this.syncingUnannouncedLeaveProfile() || this.postingUnannouncedLeave()) {
      return;
    }
    const requestId = ++this.unannouncedLeaveSyncRequestId;
    this.syncingUnannouncedLeaveProfile.set(true);
    const today = new Date();
    this.leaveApplicationService.fetchLeaveApplications().pipe(
      map((applications) => {
        const employeeCode = normalizeEmployeeCodeForRoster(employee.EmployeeCode);
        const employeeApplications = applications
          .filter((application) =>
            normalizeEmployeeCodeForRoster(application.EmployeeId) === employeeCode &&
            normalizeLeaveType(application.LeaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE) &&
            !/reject|cancel|void|deleted/i.test(application.RequestStatus),
          );
        const selectedMonthDates = this.fullMonthDays().map((day) => this.rosterDate(day.date));
        const selectedMonthDateSet = new Set(selectedMonthDates);
        const postedDateSet = new Set<string>();
        for (const application of employeeApplications) {
          const fromDate = this.rosterDateValue(application.FromDate);
          const toDate = this.rosterDateValue(application.ToDate);
          if (fromDate && toDate) {
            for (const date of selectedMonthDates) {
              if (date >= fromDate && date <= toDate) {
                postedDateSet.add(date);
              }
            }
          }
        }
        const applicationDays = rosterUnannouncedLeaveDaysForYear(
          employeeApplications,
          employee.EmployeeCode,
          today.getFullYear(),
          today,
        );
        this.postedUnannouncedLeaveDateKeys.update((current) => {
          const next = new Set(current);
          for (const date of postedDateSet) {
            if (selectedMonthDateSet.has(date)) {
              next.add(`${employee.EmployeeCode.toLowerCase()}|${date}`);
            }
          }
          return next;
        });
        return applicationDays;
      }),
      switchMap((recordedDays) =>
        this.reconcileEmployeeUnannouncedLeaveProfile(employee, recordedDays).pipe(
          map((updatedEmployee) => ({
            updatedEmployee,
            profileError: null,
          })),
          catchError((profileError: unknown) => of({
            updatedEmployee: null,
            profileError,
          })),
        ),
      ),
      finalize(() => {
        if (requestId === this.unannouncedLeaveSyncRequestId) {
          this.syncingUnannouncedLeaveProfile.set(false);
        }
      }),
    ).subscribe({
      next: ({ updatedEmployee, profileError }: UnannouncedLeaveProfileSyncResult) => {
        if (updatedEmployee) {
          this.employeeService.upsertApplicationRecord(updatedEmployee);
          this.employees.update((employees) =>
            employees.map((item) =>
              item.EmployeeCode === updatedEmployee.EmployeeCode ? updatedEmployee : item,
            ),
          );
          if (this.employeeSummaryDialog()?.EmployeeCode === updatedEmployee.EmployeeCode) {
            this.employeeSummaryDialog.set(updatedEmployee);
          }
        }

        if (profileError) {
          this.alertService.error(
            'Unannounced Leave Profile Sync Failed',
            formatApiErrorMessage(profileError, 'Could not sync the employee profile from detected Unannounced Leave.'),
          );
        }
      },
      error: (error: unknown) => {
        if (requestId === this.unannouncedLeaveSyncRequestId) {
          this.alertService.error(
            'Unannounced Leave Sync Failed',
            formatApiErrorMessage(error, 'Could not detect, post, or sync the employee Unannounced Leave.'),
          );
        }
      },
    });
  }

  private reconcileEmployeeUnannouncedLeaveProfile(
    employee: RosterEmployee,
    recordedDays: number,
  ): Observable<RosterEmployee | null> {
    if (!employee.detail) {
      return of(null);
    }
    const hasUnannouncedLeaveRow = employee.detail.leaveManagement.some(
      (row) => normalizeLeaveType(row.leaveType) === normalizeLeaveType(UNANNOUNCED_LEAVE_TYPE),
    );
    if (
      recordedDays === 0 &&
      parseLeaveBalanceValue(employee.detail.unannouncedLeaves) === 0 &&
      !hasUnannouncedLeaveRow
    ) {
      return of(null);
    }
    const updatedDetail = reconcileRosterUnannouncedLeaveCount(employee.detail, recordedDays);
    if (updatedDetail === employee.detail) {
      return of(null);
    }
    if (!employee.apiId?.trim()) {
      throw new Error('Employee profile identifier is missing.');
    }
    const updatedEmployee = { ...employee, detail: updatedDetail };
    const payload = this.employeeService.buildFlatEmployeeProfilePayload(updatedDetail);
    return this.employeeService.updateEmployeeProfile(employee.apiId, payload).pipe(
      map(() => updatedEmployee),
    );
  }

  private rosterDateValue(value: string): string {
    return value.trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
  }

  private saveRosterRows(rows: EmployeeRosterAddPayload['data']): Observable<unknown> {
    const requests: Observable<unknown>[] = [];
    const rowsToAdd: EmployeeRosterAddPayload['data'] = [];

    for (const row of rows) {
      const existingRecord = findRosterRecordForEmployeeAndDate(
        this.rosterRecords,
        row.employee_id,
        row.shift_date,
      );
      if (existingRecord?.id) {
        const note = row.note?.startsWith(BRANCH_ROSTER_TEMPLATE_PREFIX)
          ? row.note
          : existingRecord.note?.startsWith(BRANCH_ROSTER_TEMPLATE_PREFIX)
            ? existingRecord.note
            : row.note ?? 'Updated shift';
        requests.push(this.employeeService.updateEmployeeRoster(existingRecord.id, {
          shift: row.shift,
          note,
        }));
      } else {
        rowsToAdd.push(row);
      }
    }

    if (rowsToAdd.length) {
      requests.push(this.employeeService.addEmployeeRoster({ data: rowsToAdd }));
    }
    return requests.length ? forkJoin(requests) : of([]);
  }

  private syncRosterRecords(rows: EmployeeRosterAddPayload['data']): void {
    for (const row of rows) {
      const normalizedEmployeeCode = this.normalizeRosterEmployeeCode(row.employee_id);
      const existingIndex = this.rosterRecords.findIndex((record) =>
        this.normalizeRosterEmployeeCode(record.employee_id) === normalizedEmployeeCode &&
        this.rosterDateValue(record.shift_date) === row.shift_date,
      );
      if (existingIndex >= 0) {
        this.rosterRecords[existingIndex] = {
          ...this.rosterRecords[existingIndex],
          shift: row.shift,
          note: row.note ?? this.rosterRecords[existingIndex].note,
        };
        continue;
      }

      const employee = this.employees().find((record) =>
        this.normalizeRosterEmployeeCode(record.EmployeeCode) === normalizedEmployeeCode,
      );
      this.rosterRecords.push({
        ...row,
        employee_name: employee?.EmployeeName ?? '',
        department: employee?.Department ?? '',
        designation: employee?.Designation ?? '',
        employment_status: employee?.EmploymentStatus ?? '',
      });
    }
    this.rosterLoadIndex = buildEmployeeRosterLoadIndex(this.rosterRecords);
    this.rosterShiftIndex = this.rosterLoadIndex.shiftsByMonth;
  }

  isAssignedShift(shift: ShiftCode): boolean {
    return isAssignedRosterShift(shift);
  }

  private toApiShift(shift: ShiftCode): string {
    const normalized = shift.trim();
    const lower = normalized.toLowerCase();
    const workstations = this.workstationService.workstations();
    const workstation = workstations.find((item) =>
      rosterWorkstationCode(item, workstations).toLowerCase() === lower,
    ) ?? workstations.find((item) =>
      [item.shift, item.code, item.name, item.description]
        .some((value) => value.trim().toLowerCase() === lower),
    );
    if (workstation) {
      const workstationCode = workstation.code.trim();
      const isUniqueCode = !workstations.some((item) =>
        item !== workstation && item.code.trim().toLowerCase() === workstationCode.toLowerCase(),
      );
      if (isUniqueCode && workstationCode && workstationCode.length <= 8) {
        return workstationCode;
      }
      if (String(workstation.id).trim()) {
        return String(workstation.id).trim();
      }
    }
    if (['m', 'morning', 'morning shift'].includes(lower)) {
      return 'M';
    }
    if (['e', 'evening', 'evening shift'].includes(lower)) {
      return 'E';
    }
    if (['n', 'night', 'night shift'].includes(lower)) {
      return 'N';
    }
    if (['off', 'day off', 'scheduled day off'].includes(lower)) {
      return 'OFF';
    }
    if (['hol', 'holiday'].includes(lower)) {
      return 'HOL';
    }
    if (['l', 'leave'].includes(lower)) {
      return 'L';
    }
    const compactCode = normalized
      .split(/[^a-z0-9]+/i)
      .filter(Boolean)
      .map((word) => word[0])
      .join('')
      .slice(0, 3)
      .toUpperCase();
    return compactCode || normalized.slice(0, 3).toUpperCase();
  }

  private toApiEmployeeId(employeeCode: string): string {
    return this.employeeService.normalizeEmployeeCodeValue(employeeCode).trim();
  }

  openUnassignedShiftDialog(employee: RosterEmployee, dayIndex: number): void {
    this.assignUnassignedDay(dayIndex);
  }

  shiftFor(employee: RosterEmployee, dayIndex: number): ShiftCode {
    if (!employee.shifts.length) {
      return '+';
    }
    if (employee.shifts.length === this.fullMonthDays().length) {
      const date = this.visibleDays()[dayIndex]?.date ?? dayIndex + 1;
      return employee.shifts[date - 1] ?? '+';
    }
    return employee.shifts[dayIndex % employee.shifts.length];
  }

  rosterDisplayShift(employee: RosterEmployee, dayIndex: number): ShiftCode {
    const dayDate = this.visibleDays()[dayIndex]?.date;
    if (dayDate === undefined) {
      return this.shiftFor(employee, dayIndex);
    }
    const leaveKey = `${normalizeEmployeeCodeForRoster(employee.EmployeeCode)}|${this.rosterDate(dayDate)}`;
    return this.requestedLeaveDateKeys().has(leaveKey) ? 'L' : this.shiftFor(employee, dayIndex);
  }

  shiftForFullMonth(employee: RosterEmployee, dayIndex: number): ShiftCode {
    return employee.shifts[dayIndex] ?? '+';
  }

  toggleEmployee(employee: RosterEmployee, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.selectedEmployees.update((selected) => {
      const next = new Set(selected);
      if (checked) {
        next.add(employee.EmployeeCode);
      } else {
        next.delete(employee.EmployeeCode);
      }
      return next;
    });
  }

  toggleAllVisible(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.selectedEmployees.update((selected) => {
      const next = new Set(selected);
      this.filteredEmployees().forEach((employee) => {
        if (checked) {
          next.add(employee.EmployeeCode);
        } else {
          next.delete(employee.EmployeeCode);
        }
      });
      return next;
    });
  }

  isEmployeeSelected(employee: RosterEmployee): boolean {
    return this.selectedEmployees().has(employee.EmployeeCode);
  }

  shiftClass(shift: ShiftCode): string {
    return 'roster-shift';
  }

  shiftBackground(description: string): string {
    return `hsl(${this.descriptionHue(description)} 88% 92%)`;
  }

  shiftForeground(description: string): string {
    return `hsl(${this.descriptionHue(description)} 55% 28%)`;
  }

  shiftName(shift: ShiftCode): string {
    const lower = shift.trim().toLowerCase();
    const workstation = this.workstationService.workstations().find((item) =>
      [item.code, String(item.id)].some((value) => value.trim().toLowerCase() === lower),
    );
    const label = workstation?.shift.trim() || shift;
    return { M: 'Morning', E: 'Evening', N: 'Night', OFF: 'Day Off', L: 'Leave', HOL: 'Holiday', '+': 'Unassigned' }[label] || label;
  }

  shiftInitial(shift: ShiftCode): string {
    return rosterShiftInitial(shift, this.workstationService.workstations());
  }

  shiftDescription(shift: string): string {
    const workstation = this.workstationService
      .workstations()
      .find((item) => [item.code, String(item.id), item.shift].some((value) => value.trim().toLowerCase() === shift.trim().toLowerCase()));
    return workstation?.description.trim() || workstation?.name.trim() || this.shiftName(shift);
  }

  monthDayLabel(dayDate: number): string {
    const day = this.fullMonthDays().find((item) => item.date === dayDate);
    return day ? `${day.weekday} ${day.date}` : String(dayDate);
  }

  private descriptionHue(description: string): number {
    const normalizedDescription = description.trim().toLowerCase();
    if (normalizedDescription === 'morning') {
      return 45;
    }
    if (normalizedDescription === 'holiday') {
      return 145;
    }
    if (normalizedDescription === 'scheduled day off' || normalizedDescription === 'day off') {
      return 145;
    }

    const descriptions = this.workstationService
      .workstations()
      .map((workstation) => workstation.description.trim() || workstation.name.trim() || workstation.shift.trim())
      .filter(Boolean)
      .filter((value, index, values) => values.findIndex((item) => item.toLowerCase() === value.toLowerCase()) === index);
    const index = descriptions.findIndex((value) => value.trim().toLowerCase() === normalizedDescription);
    return index >= 0 ? (28 + index * 137.508) % 360 : 215;
  }

  selectCell(employee: RosterEmployee, dayIndex: number): void {
    const dayDate = this.visibleDays()[dayIndex]?.date;
    if (dayDate === undefined || this.isPastRosterDate(dayDate)) {
      this.selectedCell.set(null);
      return;
    }
    this.selectedCell.set({ employeeCode: employee.EmployeeCode, day: dayIndex });
  }

  openShiftDialog(employee: RosterEmployee, dayIndex: number, event: MouseEvent): void {
    const dayDate = this.visibleDays()[dayIndex]?.date;
    if (dayDate === undefined || this.isPastRosterDate(dayDate)) {
      return;
    }
    this.selectedCell.set({ employeeCode: employee.EmployeeCode, day: dayIndex });
    this.shiftDialog.set(null);
    this.shiftDetailDialog.set({
      employee,
      dayIndex,
      dayDate,
      shift: this.shiftFor(employee, dayIndex),
      attendance: null,
      loading: true,
      error: null,
    });
    const popoverWidth = 350;
    const popoverHeight = 330;
    const gap = 10;
    const left = event.clientX + gap + popoverWidth <= window.innerWidth
      ? event.clientX + gap
      : event.clientX - popoverWidth - gap;
    const top = Math.min(Math.max(8, event.clientY - 70), Math.max(8, window.innerHeight - popoverHeight - 8));
    this.shiftDialogPosition.set({
      top,
      left: Math.max(8, left),
    });

    const requestId = ++this.shiftDetailRequestId;
    this.attendanceService
      .fetchDailyAttendance(employee, this.rosterDate(dayDate))
      .pipe(finalize(() => {
        if (requestId === this.shiftDetailRequestId) {
          this.shiftDetailDialog.update((dialog) => dialog ? { ...dialog, loading: false } : dialog);
        }
      }))
      .subscribe({
        next: (attendance) => {
          if (requestId === this.shiftDetailRequestId) {
            this.shiftDetailDialog.update((dialog) => dialog
              ? { ...dialog, attendance }
              : dialog);
          }
        },
        error: (error: unknown) => {
          if (requestId === this.shiftDetailRequestId) {
            this.shiftDetailDialog.update((dialog) => dialog
              ? {
                ...dialog,
                error: formatApiErrorMessage(error, 'Could not load punch details for this day.'),
              }
              : dialog);
          }
        },
      });
  }

  openShiftUpdateDialog(): void {
    const detail = this.shiftDetailDialog();
    if (!detail) {
      return;
    }

    this.loadWorkstations();
    this.shiftDetailDialog.set(null);
    this.shiftDialog.set({
      employee: detail.employee,
      dayIndex: detail.dayIndex,
      dayDate: detail.dayDate,
      shift: detail.shift,
    });
    const popoverHeight = Math.min(560, Math.max(220, window.innerHeight - 16));
    this.shiftDialogPosition.update((position) => ({
      ...position,
      top: Math.min(position.top, Math.max(8, window.innerHeight - popoverHeight - 8)),
    }));
  }

  closeShiftDetailDialog(): void {
    this.shiftDetailRequestId += 1;
    this.shiftDetailDialog.set(null);
  }

  formatPunchTime(value: string | null | undefined): string {
    return formatAttendancePunchTime(value ?? '');
  }

  startShiftDialogDrag(event: PointerEvent): void {
    if ((event.target as HTMLElement).closest('button')) {
      return;
    }

    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    const position = this.shiftDialogPosition();
    this.shiftDialogDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTop: position.top,
      startLeft: position.left,
    };
    this.shiftDialogDragging.set(true);
    event.preventDefault();
  }

  moveShiftDialog(event: PointerEvent): void {
    const drag = this.shiftDialogDrag;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    const dialog = event.currentTarget as HTMLElement;
    const maxTop = Math.max(8, window.innerHeight - dialog.offsetHeight - 8);
    const maxLeft = Math.max(8, window.innerWidth - dialog.offsetWidth - 8);
    this.shiftDialogPosition.set({
      top: Math.min(Math.max(8, drag.startTop + event.clientY - drag.startY), maxTop),
      left: Math.min(Math.max(8, drag.startLeft + event.clientX - drag.startX), maxLeft),
    });
  }

  endShiftDialogDrag(event: PointerEvent): void {
    if (!this.shiftDialogDrag || this.shiftDialogDrag.pointerId !== event.pointerId) {
      return;
    }

    this.shiftDialogDrag = null;
    this.shiftDialogDragging.set(false);
  }

  chooseDialogShift(shift: ShiftCode): void {
    this.shiftDialog.update((dialog) => (dialog ? { ...dialog, shift } : dialog));
  }

  closeShiftDialog(): void {
    this.shiftDialog.set(null);
  }

  applyDialogShift(): void {
    const dialog = this.shiftDialog();
    if (!dialog) {
      return;
    }
    if (this.isPastRosterDate(dialog.dayDate)) {
      this.alertService.validation('Past roster dates cannot be changed.');
      return;
    }
    const monthDays = this.fullMonthDays();
    const assignedIndexes = [dialog.dayDate - 1];
    if (this.unassignedCalendarEmployee()?.EmployeeCode === dialog.employee.EmployeeCode) {
      const updatedEmployee = {
        ...dialog.employee,
        shifts: applyRosterShiftForDate(dialog.employee.shifts, dialog.dayDate, dialog.shift),
      };
      this.unassignedCalendarEmployee.set(updatedEmployee);
    } else {
      const payload: EmployeeRosterAddPayload = {
        data: assignedIndexes.map((index) => ({
          employee_id: this.toApiEmployeeId(dialog.employee.EmployeeCode),
          shift_date: this.rosterDate(monthDays[index]?.date ?? dialog.dayDate),
          shift: this.toApiShift(dialog.shift),
          role: dialog.employee.role,
          hub: dialog.employee.hub || 'Lahore HO',
          note: null,
        })),
      };
      this.saving.set(true);
      this.saveRosterRows(payload.data)
        .pipe(finalize(() => this.saving.set(false)))
        .subscribe({
          next: () => {
            this.employees.update((employees) => employees.map((employee) => {
              if (employee.EmployeeCode !== dialog.employee.EmployeeCode) {
                return employee;
              }
              return {
                ...employee,
                shifts: applyRosterShiftForDate(employee.shifts, dialog.dayDate, dialog.shift),
              };
            }));
            this.syncRosterRecords(payload.data);
            const employee = this.employees().find((item) => item.EmployeeCode === dialog.employee.EmployeeCode);
            if (employee) {
              this.originalRosterShifts.set(employee.EmployeeCode, [...employee.shifts]);
            }
            this.hasChanges.set(false);
            this.closeShiftDialog();
            this.alertService.success(
              'Roster Updated',
              'The selected shift was applied to the selected date.',
            );
          },
          error: (error: unknown) => {
            this.alertService.error('Roster Update Failed', formatApiErrorMessage(error, 'Could not save the selected shift.'));
          },
        });
      return;
    }
    this.closeShiftDialog();
  }

  assignShift(shift: ShiftCode): void {
    const selected = this.selectedCell();
    const employeeCodes = this.selectedEmployees();
    if (employeeCodes.size > 0) {
      const configuredIndexes = this.workstationDayIndexes(shift);
      const editableIndexes = (configuredIndexes.length
        ? configuredIndexes
        : this.visibleDays().map((day) => day.date - 1))
        .filter((index) => !this.isPastRosterDate(index + 1));
      if (!editableIndexes.length) {
        this.alertService.validation('There are no editable dates in the selected month.');
        return;
      }
      this.employees.update((employees) => employees.map((employee) => {
        if (!employeeCodes.has(employee.EmployeeCode)) {
          return employee;
        }
        const shifts = this.monthlyShifts(employee);
        editableIndexes.forEach((index) => {
          shifts[index] = shift;
        });
        return { ...employee, shifts };
      }));
      this.hasChanges.set(true);
      return;
    }
    if (!selected) {
      this.alertService.validation('Select a roster cell first.');
      return;
    }
    const dayDate = this.visibleDays()[selected.day]?.date;
    if (dayDate === undefined || this.isPastRosterDate(dayDate)) {
      this.alertService.validation('Past roster dates cannot be changed.');
      return;
    }
    this.employees.update((employees) => employees.map((employee) => {
      if (employee.EmployeeCode !== selected.employeeCode) {
        return employee;
      }
      return {
        ...employee,
        shifts: applyRosterShiftForDate(this.monthlyShifts(employee), dayDate, shift),
      };
    }));
    this.hasChanges.set(true);
  }

  assignDaysOff(): void {
    this.assignShift('OFF');
  }

  syncRosterHeader(event: Event): void {
    const tableScroll = event.currentTarget;
    if (!(tableScroll instanceof HTMLElement)) {
      return;
    }

    tableScroll.parentElement?.style.setProperty('--roster-scroll-left', `${tableScroll.scrollLeft}px`);
  }

  applyRotation(): void {
    const selected = this.selectedEmployees();
    if (!selected.size) {
      this.alertService.validation('Select at least one employee first.');
      return;
    }
    const editableIndexes = this.visibleDays()
      .filter((day) => !this.isPastRosterDate(day.date))
      .map((day) => day.date - 1);
    if (!editableIndexes.length) {
      this.alertService.validation('There are no editable dates in the selected month.');
      return;
    }
    this.employees.update((employees) => employees.map((employee) => {
      if (!selected.has(employee.EmployeeCode) || !employee.shifts.length) {
        return employee;
      }
      const shifts = this.monthlyShifts(employee);
      const editableShifts = editableIndexes
        .map((index) => shifts[index])
        .filter((shift): shift is ShiftCode => shift !== undefined);
      editableIndexes.forEach((index, position) => {
        if (position < editableShifts.length) {
          shifts[index] = editableShifts[(position + 1) % editableShifts.length];
        }
      });
      return { ...employee, shifts };
    }));
    this.hasChanges.set(true);
  }

  changeMonth(offset: number): void {
    if (this.hasChanges()) {
      this.alertService.validation('Save roster changes before changing the month.');
      return;
    }
    const [monthName, yearText] = this.monthLabel().split(' ');
    const date = new Date(`${monthName} 1, ${yearText}`);
    date.setMonth(date.getMonth() + offset);
    this.monthLabel.set(date.toLocaleString('en-US', { month: 'long', year: 'numeric' }));
    this.refreshEmployeeMonthShifts();
  }

  jumpToToday(): void {
    const today = new Date();
    const monthLabel = today.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    if (monthLabel === this.monthLabel()) {
      return;
    }
    if (this.hasChanges()) {
      this.alertService.validation('Save roster changes before changing the month.');
      return;
    }
    this.monthLabel.set(monthLabel);
    this.refreshEmployeeMonthShifts();
  }

  private refreshEmployeeMonthShifts(): void {
    this.employees.update((employees) => employees.map((employee) => ({
      ...employee,
      shifts: this.rosterShiftsForMonth(employee.EmployeeCode, employee.hub),
    })));
    this.originalRosterShifts = new Map(
      this.employees().map((employee) => [employee.EmployeeCode, [...employee.shifts]]),
    );
    this.clearSelection();
    this.loadRosterAttendance();
  }

  onMonthHalfChange(value: string, tableScroll: HTMLElement): void {
    this.selectedMonthHalf.set(value as MonthHalf);
    tableScroll.scrollLeft = 0;
    tableScroll.parentElement?.style.setProperty('--roster-scroll-left', '0px');
    this.clearSelection();
  }

  dismissConflicts(): void {
    this.conflictsVisible.set(false);
  }

  clearSelection(): void {
    this.selectedCell.set(null);
    this.selectedEmployees.set(new Set());
  }

  saveChanges(): void {
    if (!this.hasChanges() || this.saving()) {
      return;
    }

    const changedRows = this.employees().flatMap((employee) => {
      const originalShifts = this.originalRosterShifts.get(employee.EmployeeCode) ?? [];
      return this.fullMonthDays().flatMap((day) => {
        const dayIndex = day.date - 1;
        if (this.isPastRosterDate(day.date)) {
          return [];
        }
        const currentShift = this.shiftForDate(employee, day.date);
        const originalShift = originalShifts[dayIndex] ?? '+';
        return currentShift === originalShift
          ? []
          : [{
              employee_id: this.toApiEmployeeId(employee.EmployeeCode),
              shift_date: this.rosterDate(day.date),
              shift: this.toApiShift(currentShift),
              role: employee.role,
              hub: employee.hub || 'Lahore HO',
              note: null,
            }];
      });
    });

    if (changedRows.length === 0) {
      this.hasChanges.set(false);
      return;
    }

    this.saving.set(true);
    this.saveRosterRows(changedRows)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.syncRosterRecords(changedRows);
          this.originalRosterShifts = new Map(
            this.employees().map((employee) => [employee.EmployeeCode, [...employee.shifts]]),
          );
          this.hasChanges.set(false);
          this.alertService.success('Roster Updated', 'Roster changes were saved successfully.');
        },
        error: (error) => {
          this.alertService.error('Roster Save Failed', formatApiErrorMessage(error, 'Could not save roster changes.'));
        },
      });
  }

  private rosterDate(day: number): string {
    return this.rosterDateForMonth(this.monthLabel(), day);
  }

  private workstationDayIndexes(shift: ShiftCode): number[] {
    const configuredWeekdays = new Set(this.workstationWeekdayIndexes(shift));
    if (!configuredWeekdays.size) {
      return [];
    }

    return this.fullMonthDays()
      .filter((day) => {
        const weekday = rosterWeekdayIndex(day.weekday);
        return weekday !== undefined && configuredWeekdays.has(weekday);
      })
      .map((day) => day.date - 1);
  }

  private workstationWeekdayIndexes(shift: ShiftCode): number[] {
    const workstation = findWorkstationForRosterShift(shift, this.workstationService.workstations());
    if (!workstation) {
      return [];
    }

    return rosterWeekdayRange(workstation.fromDay ?? '', workstation.toDay ?? '');
  }

  private rosterDateForMonth(monthLabel: string, day: number): string {
    const [monthName, year] = monthLabel.split(' ');
    const month = new Date(`${monthName} 1, ${year}`).getMonth() + 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  private shiftForDate(employee: RosterEmployee, day: number): ShiftCode {
    return employee.shifts.length === this.fullMonthDays().length
      ? employee.shifts[day - 1] ?? '+'
      : this.shiftFor(employee, day - 1);
  }

  private monthlyShifts(employee: RosterEmployee): ShiftCode[] {
    const days = this.fullMonthDays();
    if (employee.shifts.length === days.length) {
      return [...employee.shifts];
    }
    if (!employee.shifts.length) {
      return days.map(() => '+');
    }
    return days.map((_, index) => employee.shifts[index % employee.shifts.length] ?? '+');
  }

  private unpaidLeaveReportShifts(employee: RosterEmployee, monthLabel: string): ShiftCode[] {
    return this.rosterShiftsForMonth(
      employee.EmployeeCode,
      employee.hub,
      monthLabel,
    );
  }

  private toRosterEmployee(record: ApplicationFormRecord, index: number): RosterEmployee {
    const patterns: ShiftCode[][] = [
      ['E', 'E', 'E', 'M', 'M', 'OFF', 'OFF'],
      ['N', 'N', 'N', 'OFF', 'OFF', 'M', 'M'],
      ['M', 'M', 'M', 'OFF', 'OFF', 'N', 'N'],
      ['M', 'M', 'M', 'M', 'M', 'OFF', 'OFF'],
      ['E', 'E', 'E', 'OFF', 'E', 'E', 'E'],
    ];
    return {
      ...record,
      hub: 'Lahore HO',
      role: record.Designation || ['Ops', 'Supp', 'Logistics', 'Eng', 'Staff'][index % 5],
      shifts: patterns[index % patterns.length],
    };
  }

  private toRosterEmployees(
    recordsByEmployee: Map<string, EmployeeRosterListRecord>,
    profilesByCode: Map<string, ApplicationFormRecord>,
  ): RosterEmployee[] {
    return rosterEmployeeEntries(recordsByEmployee, profilesByCode)
      .flatMap(({ employeeCode, record, profile }, index): RosterEmployee[] => {
        const applicationRecord = record
          ? rosterApplicationRecord(record, profile)
          : profile;
        if (!applicationRecord) {
          return [];
        }

        const rosterEmployee = this.toRosterEmployee(applicationRecord, index);
        const hub = rosterBranchName(
          profile?.detail?.personalInfo.branchLocation ||
          profile?.detail?.requisition.location ||
          record?.hub,
        ) || rosterEmployee.hub;
        return [{
          ...rosterEmployee,
          hub,
          role: record?.role || record?.designation || profile?.Designation || rosterEmployee.role,
          shifts: this.rosterShiftsForMonth(employeeCode, hub),
        }];
      });
  }

  private normalizeRosterEmployeeCode(value: string | null | undefined): string {
    const normalized = this.employeeService.normalizeEmployeeCodeValue(String(value ?? '')).trim().toLowerCase();
    const empPrefixed = normalized.match(/^emp[-\s]?(\d+)$/i)?.[1];
    if (empPrefixed) {
      return `emp-${empPrefixed.padStart(8, '0')}`;
    }
    return /^\d+$/.test(normalized) ? `num-${normalized.padStart(8, '0')}` : normalized;
  }

}
