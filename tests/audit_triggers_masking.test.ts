import { PoolClient } from 'pg';
import { adminPool } from '../server/src/db';

const EXPECTED_AUDIT_TABLES = [
  'departments',
  'staff',
  'citizens',
  'businesses',
  'business_permits',
  'complaints',
  'service_requests',
  'facilities',
  'assets'
];

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
  console.log(`✓ ${message}`);
}

async function runAuditTriggerAndMaskingTests() {
  let client: PoolClient | undefined;
  let transactionOpen = false;

  console.log('================================================================');
  console.log('PROJECT SENTINEL: Audit Trigger & PII Masking Verification');
  console.log('Safety: test DML and audit rows are rolled back in one transaction.');
  console.log('================================================================\n');

  try {
    client = await adminPool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    await client.query(
      `SELECT pg_catalog.set_config('app.current_user', $1, TRUE);`,
      ['audit_trigger_test']
    );

    // 1. Verify one row-level audit trigger is installed on each operational table.
    const triggerRes = await client.query(`
      SELECT c.relname AS table_name, count(t.oid)::int AS trigger_count
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_catalog.pg_trigger t
        ON t.tgrelid = c.oid
       AND NOT t.tgisinternal
       AND t.tgname LIKE 'trg_audit_%'
      WHERE n.nspname = 'public'
        AND c.relname = ANY($1::text[])
      GROUP BY c.relname
      ORDER BY c.relname;
    `, [EXPECTED_AUDIT_TABLES]);

    const triggerCounts = new Map(
      triggerRes.rows.map(row => [row.table_name, Number(row.trigger_count)])
    );
    assert(
      EXPECTED_AUDIT_TABLES.every(table => triggerCounts.get(table) === 1),
      'All nine operational tables have one row-audit trigger'
    );

    // 2. Verify least-privilege grants and masking-view access.
    const privilegeRes = await client.query(`
      SELECT
        has_table_privilege('app_readwrite', 'public.citizens', 'SELECT') AS app_raw_select,
        has_table_privilege('app_readwrite', 'public.v_citizens_masked', 'SELECT') AS app_masked_select,
        has_table_privilege('audit_readonly', 'public.system_audit_logs', 'SELECT') AS audit_raw_select,
        has_table_privilege('audit_readonly', 'public.v_system_audit_logs_masked', 'SELECT') AS audit_masked_select,
        has_table_privilege('audit_readonly', 'public.app_users', 'SELECT') AS audit_users_select;
    `);
    const privileges = privilegeRes.rows[0];
    assert(
      !privileges.app_raw_select && privileges.app_masked_select,
      'app_readwrite is denied raw citizen SELECT and can read the masked view'
    );
    assert(
      !privileges.audit_raw_select && privileges.audit_masked_select &&
        !privileges.audit_users_select,
      'audit_readonly can read the masked audit view, not raw audit logs or app_users'
    );

    // 3. Insert a synthetic citizen inside this transaction and inspect the
    //    resulting trigger record and masked view output.
    const insertRes = await client.query(`
      INSERT INTO public.citizens (
        philsys_id, first_name, middle_name, last_name, date_of_birth,
        gender, civil_status, address_street, barangay, city_municipality,
        province, contact_number, email, is_registered_voter
      )
      VALUES (
        'PHL-TEST-1234', 'Jane', 'Q', 'Citizen', DATE '1990-01-01',
        'FEMALE', 'SINGLE', '123 Test Street', 'Poblacion', 'Unisan',
        'Quezon', '+639171234567', 'jane.audit.test@example.com', TRUE
      )
      RETURNING citizen_id;
    `);
    const citizenId = insertRes.rows[0].citizen_id;

    const insertAudit = await client.query(`
      SELECT action_type, application_user, old_values, new_values
      FROM public.system_audit_logs
      WHERE table_name = 'citizens' AND record_id = $1
      ORDER BY audit_id DESC
      LIMIT 1;
    `, [citizenId]);

    assert(
      insertAudit.rows.length === 1 &&
        insertAudit.rows[0].action_type === 'INSERT' &&
        insertAudit.rows[0].application_user === 'audit_trigger_test' &&
        String(insertAudit.rows[0].database_user).startsWith('dba_admin') &&
        insertAudit.rows[0].old_values === null &&
        insertAudit.rows[0].new_values?.philsys_id === 'PHL-TEST-1234',
      'INSERT trigger records the operation, authenticated app user, and new row values'
    );

    const maskedAuditRes = await client.query(`
      SELECT new_values, query_text
      FROM public.v_system_audit_logs_masked
      WHERE table_name = 'citizens' AND record_id = $1
      ORDER BY audit_id DESC
      LIMIT 1;
    `, [citizenId]);
    const maskedAuditValues = maskedAuditRes.rows[0]?.new_values || {};
    assert(
      !('philsys_id' in maskedAuditValues) &&
        !('email' in maskedAuditValues) &&
        !('contact_number' in maskedAuditValues) &&
        maskedAuditRes.rows[0]?.query_text === null,
      'Masked audit view removes PII keys and hides raw query text'
    );

    const maskedRes = await client.query(`
      SELECT philsys_id, first_name, date_of_birth, contact_number, email
      FROM public.v_citizens_masked
      WHERE citizen_id = $1;
    `, [citizenId]);
    const masked = maskedRes.rows[0];

    assert(
      masked.philsys_id === 'XXX-XX-1234' &&
        masked.first_name === 'J***' &&
        masked.date_of_birth === null &&
        masked.contact_number === '***-***-4567' &&
        masked.email === 'j***@example.com',
      'Citizen view masks PhilSys ID, name, birth date, phone number, and email'
    );

    // 4. Verify UPDATE and DELETE audit events. All changes are rolled back below.
    await client.query(
      `UPDATE public.citizens SET contact_number = $1 WHERE citizen_id = $2;`,
      ['+639179876543', citizenId]
    );
    const updateAudit = await client.query(`
      SELECT action_type, old_values, new_values
      FROM public.system_audit_logs
      WHERE table_name = 'citizens' AND record_id = $1
      ORDER BY audit_id DESC
      LIMIT 1;
    `, [citizenId]);

    assert(
      updateAudit.rows[0]?.action_type === 'UPDATE' &&
        updateAudit.rows[0]?.old_values?.contact_number === '+639171234567' &&
        updateAudit.rows[0]?.new_values?.contact_number === '+639179876543',
      'UPDATE trigger records both old and new row values'
    );

    await client.query(`DELETE FROM public.citizens WHERE citizen_id = $1;`, [citizenId]);
    const deleteAudit = await client.query(`
      SELECT action_type, old_values, new_values
      FROM public.system_audit_logs
      WHERE table_name = 'citizens' AND record_id = $1
      ORDER BY audit_id DESC
      LIMIT 1;
    `, [citizenId]);

    assert(
      deleteAudit.rows[0]?.action_type === 'DELETE' &&
        deleteAudit.rows[0]?.old_values?.citizen_id === citizenId &&
        deleteAudit.rows[0]?.new_values === null,
      'DELETE trigger records the old row and leaves new_values null'
    );

    await client.query('ROLLBACK');
    transactionOpen = false;

    console.log('\nAll audit trigger and masking assertions passed.');
    console.log('The synthetic citizen and its audit rows were rolled back.');
  } finally {
    if (client) {
      if (transactionOpen) {
        await client.query('ROLLBACK').catch(() => undefined);
      }
      client.release();
    }
    await adminPool.end();
  }
}

runAuditTriggerAndMaskingTests().catch((error) => {
  console.error('\nAudit trigger/masking verification failed:', error.message);
  process.exitCode = 1;
});
