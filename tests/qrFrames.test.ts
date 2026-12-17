import { test } from "node:test";
import assert from "node:assert/strict";
import { centerCrop, decodeFrame } from "../src/services/qrFrames";
import { parseMerchantQr, samples } from "../src/services/merchantQr";
import { vaultRequest } from "../src/services/paymentRules";

test("Bank B QR round trips open and fixed requests with escaped labels", () => {
  for (const amount of [undefined, 190.5]) {
    const uri = vaultRequest("vault@bank", "Savings & fees", amount);
    assert.equal(
      uri,
      "upi://pay?pa=vault%40bank&pn=Savings%20%26%20fees&cu=INR" +
        (amount ? "&am=190.50" : "") +
        "&tn=Kosh%20Vault",
    );
    const q = parseMerchantQr(fixture(uri, 0, 255, 5, false)!);
    assert.equal(q.amount, amount ? "190.50" : "");
    assert.equal(q.payee, "vault@bank");
    assert.equal(q.name, "Savings & fees");
  }
  assert.throws(() => vaultRequest("bad@bank&am=99", "Vault"));
  assert.throws(() => vaultRequest("valid@bank", "Vault", -10));
});

const QRCode = require("qrcode-terminal/vendor/QRCode");
const levels = require("qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel");

function fixture(
  payload: string,
  black: number,
  white: number,
  scale: number,
  blur: boolean,
) {
  const qr = new QRCode(-1, levels.M);
  qr.addData(payload);
  qr.make();
  const n = qr.getModuleCount();
  const size = (n + 8) * scale;
  const rgba = new Uint8ClampedArray(size * size * 4);
  function pixel(x: number, y: number) {
    const r = Math.floor(y / scale) - 4,
      c = Math.floor(x / scale) - 4;
    return r >= 0 && r < n && c >= 0 && c < n && qr.isDark(r, c)
      ? black
      : white;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const v = blur
        ? (4 * pixel(x, y) +
            pixel(x - 1, y) +
            pixel(x + 1, y) +
            pixel(x, y - 1) +
            pixel(x, y + 1)) /
          8
        : pixel(x, y);
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
      rgba[i + 3] = 255;
    }
  }
  return decodeFrame(rgba, size, size);
}

test("center 70% crop stays in bounds in landscape and portrait", () => {
  assert.deepEqual(centerCrop(640, 480), {
    originX: 96,
    originY: 72,
    width: 448,
    height: 336,
  });
  assert.deepEqual(centerCrop(480, 640), {
    originX: 72,
    originY: 96,
    width: 336,
    height: 448,
  });
});
test("dim low-resolution pharmacy QR fills essential merchant fields", () => {
  const raw = fixture(samples[0][1], 12, 30, 3, true);
  assert.deepEqual(parseMerchantQr(raw!), {
    payee: "apollo.meds@icici",
    name: "Apollo Pharmacy",
    mc: "5912",
    amount: "480",
    index: 0,
  });
});
test("inverted and blurred delivery QR fills non-essential merchant fields", () => {
  const raw = fixture(samples[1][1], 245, 184, 4, true);
  assert.deepEqual(parseMerchantQr(raw!), {
    payee: "swiggy@axisbank",
    name: "Swiggy Late Night",
    mc: "5812",
    amount: "340",
    index: 3,
  });
});
test("blank frames and unrelated QR codes cannot populate payments", () => {
  assert.equal(
    decodeFrame(new Uint8ClampedArray(120 * 120 * 4), 120, 120),
    undefined,
  );
  const raw = fixture("https://example.org", 0, 255, 4, false);
  assert.equal(raw, "https://example.org");
  assert.throws(() => parseMerchantQr(raw!));
});
