import { describe, expect, it } from 'vitest';
import type { AttendanceSlotRef } from '../../../../services/attendance-management.service';
import { countPayrollAbsentDays, getPayrollAttendanceRange } from './payroll-attendance.util';

describe('getPayrollAttendanceRange', () => {
  it('limits the selected current month to today', () => {
    expect(getPayrollAttendanceRange(2026, 10, new Date(2026, 9, 16))).toEqual({
      fromDate: '2026-10-01',
      toDate: '2026-10-16',
    });
  });

  it('uses the entire month for a past payroll period', () => {
    expect(getPayrollAttendanceRange(2026, 9, new Date(2026, 9, 16))).toEqual({
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });
  });

  it('does not request attendance for a future payroll period', () => {
    expect(getPayrollAttendanceRange(2026, 11, new Date(2026, 9, 16))).toBeNull();
  });
});

describe('countPayrollAbsentDays', () => {
  it('counts absent slots per employee and excludes present slots', () => {
    const slot = (employeeKey: string, date: string, status: 'Present' | 'Absent'): AttendanceSlotRef => ({
      employeeKey,
      displayId: employeeKey,
      employeeName: '',
      date,
      status,
      punchIn: '',
      punchOut: '',
      punchInDevice: '',
      punchOutDevice: '',
      workingMinutes: 0,
      workingHours: '',
      punchCount: 0,
    });

    expect(countPayrollAbsentDays([
      slot('00000007', '2026-10-01', 'Absent'),
      slot('00000007', '2026-10-02', 'Present'),
      slot('00000007', '2026-10-03', 'Absent'),
      slot('00000008', '2026-10-01', 'Absent'),
    ])).toEqual(new Map([
      ['00000007', 2],
      ['00000008', 1],
    ]));
  });
});
