import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePasswordStrength, getPasswordRequirements } from '../src/utils/passwordPolicy.js';

test('weak passwords always explain why reset was rejected', () => {
  const result = evaluatePasswordStrength('abcdefgh12');
  assert.equal(result.isValid, false);
  assert.match(result.issues.join(' '), /12 characters.*3 character types/);
});

test('live reset requirements agree with API acceptance at policy boundaries', () => {
  for (const password of ['', 'Ab1!', 'password', '123456789', 'valetudo123',
    'abcdefgh12', 'abcdefghij12', 'Abcdef12', 'abcdefgh!', 'Abcdef1!', 'abcdefghijklmn', '  Abcdef1!  ']) {
    const candidate = password.trim();
    assert.equal(getPasswordRequirements(candidate).every(rule => rule.met),
      evaluatePasswordStrength(candidate).isValid, `policy mismatch for length ${candidate.length}`);
  }
});

test('account-derived passwords remain rejected with an explanation', () => {
  const result = evaluatePasswordStrength('Avery123456!', { firstName: 'Avery' });
  assert.equal(result.isValid, false);
  assert.match(result.issues.join(' '), /name/);
});
