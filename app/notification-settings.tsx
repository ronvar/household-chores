"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function keyBytes(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

type DeliveryStatus = { lastAcceptedAt?: string | null; lastScheduledAcceptedAt?: string | null };

async function saveSubscription(personId: number, subscription: PushSubscription, signal?: AbortSignal): Promise<DeliveryStatus> {
  const response = await fetch("/api/notifications", {
    method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ personId, subscription: subscription.toJSON(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  });
  if (!response.ok) throw new Error("Could not connect this device’s reminders.");
  return response.json();
}

async function subscribeToNotifications(personId: number) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Allow notifications in your device settings, then try again.");
  const registration = await navigator.serviceWorker.ready;
  const keyResponse = await fetch("/api/notifications");
  const { publicKey } = await keyResponse.json() as { publicKey: string | null };
  if (!publicKey) throw new Error("Push reminders are not configured yet.");
  const applicationServerKey = keyBytes(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  const existingKey = subscription?.options.applicationServerKey;
  const existingBytes = existingKey ? new Uint8Array(existingKey) : undefined;
  if (existingBytes && (existingBytes.length !== applicationServerKey.length || !applicationServerKey.every((byte, index) => existingBytes[index] === byte))) {
    await subscription?.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  return saveSubscription(personId, subscription);
}

export function NotificationOnboarding({ personId, personName }: { personId: number | null; personName: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!personId || localStorage.getItem("household.notificationOnboardingSeen.v1")) return;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const available = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!standalone || !available || Notification.permission !== "default") return;
    Promise.all([
      fetch("/api/notifications").then((response) => response.json() as Promise<{ publicKey: string | null }>),
      navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription()),
    ]).then(([configuration, subscription]) => {
      if (configuration.publicKey && !subscription) setOpen(true);
    }).catch(() => {});
  }, [personId]);

  function dismiss() {
    localStorage.setItem("household.notificationOnboardingSeen.v1", "1");
    setOpen(false);
  }

  async function allow() {
    if (!personId) return;
    setBusy(true);
    setMessage("");
    try {
      await subscribeToNotifications(personId);
      dismiss();
    } catch (error) {
      localStorage.setItem("household.notificationOnboardingSeen.v1", "1");
      setMessage(error instanceof Error ? error.message : "Could not enable reminders.");
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !busy) dismiss(); }}><DialogContent className="editor-dialog notification-onboarding"><DialogHeader><div className="notification-onboarding-icon"><Bell size={25} /></div><DialogTitle>Stay on top of your chores</DialogTitle><DialogDescription>Household works best with notifications. Allow them to get quiet reminders when {personName}&apos;s chores are due.</DialogDescription></DialogHeader>{message && <div className="error-banner" role="alert">{message}</div>}<div className="notification-onboarding-actions"><Button variant="outline" disabled={busy} onClick={dismiss}>Not now</Button><Button disabled={busy} onClick={allow}>{busy ? "Turning on…" : "OK"}</Button></div></DialogContent></Dialog>;
}

export default function NotificationSettings({ personId, personName }: { personId: number | null; personName: string }) {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [badgeEnabled, setBadgeEnabled] = useState(false);
  const [delivery, setDelivery] = useState<DeliveryStatus>({});
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const available = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!available) return;
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch("/api/notifications", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setSupported(true);
        setEnabled(false);
        setMessage("");
        setDelivery({});
        const currentPermission = Notification.permission;
        setPermission(currentPermission);
        setBadgeEnabled(currentPermission === "granted");
        if (!response.ok) throw new Error("Could not check this device’s reminders.");
        const configuration = await response.json() as { publicKey: string | null };
        if (controller.signal.aborted) return;
        setConfigured(!!configuration.publicKey);
        if (!configuration.publicKey || !personId || currentPermission !== "granted") return;
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription || controller.signal.aborted) return;
        const status = await saveSubscription(personId, subscription, controller.signal);
        if (controller.signal.aborted) return;
        setDelivery(status);
        setEnabled(true);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSupported(true);
          setEnabled(false);
          setMessage(error instanceof Error ? error.message : "Could not check reminders.");
        }
      }
    }
    void check();
    return () => controller.abort();
  }, [personId]);

  async function enable() {
    if (!personId) return;
    setBusy(true);
    setMessage("");
    try {
      setDelivery(await subscribeToNotifications(personId));
      setPermission("granted");
      setBadgeEnabled(true);
      setEnabled(true);
      setMessage(`Daily reminders are on for ${personName}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not enable reminders.");
    } finally { setBusy(false); }
  }

  async function enableBadge() {
    setMessage("");
    const permission = await Notification.requestPermission();
    setPermission(permission);
    if (permission !== "granted") {
      setMessage("Notifications were not allowed on this device.");
      return;
    }
    setBadgeEnabled(true);
    window.dispatchEvent(new Event("household:badge-sync"));
    setMessage("Reminder badges clear when you open the app. Pending trade requests keep their badge until you respond.");
  }

  async function disable() {
    setBusy(true);
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const response = await fetch("/api/notifications", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
        if (!response.ok) throw new Error("Could not turn off reminders.");
        await subscription.unsubscribe();
      }
      setEnabled(false);
      setDelivery({});
      setMessage("Reminders are off on this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not turn off reminders.");
    } finally { setBusy(false); }
  }

  async function testReminder() {
    setBusy(true);
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) throw new Error("Turn on reminders before sending a test.");
      const response = await fetch("/api/notifications", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
      const result = await response.json() as DeliveryStatus & { error?: string };
      if (response.status === 410) {
        await subscription.unsubscribe();
        setEnabled(false);
        setDelivery({});
      }
      if (!response.ok) throw new Error(result.error ?? "The push service did not accept the test.");
      setDelivery(result);
      setMessage("The push service accepted the test. Check this device’s lock screen or Notification Center.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The test notification could not be delivered.");
    } finally { setBusy(false); }
  }

  const scheduled = delivery.lastScheduledAcceptedAt
    ? `Last scheduled reminder accepted at ${new Date(delivery.lastScheduledAcceptedAt).toLocaleString()}.`
    : "No scheduled reminder has been recorded for this subscription yet.";
  let status = "On iPhone or iPad, add this site to your Home Screen and open it from the new icon.";
  if (supported) {
    if (permission === "denied") status = "Notifications are blocked on this device. Allow them in your device or browser settings.";
    else if (configured === null) status = "Checking reminder settings…";
    else if (!configured) status = badgeEnabled ? "The app badge is enabled. The server is missing its push configuration." : "Push reminders aren’t configured on the server.";
    else if (!personId) status = "Choose your person first.";
    else if (enabled) status = `This device is subscribed for ${personName}. ${scheduled}`;
    else status = "Turn on reminders for this device.";
  }

  return <section className="manage-card notification-card">
    <div className="manage-head">
      <div><h2><Bell size={18} /> Reminders</h2><p>Due-day reminders run around 10 am, 2 pm, and 6 pm in this device’s time zone.</p></div>
      <div className="notification-actions">
        {enabled && <Button size="sm" variant="outline" disabled={busy} onClick={testReminder}>Send test</Button>}
        {supported && configured && personId && permission !== "denied"
          ? <Button size="sm" variant={enabled ? "outline" : "default"} disabled={busy} onClick={enabled ? disable : enable}>{enabled ? "Turn off" : "Turn on"}</Button>
          : supported && configured === false && permission !== "denied" && !badgeEnabled && personId
            ? <Button size="sm" onClick={enableBadge}>Enable badge</Button>
            : null}
      </div>
    </div>
    <div className="notification-note">{status}{message && <p role="status">{message}</p>}</div>
  </section>;
}
