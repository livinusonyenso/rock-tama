-- D-154: an admin may hand a delivery to an outside driver arranged by phone (not a platform account) when no
-- listed driver can take it. Additive: two nullable columns; the assignment check now accepts either a platform
-- driver or an outside driver, never both. Existing grants on commerce tables cover the new columns.
ALTER TABLE commerce.deliveries
  ADD COLUMN outside_driver_name TEXT CHECK (char_length(outside_driver_name) BETWEEN 2 AND 100),
  ADD COLUMN outside_driver_phone TEXT CHECK (outside_driver_phone ~ '^\+?[0-9 ()-]{7,20}$');

ALTER TABLE commerce.deliveries DROP CONSTRAINT deliveries_check;
ALTER TABLE commerce.deliveries
  ADD CONSTRAINT deliveries_assignment_check CHECK (
    (outside_driver_name IS NULL) = (outside_driver_phone IS NULL)
    AND NOT (driver_id IS NOT NULL AND outside_driver_name IS NOT NULL)
    AND (assigned_at IS NULL) = (driver_id IS NULL AND outside_driver_name IS NULL)
  );
