// Venice AI passport extraction — OpenAI-compatible chat-completions endpoint.
//
// Privacy posture in this MVP:
//   - We use Venice's standard endpoint with documented zero-retention policy
//     (see https://docs.venice.ai/overview/privacy).
//   - Production hardening would switch to TEE+E2EE: encrypt the request body
//     with a client-side ECDH-derived key against the model's enclave pub key,
//     so Venice's edge cannot read the passport image at all. Cap on this is
//     wiring the attestation-bundle fetch and ECDH on the client. Out of MVP
//     scope; called out in the README threat model.

const VENICE_API = "https://api.venice.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "qwen3-vl-235b-a22b";
const E2EE_MODEL = "e2ee-qwen3-vl-30b-a3b-p"; // for future E2EE upgrade

/**
 * Demo key bundled at build time via VITE_VENICE_API_KEY in
 * packages/frontend/.env.local (gitignored). Anyone with access to the deployed
 * bundle can extract it — keep it small (~$5 cap) and rotate after the demo.
 * Empty string if not configured.
 */
export const BUNDLED_VENICE_KEY: string =
  (import.meta.env.VITE_VENICE_API_KEY as string | undefined) ?? "";

export type PassportExtraction = {
  jurisdiction_iso_numeric: string;
  date_of_birth: string;
  document_expiry: string;
  document_type: string;
  full_name: string;
};

export type ExtractionResult =
  | { ok: true; data: PassportExtraction; model: string; latencyMs: number }
  | { ok: false; error: string; latencyMs: number };

const PASSPORT_SCHEMA = {
  type: "object",
  properties: {
    jurisdiction_iso_numeric: {
      type: "string",
      description: "ISO 3166-1 numeric country code, e.g. '840' for USA",
    },
    date_of_birth: { type: "string", description: "ISO 8601 date YYYY-MM-DD" },
    document_expiry: { type: "string", description: "ISO 8601 date YYYY-MM-DD" },
    document_type: { type: "string", description: "passport, id_card, etc." },
    full_name: { type: "string" },
  },
  required: [
    "jurisdiction_iso_numeric",
    "date_of_birth",
    "document_expiry",
    "document_type",
    "full_name",
  ],
  additionalProperties: false,
};

const SYSTEM_PROMPT = `You extract structured passport fields from images for a KYC issuance flow.
Return ONLY valid JSON matching the provided schema. If a field is unreadable, return an empty string.
Do not include any commentary, markdown, or explanation. The jurisdiction_iso_numeric must be the
3-digit ISO 3166-1 numeric country code, NOT the alpha-2 or country name.`;

export async function extractPassport(
  apiKey: string,
  imageBase64DataUrl: string,
  opts?: { useE2EE?: boolean },
): Promise<ExtractionResult> {
  const start = performance.now();
  const model = opts?.useE2EE ? E2EE_MODEL : DEFAULT_MODEL;
  try {
    const res = await fetch(VENICE_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: "Extract the passport fields from this image." },
              { type: "image_url", image_url: { url: imageBase64DataUrl } },
            ],
          },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "passport_extraction",
            strict: true,
            schema: PASSPORT_SCHEMA,
          },
        },
        venice_parameters: {
          include_venice_system_prompt: false,
        },
      }),
    });
    const latencyMs = performance.now() - start;
    if (!res.ok) {
      const text = await res.text();
      return { ok: false, error: `${res.status}: ${text.slice(0, 300)}`, latencyMs };
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) return { ok: false, error: "Empty response", latencyMs };
    let parsed: PassportExtraction;
    try {
      parsed = JSON.parse(content) as PassportExtraction;
    } catch {
      return { ok: false, error: `Malformed JSON: ${content.slice(0, 200)}`, latencyMs };
    }
    return { ok: true, data: parsed, model, latencyMs };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      latencyMs: performance.now() - start,
    };
  }
}

export function deriveAgeTier(dobIso: string): number {
  // Tiers: 0=under18, 1=18-21, 2=21+, 3=accredited-age (kept manual)
  if (!dobIso) return 0;
  const dob = new Date(dobIso);
  if (Number.isNaN(dob.getTime())) return 0;
  const ageMs = Date.now() - dob.getTime();
  const ageYears = ageMs / (365.25 * 86400 * 1000);
  if (ageYears < 18) return 0;
  if (ageYears < 21) return 1;
  return 2;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
