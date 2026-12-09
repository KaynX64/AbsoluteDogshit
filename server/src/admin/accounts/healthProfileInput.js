import { isCalendarDate } from '../../config/appointmentRules.js';
import { fail } from '../../utils/httpError.js';

const bloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

function optionalText(value, maxLength, label) {
  if (value == null) return null;
  const text = String(value).trim();
  if (text.length > maxLength) throw fail(`${label} must be ${maxLength} characters or fewer.`);
  return text || null;
}

function metric(value, min, max, label) {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw fail(`${label} must be a number between ${min} and ${max}.`);
  }
  return Math.round(number * 100) / 100;
}

function dateOfBirth(value) {
  if (!value) return null;
  const date = String(value).trim();
  if (!isCalendarDate(date)) throw fail('date_of_birth must be a valid date in YYYY-MM-DD format.');
  const time = Date.parse(`${date}T00:00:00Z`);
  if (time > Date.now()) throw fail('date_of_birth cannot be in the future.');
  if (time < Date.parse('1900-01-01T00:00:00Z')) throw fail('date_of_birth must be on or after 1900-01-01.');
  return date;
}

const validators = {
  blood_type(value) {
    if (value && !bloodTypes.includes(value)) throw fail(`Invalid blood type. Allowed values: ${bloodTypes.join(', ')}.`);
    return value || null;
  },
  sex(value) {
    if (value && !['MALE', 'FEMALE'].includes(value)) throw fail('sex must be MALE or FEMALE.');
    return value || null;
  },
  date_of_birth: dateOfBirth,
  height: value => metric(value, 30, 300, 'height (cm)'),
  weight: value => metric(value, 1, 500, 'weight (kg)'),
  emergency_contact_name: value => optionalText(value, 150, 'Emergency contact name'),
  emergency_contact_phone: value => optionalText(value, 20, 'Emergency contact phone'),
  allergies: value => optionalText(value, 2000, 'Allergies'),
  chronic_conditions: value => optionalText(value, 2000, 'Chronic conditions'),
};

// Return only supplied fields. Omitted values on an existing profile are preserved.
export function normalizeHealthProfile(profile) {
  if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) {
    throw fail('health_profile must be an object of health record fields.');
  }
  return Object.fromEntries(Object.entries(validators)
    .filter(([field]) => Object.hasOwn(profile, field))
    .map(([field, validate]) => [field, validate(profile[field])]));
}
