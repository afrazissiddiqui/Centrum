import type { AttendanceSlotRef } from '../../../../services/attendance-management.service';

export interface PayrollAttendanceRange {
  fromDate: string;
  toDate: string;
}

export function getPayrollAttendanceRange(
  year: number,
  month: number,
  asOfDate = new Date(),
): PayrollAttendanceRange | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }

  const monthStart = new Date(year, month - 1, 1);
  const today = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate());
  if (monthStart > today) {
    return null;
  }

  const monthEnd = new Date(year, month, 0);
  const rangeEnd = monthEnd < today ? monthEnd : today;
  return {
    fromDate: formatDate(monthStart),
    toDate: formatDate(rangeEnd),
  };
}

export function countPayrollAbsentDays(slots: AttendanceSlotRef[]): Map<string, number> {
  const absentDays = new Map<string, number>();
  for (const slot of slots) {
    if (slot.status !== 'Absent') {
      continue;
    }
    absentDays.set(slot.employeeKey, (absentDays.get(slot.employeeKey) ?? 0) + 1);
  }
  return absentDays;
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
