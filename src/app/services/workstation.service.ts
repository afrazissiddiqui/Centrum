import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { AHCP_API_BASE_URL, apiUrl, publicApiUrl } from '../config/api.config';

export interface WorkstationRecord {
  id: string | number;
  name: string;
  code: string;
  fromDay?: string;
  toDay?: string;
  officeInTime: string;
  officeOutTime: string;
  inGraceMinutes: number | string;
  outGraceMinutes: number | string;
  shift: string;
  description: string;
  status: number | string;
  [key: string]: unknown;
}

export interface WorkstationPayload {
  id?: string | number;
  Id?: string | number;
  workstation_id?: string | number;
  name: string;
  code?: string;
  from_day: string;
  to_day: string;
  office_in_time: string;
  office_out_time: string;
  in_grace_minutes: number;
  out_grace_minutes: number;
  shift: string;
  description: string;
  status: number | string;
}

const WORKSTATION_LIST_URL = publicApiUrl('workstation-list', AHCP_API_BASE_URL);
const WORKSTATION_ADD_URL = publicApiUrl('workstation-add', AHCP_API_BASE_URL);
const WORKSTATION_UPDATE_URL = apiUrl('workstation-update');
const WORKSTATION_DETAIL_URL = apiUrl('workstation-detail');
const WORKSTATION_DELETE_URL = apiUrl('workstation-delete');

@Injectable({
  providedIn: 'root',
})
export class WorkstationService {
  private readonly http = inject(HttpClient);
  private readonly workstationSignal = signal<WorkstationRecord[]>([]);

  readonly workstations = this.workstationSignal.asReadonly();

  fetchWorkstations(): Observable<WorkstationRecord[]> {
    return this.http.get<unknown>(WORKSTATION_LIST_URL).pipe(
      map((response) => this.extractApiItems(response).map((item) => this.mapRecord(item))),
      tap((records) => this.workstationSignal.set(records)),
    );
  }

  fetchWorkstationDetail(id: string | number): Observable<WorkstationRecord> {
    const identifier = encodeURIComponent(String(id));
    return this.http.get<unknown>(`${WORKSTATION_DETAIL_URL}/${identifier}`).pipe(
      map((response) => {
        const items = this.extractApiItems(response);
        if (items.length > 0) {
          return this.mapRecord(items[0]);
        }
        if (response && typeof response === 'object') {
          return this.mapRecord(response as Record<string, unknown>);
        }
        return this.mapRecord({ id });
      }),
    );
  }

  addWorkstation(payload: WorkstationPayload): Observable<unknown> {
    return this.http.post(WORKSTATION_ADD_URL, payload);
  }

  updateWorkstation(payload: WorkstationPayload): Observable<unknown> {
    const identifier = payload.id ?? payload.Id ?? payload.workstation_id;
    return this.http.post(`${WORKSTATION_UPDATE_URL}/${encodeURIComponent(String(identifier))}`, {
      name: payload.name,
      code: payload.code,
      from_day: payload.from_day,
      to_day: payload.to_day,
      office_in_time: payload.office_in_time,
      office_out_time: payload.office_out_time,
      in_grace_minutes: payload.in_grace_minutes,
      out_grace_minutes: payload.out_grace_minutes,
      shift: payload.shift,
      description: payload.description,
      status: payload.status,
    });
  }

  deleteWorkstation(id: string | number): Observable<unknown> {
    const identifier = encodeURIComponent(String(id));
    return this.http.delete(`${WORKSTATION_DELETE_URL}/${identifier}`);
  }

  private extractApiItems(response: unknown): Record<string, unknown>[] {
    if (!response) {
      return [];
    }

    if (Array.isArray(response)) {
      return response.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
    }

    if (typeof response !== 'object') {
      return [];
    }

    const obj = response as Record<string, unknown>;
    const arrayKeys = ['data', 'items', 'results', 'records', 'list', 'workstations', 'workstation_list'];

    for (const key of arrayKeys) {
      const value = obj[key];
      if (Array.isArray(value)) {
        return value.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
      }
    }

    const nestedData = obj['data'];
    if (nestedData && typeof nestedData === 'object') {
      const nestedItems = this.extractApiItems(nestedData);
      if (nestedItems.length > 0) {
        return nestedItems;
      }
    }

    return [obj];
  }

  private mapRecord(item: Record<string, unknown>): WorkstationRecord {
    return {
      ...item,
      id: this.pickString(item, ['id', 'Id', 'ID', 'workstation_id']) || '',
      name: this.pickString(item, ['name', 'Name', 'workstation_name']) || '',
      code: this.pickString(item, ['code', 'Code']) || '',
      fromDay: this.pickString(item, ['from_day', 'fromDay', 'FromDay', 'from_date', 'fromDate', 'FromDate']) || '',
      toDay: this.pickString(item, ['to_day', 'toDay', 'ToDay', 'to_date', 'toDate', 'ToDate']) || '',
      officeInTime: this.pickString(item, [
        'office_in_time', 'officeInTime', 'OfficeInTime', 'in_time', 'inTime', 'start_time', 'startTime',
      ]) || '',
      officeOutTime: this.pickString(item, [
        'office_out_time', 'officeOutTime', 'OfficeOutTime', 'out_time', 'outTime', 'end_time', 'endTime',
      ]) || '',
      inGraceMinutes:
        this.pickString(item, ['in_grace_minutes', 'inGraceMinutes', 'late_grace_minutes', 'grace_in']) || 0,
      outGraceMinutes:
        this.pickString(item, ['out_grace_minutes', 'outGraceMinutes', 'early_grace_minutes', 'grace_out']) || 0,
      shift: this.pickString(item, [
        'shift',
        'Shift',
        'workstation_shift',
        'shift_name',
        'work_shift',
        'workShift',
        'employee_shift',
        'employeeShift',
        'shift_code',
        'shiftCode',
      ]) || '',
      description: this.pickString(item, ['description', 'Description', 'remarks', 'note']) || '',
      status: this.pickString(item, ['status', 'Status']) || 1,
    };
  }

  private pickString(source: Record<string, unknown>, keys: string[]): string {
    for (const key of keys) {
      const value = source[key];
      if (value === null || value === undefined) {
        continue;
      }
      const text = String(value).trim();
      if (text) {
        return text;
      }
    }
    return '';
  }
}
