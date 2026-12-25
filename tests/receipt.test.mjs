import test from "node:test";
import assert from "node:assert/strict";
import {
  escapeHtml,
  formatReceiptDate,
  receiptFigures,
  receiptFileName,
  receiptId,
  renderReceiptHtml,
} from "../src/lib/receipt.ts";

const basePayout = {
  id: 1,
  platformId: "acme-ai",
  paidAt: "2026-05-02 10:00:00",
  amountUsdCents: 10000,
  settledInrPaise: 815850,
  grossAmount: 10000,
  feeAmount: 200,
  fxRate: 83.25,
  netInr: 815850,
};

test("receipt ID formatting uses payout id and YYYYMMDD date", () => {
  assert.equal(receiptId({ id: 42, paidAt: "2026-05-02 10:00:00" }), "VTG-42-20260502");
  assert.equal(receiptId({ id: 8, paidAt: "2026-01-31T23:59:59Z" }), "VTG-8-20260131");
  assert.equal(receiptId({ id: 7, paidAt: "not-a-date" }), "VTG-7-00000000");
  assert.equal(receiptId({ id: Number.NaN, paidAt: "2026-05-02" }), "VTG-0-20260502");
  assert.equal(receiptFileName({ id: 42, paidAt: "2026-05-02" }), "VTG-42-20260502.html");
  assert.equal(formatReceiptDate("2026-05-02 10:00:00"), "May 2, 2026");
  assert.equal(formatReceiptDate("bad"), "—");
});

test("HTML escaping neutralizes XSS payloads in platform, notes and sender fields", () => {
  assert.equal(
    escapeHtml(`<script>alert("x")</script> & 'quoted'`),
    "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;"
  );
  const html = renderReceiptHtml(
    {
      ...basePayout,
      platformId: `"><script>alert(1)</script>`,
      notes: `<img src=x onerror="alert(2)"> & 'note'`,
    },
    {
      name: `<b onmouseover=alert(3)>Eve</b>`,
      contact: `eve@example.com</div><script>alert(4)</script>`,
      reference: `"><svg onload=alert(5)>`,
    }
  );
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<svg"));
  assert.ok(!html.includes("<b onmouseover"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;"));
  assert.ok(html.includes("&lt;b onmouseover=alert(3)&gt;Eve&lt;/b&gt;"));
  assert.ok(html.includes("&lt;svg onload=alert(5)&gt;"));
  assert.ok(html.includes("&amp; &#39;note&#39;"));
});

test("USD payout renders gross, fee, FX snapshot and net INR line items", () => {
  const html = renderReceiptHtml(basePayout, {
    name: "Alex Freelancer",
    contact: "alex@example.com\nUPI: alex@upi",
    reference: "INV-2026-05",
  });
  assert.ok(html.includes("VTG-1-20260502"));
  assert.ok(html.includes("acme-ai"));
  assert.ok(html.includes("Alex Freelancer"));
  assert.ok(html.includes("alex@example.com"));
  assert.ok(html.includes("INV-2026-05"));
  assert.ok(html.includes("Gross amount (USD)"));
  assert.ok(html.includes("$100.00"));
  assert.ok(html.includes("-$2.00"));
  assert.ok(html.includes("$98.00"));
  assert.ok(html.includes("1 USD = 83.25 INR"));
  assert.ok(html.includes("₹8158.50"));
  assert.ok(html.includes("@media print"));
  assert.ok(html.includes("@page"));
  assert.ok(html.includes("page-break-inside: avoid"));
  assert.ok(!html.includes("privacy-mask"), "exported receipt must stay unblurred");
  assert.ok(!html.includes("blur("), "exported receipt must not include a blur filter");
  const figures = receiptFigures(basePayout);
  assert.equal(figures.currency, "USD");
  assert.equal(figures.grossMinor, 10000);
  assert.equal(figures.feeMinor, 200);
  assert.equal(figures.netMinor, 9800);
  assert.equal(figures.netInrMinor, 815850);
  assert.equal(figures.fxLabel, "1 USD = 83.25 INR");
});

test("INR-only payout renders INR gross, fee and net without USD or FX rows", () => {
  const payout = {
    id: 9,
    platformId: "local-client",
    paidAt: "2026-06-01",
    amountUsdCents: 0,
    settledInrPaise: 500000,
    feeAmount: 2500,
    netInr: 497500,
    currency: "INR",
    notes: "UPI ref 123",
  };
  const html = renderReceiptHtml(payout, { name: "Local Studio" });
  assert.ok(html.includes("VTG-9-20260601"));
  assert.ok(html.includes("Gross amount (INR)"));
  assert.ok(html.includes("₹5000.00"));
  assert.ok(html.includes("-₹25.00"));
  assert.ok(html.includes("₹4975.00"));
  assert.ok(html.includes("Not applicable (INR payout)"));
  assert.ok(html.includes("UPI ref 123"));
  assert.ok(!html.includes("$"));
  assert.ok(!html.includes("FX rate snapshot"));

  const figures = receiptFigures(payout);
  assert.equal(figures.currency, "INR");
  assert.equal(figures.grossMinor, 500000);
  assert.equal(figures.feeMinor, 2500);
  assert.equal(figures.netMinor, 497500);
  assert.equal(figures.fxLabel, null);

  // Inference also works when only INR amounts are present.
  const inferred = receiptFigures({ ...payout, currency: undefined });
  assert.equal(inferred.currency, "INR");
});

test("receipt without sender details contains no hardcoded personal info", () => {
  const html = renderReceiptHtml(basePayout);
  assert.ok(html.includes("Not provided"));
  assert.ok(!html.includes("@example.com"));
  assert.ok(!html.includes("mailto:"));
  assert.ok(html.includes("Billed to / Client"));
});
