import test from "node:test";
import assert from "node:assert/strict";
import { getBrevoConfig, isPlaceholderEmail } from "./server";

test("isPlaceholderEmail rejects empty strings and @example.com placeholders", () => {
  assert.equal(isPlaceholderEmail(""), true);
  assert.equal(isPlaceholderEmail(undefined), true);
  assert.equal(isPlaceholderEmail("your-verified-sender@example.com"), true);
  assert.equal(isPlaceholderEmail("noreply@example.org"), true);
  assert.equal(isPlaceholderEmail("alerts@zkbrothers.uk"), false);
  assert.equal(isPlaceholderEmail("zkbrotherimportexport@gmail.com"), false);
});

test("getBrevoConfig ignores placeholder sender emails", () => {
  const prevSender = process.env.BREVO_SENDER_EMAIL;
  const prevKey = process.env.BREVO_API_KEY;
  try {
    process.env.BREVO_SENDER_EMAIL = "your-verified-sender@example.com";
    process.env.BREVO_API_KEY = "test-key";
    const cfg = getBrevoConfig();
    assert.equal(cfg.configured, true);
    assert.equal(cfg.senderIsPlaceholder, true);
    assert.equal(cfg.senderEmail, "");

    process.env.BREVO_SENDER_EMAIL = "compliance@zkbrothers.uk";
    const cfgReal = getBrevoConfig();
    assert.equal(cfgReal.senderIsPlaceholder, false);
    assert.equal(cfgReal.senderEmail, "compliance@zkbrothers.uk");
  } finally {
    if (prevSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = prevSender;
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
  }
});
