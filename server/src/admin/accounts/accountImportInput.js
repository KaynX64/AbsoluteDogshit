import contract from './importContract.json' with { type: 'json' };
import { fail } from '../../utils/httpError.js';
import { newAccountProfile } from './createAccount.js';
import { normalizeHealthProfile } from './healthProfileInput.js';

const templateColumns = new Set([...contract.columns, ...contract.healthProfileColumns]);

const limits = {
  first_name: 100, last_name: 100, email: 255, phone: 20,
  student_no: 50, faculty_no: 50, employee_no: 50, admin_no: 50,
  course: 100, department: 100, position: 100, license_no: 100, specialty: 100,
};
const statuses = new Map([
  ['active', true], ['true', true], ['1', true],
  ['suspended', false], ['inactive', false], ['false', false], ['0', false],
]);

function parseCsv(text) {
  const records = [];
  let fields = [];
  let field = '';
  let quoted = false;
  let closed = false;
  let line = 1;
  let start = 1;
  for (const char of text.replace(/\r\n?/g, '\n') + '\n') {
    if (quoted) {
      if (char === '"') {
        quoted = false;
        closed = true;
      } else {
        field += char;
        if (char === '\n') line++;
      }
    } else if (char === ',' || char === '\n') {
      fields.push(field.trim());
      field = '';
      closed = false;
      if (char === '\n') {
        if (fields.some(Boolean)) records.push({ line: start, fields });
        fields = [];
        start = ++line;
      }
    } else if (char === '"' && (closed || field === '')) {
      if (closed) field += '"';
      quoted = true;
      closed = false;
    } else {
      if (closed || char === '"') throw fail(`Malformed CSV on line ${line}. Check the quotation marks.`);
      field += char;
    }
  }
  if (quoted) throw fail(`Unclosed CSV quotation mark in the record starting on line ${start}.`);
  return records;
}

function parseDefaults(raw) {
  let parsed;
  try { parsed = JSON.parse(raw ?? '{}'); }
  catch { throw fail('Batch defaults must be a JSON object.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.entries(parsed).some(
    ([key, value]) => !contract.defaults.includes(key) || typeof value !== 'string' || [...value].length > (limits[key] ?? 32),
  )) {
    throw fail('Batch defaults contain an unsupported field or value.');
  }
  const defaults = Object.fromEntries(contract.defaults.map(key => [key, parsed[key]?.trim() ?? '']));
  defaults.role_code = defaults.role_code.toUpperCase();
  if (defaults.role_code && !contract.roles.includes(defaults.role_code)) throw fail('Choose a valid default role.');
  if (defaults.is_active && !statuses.has(defaults.is_active.toLowerCase())) throw fail('Choose a valid default status.');
  if (defaults.year_level && !/^[1-6]$/.test(defaults.year_level)) throw fail('Default year level must be a whole number from 1 to 6.');
  return defaults;
}

export function readAccountImport(buffer, rawDefaults) {
  if (!buffer?.length) throw fail('Choose a CSV file.');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { throw fail('Save the CSV file with UTF-8 encoding.'); }
  const defaults = parseDefaults(rawDefaults);
  const [headerRecord, ...records] = parseCsv(text);
  const headers = headerRecord?.fields ?? [];
  if (headers.some(name => !templateColumns.has(name)) || new Set(headers).size !== headers.length ||
      !['first_name', 'last_name', 'email'].every(name => headers.includes(name))) {
    throw fail('Use the template headers. Include first_name, last_name and email exactly once.');
  }
  if (!records.length) throw fail('The CSV file must have at least one account row.');
  return { defaults, rows: records.map(({ line, fields }) => {
    const errors = [];
    if (fields.length !== headers.length) {
      return { line, account: null, profile: null, errors: ['The number of fields differs from the header.'] };
    }
    const cells = Object.fromEntries(headers.map((name, index) => [name, fields[index]]));
    const role_code = (cells.role_code || defaults.role_code).toUpperCase();
    const rolesFields = contract.profileFields[role_code] ?? [];
    const healthFields = contract.patientRoles.includes(role_code) ? contract.healthProfileColumns : [];
    const status = (cells.is_active || defaults.is_active).toLowerCase();
    const account = {
      first_name: cells.first_name, last_name: cells.last_name, email: cells.email, phone: cells.phone,
      role_code, is_active: status ? statuses.get(status) : true,
    };
    for (const field of rolesFields) account[field] = cells[field] || defaults[field];
    if (!account.first_name) errors.push('First name is required.');
    if (!account.last_name) errors.push('Last name is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email) || /[\x00-\x1f\x7f]/.test(account.email)) {
      errors.push('Enter a valid email address.');
    }
    if (!contract.roles.includes(role_code)) errors.push('Choose a valid role.');
    if (status && account.is_active === undefined) errors.push('Status must be Active or Suspended.');
    for (const [field, value] of Object.entries(cells)) {
      if (contract.roles.includes(role_code) && value && !contract.commonColumns.includes(field) &&
          !rolesFields.includes(field) && !healthFields.includes(field)) {
        errors.push(`${field} does not apply to the selected role.`);
      }
    }
    for (const [field, limit] of Object.entries(limits)) {
      if ([...(account[field] ?? '')].length > limit) errors.push(`${field} exceeds ${limit} characters.`);
    }
    let profile = null;
    try { profile = newAccountProfile(account); }
    catch (error) { errors.push(error.message); }
    const healthEntries = healthFields.filter(field => cells[field]).map(field => [field,
      field === 'blood_type' || field === 'sex' ? cells[field].toUpperCase() : cells[field],
    ]);
    let healthProfile = null;
    if (healthEntries.length) {
      try { healthProfile = normalizeHealthProfile(Object.fromEntries(healthEntries)); }
      catch (error) { errors.push(error.message); }
    }
    return { line, account, profile, healthProfile, errors };
  }) };
}
