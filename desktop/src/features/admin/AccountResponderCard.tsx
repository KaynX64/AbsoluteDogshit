import { useId } from 'react';

interface AccountResponderCardProps {
  help: string;
  status?: string;
  toggle?: {
    checked: boolean;
    disabled: boolean;
    onChange: () => void;
  };
}

export function isClinicStaffRole(role?: string) {
  return role === 'DOCTOR' || role === 'DENTIST' || role === 'NURSE';
}

export default function AccountResponderCard({ help, status, toggle }: AccountResponderCardProps) {
  const helpId = useId();

  return (
    <div className="admin-responder-card">
      {toggle ? (
        <button type="button" role="switch" aria-checked={toggle.checked} aria-describedby={helpId}
          disabled={toggle.disabled} className="admin-responder-card__switch" onClick={toggle.onChange}>
          Qualified Responder
          <span className="admin-responder-card__indicator" aria-hidden="true">
            <span className="admin-qualified-switch" />
            <span>{toggle.checked ? 'On' : 'Off'}</span>
          </span>
        </button>
      ) : <strong>Qualified Responder{status && ` · ${status}`}</strong>}
      <p id={helpId}>{help}</p>
    </div>
  );
}
