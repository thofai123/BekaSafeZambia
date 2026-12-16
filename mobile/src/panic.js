import { api, getSessionId, getSessionOwner } from "./api";
import { currentPosition, foregroundPermission, startTracking } from "./location";
import { enqueue, pendingPanic } from "./offlineQueue";

const submissions = new Map();
const deliveries = new Map();

// A reconnect and a button press may both pick up the same saved alert.
export function deliverPanic(payload) {
  const key = payload.client_idempotency_key;
  if (!deliveries.has(key)) {
    const token = getSessionId();
    const request = api("POST", "/functions/triggerEmergency", payload, { timeout: 12000 })
      .then((result) => {
        if (result?.success !== true || !result.case_id) {
          throw new Error(result?.error || "The server did not confirm the alert.");
        }
        if (token && getSessionId() === token) startTracking(result.case_id).catch(() => {});
        return result;
      }).finally(() => deliveries.delete(key));
    deliveries.set(key, request);
  }
  return deliveries.get(key);
}

async function submit(owner, silent) {
  const token = getSessionId();
  const saved = await pendingPanic(owner).catch(() => null);
  if (saved) return { queued: true };
  // Location is required. Permission is checked here too, in case it was turned off during the countdown.
  // Without a fix yet, the alert still goes and live tracking sends the position when it arrives.
  const permission = await foregroundPermission().catch(() => null);
  if (!permission?.granted) throw new Error("Turn on location to send an alert. In immediate danger, call 991.");
  const pos = await currentPosition(4000);
  const payload = {
    is_silent: silent, location_lat: pos?.latitude ?? null, location_lng: pos?.longitude ?? null,
    location_captured_at: pos ? new Date().toISOString() : null,
    client_idempotency_key: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  };
  if (!token || !owner || getSessionOwner() !== owner || getSessionId() !== token) throw new Error("Sign in again to send the alert.");
  try {
    return { result: await deliverPanic(payload) };
  } catch (error) {
    if (!error.network && !(error.status >= 500)) throw error;
    await enqueue("triggerEmergency", payload, owner);
    return { queued: true, serverError: !error.network };
  }
}

export function sendPanic({ owner, silent = false }) {
  if (!submissions.has(owner)) {
    submissions.set(owner, submit(owner, silent)
      .catch((error) => ({ error: error.message || "Please try again." }))
      .finally(() => submissions.delete(owner)));
  }
  return submissions.get(owner);
}

export function panicNotice({ result, queued, serverError, error }, title) {
  if (queued) return { tone: "warn", text: serverError
    ? "Alert not confirmed. Saved for retry."
    : "Saved offline. Will send automatically when connection is restored." };
  if (!result) return { tone: "warn", text: `Alert not confirmed. ${error}` };
  const heading = title?.trim() ? title.trim() + "\n" : "";
  const ref = result.case_ref ? ` Case ${result.case_ref}.` : "";
  if (result.delivery?.channels_failed) return { tone: "warn", text: `${heading}Alert received.${ref} Notification delivery was not confirmed.` };
  const notified = result.staff_notified > 0 ? " Responders notified." : "";
  return { tone: "ok", text: `${heading}Alert sent.${ref}${notified}` };
}
