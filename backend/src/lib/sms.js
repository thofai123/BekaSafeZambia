// SMS delivery via Africala / SMSala (ported from the original functions).
// If AFRICALA_API_TOKEN is not set, sends are logged and skipped so the app
// works in development without live credentials.

const AFRICALA_ENDPOINT = "https://api2.smsala.com/SendSmsV2";
export const SMS_TYPE = { transactional: 2, otp: 3 };

export function normalizeZambianPhone(phoneNumber) {
  const phone = String(phoneNumber || "").replace(/\s+/g, "").replace(/-/g, "");
  if (!/^\+2609\d{8}$/.test(phone)) {
    throw new Error("Phone number must be in +2609XXXXXXXX format");
  }
  return phone;
}

// Zambian mobile number in any usual form ("0971234567", "971 234 567", "+260-97-1234567",
// "260971234567") as +2609XXXXXXXX or +2607XXXXXXXX. Returns null for anything else.
export function toZambianMobile(input) {
  const s = String(input ?? "").replace(/[\s\-().]/g, "");
  const m = s.match(/^(?:\+?260|0)?([79]\d{8})$/);
  return m ? `+260${m[1]}` : null;
}

// "+260971234567" → "+260 97 ••• 4567", for messages that confirm where a code went. The spaces
// are non-breaking so the number never wraps onto two lines.
export function maskPhone(phone) {
  const p = String(phone || "");
  return p.length >= 13 ? [p.slice(0, 4), p.slice(4, 6), "•••", p.slice(-4)].join("\u00a0") : "your phone";
}

export function stripPlus(phone) {
  return String(phone || "").replace(/\s+/g, "").replace(/^\+/, "");
}

export function buildMapsLink(lat, lng) {
  if (Number.isFinite(lat) && Number.isFinite(lng)) return `https://maps.google.com/?q=${lat},${lng}`;
  return null;
}

// Use the JSON API so tokens, coordinates and verification codes stay out of URLs.
async function post(url, body) {
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body, redirect: "error", signal: AbortSignal.timeout(10000),
  });
  // SMSala may emit 19-digit IDs as bare JSON numbers. Preserve the decimal
  // digits before JSON.parse converts them to floating point (including Node 20).
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw.replace(/("MessageId"\s*:\s*)(\d+)(?=\s*[,}])/gi, '$1"$2"'));
  } catch { /* A non-JSON reply cannot confirm acceptance or delivery. */ }
  return { res, data };
}

function delivery(value) {
  const status = String(value ?? "").trim().toLowerCase();
  return {
    delivered: ["2", "delivered"].includes(status),
    failed: ["3", "4", "5", "8", "expired", "deleted", "undeliverable", "rejected"].includes(status),
  };
}

export async function sendSms(destination, message, messageType = SMS_TYPE.transactional) {
  const apiToken = process.env.AFRICALA_API_TOKEN?.trim();
  if (!apiToken) {
    console.warn("[sms] skipped: missing AFRICALA_API_TOKEN");
    return { ok: false, skipped: true, status: 0 };
  }
  const destinationAddress = stripPlus(destination).replace(/-/g, "").replace(/^0([79]\d{8})$/, "260$1");
  if (!/^\d{7,15}$/.test(destinationAddress)) return { ok: false, status: 0 };
  try {
    const { res, data } = await post(AFRICALA_ENDPOINT, JSON.stringify([{
      apiToken, sourceAddress: process.env.SMS_SENDER_ID?.trim() || "ZCSIF",
      destinationAddress, messageText: message, messageType: String(messageType),
      messageEncoding: /[^\x00-\x7f]/.test(message) ? "8" : "1",
    }]));
    // One request per recipient. An HTTP 200 alone is not provider acceptance.
    const row = Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data;
    const code = row?.OperationCode;
    const operationCode = /^-?\d+$/.test(String(code)) ? Number(code) : null;
    const messageId = String(row?.MessageId ?? "");
    const dlr = delivery(row?.DlrStatus);
    const ok = res.ok && operationCode === 0 && row?.Status === "Success" &&
      /^[1-9]\d*$/.test(messageId) && !dlr.failed &&
      (!row.DestinationAddress || stripPlus(row.DestinationAddress) === destinationAddress);
    console.info("[sms] submission", { http: res.status, operationCode, accepted: ok });
    return { ok, status: res.status, operationCode, messageId: ok ? messageId : null, delivered: ok && dlr.delivered };
  } catch {
    // A timeout can happen after acceptance. Do not automatically send a second SMS.
    console.error("[sms] provider request unconfirmed");
    return { ok: false, status: 0 };
  }
}

// Query separately so a delayed handset receipt never holds up PANIC.
export async function checkSmsDelivery(id) {
  const apiToken = process.env.AFRICALA_API_TOKEN?.trim();
  if (!apiToken) throw new Error("AFRICALA_API_TOKEN is missing.");
  if (typeof id !== "string" || !/^[1-9]\d{0,19}$/.test(id)) {
    throw new Error("Copy the exact numeric message ID from SMSala as text.");
  }
  // The documented POST body uses a JSON number. Insert only validated digits
  // and serialize the credential separately so no Number conversion occurs.
  const body = `{"apiToken":${JSON.stringify(apiToken)},"messageId":${id}}`;
  const { res, data } = await post("https://api2.smsala.com/Dlr/GetDetails", body);
  if (!res.ok || data?.IsSuccess !== true || String(data?.ErrorCode) !== "0") {
    const code = /^-?\d{1,8}$/.test(String(data?.ErrorCode)) ? data.ErrorCode : "unknown";
    throw new Error(`Report request unconfirmed (HTTP ${res.status}, provider code ${code}).`);
  }
  const rows = data.ReturnData;
  if (!Array.isArray(rows)) throw new Error("Unexpected SMSala report format.");
  if (!rows.length) return "No report yet. Check the exact ID in SMSala Reports and retry status later.";
  const row = rows.find(r => r?.MessageId === id);
  if (!row) throw new Error("No matching message ID. Copy the exact ID from SMSala Reports.");
  const { delivered, failed } = delivery(row.DlrStatus);
  return delivered ? "Delivered" : failed ? "Failed" : "Unconfirmed";
}
