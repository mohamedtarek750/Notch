from django.db import migrations

GUARD = """
CREATE FUNCTION public.nb_tutor_consent_valid(job_id uuid, claim_token text, current_form text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.nb_engine_job j
      JOIN public.nb_account a ON a.ref_user_id = j.requested_by AND a.is_active
      JOIN public.nb_learner l ON l.account_id = a.id AND l.course_id = j.course_id
      JOIN public.nb_consent_record c ON c.learner_id = l.learner_id AND c.course_id = j.course_id
     WHERE j.id = job_id
       AND j.kind = 'tutor_answer' AND j.status = 'processing'
       AND j.lease_token = claim_token AND j.lease_until > statement_timestamp()
       AND j.payload->>'authorization_tenant' = current_setting('app.tenant_id', true)
       AND j.payload->>'consent_version' = current_form
       AND l.status = 'active' AND c.status = 'active' AND c.form_version = current_form
  )
$$;
REVOKE ALL ON FUNCTION public.nb_tutor_consent_valid(uuid, text, text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'notch_engine') THEN
    GRANT EXECUTE ON FUNCTION public.nb_tutor_consent_valid(uuid, text, text) TO notch_engine;
  END IF;
END $$;
"""


class Migration(migrations.Migration):
    dependencies = [("jobs", "0002_trigger_and_engine_grants"), ("accounts", "0006_loginfailureguard_auditevent_policy_and_more")]
    operations = [
        migrations.RunSQL(GUARD, "DROP FUNCTION public.nb_tutor_consent_valid(uuid, text, text);"),
    ]
