/** Indian financial year helpers: April 1 to March 31 (for example FY2026-27). */
export function financialYearLabel(startYear: number): string {
  const end = (startYear + 1) % 100;
  return `FY${startYear}-${String(end).padStart(2, "0")}`;
}

export function currentFinancialYearStart(date = new Date()): number {
  const year = date.getFullYear();
  return date.getMonth() + 1 >= 4 ? year : year - 1;
}

export function financialYearOptions(count = 5, date = new Date()): string[] {
  const current = currentFinancialYearStart(date);
  return Array.from({ length: count }, (_, index) => financialYearLabel(current - index));
}
