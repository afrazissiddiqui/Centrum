import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  PayrollProcessingDetailPayload,
  PayrollProcessingRecord,
} from '../../../../services/payroll-processing.service';
import { PayrollProcessingComponent } from './payroll-processing';

describe('PayrollProcessingComponent print totals', () => {
  function buildPrintDocument(branch: string): string {
    const component = Object.create(PayrollProcessingComponent.prototype) as PayrollProcessingComponent;
    const build = (
      component as unknown as {
        buildPayrollPrintDocument: (record: PayrollProcessingRecord) => string;
      }
    ).buildPayrollPrintDocument.bind(component);

    return build({
      Id: 1,
      Header: {
        month: 1,
        year: 2026,
        remarks: '',
        currency: 'PKR',
        status: 'Draft',
        processedBy: 1,
        processedDate: '2026-01-31',
        branch,
      },
      Details: [
        { branch: '1', location: '1', employeeCode: 'DHA-1', personName: 'DHA Employee', salary: 50000, grossSalary: 50000 },
        { branch: '2', location: '2', employeeCode: 'JT-1', personName: 'Johar Town Employee', salary: 250000, grossSalary: 250000 },
      ] as PayrollProcessingDetailPayload[],
    });
  }

  it('limits printed rows and grand totals to the selected branch', () => {
    const document = buildPrintDocument('DHA');

    expect(document).toContain('DHA Employee');
    expect(document).not.toContain('Johar Town Employee');
    expect(document).toContain('<tr class="total-row"><th colspan="3">Grand Total</th><td>50,000</td><td>50,000</td>');
    expect(document).not.toContain('<td>300,000</td>');
  });

  it('keeps all saved rows in the grand total for All Branches', () => {
    const document = buildPrintDocument('All Branches');

    expect(document).toContain('DHA Employee');
    expect(document).toContain('Johar Town Employee');
    expect(document).toContain('<tr class="total-row"><th colspan="3">Grand Total</th><td>300,000</td><td>300,000</td>');
  });
});
