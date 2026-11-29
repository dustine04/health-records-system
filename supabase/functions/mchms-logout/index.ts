
import { createClient } from "npm:@supabase/supabase-js@2";

// =========================================================
// SUPABASE CONFIGURATION
// =========================================================

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// =========================================================
// ALLOWED ORIGINS
// =========================================================

const allowedOrigins = (
  Deno.env.get("MCHMS_WEB_ORIGIN") || ""
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

// =========================================================
// CORS HEADERS
// =========================================================

function getCorsHeaders(origin: string | null) {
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

// =========================================================
// SESSION TOKEN HASHING
// =========================================================

async function hashToken(
  token: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(token);

  const digest = await crypto.subtle.digest(
    "SHA-256",
    bytes,
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) =>
      byte.toString(16).padStart(2, "0"),
    )
    .join("");
}

// =========================================================
// LOGOUT EDGE FUNCTION
// =========================================================

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");

  const cors = getCorsHeaders(origin);

  const reply = (
    body: Record<string, unknown>,
    status = 200,
  ) =>
    Response.json(body, {
      status,
      headers: cors,
    });

  // =======================================================
  // VALIDATE ORIGIN
  // =======================================================

  if (!origin || !allowedOrigins.includes(origin)) {
    return reply(
      {
        success: false,
        error: "Origin not allowed.",
      },
      403,
    );
  }

  // =======================================================
  // HANDLE CORS PREFLIGHT
  // =======================================================

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: cors,
    });
  }

  // =======================================================
  // VALIDATE REQUEST METHOD
  // =======================================================

  if (request.method !== "POST") {
    return reply(
      {
        success: false,
        error: "Method not allowed.",
      },
      405,
    );
  }

  try {
    // =====================================================
    // READ REQUEST BODY
    // =====================================================

    let body: {
      session_token?: unknown;
    };

    try {
      body = await request.json();
    } catch {
      return reply(
        {
          success: false,
          error: "Invalid JSON request.",
        },
        400,
      );
    }

    // Supports your existing session_token body.
    // Also supports the custom session header.

    const token =
      body?.session_token ??
      request.headers.get("x-mchms-session");

    // =====================================================
    // VALIDATE SESSION TOKEN
    // =====================================================

    if (
      typeof token !== "string" ||
      !/^[a-f0-9]{128}$/.test(token)
    ) {
      return reply(
        {
          success: false,
          error: "Invalid session token.",
        },
        400,
      );
    }

    // =====================================================
    // HASH SESSION TOKEN
    // =====================================================

    const tokenHash = await hashToken(token);

    // =====================================================
    // REVOKE SESSION
    // =====================================================

    const { error } = await db
      .from("mchms_sessions")
      .update({
        revoked_at: new Date().toISOString(),
      })
      .eq("token_hash", tokenHash)
      .is("revoked_at", null);

    if (error) {
      console.error(
        "Session revocation error:",
        error.code,
      );

      return reply(
        {
          success: false,
          error: "Could not revoke session.",
        },
        500,
      );
    }

    // =====================================================
    // SUCCESS RESPONSE
    // =====================================================

    // Logout is idempotent. Already revoked or nonexistent
    // tokens receive the same response.

    return reply({
      success: true,
      message: "Logout request completed successfully.",
    });
  } catch (error) {
    console.error(
      "Logout function error:",
      error instanceof Error
        ? error.name
        : "Unknown error",
    );

    return reply(
      {
        success: false,
        error: "Unable to process logout request.",
      },
      500,
    );
  }
});
