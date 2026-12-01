import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../room-entry.js", import.meta.url), "utf8");

function functionBody(functionName, nextFunctionName) {
  const start = source.indexOf(`async function ${functionName}`);
  const end = source.indexOf(`async function ${nextFunctionName}`, start + 1);
  assert.notEqual(start, -1, `${functionName} must exist`);
  assert.notEqual(end, -1, `${nextFunctionName} must follow ${functionName}`);
  return source.slice(start, end);
}

test("paid flow reserves a seat before approval or payment wallet transactions", () => {
  const continueBody = functionBody("continueToPayment", "refreshPaymentReadiness");
  const approveBody = functionBody("approvePayment", "payTicket");
  const payBody = functionBody("payTicket", "readTokenBalance");

  assert.ok(continueBody.indexOf("await ensurePaymentReservation") < continueBody.indexOf("await approvePayment"));
  assert.ok(approveBody.indexOf("await ensurePaymentReservation") < approveBody.indexOf("await sendWalletTransaction"));
  assert.ok(payBody.indexOf("await ensurePaymentReservation") < payBody.indexOf("await sendWalletTransaction"));
});

test("verification and recovery carry the persisted reservation binding", () => {
  const verifyBody = functionBody("verifyManualPayment", "recoverPayment");
  const recoverBody = functionBody("recoverPayment", "postPaymentReservation");
  const reservationBody = functionBody("postPaymentReservation", "postPaymentVerify");
  const postVerifyBody = functionBody("postPaymentVerify", "postPaymentRecover");
  const postRecoverBody = source.slice(
    source.indexOf("async function postPaymentRecover"),
    source.indexOf("function handleUnrecoveredPayment"),
  );

  assert.match(verifyBody, /reservationId: paymentReservationId/);
  assert.match(recoverBody, /reservationId: paymentReservationId/);
  assert.match(reservationBody, /\/payments\/reservations/);
  assert.match(postVerifyBody, /reservationId === null \? \{\} : \{ reservationId \}/);
  assert.match(postRecoverBody, /reservationId === null \? \{\} : \{ reservationId \}/);
});

test("local payment drafts retain and restore the reservation id", () => {
  assert.match(source, /paymentReservationId = typeof storedPayment\.reservationId/);
  assert.match(source, /txHash,\s+reservationId: paymentReservationId,\s+verifiedPayment: null/);
  assert.match(source, /paymentReservationId = null;\s+paymentTxHashInput\.value = "";/);
});

test("room roster uses authoritative anonymized seat assignments", () => {
  assert.match(source, /\/payments\/reservations\/roster/);
  assert.match(source, /candidate\.seatIndex === index - 1/);
  assert.match(source, /assignedSeat\.status === "paid"/);
  assert.doesNotMatch(source, /if \(index === 1\) \{\s+seat\.dataset\.state = "host"/);
});

test("happy path retries pending verification and resumes saved payments", () => {
  const payBody = functionBody("payTicket", "readTokenBalance");
  const retryBody = source.slice(
    source.indexOf("async function verifyPaymentWithRetry"),
    source.indexOf("function maybeResumeStoredPaymentVerification"),
  );
  const resumeBody = source.slice(
    source.indexOf("function maybeResumeStoredPaymentVerification"),
    source.indexOf("async function recoverPayment"),
  );

  assert.match(payBody, /verifyManualPayment\(\{ retryPending: true \}\)/);
  assert.match(retryBody, /payment_not_confirmed/);
  assert.match(retryBody, /PaymentVerificationRetryDelayMilliseconds/);
  assert.match(resumeBody, /verifyManualPayment\(\{ retryPending: true \}\)/);
  assert.match(source, /renderAdmissionState\(\);\s+maybeResumeStoredPaymentVerification\(\);\s+}\s+\nfunction renderAdmissionState/);
});

test("paid flow preserves affiliate attribution across navigation", () => {
  const captureBody = source.slice(
    source.indexOf("function captureAffiliateReferrer"),
    source.indexOf("function paymentReferrerAddress"),
  );
  const inviteBody = source.slice(
    source.indexOf("function buildInviteUrl"),
    source.indexOf("function normalizedAffiliateAddress"),
  );

  assert.match(source, /const AffiliateReferrerStorageKey = "evanopolis\.affiliateReferrer"/);
  assert.match(captureBody, /window\.localStorage\.setItem\(AffiliateReferrerStorageKey, incomingAddress\)/);
  assert.ok(captureBody.indexOf("incomingAddress") < captureBody.indexOf("window.localStorage.getItem"));
  assert.match(inviteBody, /activeRoom\?\.creator_referrer_address \?\? activeRoom\?\.created_by/);
  assert.match(inviteBody, /const inviteReferrer = creatorReferrer \?\? affiliateReferrer/);
  assert.match(inviteBody, /inviteParams\.set\("referrer", inviteReferrer\)/);
});

test("payment submits the attributed referrer and rejects self-referral", () => {
  const payBody = functionBody("payTicket", "readTokenBalance");
  const referrerBody = source.slice(
    source.indexOf("function paymentReferrerAddress"),
    source.indexOf("function buildPaidLaunchUrl"),
  );

  assert.match(payBody, /paymentReferrerAddress\(authSession\.address\)/);
  assert.doesNotMatch(payBody, /BigInt\(activeRoom\.entry_fee_amount\),\s+ZeroAddress/);
  assert.match(referrerBody, /affiliateReferrer === payerAddress\.toLowerCase\(\)/);
  assert.match(referrerBody, /return ZeroAddress/);
});
