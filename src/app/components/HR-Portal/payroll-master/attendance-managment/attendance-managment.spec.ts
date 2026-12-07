import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import type { AttendanceSlotRef } from '../../../../services/attendance-management.service';
import {
  AttendanceManagmentComponent,
  attendanceSearchUserId,
  calculateLeaveOverlapDays,
  indexLeaveDatesByType,
} from './attendance-managment';

describe('AttendanceManagmentComponent branch filter', () => {
  it('filters slots by normalized branch and excludes slots without a branch', () => {
    const makeSlot = (employeeKey: string, branch?: string): AttendanceSlotRef => ({
      employeeKey,
      ...(branch ? { branch } : {}),
      displayId: employeeKey,
      employeeName: employeeKey,
      date: '2026-10-16',
      status: 'Present',
      punchIn: '',
      punchOut: '',
      punchInDevice: '',
      punchOutDevice: '',
      workingMinutes: 0,
      workingHours: '',
      punchCount: 0,
    });
    const component = Object.create(AttendanceManagmentComponent.prototype) as AttendanceManagmentComponent;
    const slots = [makeSlot('dha', 'DHA'), makeSlot('johar-town', '2'), makeSlot('unknown')];
    Object.assign(component, {
      attendanceService: { slots: () => slots },
      selectedBranch: '1',
      selectedStatus: '',
      searchText: '',
      sortColumn: '',
      sortDirection: 'asc',
    });

    expect(component.filteredSlots.map((slot) => slot.employeeKey)).toEqual(['dha']);
  });
});

describe('attendanceSearchUserId', () => {
  it('uses exact numeric employee searches to scope date-range requests', () => {
    expect(attendanceSearchUserId('179', 'dateRange')).toBe('179');
    expect(attendanceSearchUserId(' Emp-00000179 ', 'dateRange')).toBe('Emp-00000179');
  });

  it('keeps partial text and non-date-range searches client-side', () => {
    expect(attendanceSearchUserId('Inam Ullah', 'dateRange')).toBe('');
    expect(attendanceSearchUserId('17', 'date')).toBe('');
  });
});

describe('calculateLeaveOverlapDays', () => {
  it('counts overlapping leave days within the selected attendance range', () => {
    expect(calculateLeaveOverlapDays('01/10/2026', '05/10/2026', '2026-10-01', '2026-10-31')).toBe(5);
    expect(calculateLeaveOverlapDays('2026-10-15', '2026-10-18', '2026-10-01', '2026-10-10')).toBe(0);
    expect(calculateLeaveOverlapDays('2026-10-28T00:00:00.000000Z', '2026-10-30T00:00:00.000000Z', '2026-10-01', '2026-10-31')).toBe(3);
  });
});

describe('indexLeaveDatesByType', () => {
  it('marks unannounced leave as unpaid and other requested leave as paid on absent days only', () => {
    const result = indexLeaveDatesByType(
      [
        { employeeKey: 'employee-3', employeeCode: 'Emp-00000003', absentDates: ['2026-10-01', '2026-10-04', '2026-10-07'] },
        { employeeKey: 'employee-4', employeeCode: 'Emp-00000004', absentDates: ['2026-10-10', '2026-10-13'] },
      ],
      [
        { EmployeeId: '3', FromDate: '2026-10-01', ToDate: '2026-10-03', LeaveType: 'Annual' },
        { EmployeeId: 'Emp-00000003', FromDate: '2026-10-03', ToDate: '2026-10-05', LeaveType: 'Annual' },
        { EmployeeId: 'Emp-00000003', FromDate: '2026-10-07', ToDate: '2026-10-07', LeaveType: 'Unannounced Leave' },
        { EmployeeId: 'Emp-00000004', FromDate: '2026-10-10', ToDate: '2026-10-12', LeaveType: 'Unannounced Leave' },
      ],
      '2026-10-01',
      '2026-10-31',
    );

    expect([...result.get('employee-3')?.paidDates ?? []]).toEqual(['2026-10-01', '2026-10-04']);
    expect([...result.get('employee-3')?.unpaidDates ?? []]).toEqual(['2026-10-07']);
    expect([...result.get('employee-4')?.paidDates ?? []]).toEqual([]);
    expect([...result.get('employee-4')?.unpaidDates ?? []]).toEqual(['2026-10-10']);
  });

  it('does not match another employee leave outside the attendance range', () => {
    const result = indexLeaveDatesByType(
      [{ employeeKey: 'employee-293', employeeCode: 'Emp-00000293', absentDates: ['2026-10-10'] }],
      [
        {
          EmployeeId: 'Emp-00000115',
          FromDate: '2026-09-13T00:00:00.000000Z',
          ToDate: '2026-09-16T00:00:00.000000Z',
          LeaveType: 'Annual',
        },
      ],
      '2026-10-01',
      '2026-10-29',
    );

    expect([...result.get('employee-293')?.paidDates ?? []]).toEqual([]);
    expect([...result.get('employee-293')?.unpaidDates ?? []]).toEqual([]);
  });
});