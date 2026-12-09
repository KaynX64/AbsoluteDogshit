export const duplicateMedicineMessage = 'A medicine with this name, dosage form, and strength already exists in the formulary.';
export const selectIngredientMessage = 'Choose a generic active ingredient from the list.';

export function normalizeIngredientName(value) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function normalizeText(value) {
  return normalizeIngredientName(value).toLowerCase();
}

function normalizeStrength(strength) {
  return normalizeText(strength)
    .replace(/ *(\/) */g, '$1')
    .replace(/(\d) (?=[\p{L}%])/gu, '$1');
}

function isSimilarName(name, otherName) {
  const left = [...name];
  const right = [...otherName];
  const letter = /\p{L}/u;
  const leftLetters = left.map(character => letter.test(character));
  const rightLetters = right.map(character => letter.test(character));
  const shorterLetterCount = Math.min(leftLetters.filter(Boolean).length, rightLetters.filter(Boolean).length);
  const maxEdits = shorterLetterCount >= 8 ? 2 : 1;
  if (Math.abs(left.length - right.length) > maxEdits) return false;

  // Count insertions, deletions, substitutions and adjacent swaps of letters.
  // Keep digits and other symbols as entered when looking for typos.
  let previous = Array(right.length + 1).fill(Infinity);
  let twoRowsBack = previous;
  previous[0] = 0;
  for (let col = 1; col <= maxEdits && rightLetters[col - 1]; col++) previous[col] = col;

  for (let row = 1; row <= left.length; row++) {
    const current = Array(right.length + 1).fill(Infinity);
    const editableLeft = leftLetters[row - 1];
    if (row <= maxEdits && editableLeft) current[0] = previous[0] + 1;

    for (let col = Math.max(1, row - maxEdits); col <= Math.min(right.length, row + maxEdits); col++) {
      const editableRight = rightLetters[col - 1];
      const unchanged = left[row - 1] === right[col - 1];
      const substitution = unchanged ? 0 : editableLeft && editableRight ? 1 : Infinity;
      current[col] = Math.min(
        previous[col - 1] + substitution,
        editableLeft ? previous[col] + 1 : Infinity,
        editableRight ? current[col - 1] + 1 : Infinity,
      );
      if (row > 1 && col > 1 && editableLeft && leftLetters[row - 2]
          && left[row - 1] === right[col - 2] && left[row - 2] === right[col - 1]) {
        current[col] = Math.min(current[col], twoRowsBack[col - 2] + 1);
      }
    }
    twoRowsBack = previous;
    previous = current;
  }
  return previous[right.length] <= maxEdits;
}

export function findFormularyMatches(medicine, entries) {
  const name = normalizeText(medicine.name);
  const generic = normalizeText(medicine.generic_name);
  const form = normalizeText(medicine.form);
  const strength = normalizeStrength(medicine.strength);
  const possibleDuplicates = [];

  for (const entry of entries) {
    if (normalizeText(entry.form) !== form || normalizeStrength(entry.strength) !== strength) continue;
    const existingName = normalizeText(entry.name);
    if (existingName === name) return { exactDuplicate: true, possibleDuplicates: [] };
    if (normalizeText(entry.generic_name) === generic && isSimilarName(name, existingName)) {
      possibleDuplicates.push(entry);
    }
  }
  return { exactDuplicate: false, possibleDuplicates };
}

export function findIngredientMatches(name, ingredients) {
  const normalizedName = normalizeText(name);
  const similarIngredients = [];

  for (const ingredient of ingredients) {
    const normalizedIngredient = normalizeText(ingredient);
    if (normalizedIngredient === normalizedName) return { existingIngredient: ingredient, similarIngredients: [] };
    if (isSimilarName(normalizedName, normalizedIngredient)) similarIngredients.push(ingredient);
  }
  return { existingIngredient: null, similarIngredients };
}
