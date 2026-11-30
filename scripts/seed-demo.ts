/**
 * seed-demo.ts — Idempotent demo data seeder for SARGS
 * Run with: bun run scripts/seed-demo.ts
 */

import { createClient } from "@supabase/supabase-js";
import * as fs from "fs";
import * as path from "path";

// ---------------------------------------------------------------------------
// 1. Load env vars from .env and .env.local manually
// ---------------------------------------------------------------------------
function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, "utf-8");
  const result: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    // Strip surrounding quotes
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

// Resolve project root — works on Windows with Bun
const scriptDir = path.resolve(
  import.meta.dir ?? path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"))
);
const projectRoot = path.resolve(scriptDir, "..");

const envVars = {
  ...parseEnvFile(path.join(projectRoot, ".env")),
  ...parseEnvFile(path.join(projectRoot, ".env.local")),
};

// Inject into process.env
for (const [k, v] of Object.entries(envVars)) {
  if (!process.env[k]) process.env[k] = v;
}

function requireEnv(name: string): string {
  const val = process.env[name] ?? envVars[name];
  if (!val) throw new Error(`Missing env var: ${name}`);
  return val;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ---------------------------------------------------------------------------
// 2. Constants
// ---------------------------------------------------------------------------
const DEPARTMENTS = [
  { code: "CSE",   name: "Computer Science and Engineering" },
  { code: "ECE",   name: "Electronics and Communication Engineering" },
  { code: "EEE",   name: "Electrical and Electronics Engineering" },
  { code: "MECH",  name: "Mechanical Engineering" },
  { code: "CIVIL", name: "Civil Engineering" },
  { code: "IT",    name: "Information Technology" },
  { code: "AIML",  name: "Artificial Intelligence and Machine Learning" },
  { code: "MBA",   name: "Master of Business Administration" },
  { code: "HS",    name: "Humanities and Sciences" },
  { code: "ADMIN", name: "Administration" },
];

const DEMO_ACCOUNTS = [
  { email: "superadmin@spec.edu.in", passwordEnv: "DEMO_PASSWORD_SUPER_ADMIN", full_name: "Dr. Arjun Reddy",   role: "super_admin", dept: "ADMIN" },
  { email: "principal@spec.edu.in",  passwordEnv: "DEMO_PASSWORD_PRINCIPAL",   full_name: "Prof. Kavitha Rao", role: "principal",   dept: "ADMIN" },
  { email: "dean@spec.edu.in",       passwordEnv: "DEMO_PASSWORD_DEAN",        full_name: "Dr. Suresh Babu",   role: "dean",        dept: "ADMIN" },
  { email: "hod@spec.edu.in",        passwordEnv: "DEMO_PASSWORD_HOD",         full_name: "Dr. Priya Nair",    role: "hod",         dept: "CSE"   },
  { email: "faculty@spec.edu.in",    passwordEnv: "DEMO_PASSWORD_FACULTY",     full_name: "Sanjay Kadapala",   role: "faculty",     dept: "CSE"   },
  { email: "student@spec.edu.in",    passwordEnv: "DEMO_PASSWORD_STUDENT",     full_name: "Rohit Sharma",      role: "student",     dept: "CSE"   },
];

// Courses use only: code, name, type, credits, regulation, syllabus_version
const COURSES = [
  { code: "CS301D", name: "Data Structures",     type: "Theory",    regulation: "R22", credits: 4,   syllabus_version: "v1.0" },
  { code: "CS302D", name: "Computer Networks",   type: "Theory",    regulation: "R22", credits: 3,   syllabus_version: "v1.0" },
  { code: "CS303D", name: "Data Structures Lab", type: "Laboratory",regulation: "R22", credits: 2,   syllabus_version: "v1.0" },
];

const DOCUMENTS_DIR = path.resolve(projectRoot, "..", "documents");

// Template ID from existing data
const TEMPLATE_ID = "77777777-7777-7777-7777-777777777777";

// ---------------------------------------------------------------------------
// Helper: log with prefix
// ---------------------------------------------------------------------------
function log(msg: string) {
  console.log(`[seed] ${msg}`);
}

// ---------------------------------------------------------------------------
// 3. Main seeder
// ---------------------------------------------------------------------------
async function main() {
  log("Starting demo data seed...");

  // --- Step 1: Ensure institution ---
  log("Ensuring institution SPEC...");
  let institutionId: string;
  const { data: existingInst } = await supabase
    .from("institutions")
    .select("id")
    .eq("code", "SPEC")
    .maybeSingle();

  if (existingInst?.id) {
    institutionId = existingInst.id;
    log(`  Institution SPEC already exists: ${institutionId}`);
  } else {
    const { data: newInst, error: instErr } = await supabase
      .from("institutions")
      .insert({ code: "SPEC", name: "SPEC Engineering College" })
      .select("id")
      .single();
    if (instErr) throw new Error(`Failed to insert institution: ${instErr.message}`);
    institutionId = newInst.id;
    log(`  Inserted institution SPEC: ${institutionId}`);
  }

  // --- Step 2: Upsert departments ---
  log("Upserting departments...");
  for (const dept of DEPARTMENTS) {
    const { error } = await supabase
      .from("departments")
      .upsert({ code: dept.code, name: dept.name, institution_id: institutionId }, { onConflict: "code" });
    if (error) {
      log(`  WARNING: Could not upsert dept ${dept.code}: ${error.message}`);
    } else {
      log(`  Upserted dept: ${dept.code}`);
    }
  }

  // Build dept map
  const { data: deptRows } = await supabase.from("departments").select("id,code");
  const deptMap = new Map((deptRows ?? []).map((d: any) => [d.code, d.id]));

  // --- Step 3: Demo auth users ---
  log("Seeding demo auth users...");
  const userIdMap = new Map<string, string>(); // email -> user_id

  for (const acct of DEMO_ACCOUNTS) {
    const password = requireEnv(acct.passwordEnv);
    const deptId = deptMap.get(acct.dept) ?? null;

    // Check if user already exists
    const { data: listData } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const existing = listData?.users?.find((u: any) => u.email?.toLowerCase() === acct.email.toLowerCase());

    let userId: string;
    if (existing) {
      log(`  User ${acct.email} exists — updating password...`);
      await supabase.auth.admin.updateUserById(existing.id, {
        password,
        email_confirm: true,
        ban_duration: "none",
        user_metadata: { full_name: acct.full_name, role: acct.role, department_code: acct.dept },
      });
      userId = existing.id;
    } else {
      log(`  Creating user ${acct.email}...`);
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: acct.email,
        password,
        email_confirm: true,
        user_metadata: { full_name: acct.full_name, role: acct.role, department_code: acct.dept },
      });
      if (createErr) {
        log(`  ERROR creating ${acct.email}: ${createErr.message}`);
        continue;
      }
      userId = created.user!.id;
    }

    userIdMap.set(acct.email, userId);

    // Upsert profile
    const { error: profileErr } = await supabase.from("profiles").upsert({
      id: userId,
      full_name: acct.full_name,
      email: acct.email,
      department: acct.dept,
      department_id: deptId,
      institution_id: institutionId,
      status: "active",
    });
    if (profileErr) log(`  WARNING: profile upsert for ${acct.email}: ${profileErr.message}`);

    // Upsert user_role (delete + insert since onConflict may not be supported)
    await supabase.from("user_roles").delete().eq("user_id", userId);
    const { error: roleErr } = await supabase.from("user_roles").insert({
      user_id: userId,
      role: acct.role,
      department: acct.dept,
      department_id: deptId,
    });
    if (roleErr) log(`  WARNING: user_roles insert for ${acct.email}: ${roleErr.message}`);

    log(`  Done: ${acct.email} (${acct.role})`);
  }

  // --- Step 4: Upsert courses (no department_code/semester columns) ---
  log("Upserting courses...");
  for (const course of COURSES) {
    const { error } = await supabase.from("courses").upsert({
      code: course.code,
      name: course.name,
      type: course.type,
      credits: course.credits,
      regulation: course.regulation,
      syllabus_version: course.syllabus_version,
    }, { onConflict: "code" });
    if (error) log(`  WARNING: course upsert ${course.code}: ${error.message}`);
    else log(`  Upserted course: ${course.code}`);
  }

  // Build course map
  const { data: courseRows } = await supabase.from("courses").select("id,code").in("code", COURSES.map(c => c.code));
  const courseMap = new Map((courseRows ?? []).map((c: any) => [c.code, c.id]));

  // --- Step 5: Teaching assignments ---
  // Schema: faculty_id, course_id, academic_year, semester (required), sections (array), year_of_study (array)
  log("Seeding teaching assignments...");
  const facultyId = userIdMap.get("faculty@spec.edu.in");
  const assignmentIds: string[] = [];

  if (facultyId) {
    for (const course of COURSES) {
      const courseId = courseMap.get(course.code);
      if (!courseId) { log(`  Skipping assignment for missing course ${course.code}`); continue; }

      const { data: existing } = await supabase
        .from("teaching_assignments")
        .select("id")
        .eq("faculty_id", facultyId)
        .eq("course_id", courseId)
        .maybeSingle();

      if (existing?.id) {
        log(`  Assignment for ${course.code} already exists: ${existing.id}`);
        assignmentIds.push(existing.id);
      } else {
        const { data: newAssignment, error: assignErr } = await supabase
          .from("teaching_assignments")
          .insert({
            faculty_id: facultyId,
            course_id: courseId,
            academic_year: "2026-2027",
            semester: "3",
            sections: ["A"],
            year_of_study: ["II"],
          })
          .select("id")
          .single();
        if (assignErr) log(`  WARNING: assignment insert for ${course.code}: ${assignErr.message}`);
        else {
          log(`  Inserted assignment for ${course.code}: ${newAssignment.id}`);
          assignmentIds.push(newAssignment.id);
        }
      }
    }
  } else {
    log("  WARNING: faculty user not found, skipping assignments");
  }

  // --- Step 6: Course files + document uploads ---
  log("Seeding course files and document uploads...");

  // Find first 2 PDFs in documents dir
  let pdfFiles: string[] = [];
  if (fs.existsSync(DOCUMENTS_DIR)) {
    pdfFiles = fs
      .readdirSync(DOCUMENTS_DIR)
      .filter((f) => f.toLowerCase().endsWith(".pdf"))
      .slice(0, 2);
    log(`  Found PDFs: ${pdfFiles.join(", ")}`);
  } else {
    log(`  WARNING: documents dir not found at ${DOCUMENTS_DIR}`);
  }

  for (const assignmentId of assignmentIds) {
    // Upsert course_files row (key: assignment_id)
    const { data: cfExisting } = await supabase
      .from("course_files")
      .select("id")
      .eq("assignment_id", assignmentId)
      .maybeSingle();

    if (cfExisting?.id) {
      log(`  Course file already exists for assignment ${assignmentId}: ${cfExisting.id}`);
    } else {
      const { error: cfErr } = await supabase
        .from("course_files")
        .insert({ assignment_id: assignmentId, template_id: TEMPLATE_ID, status: "Draft" });
      if (cfErr) log(`  WARNING: course_files insert for ${assignmentId}: ${cfErr.message}`);
      else log(`  Inserted course_file for assignment ${assignmentId}`);
    }
  }

  // Upload PDFs to storage and insert into documents table
  for (const pdfName of pdfFiles) {
    const pdfPath = path.join(DOCUMENTS_DIR, pdfName);
    const storagePath = `demo/${pdfName}`;

    // Check if already in documents table
    const { data: docExisting } = await supabase
      .from("documents")
      .select("id")
      .eq("file_name", pdfName)
      .eq("uploaded_by", facultyId ?? "")
      .maybeSingle();

    if (docExisting?.id) {
      log(`  Document already exists: ${pdfName}`);
      continue;
    }

    // Check storage
    const { data: existingFile } = await supabase.storage
      .from("sargs-documents")
      .list("demo", { search: pdfName });

    const alreadyUploaded = existingFile?.some((f: any) => f.name === pdfName);
    let uploadedPath = storagePath;

    if (!alreadyUploaded) {
      log(`  Uploading ${pdfName} to storage...`);
      const fileBuffer = fs.readFileSync(pdfPath);
      const fileSize = fileBuffer.length;
      const { error: uploadErr } = await supabase.storage
        .from("sargs-documents")
        .upload(storagePath, fileBuffer, { contentType: "application/pdf", upsert: true });
      if (uploadErr) {
        log(`  WARNING: upload ${pdfName}: ${uploadErr.message}`);
        continue;
      }
      log(`  Uploaded: ${storagePath}`);
    } else {
      log(`  File already in storage: ${storagePath}`);
    }

    // Insert document record using correct schema (uploaded_by is the faculty user)
    if (facultyId) {
      const fileSize = fs.existsSync(pdfPath) ? fs.statSync(pdfPath).size : 0;
      const { error: docErr } = await supabase.from("documents").insert({
        title: pdfName.replace(".pdf", ""),
        category: "academic",
        department: "CSE",
        academic_year: "2026-2027",
        storage_path: uploadedPath,
        file_name: pdfName,
        file_size: fileSize,
        mime_type: "application/pdf",
        status: "draft",
        uploaded_by: facultyId,
      });
      if (docErr) log(`  WARNING: documents insert for ${pdfName}: ${docErr.message}`);
      else log(`  Inserted document record: ${pdfName}`);
    }
  }

  // --- Step 7: Leave request ---
  // Schema: faculty_id, leave_type, from_date, to_date, total_days, reason, status, half_day
  log("Seeding leave request...");
  if (facultyId) {
    const { count: leaveCount } = await supabase
      .from("leave_requests")
      .select("*", { count: "exact", head: true })
      .eq("faculty_id", facultyId);

    if ((leaveCount ?? 0) === 0) {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() + 7);
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + 2);

      const { error: leaveErr } = await supabase.from("leave_requests").insert({
        faculty_id: facultyId,
        leave_type: "Casual",
        from_date: startDate.toISOString().slice(0, 10),
        to_date: endDate.toISOString().slice(0, 10),
        half_day: false,
        total_days: 3,
        reason: "Personal work — demo leave request",
        status: "Submitted",
        current_approver_role: "hod",
        academic_continuity_plan: [],
      });
      if (leaveErr) log(`  WARNING: leave_requests insert: ${leaveErr.message}`);
      else log("  Inserted leave request");
    } else {
      log("  Leave request already exists");
    }
  }

  // --- Step 8: Ticket ---
  // Schema: faculty_id, ticket_number (unique, manual), category, subject, description, priority, status
  // Valid categories: 'Payroll','Leave','Identity','Regulatory','Timetable','Course File','Infrastructure','Certificates','Grievance','Other'
  log("Seeding support ticket...");
  if (facultyId) {
    const { count: ticketCount } = await supabase
      .from("tickets")
      .select("*", { count: "exact", head: true })
      .eq("faculty_id", facultyId);

    if ((ticketCount ?? 0) === 0) {
      const ticketNumber = `TKT-DEMO${Date.now().toString().slice(-6)}`;
      const { error: ticketErr } = await supabase.from("tickets").insert({
        faculty_id: facultyId,
        ticket_number: ticketNumber,
        category: "Infrastructure",
        subject: "Demo support ticket — projector in lab",
        description: "The projector in Lab 3 is not working. Needs repair before Monday class.",
        priority: "Medium",
        is_confidential: false,
        status: "Open",
      });
      if (ticketErr) log(`  WARNING: tickets insert: ${ticketErr.message}`);
      else log(`  Inserted support ticket: ${ticketNumber}`);
    } else {
      log("  Support ticket already exists");
    }
  }

  // --- Step 9: Exit request ---
  // Schema: faculty_id, request_type, proposed_last_working_date, status, notice_submitted_date
  // Valid request_type: 'Resignation','Retirement','End of Contract','Transfer','Termination','Long-term Separation','Other'
  log("Seeding exit request...");
  if (facultyId) {
    const { count: exitCount } = await supabase
      .from("exit_requests")
      .select("*", { count: "exact", head: true })
      .eq("faculty_id", facultyId);

    if ((exitCount ?? 0) === 0) {
      const proposedDate = new Date();
      proposedDate.setMonth(proposedDate.getMonth() + 3);

      const { error: exitErr } = await supabase.from("exit_requests").insert({
        faculty_id: facultyId,
        request_type: "Resignation",
        notice_submitted_date: new Date().toISOString().slice(0, 10),
        proposed_last_working_date: proposedDate.toISOString().slice(0, 10),
        reason_category: "Personal",
        faculty_statement: "Demo exit request for testing the workflow.",
        status: "Submitted",
      });
      if (exitErr) log(`  WARNING: exit_requests insert: ${exitErr.message}`);
      else log("  Inserted exit request");
    } else {
      log("  Exit request already exists");
    }
  }

  // --- Step 10: System settings ---
  log("Upserting system settings...");
  const settings = [
    { key: "academic_year", value: "2026-2027" },
    { key: "institution_name", value: "SPEC Engineering College" },
  ];
  for (const setting of settings) {
    const { error } = await supabase
      .from("system_settings")
      .upsert({ key: setting.key, value: setting.value }, { onConflict: "key" });
    if (error) log(`  WARNING: system_settings upsert ${setting.key}: ${error.message}`);
    else log(`  Upserted setting: ${setting.key} = ${setting.value}`);
  }

  log("✅ Demo seed completed successfully!");
}

main().catch((err) => {
  console.error("[seed] FATAL:", err);
  process.exit(1);
});
