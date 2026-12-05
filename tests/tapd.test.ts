// Failure modes: TAPD events without a valid shared secret, a defect assigned to another person, or an unrelated field
// change reaches an Agent; a form callback or URL probe is parsed incorrectly.
import assert from "node:assert/strict";
import { test } from "node:test";
import tapd from "../plugins/tapd/source.ts";

const secret = "tapd-test-secret";
const input = (payload: Record<string, unknown>, asForm = false) => {
  const body = asForm
    ? new URLSearchParams(
        Object.entries(payload)
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, String(value)]),
      ).toString()
    : JSON.stringify(payload);
  return {
    headers: { "content-type": asForm ? "application/x-www-form-urlencoded" : "application/json" },
    body,
    secret,
  };
};
const event = (overrides: Record<string, unknown> = {}) => ({
  event: "bug::update",
  event_id: "evt-42",
  workspace_id: "12345",
  id: "98765",
  title: "登录页报错",
  description: "点击登录后出现错误",
  owner: "孙港年;",
  old_owner: "someone_else;",
  change_fields: "owner,status",
  secret,
  ...overrides,
});

test("TAPD defect assignment events are accepted only for the configured owner", () => {
  const previous = process.env.AGENT_AUTOLOOP_TAPD_OWNER;
  process.env.AGENT_AUTOLOOP_TAPD_OWNER = "孙港年";
  try {
    assert.deepEqual(tapd(input(event())), [
      {
        id: "tapd:evt-42",
        type: "bug.assigned",
        subject: "TAPD-12345-98765",
        summary: "登录页报错",
        detail: "点击登录后出现错误",
      },
    ]);
    assert.deepEqual(tapd(input(event({ owner: "someone_else;" }))), []);
    assert.deepEqual(tapd(input(event({ change_fields: "status" }))), []);
    assert.deepEqual(tapd(input(event({ event: "bug::create", owner: "孙港年;", change_fields: undefined }))), [
      {
        id: "tapd:evt-42",
        type: "bug.assigned",
        subject: "TAPD-12345-98765",
        summary: "登录页报错",
        detail: "点击登录后出现错误",
      },
    ]);
  } finally {
    if (previous === undefined) delete process.env.AGENT_AUTOLOOP_TAPD_OWNER;
    else process.env.AGENT_AUTOLOOP_TAPD_OWNER = previous;
  }
});

test("TAPD callback requires a configured owner and a matching secret", () => {
  const previous = process.env.AGENT_AUTOLOOP_TAPD_OWNER;
  delete process.env.AGENT_AUTOLOOP_TAPD_OWNER;
  try {
    assert.throws(() => tapd(input(event())), /config/i);
  } finally {
    if (previous !== undefined) process.env.AGENT_AUTOLOOP_TAPD_OWNER = previous;
  }
  const previousOwner = process.env.AGENT_AUTOLOOP_TAPD_OWNER;
  process.env.AGENT_AUTOLOOP_TAPD_OWNER = "孙港年";
  try {
    assert.throws(() => tapd(input(event({ secret: "wrong" }))), /signature/i);
    assert.throws(() => tapd({ ...input(event(), true), secret: "" }), /config/i);
  } finally {
    if (previousOwner === undefined) delete process.env.AGENT_AUTOLOOP_TAPD_OWNER;
    else process.env.AGENT_AUTOLOOP_TAPD_OWNER = previousOwner;
  }
});

test("an empty TAPD URL check is acknowledged without creating an event", () => {
  const previous = process.env.AGENT_AUTOLOOP_TAPD_OWNER;
  process.env.AGENT_AUTOLOOP_TAPD_OWNER = "孙港年";
  try {
    assert.deepEqual(tapd({ headers: { "content-type": "application/json" }, body: "", secret }), []);
    assert.deepEqual(tapd({ headers: { "content-type": "application/json" }, body: "{}", secret }), []);
    assert.throws(() => tapd({ headers: { "content-type": "application/json" }, body: "", secret: "" }), /config/i);
  } finally {
    if (previous === undefined) delete process.env.AGENT_AUTOLOOP_TAPD_OWNER;
    else process.env.AGENT_AUTOLOOP_TAPD_OWNER = previous;
  }
});

test("TAPD form callbacks are parsed and use current_owner when owner is absent", () => {
  const previous = process.env.AGENT_AUTOLOOP_TAPD_OWNER;
  process.env.AGENT_AUTOLOOP_TAPD_OWNER = "孙港年";
  try {
    assert.equal(tapd(input(event({ owner: undefined, current_owner: "孙港年;" }), true))[0].type, "bug.assigned");
    assert.deepEqual(
      tapd(input(event({ owner: undefined, current_owner: "孙港年;", change_fields: "status" }), true)),
      [],
    );
  } finally {
    if (previous === undefined) delete process.env.AGENT_AUTOLOOP_TAPD_OWNER;
    else process.env.AGENT_AUTOLOOP_TAPD_OWNER = previous;
  }
});
