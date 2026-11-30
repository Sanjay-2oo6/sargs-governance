-- B-10: Tighten docs_delete_admin RLS policy to block deletion of approved/locked documents
DROP POLICY IF EXISTS docs_delete_admin ON documents;
CREATE POLICY docs_delete_admin ON documents
  FOR DELETE
  USING (
    auth.uid() IN (
      SELECT user_id FROM user_roles WHERE role IN ('super_admin','principal')
    )
    AND status NOT IN ('approved','locked')
  );
