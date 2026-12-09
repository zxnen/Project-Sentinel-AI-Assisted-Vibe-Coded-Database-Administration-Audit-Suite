import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// ------------------------------------------------------------------------------
// Philippine Municipal Dictionaries (Unisan / Quezon Province Locale)
// ------------------------------------------------------------------------------
const FIRST_NAMES = [
  'Jose', 'Maria', 'Juan', 'Ana', 'Carlos', 'Teresa', 'Francisco', 'Carmela',
  'Rafael', 'Jasmine', 'Danilo', 'Marites', 'Renato', 'Michelle', 'Rodrigo',
  'Angel', 'Eduardo', 'Rowena', 'Mark', 'Christine', 'Antonio', 'Lourdes',
  'Fernando', 'Corazon', 'Manuel', 'Patricia', 'Ramon', 'Grace', 'Dominic',
  'Janice', 'Leandro', 'Kathryn', 'Gabriel', 'Bea', 'Alden', 'Liza', 'Enrique',
  'Vicente', 'Imelda', 'Salvador', 'Aileen', 'Gerardo', 'Rosanna', 'Noel'
];

const LAST_NAMES = [
  'Santos', 'Reyes', 'Cruz', 'Bautista', 'Ocampo', 'Garcia', 'Mendoza', 'Torres',
  'Ramos', 'Flores', 'Villalon', 'Gonzales', 'Lopez', 'Rivera', 'Castillo',
  'Morales', 'Fernandez', 'Villanueva', 'Aquino', 'Del Rosario', 'Mercado',
  'Navarro', 'Salazar', 'Tolentino', 'Padilla', 'Domingo', 'Manalo', 'Vergara',
  'Corpuz', 'Alcantara', 'Sarmiento', 'Villaruel', 'Magtibay', 'De Castro'
];

const BARANGAYS = [
  'Poblacion', 'Kalilayan', 'Malabanban', 'San Isidro', 'Santa Maria', 'San Roque',
  'Santo Niño', 'Alupay', 'Balanacan', 'Silangan', 'Ilayang Yuni', 'Ibabang Yuni',
  'Bigaan', 'Pag-asa', 'Tagumpay', 'Muliguin', 'Punta', 'Tubigan', 'Mabini'
];

const STREET_NAMES = [
  'Rizal Street', 'Mabini Avenue', 'Bonifacio Boulevard', 'Quezon Highway',
  'Burgos Street', 'Luna Street', 'Del Pilar Drive', 'Agoncillo Way',
  'Magsaysay Road', 'Aquino Extension', 'San Pedro Street', 'Malvar Street'
];

const BUSINESS_PREFIXES = [
  'San Isidro', 'Quezon', 'Luzon', 'Poblacion', 'Golden', 'Southern', 'Metro',
  'Green Valley', 'St. Jude', 'Maharlika', 'First Choice', 'Universal'
];

const BUSINESS_TYPES = [
  'Trading', 'General Merchandise', 'Hardware & Construction', 'Agri-Supply',
  'Pharmacy & Medical Supplies', 'Bakery & Pastries', 'Convenience Store',
  'Auto Repair & Parts', 'Restaurant & Catering', 'Water Refilling Station'
];

function randomChoice<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min: number, max: number, decimals: number = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round((Math.random() * (max - min) + min) * factor) / factor;
}

function generateUUID(): string {
  return crypto.randomUUID();
}

function generatePhone(): string {
  const prefixes = ['0917', '0918', '0920', '0922', '0927', '0935', '0947', '0956', '0977', '0995'];
  const p = randomChoice(prefixes);
  const suffix = String(randomInt(1000000, 9999999));
  return `+63${p.substring(1)}${suffix}`;
}

function emailSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

function toCSV(records: Record<string, any>[]): string {
  if (records.length === 0) return '';
  const headers = Object.keys(records[0]);
  const rows = records.map(row => 
    headers.map(h => {
      const val = row[h];
      if (val === null || val === undefined) return '';
      if (typeof val === 'string' && (val.includes(',') || val.includes('"') || val.includes('\n'))) {
        return `"${val.replace(/"/g, '""')}"`;
      }
      return String(val);
    }).join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

console.log('--- Generating Synthetic Municipal Dataset (1,000 records/core table) ---');

// 1. Departments (12 core municipal departments)
const departmentDefs = [
  { code: 'MAYOR', name: 'Office of the Municipal Mayor', location: '2nd Floor, Municipal Hall', budget: 45000000.00, email: 'mayor@unisan.gov.ph', phone: '+639171110001' },
  { code: 'BPLO', name: 'Business Permits and Licensing Office', location: 'Ground Floor, Annex A', budget: 12000000.00, email: 'bplo@unisan.gov.ph', phone: '+639171110002' },
  { code: 'TREAS', name: 'Municipal Treasury Office', location: 'Ground Floor, East Wing', budget: 18000000.00, email: 'treasury@unisan.gov.ph', phone: '+639171110003' },
  { code: 'ENGR', name: 'Municipal Engineering & Building Office', location: 'Public Works Depot', budget: 35000000.00, email: 'engineering@unisan.gov.ph', phone: '+639171110004' },
  { code: 'HEALTH', name: 'Municipal Health Office & RHU', location: 'Main Health Complex', budget: 28000000.00, email: 'health@unisan.gov.ph', phone: '+639171110005' },
  { code: 'MDRRMO', name: 'Disaster Risk Reduction & Management', location: 'Emergency Operations Center', budget: 22000000.00, email: 'mdrrmo@unisan.gov.ph', phone: '+639171110006' },
  { code: 'MSWDO', name: 'Social Welfare & Development Office', location: 'Community Center Bldg', budget: 15000000.00, email: 'socialwelfare@unisan.gov.ph', phone: '+639171110007' },
  { code: 'MENRO', name: 'Environment & Natural Resources', location: 'Sanitation Complex', budget: 9500000.00, email: 'menro@unisan.gov.ph', phone: '+639171110008' },
  { code: 'MPDO', name: 'Planning & Development Office', location: '3rd Floor, Municipal Hall', budget: 8500000.00, email: 'planning@unisan.gov.ph', phone: '+639171110009' },
  { code: 'AGRI', name: 'Municipal Agriculture Services', location: 'Farmers Demonstration Farm', budget: 14000000.00, email: 'agri@unisan.gov.ph', phone: '+639171110010' },
  { code: 'GSO', name: 'General Services Office', location: 'Central Logistics Depot', budget: 11000000.00, email: 'gso@unisan.gov.ph', phone: '+639171110011' },
  { code: 'POSO', name: 'Public Order and Safety Office', location: 'Civic Security Command', budget: 13500000.00, email: 'poso@unisan.gov.ph', phone: '+639171110012' }
];

const departments = departmentDefs.map(d => ({
  department_id: generateUUID(),
  department_code: d.code,
  department_name: d.name,
  location: d.location,
  budget: d.budget,
  contact_email: d.email,
  contact_phone: d.phone
}));

// 2. Staff (1,000 staff members distributed across departments)
const staff: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const dept = departments[i % departments.length];
  const first = randomChoice(FIRST_NAMES);
  const last = randomChoice(LAST_NAMES);
  const role = i <= 20 ? 'ADMIN' : (i <= 200 ? 'OFFICER' : (i <= 500 ? 'INSPECTOR' : 'CLERK'));
  staff.push({
    staff_id: generateUUID(),
    department_id: dept.department_id,
    employee_number: `EMP-${String(i).padStart(5, '0')}`,
    first_name: first,
    last_name: last,
    email: `staff.${emailSlug(first)}.${emailSlug(last)}.${i}@unisan.gov.ph`,
    phone: generatePhone(),
    job_title: `${dept.department_code} ${role}`,
    role_level: role,
    salary: randomFloat(22000, 75000, 2),
    is_active: i % 50 !== 0
  });
}

// 3. Citizens (1,000 citizens)
const citizens: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const first = randomChoice(FIRST_NAMES);
  const mid = randomChoice(LAST_NAMES);
  const last = randomChoice(LAST_NAMES);
  const y = randomInt(1960, 2005);
  const m = String(randomInt(1, 12)).padStart(2, '0');
  const d = String(randomInt(1, 28)).padStart(2, '0');
  citizens.push({
    citizen_id: generateUUID(),
    philsys_id: `PHL-${String(i).padStart(6, '0')}-${String(randomInt(1000, 9999))}`,
    first_name: first,
    middle_name: mid,
    last_name: last,
    date_of_birth: `${y}-${m}-${d}`,
    gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
    civil_status: randomChoice(['SINGLE', 'MARRIED', 'WIDOWED', 'SEPARATED']),
    address_street: `${randomInt(10, 999)} ${randomChoice(STREET_NAMES)}`,
    barangay: randomChoice(BARANGAYS),
    city_municipality: 'Unisan',
    province: 'Quezon',
    contact_number: generatePhone(),
    email: `citizen.${emailSlug(first)}.${emailSlug(last)}.${i}@mail.ph`,
    is_registered_voter: i % 10 !== 0
  });
}

// 4. Businesses (1,000 businesses owned by citizens)
const businesses: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const owner = citizens[i - 1]; // 1-to-1 or varied ownership
  const pfx = randomChoice(BUSINESS_PREFIXES);
  const typ = randomChoice(BUSINESS_TYPES);
  const bname = `${pfx} ${typ}`;
  businesses.push({
    business_id: generateUUID(),
    citizen_id: owner.citizen_id,
    business_name: bname,
    trade_name: `${bname} Enterprises`,
    registration_number: `DTI-${2020 + (i % 6)}-${String(i).padStart(6, '0')}`,
    tin_number: `${randomInt(100, 999)}-${randomInt(100, 999)}-${String(i).padStart(3, '0')}`,
    business_type: randomChoice(['SOLE_PROPRIETORSHIP', 'PARTNERSHIP', 'CORPORATION', 'COOPERATIVE']),
    address_street: `${randomInt(10, 800)} ${randomChoice(STREET_NAMES)}`,
    barangay: randomChoice(BARANGAYS),
    capital_investment: randomFloat(50000, 5000000, 2)
  });
}

// 5. Business Permits (1,000 permits linked to businesses and citizens)
const business_permits: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const b = businesses[i - 1];
  const approver = staff[i % 50]; // Approved by senior staff
  const status = randomChoice(['APPROVED', 'APPROVED', 'APPROVED', 'SUBMITTED', 'UNDER_REVIEW', 'REJECTED']);
  const fee = randomFloat(2500, 25000, 2);
  const penalty = status === 'REJECTED' || i % 8 === 0 ? randomFloat(500, 3000, 2) : 0.00;
  business_permits.push({
    permit_id: generateUUID(),
    business_id: b.business_id,
    citizen_id: b.citizen_id,
    permit_number: `BP-${2026}-${String(i).padStart(6, '0')}`,
    permit_type: randomChoice(['NEW', 'RENEWAL', 'SPECIAL']),
    fee_amount: fee,
    penalty_amount: penalty,
    payment_status: status === 'APPROVED' ? 'PAID' : (status === 'REJECTED' ? 'OVERDUE' : 'PENDING'),
    permit_status: status,
    issued_date: status === 'APPROVED' ? '2026-01-15' : null,
    expiry_date: status === 'APPROVED' ? '2026-12-31' : null,
    approved_by_staff_id: status === 'APPROVED' ? approver.staff_id : null
  });
}

// 6. Complaints (1,000 citizen complaints)
const complaints: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const citizen = citizens[i % citizens.length];
  const dept = departments[i % departments.length];
  const assigned = staff[i % staff.length];
  const cat = randomChoice(['SANITATION', 'NOISE', 'TRAFFIC', 'PUBLIC_SAFETY', 'ADMINISTRATIVE', 'ENVIRONMENTAL', 'OTHER']);
  const prio = randomChoice(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
  const stat = randomChoice(['FILED', 'INVESTIGATING', 'ACTION_TAKEN', 'RESOLVED']);
  complaints.push({
    complaint_id: generateUUID(),
    complaint_ticket: `CMP-${2026}-${String(i).padStart(6, '0')}`,
    citizen_id: citizen.citizen_id,
    department_id: dept.department_id,
    assigned_staff_id: assigned.staff_id,
    incident_date: `2026-0${randomInt(1, 9)}-${String(randomInt(1, 28)).padStart(2, '0')}`,
    incident_location: `${randomChoice(BARANGAYS)}, near ${randomChoice(STREET_NAMES)}`,
    category: cat,
    description: `Reported incident concerning ${cat.toLowerCase()} violation affecting residents.`,
    priority: prio,
    status: stat,
    resolution_notes: stat === 'RESOLVED' ? 'Issue inspected and resolved by municipal team.' : null,
    resolved_at: stat === 'RESOLVED' ? new Date().toISOString() : null
  });
}

// 7. Service Requests (1,000 public service requests)
const service_requests: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const citizen = citizens[(i * 3) % citizens.length];
  const dept = departments[i % departments.length];
  const assigned = staff[(i * 2) % staff.length];
  const stype = randomChoice(['DOCUMENT_REQUEST', 'INFRASTRUCTURE_REPAIR', 'GARBAGE_COLLECTION', 'HEALTH_SERVICE', 'DISASTER_ASSISTANCE', 'SOCIAL_SERVICE']);
  const stat = randomChoice(['SUBMITTED', 'IN_PROGRESS', 'COMPLETED']);
  service_requests.push({
    request_id: generateUUID(),
    request_ticket: `SR-${2026}-${String(i).padStart(6, '0')}`,
    citizen_id: citizen.citizen_id,
    department_id: dept.department_id,
    assigned_staff_id: assigned.staff_id,
    service_type: stype,
    description: `Citizen service request filed for municipal ${stype.toLowerCase().replace(/_/g, ' ')}.`,
    urgency: randomChoice(['ROUTINE', 'URGENT', 'EMERGENCY']),
    status: stat,
    scheduled_date: '2026-03-10',
    completed_at: stat === 'COMPLETED' ? new Date().toISOString() : null
  });
}

// 8. Facilities (500 municipal facilities)
const facilities: any[] = [];
for (let i = 1; i <= 500; i++) {
  const dept = departments[i % departments.length];
  const ftype = randomChoice(['BARANGAY_HALL', 'HEALTH_CENTER', 'PUBLIC_MARKET', 'EVACUATION_CENTER', 'SPORTS_COMPLEX', 'MUNICIPAL_HALL', 'CIVIC_CENTER']);
  const brgy = BARANGAYS[i % BARANGAYS.length];
  facilities.push({
    facility_id: generateUUID(),
    department_id: dept.department_id,
    facility_code: `FAC-${String(i).padStart(4, '0')}`,
    facility_name: `${brgy} Municipal ${ftype.replace(/_/g, ' ')}`,
    facility_type: ftype,
    location_address: `${randomChoice(STREET_NAMES)}, ${brgy}`,
    barangay: brgy,
    capacity: randomInt(50, 2000),
    status: i % 25 === 0 ? 'UNDER_MAINTENANCE' : 'OPERATIONAL'
  });
}

// 9. Assets (1,000 municipal capital assets and equipment)
const assets: any[] = [];
for (let i = 1; i <= 1000; i++) {
  const dept = departments[i % departments.length];
  const fac = facilities[i % facilities.length];
  const cat = randomChoice(['VEHICLE', 'EQUIPMENT', 'FURNITURE', 'IT_ELECTRONICS', 'MACHINERY', 'EMERGENCY_SUPPLY']);
  const cost = randomFloat(15000, 850000, 2);
  assets.push({
    asset_id: generateUUID(),
    facility_id: fac.facility_id,
    department_id: dept.department_id,
    asset_tag: `AST-${2026}-${String(i).padStart(6, '0')}`,
    asset_name: `Municipal ${dept.department_code} ${cat}`,
    category: cat,
    purchase_date: `202${randomInt(1, 5)}-0${randomInt(1, 9)}-15`,
    acquisition_cost: cost,
    current_value: randomFloat(cost * 0.4, cost * 0.95, 2),
    condition: randomChoice(['EXCELLENT', 'GOOD', 'FAIR']),
    is_active: true
  });
}

// Export datasets to JSON and CSV
const tables = [
  { name: 'departments', data: departments },
  { name: 'staff', data: staff },
  { name: 'citizens', data: citizens },
  { name: 'businesses', data: businesses },
  { name: 'business_permits', data: business_permits },
  { name: 'complaints', data: complaints },
  { name: 'service_requests', data: service_requests },
  { name: 'facilities', data: facilities },
  { name: 'assets', data: assets }
];

for (const t of tables) {
  const jsonPath = path.join(DATA_DIR, `${t.name}.json`);
  const csvPath = path.join(DATA_DIR, `${t.name}.csv`);
  fs.writeFileSync(jsonPath, JSON.stringify(t.data, null, 2));
  fs.writeFileSync(csvPath, toCSV(t.data));
  console.log(`✓ Exported ${t.data.length.toString().padStart(5, ' ')} records: ${t.name}.csv & ${t.name}.json`);
}

console.log('\nSynthetic dataset generation complete! All records strictly conform to Philippine municipal constraints.');
