import test from "node:test";
import assert from "node:assert/strict";
import { sendSms, SMS_TYPE, checkSmsDelivery } from "../src/lib/sms.js";

const phone = "+260970000000";
const accepted = { OperationCode: 0, Status: "Success", MessageId: 123, DlrStatus: null };
process.env.AFRICALA_API_TOKEN = "test-only";
delete process.env.SMS_SENDER_ID;

test("transactional SMS and OTP use the documented JSON array and distinct types", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api2.smsala.com/SendSmsV2");
    assert.equal(opts.method, "POST");
    calls.push(JSON.parse(opts.body)[0]);
    return Response.json([accepted]);
  });
  const result = await sendSms(phone, "Test");
  assert.equal(result.ok, true);
  assert.equal(result.delivered, false);
  assert.equal(result.messageId, "123");
  await sendSms(phone, "Code", SMS_TYPE.otp);
  assert.deepEqual(calls.map(c => c.messageType), ["2", "3"]);
  assert.equal(calls[0].sourceAddress, "ZCSIF");
  assert.equal(calls[0].destinationAddress, "260970000000");
});

test("reject malformed responses, failed delivery, API errors and network failures", async t => {
  const replies = [new Response("invalid"), Response.json([]), Response.json([accepted], { status: 403 }),
    ...[{ OperationCode: 4 }, { Status: "Failed" }, { MessageId: null }, { DlrStatus: "Rejected" },
      { DestinationAddress: "260970000001" }].map(change => Response.json([{ ...accepted, ...change }]))];
  t.mock.method(globalThis, "fetch", async () => {
    if (!replies.length) throw new Error("network failure");
    return replies.shift();
  });
  while (replies.length) assert.equal((await sendSms(phone, "Test")).ok, false);
  assert.equal((await sendSms(phone, "Test")).ok, false);
});

test("delivery lookup checks the requested message and distinguishes pending from delivered", async t => {
  let DlrStatus = "Accepted";
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api2.smsala.com/Dlr/GetDetails");
    assert.equal(JSON.parse(opts.body).messageId, 123);
    return Response.json({ IsSuccess: true, ErrorCode: 0, ReturnData: [{ MessageId: 123, DlrStatus }] });
  });
  assert.equal(await checkSmsDelivery("123"), "Unconfirmed");
  DlrStatus = "Delivered";
  assert.equal(await checkSmsDelivery("123"), "Delivered");
  DlrStatus = "Undeliverable";
  assert.equal(await checkSmsDelivery("123"), "Failed");
});

test("19-digit IDs survive submission, numeric POST and exact delivery matching", async t => {
  const id = "2026121008275965679";
  let returned = id;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.endsWith("/SendSmsV2")) {
      return new Response(`[{"Status":"Success","OperationCode":0,"MessageId":${id}}]`);
    }
    assert.equal(opts.body, `{"apiToken":"test-only","messageId":${id}}`);
    return new Response(`{"IsSuccess":true,"ErrorCode":0,"ReturnData":[{"MessageId":${returned},"DlrStatus":"Delivered"}]}`);
  });
  const sent = await sendSms(phone, "Test");
  assert.equal(sent.messageId, id);
  assert.equal(await checkSmsDelivery(sent.messageId), "Delivered");
  returned = '"2026121008275965679"';
  assert.equal(await checkSmsDelivery(id), "Delivered");
  returned = "2026121008275965678";
  await assert.rejects(checkSmsDelivery(id), /No matching message ID/);
  await assert.rejects(checkSmsDelivery(Number(id)), /exact numeric/);
  await assert.rejects(checkSmsDelivery('123,"extra":1'), /exact numeric/);
});

test("empty reports and provider errors are distinct and safe to display", async t => {
  let data = { IsSuccess: true, ErrorCode: 0, ReturnData: [] };
  t.mock.method(globalThis, "fetch", async () => Response.json(data));
  assert.match(await checkSmsDelivery("123"), /No report yet/);
  data = { IsSuccess: false, ErrorCode: 4, ErrorDescription: "private data" };
  await assert.rejects(checkSmsDelivery("123"), { message: "Report request unconfirmed (HTTP 200, provider code 4)." });
});
