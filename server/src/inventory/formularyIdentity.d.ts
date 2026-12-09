export const duplicateMedicineMessage: string;
export const selectIngredientMessage: string;
export function normalizeIngredientName(value: string): string;
export function findIngredientMatches(name: string, ingredients: string[]): {
  existingIngredient: string | null;
  similarIngredients: string[];
};

export interface FormularyMedicineMatch {
  medicine_id: number;
  name: string;
  generic_name: string;
  form: string;
  strength: string;
}

export function findFormularyMatches(
  medicine: Omit<FormularyMedicineMatch, 'medicine_id'>,
  entries: FormularyMedicineMatch[],
): { exactDuplicate: boolean; possibleDuplicates: FormularyMedicineMatch[] };
