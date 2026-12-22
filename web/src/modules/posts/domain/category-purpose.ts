export const CATEGORY_PURPOSES = ["PROFESSIONAL", "LIFE"] as const;
export type CategoryPurpose = (typeof CATEGORY_PURPOSES)[number];
