-- Valetudo HealthLink development roster. All 503 identities are synthetic.
-- Run SeedStuff\seed-massive.bat after provisioning and migrating a local database.
-- This file creates the disabled roster. The loader sets passwords and adds
-- patient profiles, clinic records, and MinIO files.

INSERT INTO USERS (email, password_hash, first_name, last_name, created_at)
WITH RECURSIVE roster(n) AS (
  SELECT 1 UNION ALL SELECT n + 1 FROM roster WHERE n < 503
), members AS (
  SELECT n, CASE
    WHEN n <= 340 THEN CONCAT('24LN', LPAD(n, 4, '0'))
    WHEN n <= 395 THEN CONCAT('FAC', LPAD(n - 340, 4, '0'))
    WHEN n <= 450 THEN CONCAT('NT', LPAD(n - 395, 4, '0'))
    WHEN n <= 463 THEN CONCAT('NUR', LPAD(n - 450, 2, '0'))
    WHEN n <= 475 THEN CONCAT('DOC', LPAD(n - 463, 2, '0'))
    WHEN n <= 483 THEN CONCAT('DEN', LPAD(n - 475, 2, '0'))
    WHEN n <= 495 THEN CONCAT('ER', LPAD(n - 483, 2, '0'))
    WHEN n <= 500 THEN CONCAT('ADM', LPAD(n - 495, 2, '0'))
    WHEN n = 501 THEN '24LN0940'
    WHEN n = 502 THEN '24LN0617'
    ELSE '24LN0696'
  END AS handle FROM roster
)
SELECT CONCAT(handle, '_ms@psu.edu.ph'),
       CONCAT('disabled-massive-seed-v3-', HEX(RANDOM_BYTES(32))),
       CASE n WHEN 501 THEN 'Karina' WHEN 502 THEN 'Emmanuel' WHEN 503 THEN 'Danica' ELSE
         ELT(MOD(n - 1, 25) + 1, 'Mika', 'Paolo', 'Ana', 'Rafael', 'Isabel', 'Gabriel', 'Lara',
           'Marco', 'Janelle', 'Adrian', 'Camille', 'Lorenzo', 'Bianca', 'Nico', 'Tala', 'Miguel',
           'Andrea', 'Ramon', 'Elena', 'Joaquin', 'Teresa', 'Luis', 'Marisol', 'Daniel', 'Lia') END,
       CASE n WHEN 501 THEN 'Mendoza' WHEN 502 THEN 'Aquino' WHEN 503 THEN 'Soriano' ELSE
         ELT(FLOOR((n - 1) / 25) + 1, 'Abad', 'Bautista', 'Carreon', 'Dela Cruz', 'Espino',
           'Flores', 'Garcia', 'Hernandez', 'Ilagan', 'Jimenez', 'Labrador', 'Macaraeg',
           'Navarro', 'Ocampo', 'Padilla', 'Reyes', 'Santos', 'Tolentino', 'Valdez', 'Yap') END,
       CURRENT_TIMESTAMP - INTERVAL (110 + MOD(n * 37, 800)) DAY
FROM members
WHERE NOT COALESCE(@massive_seed_add_students_only, FALSE) OR n > 500
ORDER BY n;

SET @massive_seed_add_students_only = NULL;
