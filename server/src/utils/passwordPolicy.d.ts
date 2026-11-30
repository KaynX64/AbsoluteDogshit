export interface PasswordRequirement {
  id: string;
  label: string;
  met: boolean;
}

export function getPasswordRequirements(password: string): PasswordRequirement[];
export function evaluatePasswordStrength(password: string, userContext?: {
  email?: string;
  firstName?: string;
  lastName?: string;
  studentNo?: string;
}): {
  score: number;
  label: string;
  isValid: boolean;
  issues: string[];
};
