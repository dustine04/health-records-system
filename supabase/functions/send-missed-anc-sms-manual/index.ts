
import { createClient } from "npm:@supabase/supabase-js@2";

// =========================================================
// CONFIGURATION
// =========================================================

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const SEMAPHORE_URL =
  "https://api.semaphore.co/api/v4/messages";

const allowedOrigins = (
  Deno.env.get("MCHMS_WEB_ORIGIN") || ""
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

// =========================================================
// CORS
// =========================================================

function headers(origin: string | null) {
  return {
    ...(origin && allowedOrigins.includes(origin)
      ? { "Access-Control-Allow-Origin": origin }
      : {}),

    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-mchms-session",

    "Access-Control-Allow-Methods": "POST, OPTIONS",

    "Vary": "Origin",
  };
}

function respond(
  body: Record<string, unknown>,
  status: number,
  origin: string | null,
) {
  return Response.json(body, {
    status,
    headers: headers(origin),
  });
}

// =========================================================
// HELPERS
// =========================================================

const one = (value: any): any =>
  Array.isArray(value) ? value[0] : value;

function dateOnly(value: unknown): string {
  return String(value ?? "").slice(0, 10);
}

// Always return YYYY-MM-DD using Philippine time.
function todayPH(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Normalize Philippine mobile numbers.
function phoneNumber(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");

  if (/^09\d{9}$/.test(digits)) {
    return digits;
  }

  if (/^639\d{9}$/.test(digits)) {
    return `0${digits.slice(2)}`;
  }

  if (/^9\d{9}$/.test(digits)) {
    return `0${digits}`;
  }

  return null;
}

// Only ongoing pregnancies are eligible for ANC reminders.
function isActive(status: unknown): boolean {
  return [
    "active",
    "for_review",
    "high_risk",
    "referred",
  ].includes(
    String(status ?? "active").trim().toLowerCase(),
  );
}

// Hash the custom session token.
async function hash(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );

  return Array.from(
    new Uint8Array(bytes),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

// =========================================================
// MAIN EDGE FUNCTION
// =========================================================

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");

  // =======================================================
  // ORIGIN VALIDATION
  // =======================================================

  if (!origin || !allowedOrigins.includes(origin)) {
    return respond(
      { error: "Origin not allowed" },
      403,
      origin,
    );
  }

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: headers(origin),
    });
  }

  if (req.method !== "POST") {
    return respond(
      { error: "Method not allowed" },
      405,
      origin,
    );
  }

  // =======================================================
  // SESSION TOKEN
  // =======================================================

  const token =
    req.headers.get("x-mchms-session") || "";

  if (!/^[0-9a-f]{128}$/.test(token)) {
    return respond(
      { error: "Please log in again." },
      401,
      origin,
    );
  }

  try {
    // =====================================================
    // VALIDATE SESSION
    // =====================================================

    const tokenHash = await hash(token);

    const { data: session, error: se } = await db
      .from("mchms_sessions")
      .select("user_id, expires_at, revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (se) throw se;

    const expiresAt = Date.parse(
      session?.expires_at || "",
    );

    if (
      !session ||
      session.revoked_at ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= Date.now()
    ) {
      return respond(
        {
          error: "Session expired. Please log in again.",
        },
        401,
        origin,
      );
    }

    // =====================================================
    // VALIDATE USER ACCOUNT
    // =====================================================

    const { data: actor, error: ue } = await db
      .from("users")
      .select(
        "id, role, is_active, district_id, barangay_id",
      )
      .eq("id", session.user_id)
      .maybeSingle();

    if (ue) throw ue;

    const role = String(
      actor?.role || "",
    ).toLowerCase();

    if (
      !actor ||
      actor.is_active !== true ||
      !["midwife", "bhw"].includes(role)
    ) {
      return respond(
        {
          error:
            "Account is not authorized to send pregnancy SMS reminders.",
        },
        403,
        origin,
      );
    }

    // =====================================================
    // VALIDATE REQUEST
    // =====================================================

    const payload = await req.json().catch(() => null);

    const pregnancyId = Number(
      payload?.pregnancy_id,
    );

    if (
      !Number.isSafeInteger(pregnancyId) ||
      pregnancyId < 1
    ) {
      return respond(
        { error: "Invalid pregnancy ID." },
        400,
        origin,
      );
    }

    // =====================================================
    // FETCH PREGNANCY
    // =====================================================

    const { data: pregnancy, error: pe } = await db
      .from("pregnant_women")
      .select("id, resident_id, status")
      .eq("id", pregnancyId)
      .maybeSingle();

    if (pe) throw pe;

    if (!pregnancy) {
      return respond(
        { error: "Pregnancy record not found." },
        404,
        origin,
      );
    }

    // =====================================================
    // FETCH RESIDENT AND HOUSEHOLD
    // =====================================================

    const { data: resident, error: re } = await db
      .from("residents")
      .select(`
        id,
        first_name,
        contact_number,
        households (
          local_area_id,
          contact_number,
          local_areas (
            barangay_id,
            barangays (
              district_id
            )
          )
        )
      `)
      .eq("id", pregnancy.resident_id)
      .maybeSingle();

    if (re) throw re;

    const household = one(resident?.households);
    const area = one(household?.local_areas);
    const barangay = one(area?.barangays);

    // =====================================================
    // CHECK AREA / DISTRICT AUTHORIZATION
    // =====================================================

    let authorized = false;

    if (area && barangay && role === "midwife") {
      authorized =
        actor.district_id != null
          ? String(barangay.district_id) ===
            String(actor.district_id)
          : actor.barangay_id != null &&
            String(area.barangay_id) ===
              String(actor.barangay_id);
    }

    if (area && barangay && role === "bhw") {
      const {
        data: assignment,
        error: ae,
      } = await db
        .from("worker_area_assignments")
        .select("id")
        .eq("worker_id", actor.id)
        .eq("local_area_id", household.local_area_id)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();

      if (ae) throw ae;

      authorized = Boolean(assignment);
    }

    if (!authorized) {
      return respond(
        {
          error:
            "Patient is outside your assigned area or district.",
        },
        403,
        origin,
      );
    }

    // =====================================================
    // CHECK PREGNANCY STATUS
    // =====================================================

    if (!isActive(pregnancy.status)) {
      return respond(
        {
          error:
            "This pregnancy is no longer eligible for ANC reminders.",
        },
        400,
        origin,
      );
    }

    // =====================================================
    // FETCH LATEST ANC VISIT
    // =====================================================

    const { data: visit, error: ve } = await db
      .from("pregnant_woman_visits")
      .select(
        "id, visit_number, visit_date, next_visit_date",
      )
      .eq("pregnant_woman_id", pregnancyId)
      .order("visit_date", {
        ascending: false,
        nullsFirst: false,
      })
      .order("visit_number", {
        ascending: false,
        nullsFirst: false,
      })
      .order("id", {
        ascending: false,
      })
      .limit(1)
      .maybeSingle();

    if (ve) throw ve;

    if (!visit) {
      return respond(
        {
          error:
            "No ANC visit has been recorded for this pregnancy.",
        },
        400,
        origin,
      );
    }

    const dueDate = dateOnly(visit.next_visit_date);
    const visitDate = dateOnly(visit.visit_date);
    const today = todayPH();

    // =====================================================
    // VALIDATE APPOINTMENT
    // =====================================================

    if (!dueDate) {
      return respond(
        {
          error:
            "The latest ANC visit has no scheduled follow-up date.",
        },
        400,
        origin,
      );
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(visitDate)
    ) {
      return respond(
        {
          error: "Invalid ANC appointment dates.",
        },
        400,
        origin,
      );
    }

    if (visitDate >= dueDate) {
      return respond(
        {
          error:
            "The follow-up date must be later than the recorded ANC visit date.",
        },
        400,
        origin,
      );
    }

    if (dueDate === today) {
      return respond(
        {
          error:
            "The ANC appointment is due today and is not yet overdue.",
        },
        400,
        origin,
      );
    }

    if (dueDate > today) {
      return respond(
        {
          error:
            "The ANC appointment is still upcoming.",
        },
        400,
        origin,
      );
    }

    // =====================================================
    // OPTIONAL STALE APPOINTMENT CHECK
    // =====================================================

    // Existing dashboard requests remain compatible.
    // Newer clients may also supply the displayed visit
    // ID and scheduled date for additional verification.

    if (
      payload?.anc_visit_id != null &&
      String(payload.anc_visit_id) !== String(visit.id)
    ) {
      return respond(
        {
          error:
            "The ANC appointment has changed. Refresh the dashboard and try again.",
        },
        409,
        origin,
      );
    }

    if (
      payload?.scheduled_date != null &&
      dateOnly(payload.scheduled_date) !== dueDate
    ) {
      return respond(
        {
          error:
            "The scheduled appointment date has changed. Refresh the dashboard.",
        },
        409,
        origin,
      );
    }

    // =====================================================
    // VALIDATE PATIENT MOBILE NUMBER
    // =====================================================

    const phone = phoneNumber(
      resident?.contact_number,
    );

    if (!phone) {
      const hasHouseholdMobile = Boolean(
        phoneNumber(household?.contact_number),
      );

      return respond(
        {
          error: hasHouseholdMobile
            ? "The patient has no valid individual mobile number. A household number exists, but the patient's authorized contact number must be recorded first."
            : "The patient has no valid Philippine mobile number. Please update the resident's contact information.",
        },
        400,
        origin,
      );
    }

    // =====================================================
    // SEMAPHORE CONFIGURATION
    // =====================================================

    const apiKey = Deno.env.get("SEMAPHORE_API_KEY");

    if (!apiKey) {
      return respond(
        {
          error: "Semaphore API key is not configured.",
        },
        500,
        origin,
      );
    }

    // =====================================================
    // PREVENT DUPLICATE SMS
    // =====================================================

    const { data: log, error: le } = await db
      .from("pregnancy_sms_logs")
      .insert({
        pregnant_woman_id: pregnancyId,
        anc_visit_id: visit.id,
        scheduled_date: dueDate,
        phone_last4: phone.slice(-4),
        status: "pending",
      })
      .select("id")
      .single();

    if (le?.code === "23505") {
      return respond(
        {
          success: false,
          sent: 0,
          error:
            "An SMS reminder for this appointment has already been recorded. Please check SMS history.",
        },
        409,
        origin,
      );
    }

    if (le) throw le;

    // =====================================================
    // PREPARE SMS MESSAGE
    // =====================================================

    // Avoid including patient names, pregnancy status,
    // diagnoses, or other unnecessary health information.

    const message =
      `Good day! Our records show that your scheduled ` +
      `health check-up on ${dueDate} may have been missed. ` +
      `Please contact your barangay health worker or ` +
      `health center to arrange a visit. - MCHMS`;

    // =====================================================
    // SEND SMS THROUGH SEMAPHORE
    // =====================================================

    let providerAccepted = false;

    try {
      const form = new URLSearchParams({
        apikey: apiKey,
        number: phone,
        message,
      });

      const sender = Deno.env.get(
        "SEMAPHORE_SENDER_NAME",
      );

      if (sender) {
        form.set("sendername", sender);
      }

      const response = await fetch(SEMAPHORE_URL, {
        method: "POST",

        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },

        body: form,

        signal: AbortSignal.timeout(20000),
      });

      const result = await response
        .json()
        .catch(() => null);

      if (
        !response.ok ||
        !Array.isArray(result) ||
        !result[0]?.message_id
      ) {
        throw new Error(
          `Semaphore request rejected or uncertain (${response.status})`,
        );
      }

      providerAccepted = true;

      const providerMessageId = String(
        result[0].message_id,
      );

      // ===================================================
      // UPDATE SMS HISTORY
      // ===================================================

      const { error: updateError } = await db
        .from("pregnancy_sms_logs")
        .update({
          status: "sent",
          provider_message_id: providerMessageId,
          sent_at: new Date().toISOString(),
        })
        .eq("id", log.id);

      if (updateError) {
        console.error(
          "SMS accepted but log update failed:",
          updateError.code,
        );

        return respond(
          {
            success: false,
            sent: 1,
            error:
              "Semaphore accepted the SMS, but SMS history could not be updated. Do not resend. Check the provider dashboard.",
          },
          502,
          origin,
        );
      }

      // ===================================================
      // SUCCESS RESPONSE
      // ===================================================

      return respond(
        {
          success: true,
          sent: 1,

          message:
            "SMS accepted by Semaphore. Delivery is not yet confirmed.",

          pregnancy_id: pregnancyId,
          anc_visit_id: visit.id,
          scheduled_date: dueDate,
          sms_log_id: log.id,
        },
        200,
        origin,
      );
    } catch (error) {
      console.error(
        "Manual SMS request failed:",
        error instanceof Error
          ? error.name
          : "Unknown error",
      );

      // Keep the existing pending claim if the provider
      // already accepted the request.
      if (!providerAccepted) {
        const { error: logError } = await db
          .from("pregnancy_sms_logs")
          .update({
            status: "failed",

            error_message:
              "SMS request failed or provider outcome is uncertain. Verify before retrying.",
          })
          .eq("id", log.id);

        if (logError) {
          console.error(
            "SMS failure log update failed:",
            logError.code,
          );
        }
      }

      return respond(
        {
          success: false,
          sent: providerAccepted ? 1 : 0,

          error:
            "SMS failed or the provider outcome is uncertain. Check SMS history and Semaphore before retrying.",
        },
        502,
        origin,
      );
    }
  } catch (error) {
    console.error(
      "Manual SMS function error:",
      (error as any)?.code ||
        (error as any)?.name ||
        "Unknown error",
    );

    return respond(
      {
        success: false,
        sent: 0,
        error: "Unable to process manual SMS request.",
      },
      500,
      origin,
    );
  }
});
