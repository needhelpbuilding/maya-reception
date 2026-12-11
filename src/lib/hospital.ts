// Bed counts for the IPD numbers on Admissions. Update when wards change.
export const TOTAL_BEDS = 30;
export const ICU_BEDS = 6;

export const isIcu = (wardOrRoom: string) => /\bicu\b/i.test(wardOrRoom);
