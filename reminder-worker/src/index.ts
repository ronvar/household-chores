import webpush from "web-push";
import { completionStatus } from "../../lib/chore-schedule";

interface Env {
  DB: D1Database;
  HOUSEHOLD_SITE_URL: string;
  SYNC_SECRET: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
}

type Subscription = { endpoint: string; person_id: number; p256dh: string; auth: string; timezone: string; last_sent_date: string | null };
type OpenAssignment = { id: number; personId: number; dueDate: string };
type ReminderAssignment = { id: number; title_snapshot: string; person_id: number; scheduled_date: string; due_date: string; available_date?: string | null; completed_at: string | null; repeated: boolean };
type DeliveryStatus = { lastAcceptedAt: string | null; lastScheduledAcceptedAt: string | null };
type ReminderBoard = { today: string; weekStart: string; assignments: ReminderAssignment[] };

async function deliver(env: Env, subscription: Subscription, body: string, count: number, title = "Household chores", tag = "daily-chores", ttl = 3600, scheduled = false) {
  const origin = new URL(env.HOUSEHOLD_SITE_URL).origin;
  const notification = {
    title,
    body,
    navigate: `${origin}/`,
    icon: `${origin}/icon-192.png`,
    tag,
    silent: false,
    app_badge: String(count),
  };
  const details = webpush.generateRequestDetails(
    { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
    JSON.stringify({ web_push: 8030, notification, title, body, count, tag, url: "/" }),
    { vapidDetails: { subject: origin, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }, TTL: ttl, urgency: "high" },
  );
  const response = await fetch(details.endpoint, {
    method: "POST", headers: details.headers as HeadersInit,
    body: details.body ? Uint8Array.from(details.body).buffer as ArrayBuffer : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (response.ok) {
    const acceptedAt = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO push_delivery_status (endpoint, last_accepted_at, last_scheduled_accepted_at)
      SELECT endpoint, ?, ? FROM subscriptions WHERE endpoint = ?
      ON CONFLICT(endpoint) DO UPDATE SET last_accepted_at = excluded.last_accepted_at,
        last_scheduled_accepted_at = COALESCE(excluded.last_scheduled_accepted_at, push_delivery_status.last_scheduled_accepted_at)
    `).bind(acceptedAt, scheduled ? acceptedAt : null, subscription.endpoint).run().catch((error) => {
      console.error("Could not record accepted push", error);
    });
  }
  return response;
}

async function deliveryStatus(env: Env, endpoint: string): Promise<DeliveryStatus> {
  return await env.DB.prepare("SELECT last_accepted_at AS lastAcceptedAt, last_scheduled_accepted_at AS lastScheduledAcceptedAt FROM push_delivery_status WHERE endpoint = ?")
    .bind(endpoint).first<DeliveryStatus>() ?? { lastAcceptedAt: null, lastScheduledAcceptedAt: null };
}

function localTime(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return { date: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}

function validSubscription(value: unknown): value is { endpoint: string; keys: { p256dh: string; auth: string } } {
  if (!value || typeof value !== "object") return false;
  const subscription = value as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  return typeof subscription.endpoint === "string" && subscription.endpoint.length < 2048 &&
    /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//.test(subscription.endpoint) &&
    /^[A-Za-z0-9_-]{40,256}$/.test(subscription.keys?.p256dh ?? "") && /^[A-Za-z0-9_-]{16,256}$/.test(subscription.keys?.auth ?? "");
}

async function sendTurnNotifications(env: Env, subscription: Subscription, board: ReminderBoard, available: ReminderAssignment[], now: Date) {
  const starting = available.filter((assignment) => assignment.person_id === subscription.person_id && assignment.available_date === board.today);
  if (!starting.length) return;
  const prior = await env.DB.prepare("SELECT assignment_id, person_id, available_date, due_date, claimed_at, sent_at FROM turn_notifications WHERE endpoint = ? AND available_date = ?").bind(subscription.endpoint, board.today).all<{ assignment_id: number; person_id: number; available_date: string; due_date: string; claimed_at: string; sent_at: string | null }>();
  const claimedAt = now.toISOString();
  const retryBefore = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const count = available.filter((assignment) => assignment.person_id === subscription.person_id).length;
  for (const assignment of starting) {
    const previous = prior.results.find((item) => item.assignment_id === assignment.id && item.person_id === assignment.person_id && item.due_date === assignment.due_date);
    if (previous && (previous.sent_at || previous.claimed_at > retryBefore)) continue;
    const values = [subscription.endpoint, assignment.id, assignment.person_id, board.today, assignment.due_date];
    const claimed = await env.DB.prepare("INSERT INTO turn_notifications (endpoint, assignment_id, person_id, available_date, due_date, claimed_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint, assignment_id, person_id, available_date, due_date) DO UPDATE SET claimed_at = excluded.claimed_at WHERE turn_notifications.sent_at IS NULL AND turn_notifications.claimed_at <= ?").bind(...values, claimedAt, retryBefore).run();
    if (!claimed.meta.changes) continue;
    const release = () => env.DB.prepare("DELETE FROM turn_notifications WHERE endpoint = ? AND assignment_id = ? AND person_id = ? AND available_date = ? AND due_date = ? AND claimed_at = ? AND sent_at IS NULL").bind(...values, claimedAt).run();
    try {
      const deadline = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(new Date(`${assignment.due_date}T12:00:00Z`));
      const body = `It’s your turn to do ${assignment.title_snapshot.slice(0, 140)}. You have until ${deadline}.`;
      const response = await deliver(env, subscription, body, count, "It’s your turn", `chore-turn-${assignment.id}-${assignment.person_id}-${board.today}`, 7200, true);
      if (response.status === 404 || response.status === 410) {
        await env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?").bind(subscription.endpoint).run();
        return;
      }
      if (!response.ok) {
        await release();
        console.error("Turn notification rejected", { assignmentId: assignment.id, status: response.status });
        continue;
      }
      await env.DB.prepare("UPDATE turn_notifications SET sent_at = ? WHERE endpoint = ? AND assignment_id = ? AND person_id = ? AND available_date = ? AND due_date = ? AND claimed_at = ?").bind(claimedAt, ...values, claimedAt).run();
      console.log("Turn notification delivered", { assignmentId: assignment.id, personId: assignment.person_id });
    } catch (error) {
      await release();
      console.error("Turn notification failed", { assignmentId: assignment.id, error });
    }
  }
}

async function sendReminders(env: Env, now = new Date()) {
  const subscriptions = await env.DB.prepare("SELECT * FROM subscriptions ORDER BY created_at").all<Subscription>();
  const pending = subscriptions.results.filter((subscription) => {
    const { date, hour } = localTime(subscription.timezone, now);
    const slot = `${date}@${hour}`;
    return [10, 14, 18].includes(hour) && subscription.last_sent_date !== date && subscription.last_sent_date !== slot;
  });
  const turnSubscriptions = subscriptions.results.filter((subscription) => {
    const { hour } = localTime(subscription.timezone, now);
    return hour >= 9 && hour <= 20;
  });
  if (!pending.length && !turnSubscriptions.length) return;
  let board: ReminderBoard;
  try {
    const today = localTime("America/Los_Angeles", now).date;
    const origin = new URL(env.HOUSEHOLD_SITE_URL).origin;
    const response = await fetch(`${origin}/api/household?view=reminders`, {
      headers: { Authorization: `Bearer ${env.SYNC_SECRET}` }, cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Household refresh failed: ${response.status}`);
    const result = await response.json() as ReminderBoard;
    const validDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    if (result.today !== today || !validDate(result.weekStart) || !Array.isArray(result.assignments) || result.assignments.some((assignment) => !Number.isInteger(assignment.id) || assignment.id < 1 || typeof assignment.title_snapshot !== "string" || !assignment.title_snapshot.trim() || !Number.isInteger(assignment.person_id) || assignment.person_id < 1 || !validDate(assignment.scheduled_date) || !validDate(assignment.due_date) || (assignment.available_date != null && !validDate(assignment.available_date)) || (assignment.completed_at !== null && typeof assignment.completed_at !== "string") || typeof assignment.repeated !== "boolean")) throw new Error("Household refresh returned an invalid board.");
    board = result;
  } catch (error) {
    console.error("Skipping reminders: current chore eligibility could not be verified", error);
    return;
  }
  const available = board.assignments.filter((assignment) => completionStatus(assignment, board.today, board.weekStart) === "available");
  for (const subscription of turnSubscriptions) {
    try { await sendTurnNotifications(env, subscription, board, available, now); }
    catch (error) { console.error("Turn notifications could not be processed", { personId: subscription.person_id, error }); }
  }
  const dueToday = available.filter((assignment) => assignment.due_date === board.today);
  for (const subscription of pending) {
    const { date, hour } = localTime(subscription.timezone, now);
    const slot = `${date}@${hour}`;
    const assignments = dueToday.filter((assignment) => assignment.person_id === subscription.person_id);
    const due = assignments.length;
    if (!due) continue;
    const claimed = await env.DB.prepare("UPDATE subscriptions SET last_sent_date = ? WHERE endpoint = ? AND last_sent_date IS ? AND person_id = ? AND timezone = ?").bind(slot, subscription.endpoint, subscription.last_sent_date, subscription.person_id, subscription.timezone).run();
    if (!claimed.meta.changes) continue;
    const release = () => env.DB.prepare("UPDATE subscriptions SET last_sent_date = ? WHERE endpoint = ? AND last_sent_date = ?").bind(subscription.last_sent_date, subscription.endpoint, slot).run();
    try {
      const body = due === 1 ? `${assignments[0].title_snapshot} is due today.` : `You have ${due} chores due today.`;
      const response = await deliver(env, subscription, body, due, "Household chores", `daily-chores-${date}-${hour}`, 7200, true);
      console.log("Daily reminder delivery", { personId: subscription.person_id, date, due, status: response.status });
      if (response.status === 404 || response.status === 410) await env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?").bind(subscription.endpoint).run();
      else if (!response.ok) {
        await release();
        console.error("Push delivery failed", response.status);
      }
    } catch (error) {
      await release();
      console.error("Push delivery failed", error);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.headers.get("Authorization") !== `Bearer ${env.SYNC_SECRET}` || !env.SYNC_SECRET)
      return Response.json({ error: "Unauthorized." }, { status: 401 });
    const pathname = new URL(request.url).pathname;
    if (pathname === "/subscription" && request.method === "PUT") {
      const body = await request.json() as { personId?: number; subscription?: unknown; timezone?: string };
      const personId = Number(body.personId);
      if (!Number.isInteger(personId) || personId < 1 || !validSubscription(body.subscription)) return Response.json({ error: "Invalid subscription." }, { status: 400 });
      const timezone = String(body.timezone ?? "");
      try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); }
      catch { return Response.json({ error: "Invalid time zone." }, { status: 400 }); }
      await env.DB.prepare("INSERT INTO subscriptions (endpoint, person_id, p256dh, auth, timezone, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET person_id = excluded.person_id, p256dh = excluded.p256dh, auth = excluded.auth, timezone = excluded.timezone, last_sent_date = CASE WHEN subscriptions.person_id = excluded.person_id AND subscriptions.timezone = excluded.timezone THEN subscriptions.last_sent_date ELSE NULL END")
        .bind(body.subscription.endpoint, personId, body.subscription.keys.p256dh, body.subscription.keys.auth, timezone, new Date().toISOString()).run();
      return Response.json({ ok: true, ...await deliveryStatus(env, body.subscription.endpoint) });
    }
    if (pathname === "/subscription" && request.method === "DELETE") {
      const body = await request.json() as { endpoint?: string };
      if (typeof body.endpoint !== "string") return Response.json({ error: "Invalid endpoint." }, { status: 400 });
      await env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?").bind(body.endpoint).run();
      return Response.json({ ok: true });
    }
    if (pathname === "/test" && request.method === "POST") {
      const body = await request.json() as { endpoint?: string };
      if (typeof body.endpoint !== "string") return Response.json({ error: "Invalid endpoint." }, { status: 400 });
      const subscription = await env.DB.prepare("SELECT * FROM subscriptions WHERE endpoint = ?").bind(body.endpoint).first<Subscription>();
      if (!subscription) return Response.json({ error: "Subscription not found." }, { status: 404 });
      const response = await deliver(env, subscription, "Test reminder: notifications are working on this device.", 0);
      if (response.status === 404 || response.status === 410) await env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?").bind(subscription.endpoint).run();
      if (!response.ok) return Response.json({ error: "Push service rejected the notification.", status: response.status }, { status: 502 });
      return Response.json({ ok: true, ...await deliveryStatus(env, subscription.endpoint) });
    }
    if (pathname === "/notify-person" && request.method === "POST") {
      const body = await request.json() as { personId?: number; title?: string; body?: string; count?: number; tag?: string };
      const personId = Number(body.personId);
      const message = String(body.body ?? "").trim();
      const title = String(body.title ?? "Household chores").trim().slice(0, 80);
      const tag = String(body.tag ?? "household-update").trim().slice(0, 80);
      const count = Math.max(0, Math.min(99, Number(body.count) || 0));
      if (!Number.isInteger(personId) || personId < 1 || !message || message.length > 240) return Response.json({ error: "Invalid notification." }, { status: 400 });
      const subscriptions = await env.DB.prepare("SELECT * FROM subscriptions WHERE person_id = ? ORDER BY created_at").bind(personId).all<Subscription>();
      let delivered = 0;
      for (const subscription of subscriptions.results) {
        try {
          const response = await deliver(env, subscription, message, count, title || "Household chores", tag || "household-update");
          if (response.ok) delivered += 1;
          else if (response.status === 404 || response.status === 410) await env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?").bind(subscription.endpoint).run();
          else console.error("Push delivery failed", response.status);
        } catch (error) {
          console.error("Push delivery failed", error);
        }
      }
      return Response.json({ ok: true, delivered, subscriptions: subscriptions.results.length });
    }
    if (pathname === "/snapshot" && request.method === "POST") {
      const body = await request.json() as { assignments?: OpenAssignment[] };
      if (!Array.isArray(body.assignments) || body.assignments.length > 1000 || body.assignments.some((assignment) => !Number.isInteger(assignment.id) || assignment.id < 1 || !Number.isInteger(assignment.personId) || assignment.personId < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(assignment.dueDate)))
        return Response.json({ error: "Invalid assignments." }, { status: 400 });
      const existing = await env.DB.prepare("SELECT id, person_id, due_date FROM open_assignments").all<{ id: number; person_id: number; due_date: string }>();
      const incoming = new Map(body.assignments.map((assignment) => [assignment.id, assignment]));
      const current = new Map(existing.results.map((assignment) => [assignment.id, assignment]));
      const changes: D1PreparedStatement[] = [];
      for (const assignment of existing.results) {
        if (!incoming.has(assignment.id)) changes.push(env.DB.prepare("DELETE FROM open_assignments WHERE id = ?").bind(assignment.id));
      }
      for (const assignment of body.assignments) {
        const prior = current.get(assignment.id);
        if (!prior || prior.person_id !== assignment.personId || prior.due_date !== assignment.dueDate) {
          changes.push(env.DB.prepare("INSERT INTO open_assignments (id, person_id, due_date) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET person_id = excluded.person_id, due_date = excluded.due_date").bind(assignment.id, assignment.personId, assignment.dueDate));
        }
      }
      if (changes.length) await env.DB.batch(changes);
      return Response.json({ ok: true, count: body.assignments.length, changed: changes.length });
    }
    return Response.json({ error: "Not found." }, { status: 404 });
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await sendReminders(env);
  },
};
