const roleOptions = [
  ['ALL', 'All roles'], ['DOCTOR', 'Doctor'], ['DENTIST', 'Dentist'], ['NURSE', 'Nurse'],
  ['STUDENT', 'Student'], ['FACULTY', 'Faculty'], ['NON_TEACHING', 'Non-Teaching'],
  ['EMERGENCY_RESPONDER', 'Responder'], ['ADMIN', 'Admin'],
];

interface AccountRoleFilterProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export default function AccountRoleFilter({ label, value, onChange }: AccountRoleFilterProps) {
  return (
    <label className="admin-account-filter">Role
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
        {roleOptions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </label>
  );
}
