// TAPD application webhooks use a shared `secret` field, not a signed header. This adapter accepts only defects assigned
// to AGENT_AUTOLOOP_TAPD_OWNER and turns their assignment into one stable event.
import { timingSafeEqual } from "node:crypto";

type Input = { headers: Record<string, string | string[] | undefined>; body: string; secret: string };
type Payload = Record<string, string>;

function fit(text: string, limit: number) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function payloadOf({ headers, body }: Input): Payload {
  if (!body.trim()) return {};
  const contentType = String(headers["content-type"] ?? "").toLowerCase();
  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("application/form")) {
    return Object.fromEntries(new URLSearchParams(body));
  }
  const parsed: unknown = JSON.parse(body);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("payload");
  return parsed as Payload;
}

const owners = (value: unknown) =>
  typeof value === "string"
    ? value
        .split(/[;,]/)
        .map((owner) => owner.trim())
        .filter(Boolean)
    : [];

export default function tapd(input: Input) {
  const { secret } = input;
  if (!secret || !process.env.AGENT_AUTOLOOP_TAPD_OWNER?.trim()) throw new Error("configuration");
  const payload = payloadOf(input);
  if (payload.event !== "bug::create" && payload.event !== "bug::update") return [];
  const expected = Buffer.from(secret);
  const given = Buffer.from(typeof payload.secret === "string" ? payload.secret : "");
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error("signature");

  const targetOwner = process.env.AGENT_AUTOLOOP_TAPD_OWNER?.trim();
  if (!targetOwner) throw new Error("AGENT_AUTOLOOP_TAPD_OWNER");

  const currentOwners = owners(payload.current_owner || payload.owner);
  if (!currentOwners.includes(targetOwner)) return [];
  if (payload.event === "bug::update") {
    const changed = (payload.change_fields ?? "").split(",").map((field) => field.trim());
    if (!changed.some((field) => field === "owner" || field === "current_owner")) return [];
    if (owners(payload.old_current_owner || payload.old_owner).includes(targetOwner)) return [];
  }

  const id = payload.id ?? "";
  const workspace = payload.workspace_id ?? "";
  const eventId = payload.event_id ?? "";
  if (![id, workspace, eventId].every((value) => /^[A-Za-z0-9._-]+$/.test(value))) throw new Error("event identity");

  const title = payload.title ?? payload.name ?? `TAPD 缺陷 ${id}`;
  return [
    {
      id: `tapd:${eventId}`,
      type: "bug.assigned",
      subject: `TAPD-${workspace}-${id}`,
      summary: fit(title, 200),
      detail: fit(payload.description ?? "", 4000),
    },
  ];
}
