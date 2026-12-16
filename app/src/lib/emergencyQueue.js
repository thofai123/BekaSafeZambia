// Offline-safe emergency event queue.
// If a panic submission fails (no internet, server error), it is persisted in IndexedDB
// and auto-retried when the network returns OR the page is reopened.
//
// Each event has a stable client_idempotency_key — the backend deduplicates retries.

import { getSessionId } from "@/lib/app-params";
import { apiClient } from "@/api/client";

const DB_NAME = "safeguard_emergency";
const DB_VERSION = 1;
const STORE = "panicQueue";

function uuid() {
  return ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) =>
    (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
  );
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function enqueue(event) {
  const db = await openDB();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(event);
  return new Promise((res, reject) => { tx.oncomplete = res; tx.onabort = () => reject(tx.error); });
}

async function listQueue() {
  const db = await openDB();
  const tx = db.transaction(STORE, "readonly");
  const req = tx.objectStore(STORE).getAll();
  return new Promise((res) => { req.onsuccess = () => res(req.result || []); });
}

async function removeFromQueue(id) {
  const db = await openDB();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(id);
  return new Promise((res, reject) => { tx.oncomplete = res; tx.onabort = () => reject(tx.error); });
}

// Public: submit a panic event with offline fallback.
// Returns { sent: true, response } if delivered, OR { queued: true, id } if offline-queued.
export async function submitPanic({ owner, location_lat, location_lng, location_captured_at, is_silent }) {
  const event = {
    owner,
    id: uuid(),
    client_idempotency_key: uuid(),
    location_lat: location_lat ?? null,
    location_lng: location_lng ?? null,
    location_captured_at: location_captured_at || null,
    is_silent: !!is_silent,
    queued_at: new Date().toISOString(),
    attempts: 0,
  };

  if (!navigator.onLine) {
    await enqueue(event);
    return { queued: true, id: event.id };
  }

  try {
    const res = await apiClient.functions.invoke("triggerEmergency", {
      location_lat: event.location_lat,
      location_lng: event.location_lng,
      location_captured_at: event.location_captured_at,
      is_silent: event.is_silent,
      client_idempotency_key: event.client_idempotency_key,
    });
    return { sent: true, response: res.data };
  } catch (err) {
    if (err.status && err.status < 500) throw err;
    // Network or server failure — queue for retry
    await enqueue({ ...event, last_error: err.message });
    return { queued: true, id: event.id, error: err.message };
  }
}

// Max times we'll retry a queued event before giving up (prevents infinite spam).
const MAX_ATTEMPTS = 5;

// Drain the queue: tries each pending event. Removes successful ones.
// Idempotency on the server prevents duplicate cases.
// Only runs when the user is actually signed in — otherwise the call 401s and
// the event would be retried forever.
export async function drainQueue() {
  if (!navigator.onLine) return { drained: 0, remaining: 0 };

  // Don't attempt delivery while signed out — it can never succeed.
  const session = getSessionId();
  if (!session) return { drained: 0, remaining: 0 };
  const authed = await apiClient.auth.me().catch(() => false);
  if (!authed) return { drained: 0, remaining: (await listQueue()).length };

  const queue = await listQueue();
  let drained = 0;
  for (const event of queue) {
    if (session !== getSessionId()) break; // signed out or someone else signed in
    if (!event.owner || event.owner !== authed.id) continue;
    try {
      const result = await apiClient.functions.invoke("triggerEmergency", {
        location_captured_at: event.location_captured_at,
        location_lat: event.location_lat,
        location_lng: event.location_lng,
        is_silent: event.is_silent,
        client_idempotency_key: event.client_idempotency_key,
      });
      if (!result.data?.success || !result.data.case_id) continue;
      await removeFromQueue(event.id);
      if (event.location_lat == null) followFirstFix(result.data.case_id);
      drained++;
    } catch {
      // Increment attempt counter; drop the event once it exceeds the cap so it
      // stops retrying (and spamming the backend) indefinitely.
      const attempts = (event.attempts || 0) + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await removeFromQueue(event.id);
      } else {
        await enqueue({ ...event, attempts });
      }
    }
  }
  const remaining = (await listQueue()).length;
  return { drained, remaining };
}

export async function pendingCount() {
  return (await listQueue()).length;
}

// Auto-drain on page load + on reconnect
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { drainQueue(); });
  // Drain shortly after load too
  setTimeout(() => { drainQueue(); }, 2000);
}
// Location is required, but an alert never waits for GPS. When an alert went out without a
// fix, keep looking (up to 10 minutes) and send the first position to the case. The server
// passes it on to responders, on-call units and contacts who may see the location.
const following = new Set();
export function followFirstFix(caseId) {
  if (!caseId || following.has(caseId) || !navigator.geolocation) return;
  following.add(caseId);
  let watch = null;
  const stop = () => { if (watch !== null) navigator.geolocation.clearWatch(watch); clearTimeout(limit); following.delete(caseId); };
  const limit = setTimeout(stop, 10 * 60 * 1000);
  watch = navigator.geolocation.watchPosition((pos) => {
    stop();
    apiClient.functions.invoke("updateLiveLocation", {
      case_id: caseId, location_lat: pos.coords.latitude, location_lng: pos.coords.longitude,
    }).catch(() => {});
  }, (err) => { if (err.code === err.PERMISSION_DENIED) stop(); },
  { enableHighAccuracy: true, maximumAge: 30000 });
}
