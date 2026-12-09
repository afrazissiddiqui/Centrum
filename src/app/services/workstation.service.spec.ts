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

  it('fetches workstation records through the same-origin public Centrum API proxy', () => {
    let records: WorkstationRecord[] | undefined;
    service.fetchWorkstations().subscribe((result) => {
      records = result;
    });

    const request = httpMock.expectOne('/centrum-api/public/api/workstation-list');
    expect(request.request.method).toBe('GET');
    request.flush([{ id: 1, name: 'Main Office' }]);

    expect(records?.[0]).toEqual(jasmine.objectContaining({
      id: '1',
      name: 'Main Office',
    }));
  });

  it('posts workstation details to the public Centrum API proxy', () => {
    const payload = {
      name: 'Main Office',
      office_in_time: '09:00',
      office_out_time: '18:00',
      in_grace_minutes: 15,
      out_grace_minutes: 15,
      description: 'Standard Head Office shift timing',
      shift: 'Morning',
      status: 'Active',
    };

    service.addWorkstation(payload).subscribe();

    const request = httpMock.expectOne('/centrum-api/public/api/workstation-add');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush({ status: true, message: 'Workstation added successfully' });
  });
});
