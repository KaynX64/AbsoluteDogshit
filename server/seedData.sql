-- Local development fixture. Import into the selected empty development database.
-- Run schema.sql and npm run migrate before importing this file.
-- Default password for all nine accounts: Password123!
-- Programmatic loads may supply a bcrypt hash through @fixture_password_hash.
SET @fixture_password_hash = COALESCE(@fixture_password_hash, '$2b$10$Y5.xe6H/ZbWi0K/RYcQE2uGPh9hdAn/vKWCit/EMDrpqigeOQ45n.');
START TRANSACTION;

-- USERS — one account per role for smoke-testing
INSERT INTO `USERS` (`user_id`, `email`, `password_hash`, `first_name`, `last_name`, `phone`, `is_active`) VALUES
(1, 'admin@psu.edu.ph',         @fixture_password_hash, 'Clark',    'Castro',   '09171234567', TRUE),
(2, 'doctor@psu.edu.ph',        @fixture_password_hash, 'Juan',     'Mata',     '09181234568', TRUE),
(3, 'nurse@psu.edu.ph',         @fixture_password_hash, 'Dimples',  'Arenas',   '09191234569', TRUE),
(4, 'responder@psu.edu.ph',     @fixture_password_hash, 'Denver',   'Cerezo',   '09201234570', TRUE),
(5, 'student@psu.edu.ph',       @fixture_password_hash, 'Daniella', 'Movida',   '09211234571', TRUE),
(6, 'dentist@psu.edu.ph',       @fixture_password_hash, 'Carmela',  'Reyes',    '09221234572', TRUE),
(7, 'faculty@psu.edu.ph',       @fixture_password_hash, 'Ramon',    'Bautista', '09231234573', TRUE),
(8, 'nonteaching@psu.edu.ph',   @fixture_password_hash, 'Ernesto',  'Domingo',  '09241234574', TRUE);

-- USER_ROLES
INSERT INTO `USER_ROLES` (`user_id`, `role_id`) VALUES
(1, 7), -- Admin
(2, 4), -- Doctor
(3, 3), -- Nurse
(4, 6), -- Emergency Responder
(5, 1), -- Student
(6, 5), -- Dentist
(7, 2), -- Faculty
(8, 8); -- Non-Teaching / Support Staff

INSERT INTO USER_ADMIN_PERMISSIONS (user_id, permission_id)
SELECT 1, permission_id FROM ADMIN_PERMISSIONS WHERE code = 'SUPER_ADMIN';

-- STUDENT_PROFILES
INSERT INTO `STUDENT_PROFILES` (`user_id`, `student_no`, `course`, `year_level`) VALUES
(5, '22-LN-0123', 'BS Information Technology', 3);

-- FACULTY_PROFILES
INSERT INTO `FACULTY_PROFILES` (`user_id`, `faculty_no`, `department`, `position`) VALUES
(7, 'PSU-FAC-2024-0451', 'College of Computing Studies', 'Assistant Professor');

-- NON_TEACHING_PROFILES
INSERT INTO `NON_TEACHING_PROFILES` (`user_id`, `employee_no`, `department`, `position`) VALUES
(8, 'PSU-NT-2024-0187', 'Campus Maintenance & Facilities', 'Utility Worker');

-- QUALIFIED RESPONDER demo flags (fresh installs only).
-- Seeded demo responder #4 (Denver Cerezo) keeps the flag so the migration
-- backfill story is visible; demo student #5 (Daniella Movida) is flagged
-- WITHOUT any clinical role — the flagship case: a student who receives
-- SOS alarms with the community (reduced-medical-detail) tier.
UPDATE `USERS` SET `is_qualified_responder` = 1,
       `qualified_responder_since` = '2026-01-05 08:00:00',
       `qualified_responder_note` = 'Campus quick-response personnel (seed)'
 WHERE `user_id` = 4;
UPDATE `USERS` SET `is_qualified_responder` = 1,
       `qualified_responder_since` = '2026-02-02 09:30:00',
       `qualified_responder_note` = 'Trained volunteer responder — seed demo (student)'
 WHERE `user_id` = 5;

-- STAFF_PROFILES (clinical, emergency response, and admin)
-- admin_no is populated ONLY for the ADMIN role; NULL for the rest.
-- license_no is populated for the seeded DOCTOR / NURSE / DENTIST accounts.
INSERT INTO `STAFF_PROFILES` (`user_id`, `admin_no`, `license_no`, `specialty`, `department`) VALUES
(1, 'PSU-ADM-2024-0001', NULL,             'System Administration',      'PSU Lingayen Clinic'),
(2, NULL,                'PRC-MD-098765',  'General Medicine',           'PSU Lingayen Clinic'),
(3, NULL,                'PRC-RN-054321',  'Emergency & Triage Nursing', 'PSU Lingayen Clinic'),
(4, NULL,                NULL,             'Campus Emergency Response', 'PSU Lingayen Quick-Response Unit'),
(6, NULL,                'PRC-DDS-045678', 'Dentistry & Oral Health',    'PSU Lingayen Clinic');

-- HEALTH_PROFILES — minimal for the demo patient-side accounts
INSERT INTO `HEALTH_PROFILES`
(`user_id`, `blood_type`, `allergies`, `chronic_conditions`,
 `emergency_contact_name`, `emergency_contact_phone`,
 `date_of_birth`, `height`, `weight`, `immunization_history`)
VALUES
(5, 'O+', 'Penicillin', 'Mild Asthma',  'Maria Movida',   '09299876543',
 '2004-06-15', 162.50, 54.00, JSON_ARRAY()),
(7, 'A+', 'None',       'Hypertension', 'Liza Bautista',  '09299876544',
 '1982-03-20', 172.00, 78.00, JSON_ARRAY()),
(8, 'B+', 'None',       'None',         'Josefa Domingo', '09299876545',
 '1989-11-05', 168.00, 71.00, JSON_ARRAY());

-- CONSENT_RECORDS — R.A. 10173 (required for patient-side mobile access)
INSERT INTO `CONSENT_RECORDS` (`user_id`, `consent_type`, `is_granted`, `ip_address`) VALUES
(5, 'PHI_PROCESSING_RA_10173', TRUE, '127.0.0.1'),
(7, 'PHI_PROCESSING_RA_10173', TRUE, '127.0.0.1'),
(8, 'PHI_PROCESSING_RA_10173', TRUE, '127.0.0.1');

-- =============================================================================

-- Synthetic responder qualification fixtures.
INSERT INTO USERS (user_id,email,password_hash,first_name,last_name,is_active) VALUES (12,'rachelle.demo@psu.edu.ph',@fixture_password_hash,'Rachelle','Demo',1);
INSERT INTO USER_ROLES (user_id,role_id) SELECT 12,role_id FROM ROLES WHERE code='STUDENT';
INSERT INTO STUDENT_PROFILES (user_id,student_no,course,year_level) VALUES (12,'PSU-DEMO-0012','Synthetic demo data',2);
INSERT INTO RESPONDER_REVIEWERS (user_id,designated_by) VALUES (2,1),(3,1);
INSERT INTO RESPONDER_APPLICATIONS (user_id,source,status,requested_level,form,assessment,reviewed_by,responsibilities_accepted_at,decision_reason,fixture_key) VALUES (2,'self','approved','staff','{"affiliation":"PSU Lingayen — Synthetic demo data","trainingHistory":"Synthetic demo data: campus first aid/BLS assessment and orientation completed."}','{"identityVerified":true,"affiliationVerified":true,"orientationCompleted":true,"professionalCredentialsVerified":true,"assessor":"Synthetic demo data — designated clinic assessor","assessmentDate":"2026-11-24","method":"Synthetic demo data — supervised campus assessment","notes":"Synthetic demo data; no real external certification or credentials asserted.","result":"passed","competencies":{"sceneSafety":true,"escalation":true,"firstAid":true,"basicLifeSupport":true,"privacy":true,"appUse":true},"requiredCredentialExpiry":null}',3,UTC_TIMESTAMP(3),'Synthetic demo data: clinic-approved appointment.','campus-qualification-demo-v1:2');
SET @qualification_app=LAST_INSERT_ID();
INSERT INTO RESPONDER_APPOINTMENTS (user_id,application_id,level,approved_by,starts_at,expires_at) VALUES (2,@qualification_app,'staff',3,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 YEAR));
INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id,actor_id,action,details) VALUES (@qualification_app,3,'SYNTHETIC_DEMO_APPROVED',JSON_OBJECT('synthetic',TRUE,'reason','Synthetic demo data: approved campus appointment'));
INSERT INTO RESPONDER_APPLICATIONS (user_id,source,status,requested_level,form,assessment,reviewed_by,responsibilities_accepted_at,decision_reason,fixture_key) VALUES (3,'self','approved','staff','{"affiliation":"PSU Lingayen — Synthetic demo data","trainingHistory":"Synthetic demo data: campus first aid/BLS assessment and orientation completed."}','{"identityVerified":true,"affiliationVerified":true,"orientationCompleted":true,"professionalCredentialsVerified":true,"assessor":"Synthetic demo data — designated clinic assessor","assessmentDate":"2026-11-24","method":"Synthetic demo data — supervised campus assessment","notes":"Synthetic demo data; no real external certification or credentials asserted.","result":"passed","competencies":{"sceneSafety":true,"escalation":true,"firstAid":true,"basicLifeSupport":true,"privacy":true,"appUse":true},"requiredCredentialExpiry":null}',2,UTC_TIMESTAMP(3),'Synthetic demo data: clinic-approved appointment.','campus-qualification-demo-v1:3');
SET @qualification_app=LAST_INSERT_ID();
INSERT INTO RESPONDER_APPOINTMENTS (user_id,application_id,level,approved_by,starts_at,expires_at) VALUES (3,@qualification_app,'staff',2,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 YEAR));
INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id,actor_id,action,details) VALUES (@qualification_app,2,'SYNTHETIC_DEMO_APPROVED',JSON_OBJECT('synthetic',TRUE,'reason','Synthetic demo data: approved campus appointment'));
INSERT INTO RESPONDER_APPLICATIONS (user_id,source,status,requested_level,form,assessment,reviewed_by,responsibilities_accepted_at,decision_reason,fixture_key) VALUES (4,'self','approved','staff','{"affiliation":"PSU Lingayen — Synthetic demo data","trainingHistory":"Synthetic demo data: campus first aid/BLS assessment and orientation completed."}','{"identityVerified":true,"affiliationVerified":true,"orientationCompleted":true,"professionalCredentialsVerified":false,"assessor":"Synthetic demo data — designated clinic assessor","assessmentDate":"2026-11-24","method":"Synthetic demo data — supervised campus assessment","notes":"Synthetic demo data; no real external certification or credentials asserted.","result":"passed","competencies":{"sceneSafety":true,"escalation":true,"firstAid":true,"basicLifeSupport":true,"privacy":true,"appUse":true},"requiredCredentialExpiry":null}',2,UTC_TIMESTAMP(3),'Synthetic demo data: clinic-approved appointment.','campus-qualification-demo-v1:4');
SET @qualification_app=LAST_INSERT_ID();
INSERT INTO RESPONDER_APPOINTMENTS (user_id,application_id,level,approved_by,starts_at,expires_at) VALUES (4,@qualification_app,'staff',2,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 YEAR));
INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id,actor_id,action,details) VALUES (@qualification_app,2,'SYNTHETIC_DEMO_APPROVED',JSON_OBJECT('synthetic',TRUE,'reason','Synthetic demo data: approved campus appointment'));
INSERT INTO RESPONDER_APPLICATIONS (user_id,source,status,requested_level,form,assessment,reviewed_by,responsibilities_accepted_at,decision_reason,fixture_key) VALUES (6,'self','approved','staff','{"affiliation":"PSU Lingayen — Synthetic demo data","trainingHistory":"Synthetic demo data: campus first aid/BLS assessment and orientation completed."}','{"identityVerified":true,"affiliationVerified":true,"orientationCompleted":true,"professionalCredentialsVerified":true,"assessor":"Synthetic demo data — designated clinic assessor","assessmentDate":"2026-11-24","method":"Synthetic demo data — supervised campus assessment","notes":"Synthetic demo data; no real external certification or credentials asserted.","result":"passed","competencies":{"sceneSafety":true,"escalation":true,"firstAid":true,"basicLifeSupport":true,"privacy":true,"appUse":true},"requiredCredentialExpiry":null}',2,UTC_TIMESTAMP(3),'Synthetic demo data: clinic-approved appointment.','campus-qualification-demo-v1:6');
SET @qualification_app=LAST_INSERT_ID();
INSERT INTO RESPONDER_APPOINTMENTS (user_id,application_id,level,approved_by,starts_at,expires_at) VALUES (6,@qualification_app,'staff',2,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 YEAR));
INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id,actor_id,action,details) VALUES (@qualification_app,2,'SYNTHETIC_DEMO_APPROVED',JSON_OBJECT('synthetic',TRUE,'reason','Synthetic demo data: approved campus appointment'));
INSERT INTO RESPONDER_APPLICATIONS (user_id,source,status,requested_level,form,assessment,reviewed_by,responsibilities_accepted_at,decision_reason,fixture_key) VALUES (5,'self','approved','community','{"affiliation":"PSU Lingayen — Synthetic demo data","trainingHistory":"Synthetic demo data: campus first aid/BLS assessment and orientation completed."}','{"identityVerified":true,"affiliationVerified":true,"orientationCompleted":true,"professionalCredentialsVerified":false,"assessor":"Synthetic demo data — designated clinic assessor","assessmentDate":"2026-11-24","method":"Synthetic demo data — supervised campus assessment","notes":"Synthetic demo data; no real external certification or credentials asserted.","result":"passed","competencies":{"sceneSafety":true,"escalation":true,"firstAid":true,"basicLifeSupport":true,"privacy":true,"appUse":true},"requiredCredentialExpiry":null}',2,UTC_TIMESTAMP(3),'Synthetic demo data: clinic-approved appointment.','campus-qualification-demo-v1:5');
SET @qualification_app=LAST_INSERT_ID();
INSERT INTO RESPONDER_APPOINTMENTS (user_id,application_id,level,approved_by,starts_at,expires_at) VALUES (5,@qualification_app,'community',2,UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 YEAR));
INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id,actor_id,action,details) VALUES (@qualification_app,2,'SYNTHETIC_DEMO_APPROVED',JSON_OBJECT('synthetic',TRUE,'reason','Synthetic demo data: approved campus appointment'));
INSERT INTO RESPONDER_APPLICATIONS (user_id,source,status,requested_level,form,assessment,reviewed_by,responsibilities_accepted_at,decision_reason,fixture_key) VALUES (12,'self','submitted','community','{"affiliation":"PSU Lingayen — Synthetic demo data","trainingHistory":"Synthetic demo data: requesting campus first aid/BLS assessment."}',NULL,NULL,UTC_TIMESTAMP(3),NULL,'campus-qualification-demo-v1:12');
SET @qualification_app=LAST_INSERT_ID();
INSERT INTO RESPONDER_QUALIFICATION_EVENTS (application_id,actor_id,action,details) VALUES (@qualification_app,12,'SYNTHETIC_DEMO_SUBMITTED',JSON_OBJECT('synthetic',TRUE,'reason','Synthetic demo data: awaiting clinic review and assessment'));
UPDATE RESPONDER_QUALIFICATION_SETTINGS SET enforced=1,enabled_by=1,enabled_at=UTC_TIMESTAMP(3) WHERE settings_id=1;
UPDATE USERS u SET is_qualified_responder=EXISTS(SELECT 1 FROM RESPONDER_APPOINTMENTS p WHERE p.user_id=u.user_id AND p.status='active' AND p.expires_at>UTC_TIMESTAMP(3));

COMMIT;
SET @fixture_password_hash = NULL;
