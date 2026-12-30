import { CommonModule } from '@angular/common';
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { PageToolbarComponent } from '../../../page-toolbar/page-toolbar';
import { SidebarComponent, SidebarItem, SidebarSection } from '../../../sidebar/sidebar';
import { EMPLOYEE_ACTION_SIDEBAR_ITEMS, EMPLOYEE_ACTION_SIDEBAR_SECTIONS } from '../employee-action-sidebar';

interface AnnualIncrementEmployee {
  employeeCode: string;
  employeeName: string;
  currentSalary: number | null;
  incrementPercentage: number | null;
}

@Component({
  selector: 'app-annual-increment-form',
  standalone: true,
  imports: [CommonModule, FormsModule, SidebarComponent, PageToolbarComponent],
  templateUrl: './annual-increment-form.html',
  styleUrl: './annual-increment-form.css',
})
export class AnnualIncrementFormComponent {
  readonly sidebarItems: SidebarItem[] = EMPLOYEE_ACTION_SIDEBAR_ITEMS;
  readonly sidebarSections: SidebarSection[] = EMPLOYEE_ACTION_SIDEBAR_SECTIONS;
  readonly sidebarCollapsed = signal(false);
  readonly currentYear = new Date().getFullYear();
  readonly availableYears = Array.from({ length: 6 }, (_, index) => this.currentYear + index - 1);
  readonly employees: AnnualIncrementEmployee[] = Array.from({ length: 5 }, () => this.createEmployeeRow());
  readonly statusMessage = signal('');

  activeSidebarItemId = 'annual-increment-form';
  postingDate = this.toDateInputValue(new Date());
  incrementYear = this.currentYear + 1;
  effectiveDate = `${this.incrementYear}-01-01`;
  remarks = `Annual Salary Increment for ${this.incrementYear}`;
  private remarksCustomized = false;

  constructor(private readonly router: Router) {}

  get totalCurrentSalary(): number {
    return this.employees.reduce((total, employee) => total + this.amount(employee.currentSalary), 0);
  }

  get totalIncrement(): number {
    return this.employees.reduce((total, employee) => total + this.incrementAmount(employee), 0);
  }

  get totalRevisedSalary(): number {
    return this.totalCurrentSalary + this.totalIncrement;
  }

  incrementAmount(employee: AnnualIncrementEmployee): number {
    const salary = this.amount(employee.currentSalary);
    const percentage = this.amount(employee.incrementPercentage);
    return Math.round((salary * percentage / 100 + Number.EPSILON) * 100) / 100;
  }

  revisedSalary(employee: AnnualIncrementEmployee): number {
    return this.amount(employee.currentSalary) + this.incrementAmount(employee);
  }

  formatAmount(value: number | null): string {
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(this.amount(value));
  }

  onYearChange(year: number): void {
    this.incrementYear = Number(year);
    this.effectiveDate = `${this.incrementYear}-01-01`;
    if (!this.remarksCustomized) {
      this.remarks = `Annual Salary Increment for ${this.incrementYear}`;
    }
    this.statusMessage.set('');
  }

  onRemarksChange(value: string): void {
    this.remarks = value;
    this.remarksCustomized = value !== `Annual Salary Increment for ${this.incrementYear}`;
    this.statusMessage.set('');
  }

  addEmployeeRow(): void {
    this.employees.push(this.createEmployeeRow());
  }

  clearForm(): void {
    this.employees.splice(0, this.employees.length, ...Array.from({ length: 5 }, () => this.createEmployeeRow()));
    this.incrementYear = this.currentYear + 1;
    this.postingDate = this.toDateInputValue(new Date());
    this.effectiveDate = `${this.incrementYear}-01-01`;
    this.remarks = `Annual Salary Increment for ${this.incrementYear}`;
    this.remarksCustomized = false;
    this.statusMessage.set('');
  }

  save(action: 'Add' | 'Update'): void {
    this.statusMessage.set(`${action} is not available yet because Annual Increment saving has not been connected.`);
  }

  cancel(): void {
    void this.router.navigateByUrl('/employee-action');
  }

  onFolderSelected(folderId: string): void {
    this.activeSidebarItemId = folderId;
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  private createEmployeeRow(): AnnualIncrementEmployee {
    return {
      employeeCode: '',
      employeeName: '',
      currentSalary: 0,
      incrementPercentage: null,
    };
  }

  private amount(value: number | null): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  }

  private toDateInputValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}
