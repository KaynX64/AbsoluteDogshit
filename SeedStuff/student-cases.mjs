// These are fictional people and clinical histories for the three requested logins.
export const addedStudentCases = new Map([
  [501, {
    studentNo: '24LN0940', course: 'BS Nursing', yearLevel: 3,
    profile: { sex: 'FEMALE', date_of_birth: '2006-02-18', height: 161, weight: 54, blood_type: 'O+',
      allergy: 'Penicillin, rash reported in childhood', condition: 'None reported',
      contact: 'Maribel Mendoza (Mother)', vaccines: ['Hepatitis B', 'Tetanus Toxoid', 'Measles-Mumps-Rubella (MMR)', 'Influenza (Flu) 2026'] },
    visit: { days: -16, time: '09:15:00', type: 'Physical Exam', complaint: 'Practicum health review and immunization record check',
      diagnosis: 'Routine practicum health assessment', plan: 'Reviewed the recorded vaccine history and noted the reported medication allergy.',
      vitals: { systolic_bp: 110, diastolic_bp: 70, pulse: 72, temperature: 36.6, spo2: 99 } },
  }],
  [502, {
    studentNo: '24LN0617', course: 'BS Information Technology', yearLevel: 3,
    profile: { sex: 'MALE', date_of_birth: '2005-11-07', height: 173, weight: 67, blood_type: 'A+',
      allergy: 'House dust mites', condition: 'Seasonal allergic rhinitis',
      contact: 'Ernesto Aquino (Father)', vaccines: ['COVID-19 Primary Series', 'COVID-19 Booster', 'Hepatitis B', 'Tetanus Toxoid'] },
    visit: { days: -8, time: '13:45:00', type: 'General consultation', complaint: 'Sneezing and nasal congestion after cleaning a dusty lab cabinet',
      diagnosis: 'Seasonal allergic rhinitis', plan: 'Recorded the likely trigger and discussed follow-up if symptoms persist.',
      vitals: { systolic_bp: 116, diastolic_bp: 74, pulse: 78, temperature: 36.7, spo2: 98 } },
  }],
  [503, {
    studentNo: '24LN0696', course: 'BS Civil Engineering', yearLevel: 3,
    profile: { sex: 'FEMALE', date_of_birth: '2006-07-23', height: 165, weight: 59, blood_type: 'B+',
      allergy: 'None reported', condition: 'None reported', contact: 'Lourdes Soriano (Aunt)',
      vaccines: ['COVID-19 Primary Series', 'Measles-Mumps-Rubella (MMR)', 'Hepatitis B', 'Tetanus Toxoid', 'HPV'] },
    visit: { days: -5, time: '14:30:00', type: 'General consultation', complaint: 'Lateral ankle soreness after an intramural volleyball match',
      diagnosis: 'Mild ankle sprain', plan: 'Documented mobility at follow-up and reviewed a gradual return to campus sports.',
      vitals: { systolic_bp: 114, diastolic_bp: 72, pulse: 76, temperature: 36.5, spo2: 99 } },
  }],
]);
