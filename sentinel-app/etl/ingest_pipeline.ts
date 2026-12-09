import path from 'path';
import fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import dotenv from 'dotenv';
import { Pool, type PoolClient } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '../.env') });

const DATA_DIR = path.join(__dirname, 'data');

const etlDbUser = process.env.ETL_DB_USER;
const etlDbPassword = process.env.ETL_DB_PASSWORD;

if (!etlDbUser || !etlDbPassword) {
  throw new Error(
    'ETL database credentials are required. Set ETL_DB_USER and ETL_DB_PASSWORD in the private environment.'
  );
}

if (etlDbUser.split('.')[0] !== 'dba_admin') {
  throw new Error('ETL ingestion must connect through the dba_admin database role.');
}

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'postgres',
  user: etlDbUser,
  password: etlDbPassword,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false
});

// Data Cleansing Helpers
function cleanPhone(raw: string): string {
  if (!raw) return '';
  const digits = raw.replace(/[^0-9+]/g, '');
  if (digits.startsWith('09') && digits.length === 11) {
    return '+63' + digits.substring(1);
  }
  return digits;
}

function cleanEmail(raw: string): string {
  return (raw || '').trim().toLowerCase();
}

async function batchInsert(
  client: PoolClient,
  tableName: string,
  records: any[],
  columns: string[],
  transformFn?: (record: any) => any[]
) {
  if (records.length === 0) return 0;
  const BATCH_SIZE = 250;
  let totalInserted = 0;

  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);
    const valuePlaceholders: string[] = [];
    const flatValues: any[] = [];
    let paramIndex = 1;

    for (const record of batch) {
      const rowValues = transformFn ? transformFn(record) : columns.map(c => record[c]);
      const rowPlaceholders = rowValues.map(() => `$${paramIndex++}`).join(', ');
      valuePlaceholders.push(`(${rowPlaceholders})`);
      flatValues.push(...rowValues);
    }

    const query = `
      INSERT INTO public.${tableName} (${columns.join(', ')})
      VALUES ${valuePlaceholders.join(', ')}
      ON CONFLICT DO NOTHING;
    `;

    const res = await client.query(query, flatValues);
    totalInserted += res.rowCount || 0;
  }

  return totalInserted;
}

async function runETLPipeline() {
  console.log('================================================================');
  console.log('PROJECT SENTINEL: Transactional ETL Ingestion Pipeline');
  console.log('================================================================');
  console.log(`Target Database: ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 5432}/${process.env.DB_NAME || 'postgres'}`);

  const client = await pool.connect();
  const startTime = Date.now();

  try {
    console.log('\nBeginning ACID Transaction (BEGIN)...');
    await client.query('BEGIN;');
    await client.query(
      `SELECT pg_catalog.set_config('app.current_user', 'ETL_PIPELINE', TRUE);`
    );

    // 1. Departments
    const depts = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'departments.json'), 'utf-8'));
    const deptCols = ['department_id', 'department_code', 'department_name', 'location', 'budget', 'contact_email', 'contact_phone'];
    const deptCount = await batchInsert(client, 'departments', depts, deptCols, d => [
      d.department_id, d.department_code, d.department_name, d.location, d.budget, cleanEmail(d.contact_email), cleanPhone(d.contact_phone)
    ]);
    console.log(`✓ [1/9] Ingested departments: ${deptCount} records`);

    // 2. Staff
    const staff = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'staff.json'), 'utf-8'));
    const staffCols = ['staff_id', 'department_id', 'employee_number', 'first_name', 'last_name', 'email', 'phone', 'job_title', 'role_level', 'salary', 'is_active'];
    const staffCount = await batchInsert(client, 'staff', staff, staffCols, s => [
      s.staff_id, s.department_id, s.employee_number, s.first_name, s.last_name, cleanEmail(s.email), cleanPhone(s.phone), s.job_title, s.role_level, s.salary, s.is_active
    ]);
    console.log(`✓ [2/9] Ingested staff: ${staffCount} records`);

    // 3. Citizens
    const citizens = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'citizens.json'), 'utf-8'));
    const citizenCols = ['citizen_id', 'philsys_id', 'first_name', 'middle_name', 'last_name', 'date_of_birth', 'gender', 'civil_status', 'address_street', 'barangay', 'city_municipality', 'province', 'contact_number', 'email', 'is_registered_voter'];
    const citizenCount = await batchInsert(client, 'citizens', citizens, citizenCols, c => [
      c.citizen_id, c.philsys_id, c.first_name, c.middle_name, c.last_name, c.date_of_birth, c.gender, c.civil_status, c.address_street, c.barangay, c.city_municipality, c.province, cleanPhone(c.contact_number), cleanEmail(c.email), c.is_registered_voter
    ]);
    console.log(`✓ [3/9] Ingested citizens: ${citizenCount} records`);

    // 4. Businesses
    const businesses = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'businesses.json'), 'utf-8'));
    const bizCols = ['business_id', 'citizen_id', 'business_name', 'trade_name', 'registration_number', 'tin_number', 'business_type', 'address_street', 'barangay', 'capital_investment'];
    const bizCount = await batchInsert(client, 'businesses', businesses, bizCols);
    console.log(`✓ [4/9] Ingested businesses: ${bizCount} records`);

    // 5. Facilities
    const facilities = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'facilities.json'), 'utf-8'));
    const facCols = ['facility_id', 'department_id', 'facility_code', 'facility_name', 'facility_type', 'location_address', 'barangay', 'capacity', 'status'];
    const facCount = await batchInsert(client, 'facilities', facilities, facCols);
    console.log(`✓ [5/9] Ingested facilities: ${facCount} records`);

    // 6. Assets
    const assets = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'assets.json'), 'utf-8'));
    const assetCols = ['asset_id', 'facility_id', 'department_id', 'asset_tag', 'asset_name', 'category', 'purchase_date', 'acquisition_cost', 'current_value', 'condition', 'is_active'];
    const assetCount = await batchInsert(client, 'assets', assets, assetCols);
    console.log(`✓ [6/9] Ingested assets: ${assetCount} records`);

    // 7. Business Permits
    const permits = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'business_permits.json'), 'utf-8'));
    const permitCols = ['permit_id', 'business_id', 'citizen_id', 'permit_number', 'permit_type', 'fee_amount', 'penalty_amount', 'payment_status', 'permit_status', 'issued_date', 'expiry_date', 'approved_by_staff_id'];
    const permitCount = await batchInsert(client, 'business_permits', permits, permitCols);
    console.log(`✓ [7/9] Ingested business_permits: ${permitCount} records`);

    // 8. Complaints
    const complaints = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'complaints.json'), 'utf-8'));
    const complaintCols = ['complaint_id', 'complaint_ticket', 'citizen_id', 'department_id', 'assigned_staff_id', 'incident_date', 'incident_location', 'category', 'description', 'priority', 'status', 'resolution_notes', 'resolved_at'];
    const complaintCount = await batchInsert(client, 'complaints', complaints, complaintCols);
    console.log(`✓ [8/9] Ingested complaints: ${complaintCount} records`);

    // 9. Service Requests
    const serviceRequests = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'service_requests.json'), 'utf-8'));
    const serviceCols = ['request_id', 'request_ticket', 'citizen_id', 'department_id', 'assigned_staff_id', 'service_type', 'description', 'urgency', 'status', 'scheduled_date', 'completed_at'];
    const serviceCount = await batchInsert(client, 'service_requests', serviceRequests, serviceCols);
    console.log(`✓ [9/9] Ingested service_requests: ${serviceCount} records`);

    // Record Ingestion Audit Entry
    await client.query(`
      INSERT INTO public.system_audit_logs (
        table_name, action_type, new_values, database_user,
        application_user, query_text, status
      )
      VALUES (
        'ALL_TABLES',
        'INSERT',
        $1::jsonb,
        session_user,
        'ETL_PIPELINE',
        'Transactional ETL Batch Ingestion Completed',
        'SUCCESS'
      );
    `, [JSON.stringify({
      duration_ms: Date.now() - startTime,
      total_records: deptCount + staffCount + citizenCount + bizCount + facCount + assetCount + permitCount + complaintCount + serviceCount
    })]);

    console.log('\nCommitting ACID Transaction (COMMIT)...');
    await client.query('COMMIT;');

    console.log(`\n================================================================`);
    console.log(`ETL Ingestion Successfully Completed in ${(Date.now() - startTime) / 1000} seconds!`);
    console.log(`Total Core Table Records Loaded: ${deptCount + staffCount + citizenCount + bizCount + facCount + assetCount + permitCount + complaintCount + serviceCount}`);
    console.log(`================================================================`);
  } catch (err) {
    console.error('\n[FATAL ETL ERROR] Ingestion failed. Executing atomic ROLLBACK...', err);
    await client.query('ROLLBACK;');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  runETLPipeline().catch((error) => {
    console.error('[ETL] Pipeline failed:', error);
    process.exitCode = 1;
  });
}

export { runETLPipeline, cleanPhone, cleanEmail };
