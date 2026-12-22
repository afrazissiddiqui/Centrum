import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { publicApiUrl } from '../../../config/api.config';
import { MonthlyProcessingComponent } from './monthly-processing';

describe('MonthlyProcessingComponent', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MonthlyProcessingComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads claims from the commission JE claims API', () => {
    const fixture = TestBed.createComponent(MonthlyProcessingComponent);
    fixture.detectChanges();

    const request = http.expectOne((req) =>
      req.url === publicApiUrl('commission-je-claims') &&
      req.params.get('claim_status') === 'unposted',
    );
    request.flush({
      data: [{
        approval_id: 42,
        claim_no: 'CLM-000042',
        employee_code: 'EMP-42',
        employee_name: 'Test Employee',
        branch: 'Johar Town',
        cost_center: 'JT',
        commission_type: 'Employee Sales',
        claimed_amount: 25000,
        posting_state: 'Unposted',
        can_select: true,
      }],
    });

    expect(fixture.componentInstance.claims().length).toBe(1);
    expect(fixture.componentInstance.claims()[0].claim_no).toBe('CLM-000042');
  });

  it('previews a balanced SAP journal entry', () => {
    const fixture = TestBed.createComponent(MonthlyProcessingComponent);
    const component = fixture.componentInstance;
    component.selectedApprovalIds.set([42, 41]);
    component.previewJe();

    const request = http.expectOne(publicApiUrl('commission-je-preview'));
    expect(request.request.body.approval_ids).toEqual([42, 41]);
    request.flush({
      can_post: true,
      is_balanced: true,
      entry_type: 'journal_voucher',
      sap_object_type: 28,
      header: { total_debit: 50000, total_credit: 50000 },
      lines: [{
        line_num: 1,
        gl_code: 'O10501001',
        gl_name: 'Daily STAFF COMMISSION',
        cost_center: 'JT',
        branch: 'Johar Town',
        debit: 50000,
        credit: 0,
      }],
      claims: [],
      validation: { valid: true, sap_checked: true, errors: [], missing_gl_codes: [], missing_cost_centers: [] },
    });

    expect(component.preview()?.is_balanced).toBe(true);
    expect(component.activeTab()).toBe('preview');
  });

  it('loads posting history and exposes row actions', () => {
    const fixture = TestBed.createComponent(MonthlyProcessingComponent);
    fixture.componentInstance.openHistory();

    const request = http.expectOne((req) =>
      req.url === publicApiUrl('commission-je-history') &&
      req.params.get('status') === 'all',
    );
    request.flush({
      data: [{
        id: 2,
        document_no: 'CJE-00002',
        status: 'Draft',
        posting_date: '2026-12-22',
        total_debit: 25000,
        total_credit: 25000,
        claims_count: 1,
        lines_count: 2,
      }],
      meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
    });

    expect(fixture.componentInstance.history()[0].document_no).toBe('CJE-00002');
  });
});
