import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WorkstationRecord, WorkstationService } from './workstation.service';

describe('WorkstationService', () => {
  let service: WorkstationService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        WorkstationService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(WorkstationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('fetches workstation records from the configured public Centrum API', () => {
    let records: WorkstationRecord[] | undefined;
    service.fetchWorkstations().subscribe((result) => {
      records = result;
    });

    const request = httpMock.expectOne(
      'http://116.203.172.106:8084/centrum_test/public/api/workstation-list',
    );
    expect(request.request.method).toBe('GET');
    request.flush([{ id: 1, name: 'Main Office', from_day: 'Monday', to_day: 'Friday' }]);

    expect(records?.[0]).toEqual(jasmine.objectContaining({
      id: '1',
      name: 'Main Office',
      fromDay: 'Monday',
      toDay: 'Friday',
    }));
  });

  it('posts workstation details to the configured public Centrum API', () => {
    const payload = {
      name: 'Main Office',
      from_day: 'Monday',
      to_day: 'Friday',
      office_in_time: '09:00',
      office_out_time: '18:00',
      in_grace_minutes: 15,
      out_grace_minutes: 15,
      description: 'Standard Head Office shift timing',
      shift: 'Morning',
      status: 'Active',
    };

    service.addWorkstation(payload).subscribe();

    const request = httpMock.expectOne(
      'http://116.203.172.106:8084/centrum_test/public/api/workstation-add',
    );
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush({ status: true, message: 'Workstation added successfully' });
  });

  it('sends weekday values under from_day and to_day when updating a workstation', () => {
    service.updateWorkstation({
      id: 7,
      name: 'Main Office',
      from_day: 'Monday',
      to_day: 'Friday',
      office_in_time: '09:00',
      office_out_time: '18:00',
      in_grace_minutes: 15,
      out_grace_minutes: 15,
      description: 'Standard Head Office shift timing',
      shift: 'Morning',
      status: 'Active',
    }).subscribe();

    const request = httpMock.expectOne((req) => req.url.includes('/workstation-update/7'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(jasmine.objectContaining({
      from_day: 'Monday',
      to_day: 'Friday',
    }));
    request.flush({ status: true });
  });
});
