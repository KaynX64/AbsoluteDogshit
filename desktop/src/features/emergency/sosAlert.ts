export type SosStatusUpdate = 'acknowledged' | 'dispatched' | 'resolved' | 'false_alarm';

const statusOrder: Record<string, number> = { triggered: 0, acknowledged: 1, dispatched: 2 };

export interface SosAlert {
  alertId: number;
  patientName: string;
  status: string;
  createdAt: string;
  phone?: string | null;
  studentNo?: string | null;
  course?: string | null;
  roleLabel?: string | null;
  bloodType?: string | null;
  allergies?: string | null;
  emergencyContact?: string | null;
  notes?: string | null;
  formattedAddress?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  medicalDetailsRedacted?: boolean;
}

type ActiveSosRow = Pick<SosAlert,
  'status' | 'phone' | 'studentNo' | 'course' | 'roleLabel' | 'allergies' | 'notes' |
  'formattedAddress' | 'latitude' | 'longitude' | 'medicalDetailsRedacted'
> & {
  alert_id: number;
  created_at: string;
  first_name: string;
  last_name: string;
  identifier_no?: string;
  affiliation?: string;
  primary_role?: string;
  blood_type?: string | null;
};

export function activeSosAlert(row: ActiveSosRow): SosAlert {
  return {
    alertId: row.alert_id,
    createdAt: row.created_at,
    patientName: `${row.first_name} ${row.last_name}`,
    status: row.status,
    phone: row.phone,
    studentNo: row.studentNo || row.identifier_no,
    course: row.course || row.affiliation,
    roleLabel: row.roleLabel || row.primary_role,
    bloodType: row.blood_type,
    allergies: row.allergies,
    notes: row.notes,
    formattedAddress: row.formattedAddress,
    latitude: row.latitude,
    longitude: row.longitude,
    medicalDetailsRedacted: row.medicalDetailsRedacted,
  };
}

export function orderActiveSosAlerts(alerts: SosAlert[]): SosAlert[] {
  return [...alerts].sort((a, b) =>
    (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3) ||
    Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
}
