/**
 * The whole way in: join, pay, get enrolled. Runs the app's own code and the real webhook route on a throwaway
 * local database. Razorpay, Supabase's login service and email are stood in for, so nothing leaves this computer.
 */
import { after, before, beforeEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createTestDatabase, hasLocalPostgres } from "@/src/testing/database";

const WEBHOOK_SECRET = "test-webhook-secret";
const KEY_SECRET = "test-key-secret";
const AUTH_URL = "http://auth.test";

let database: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
let joining: typeof import("./service");
let renewals: typeof import("./renewals");
let webhook: typeof import("@/app/api/razorpay/webhook/route");
let payActions: typeof import("@/app/join/pay/[token]/actions");

let orders: { amount: number; receipt: string }[] = [];
let emails: { to: string; type: string; html: string }[] = [];
let authDown = false;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Answers as Razorpay and Supabase Auth would. Any other address is an error, so a test can't reach the internet. */
async function standInFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url === "https://api.razorpay.com/v1/orders") {
    orders.push(body);
    return json({ id: `order_${randomUUID()}`, ...body, status: "created" });
  }
  if (url.startsWith(`${AUTH_URL}/auth/v1/admin/`)) {
    if (authDown) return json({ msg: "down" }, 400);
    if (url.includes("/generate_link")) return json({ id: randomUUID(), email: body.email, hashed_token: "setup-token" });
    if (init?.method === "POST") {
      const id = randomUUID();
      await database!.sql`insert into auth.users (id, email) values (${id}, ${body.email})`;
      return json({ id, email: body.email });
    }
    return json({ users: [] });
  }
  throw new Error(`Unexpected request to ${url}`);
}

const realFetch = globalThis.fetch;

before(async () => {
  if (!(await hasLocalPostgres())) return;
  database = await createTestDatabase();
  Object.assign(process.env, {
    DATABASE_URL: database.url,
    NEXT_PUBLIC_SUPABASE_URL: AUTH_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test",
    SUPABASE_SERVICE_ROLE_KEY: "test",
    RAZORPAY_KEY_ID: "rzp_test",
    RAZORPAY_KEY_SECRET: KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ADMIN_NOTIFICATION_EMAIL: "team@example.com",
    APP_URL: "http://localhost:3000",
  });
  globalThis.fetch = standInFetch;
  // Loaded only now, because the database connection is made from DATABASE_URL on first import.
  joining = await import("./service");
  renewals = await import("./renewals");
  webhook = await import("@/app/api/razorpay/webhook/route");
  payActions = await import("@/app/join/pay/[token]/actions");
  const { emailService } = await import("../email/service");
  emailService.sendHtmlEmail = async (to, _subject, html, _from, options) => {
    emails.push({ to, type: options?.type ?? "", html });
    return { success: true, data: { id: "test" } };
  };
});

beforeEach(async () => {
  orders = [];
  emails = [];
  authDown = false;
  if (database) await database.sql`truncate auth.users, batches cascade`;
});

after(async () => {
  globalThis.fetch = realFetch;
  await database?.drop(); // also closes the app's own connection to it
});

function flow(name: string, run: () => Promise<void>) {
  test(name, async (t: TestContext) => {
    if (!database) return t.skip("Postgres isn't running on this computer");
    await run();
  });
}

async function addBatch(name: string, joinMode: "open" | "approval", capacity: number | null) {
  const [b] = await database!.sql`
    insert into batches (name, class_level, academic_year, join_mode, capacity, is_active, accepting_students)
    values (${name}, 'class_11', '2026-27', ${joinMode}, ${capacity}, true, true) returning id`;
  return b.id as string;
}

async function join(batchId: string, email: string) {
  const { getPlans } = await import("./plans");
  return joining.createJoinRequest({
    studentName: "Asha Rao", email, phone: "9000000001", parentName: "Meera Rao", parentPhone: "9000000002",
    classLevel: "class_11", track: "standard", planId: getPlans("class_11", "standard")[0].id, batchId,
  });
}

async function payToken(batchId: string, email: string) {
  const r = await join(batchId, email);
  assert.equal(r.kind, "pay");
  return (r as { payToken: string }).payToken;
}

async function sendWebhook(orderId: string, paymentId: string, secret = WEBHOOK_SECRET) {
  const { NextRequest } = await import("next/server");
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  const req = new NextRequest("http://localhost/api/razorpay/webhook", { method: "POST", body, headers: { "x-razorpay-signature": signature } });
  return (await webhook.POST(req)).status;
}

const requestFor = async (email: string) => (await database!.sql`select * from join_requests where email = ${email}`)[0];
const enrolments = () => database!.sql`
  select p.email, e.status, e.batch_id, s.admission_number from enrollments e
  join profiles p on p.id = e.student_profile_id join student_profiles s on s.profile_id = p.id`;

flow("paying enrols the student once, however many times Razorpay and the browser report it", async () => {
  const batchId = await addBatch("Evening", "open", 5);
  const token = await payToken(batchId, "Asha@Example.com");

  const first = await joining.createOrderForPayToken(token);
  const second = await joining.createOrderForPayToken(token);
  assert.equal(second.orderId, first.orderId, "opening the page again reuses the order");
  assert.equal(orders.length, 1);
  assert.equal(orders[0].amount, (await requestFor("asha@example.com")).amount_inr * 100);

  const browser = {
    razorpay_order_id: first.orderId,
    razorpay_payment_id: "pay_1",
    razorpay_signature: createHmac("sha256", KEY_SECRET).update(`${first.orderId}|pay_1`).digest("hex"),
  };
  const [a, b, confirmed] = await Promise.all([
    sendWebhook(first.orderId, "pay_1"),
    sendWebhook(first.orderId, "pay_1"),
    payActions.confirmPaymentAction(token, browser),
  ]);
  assert.deepEqual([a, b, confirmed.ok], [200, 200, true]);
  assert.equal(await sendWebhook(first.orderId, "pay_1"), 200, "a late repeat is fine too");

  const enrolled = await enrolments();
  assert.equal(enrolled.length, 1);
  assert.equal(enrolled[0].email, "asha@example.com");
  assert.equal(enrolled[0].batch_id, batchId);
  assert.match(enrolled[0].admission_number, /^SC-\d{4}-0001$/);
  const request = await requestFor("asha@example.com");
  assert.equal(request.status, "enrolled");
  assert.equal(request.razorpay_payment_id, "pay_1");
  assert.deepEqual(emails.map((e) => e.type), ["enrollment_confirmed"]);
  assert.match(emails[0].html, /token_hash=setup-token/);
  await assert.rejects(joining.createOrderForPayToken(token), /isn't valid/, "the payment link stops working");
});

flow("a payment report that isn't from Razorpay enrols nobody", async () => {
  const token = await payToken(await addBatch("Evening", "open", 5), "asha@example.com");
  const { orderId } = await joining.createOrderForPayToken(token);
  assert.equal(await sendWebhook(orderId, "pay_1", "wrong-secret"), 400);
  const fake = { razorpay_order_id: orderId, razorpay_payment_id: "pay_1", razorpay_signature: "0".repeat(64) };
  assert.equal((await payActions.confirmPaymentAction(token, fake)).ok, false);
  assert.equal((await requestFor("asha@example.com")).status, "approved");
  assert.equal((await enrolments()).length, 0);
});

flow("with approval, the emailed link pays, and the last seat can't be sold twice", async () => {
  const small = await addBatch("Small", "approval", 1);
  await addBatch("Roomy", "open", 3);
  await addBatch("Unlimited", "open", null);
  assert.equal((await join(small, "asha@example.com")).kind, "pending");
  assert.equal((await join(small, "dev@example.com")).kind, "pending");
  assert.equal((await enrolments()).length, 0);

  const admin = randomUUID();
  await database!.sql`insert into auth.users (id, email) values (${admin}, 'admin@example.com')`;
  await database!.sql`insert into profiles (id, role, full_name, email) values (${admin}, 'admin', 'Admin', 'admin@example.com')`;
  await joining.approveJoinRequest((await requestFor("asha@example.com")).id, admin);
  await assert.rejects(joining.approveJoinRequest((await requestFor("dev@example.com")).id, admin), /full/);

  const seats = async () => Object.fromEntries((await joining.listJoinableBatches()).map((b) => [b.name, b.seatsLeft]));
  assert.deepEqual(await seats(), { Small: 0, Roomy: 3, Unlimited: null });

  const link = emails.find((e) => e.type === "join_request_approved")!.html.match(/\/join\/pay\/([a-f0-9]{64})/)!;
  const { orderId } = await joining.createOrderForPayToken(link[1]);
  assert.equal(await sendWebhook(orderId, "pay_2"), 200);
  assert.deepEqual((await enrolments()).map((e) => e.email), ["asha@example.com"]);
  assert.deepEqual(await seats(), { Small: 0, Roomy: 3, Unlimited: null });
});

flow("if the account can't be made, the payment is kept, the team is told, and a retry finishes it", async () => {
  const token = await payToken(await addBatch("Evening", "open", 5), "asha@example.com");
  const { orderId } = await joining.createOrderForPayToken(token);
  authDown = true;
  await sendWebhook(orderId, "pay_3");
  const stuck = await requestFor("asha@example.com");
  assert.equal(stuck.status, "paid");
  assert.ok(stuck.provisioning_error);
  assert.deepEqual(emails.map((e) => [e.type, e.to]), [["payment_problem", "team@example.com"]]);

  authDown = false;
  await joining.enrollPaidRequest(stuck.id);
  assert.equal((await requestFor("asha@example.com")).status, "enrolled");
  assert.equal((await enrolments()).length, 1);
});

flow("CUET-UG only charges its own fee, and only for Class 12", async () => {
  const [batch] = await database!.sql`
    insert into batches (name, class_level, academic_year, join_mode, is_active, accepting_students)
    values ('CUET', 'class_12', '2026-27', 'open', true, true) returning id`;
  const input = {
    studentName: "Asha Rao", email: "cuet@example.com", phone: "9000000001", parentName: "Meera Rao", parentPhone: "9000000002",
    classLevel: "class_12" as const, track: "cuet_only" as const, planId: "cuet-only-yearly", batchId: batch.id as string,
  };
  const r = await joining.createJoinRequest(input);
  assert.equal(r.kind, "pay");
  await joining.createOrderForPayToken((r as { payToken: string }).payToken);
  assert.equal(orders[0].amount, 40000 * 100);
  assert.equal((await requestFor("cuet@example.com")).plan_name, "Class 12 · CUET-UG only · Yearly");
  await assert.rejects(joining.createJoinRequest({ ...input, classLevel: "class_11" }), /valid plan/);
});

async function addAdmin() {
  const id = randomUUID();
  await database!.sql`insert into auth.users (id, email) values (${id}, 'admin@example.com')`;
  await database!.sql`insert into profiles (id, role, full_name, email) values (${id}, 'admin', 'Admin', 'admin@example.com')`;
  return id;
}
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const place = async () => (await database!.sql`select id, student_profile_id, status, paid_until::text from enrollments`)[0];

flow("a student can renew a full batch online, and the time is added once to the end of the last plan", async () => {
  const { addMonths } = await import("./plans");
  const batchId = await addBatch("Full", "open", 1);
  const { orderId } = await joining.createOrderForPayToken(await payToken(batchId, "asha@example.com"));
  await sendWebhook(orderId, "pay_1");
  const first = await place();
  assert.equal(first.paid_until, addMonths(today(), 1));

  await assert.rejects(renewals.startRenewal(randomUUID(), first.id, "11-std-quarterly"), /not in that batch/);
  await assert.rejects(renewals.startRenewal(first.student_profile_id, first.id, "12-std-monthly"), /Choose a plan/);
  await renewals.startRenewal(first.student_profile_id, first.id, "11-std-monthly");
  const token = await renewals.startRenewal(first.student_profile_id, first.id, "11-std-quarterly");
  assert.equal((await database!.sql`select 1 from join_requests where is_renewal`).length, 1, "changing the plan reuses the open renewal");
  assert.equal((await joining.listJoinableBatches())[0].seatsLeft, 0);

  const renewal = await joining.createOrderForPayToken(token);
  await Promise.all([sendWebhook(renewal.orderId, "pay_2"), sendWebhook(renewal.orderId, "pay_2")]);
  assert.equal((await place()).paid_until, addMonths(first.paid_until, 3));
  assert.deepEqual(emails.map((e) => e.type), ["enrollment_confirmed", "renewal_confirmed"]);
});

flow("a student who paid directly is added with what they paid, and their payment link stops working", async () => {
  const { addMonths } = await import("./plans");
  const admin = await addAdmin();
  const batchId = await addBatch("Evening", "approval", 1);
  await join(batchId, "asha@example.com");
  const request = await requestFor("asha@example.com");
  await joining.approveJoinRequest(request.id, admin);
  const token = emails.find((e) => e.type === "join_request_approved")!.html.match(/\/join\/pay\/([a-f0-9]{64})/)![1];
  const { orderId } = await joining.createOrderForPayToken(token);

  const student = { studentName: "Asha Rao", email: "Asha@example.com", phone: "9000000001", parentName: "Meera Rao", parentPhone: "9000000002", parentEmail: null, batchId };
  const pay = { planId: "11-std-yearly", amountInr: 25000, method: "upi" as const, reference: "UTR1", paidOn: today() };
  await assert.rejects(renewals.addPaidStudent(student, { ...pay, paidOn: "2999-01-01" }, admin, request.id), /future/);
  await renewals.addPaidStudent(student, pay, admin, request.id);
  const paid = await requestFor("asha@example.com");
  assert.deepEqual([paid.status, paid.amount_inr, paid.payment_method], ["enrolled", 25000, "upi"]);
  assert.equal((await place()).paid_until, addMonths(today(), 12));
  await assert.rejects(joining.createOrderForPayToken(token), /isn't valid/);
  await assert.rejects(renewals.addPaidStudent(student, pay, admin), /already in that batch/);
  await assert.rejects(renewals.addPaidStudent({ ...student, email: "dev@example.com" }, pay, admin), /full/);

  emails = [];
  await sendWebhook(orderId, "pay_late");
  assert.deepEqual(emails.map((e) => e.type), ["payment_problem"], "an online payment on top of the direct one is flagged");

  await renewals.recordRenewal((await place()).id, { ...pay, planId: "11-std-monthly", amountInr: 3000 }, admin);
  assert.equal((await place()).paid_until, addMonths(today(), 13));
});

flow("fees due lists late, soon and undated students, and leaves out the rest", async () => {
  const { orderId } = await joining.createOrderForPayToken(await payToken(await addBatch("Evening", "open", 5), "asha@example.com"));
  await sendWebhook(orderId, "pay_1");
  const counts = async () => Object.values(await renewals.feesDue()).map((r) => r.length);
  const due = (d: string | null) => database!.sql`update enrollments set paid_until = ${d}`;
  assert.deepEqual(await counts(), [0, 0, 0]);
  await due("2020-01-01");
  assert.deepEqual(await counts(), [1, 0, 0]);
  await due(today());
  assert.deepEqual(await counts(), [0, 1, 0]);
  await due(null);
  assert.deepEqual(await counts(), [0, 0, 1]);
});

flow("a declined request can be reopened, unless the student has asked again", async () => {
  const batchId = await addBatch("Evening", "approval", 5);
  await join(batchId, "asha@example.com");
  const { id } = await requestFor("asha@example.com");
  await joining.declineJoinRequest(id, "Full");
  await joining.reopenJoinRequest(id);
  assert.equal((await requestFor("asha@example.com")).status, "pending");
  await joining.declineJoinRequest(id, null);
  await join(batchId, "asha@example.com");
  await assert.rejects(joining.reopenJoinRequest(id), /newer request/);
});

flow("a refund comes off the totals and can't be more than was paid", async () => {
  const { orderId } = await joining.createOrderForPayToken(await payToken(await addBatch("Evening", "open", 5), "asha@example.com"));
  await sendWebhook(orderId, "pay_1");
  const { paymentsByMonth, recordRefund } = await import("./payments");
  const { id, amount_inr: amount } = await requestFor("asha@example.com");
  await assert.rejects(recordRefund(id, amount + 1, null), /can't be more/);
  await recordRefund(id, 500, "left early");
  assert.equal((await paymentsByMonth())[0].amountInr, amount - 500);
  await recordRefund(id, 0, null);
  assert.equal((await paymentsByMonth())[0].amountInr, amount);
});

flow("nobody can pay for a batch that has been closed", async () => {
  const batchId = await addBatch("Evening", "open", 5);
  const token = await payToken(batchId, "asha@example.com");
  await database!.sql`update batches set is_active = false where id = ${batchId}`;
  await assert.rejects(joining.createOrderForPayToken(token), /expired/);
});
