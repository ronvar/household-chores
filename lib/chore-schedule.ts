export function calendarAdd(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function monday(date: string) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return calendarAdd(date, -((weekday + 6) % 7));
}

export function householdCalendar(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const start = monday(today);
  return { today, weekStart: today === start && Number(part("hour")) < 9 ? calendarAdd(start, -7) : start };
}

export function completedOnTime(assignment: { completed_at: string | null; due_date: string }) {
  if (!assignment.completed_at) return false;
  const completedDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(assignment.completed_at));
  return completedDate <= assignment.due_date;
}

export function completedInHouseholdWeek(completedAt: string | null, weekStart: string) {
  if (!completedAt) return false;
  const completed = new Date(completedAt);
  if (Number.isNaN(completed.getTime())) return false;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(completed);
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";
  const local = `${part("year")}-${part("month")}-${part("day")}T${part("hour")}`;
  return local >= `${weekStart}T09` && local < `${calendarAdd(weekStart, 7)}T09`;
}

export function completionStatus(assignment: { due_date: string; available_date?: string | null; completed_at: string | null }, today: string, weekStart: string) {
  if (assignment.completed_at) return "completed";
  if (assignment.due_date < today || assignment.due_date < weekStart) return "missed";
  if (assignment.available_date && assignment.available_date > today) return "early";
  return "available";
}

export function selectedDays(days: string) {
  return [...new Set(days.split(",").filter(Boolean).map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((left, right) => left - right);
}

export function canTradeAssignment(assignment: Parameters<typeof completionStatus>[0], today: string, weekStart: string) {
  const status = completionStatus(assignment, today, weekStart);
  return status === "available" || status === "early";
}

export function completionStart(due: string, days: string, previousDue?: string) {
  const weekdays = selectedDays(days);
  let previous = previousDue;
  if (!previous) {
    for (let offset = 1; offset <= 7; offset++) {
      const candidate = calendarAdd(due, -offset);
      if (weekdays.includes(new Date(`${candidate}T12:00:00Z`).getUTCDay())) {
        previous = candidate;
        break;
      }
    }
  }
  return previous ? calendarAdd(previous, 1) : due;
}
