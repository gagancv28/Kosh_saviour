const { createHmac, timingSafeEqual } = require("node:crypto");
function createGateway(key, secret, request = fetch, stateless = false) {
  const sign = (id, amount, until) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(["kosh-order", id, amount, until]))
      .digest("hex");
  const orders = new Map();
  let nextOrder = 0;
  return async function gateway(path, data) {
    if (!/^rzp_test_[A-Za-z0-9]{10,32}$/.test(key || "") || !secret)
      throw Error("Unavailable");
    if (path === "/order") {
      const { keyId, amount } = data;
      if (
        keyId !== key ||
        !Number.isSafeInteger(amount) ||
        amount < 100 ||
        amount > 9999999900 ||
        Date.now() < nextOrder
      )
        throw Error("Invalid order");
      nextOrder = Date.now() + 2000;
      for (const [id, value] of orders)
        if (value.until < Date.now()) orders.delete(id);
      const response = await request("https://api.razorpay.com/v1/orders", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization:
            "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ amount, currency: "INR" }),
      });
      if (!response.ok) throw Error("Order failed");
      const order = await response.json();
      if (
        !/^order_[a-zA-Z0-9]+$/.test(order.id) ||
        order.amount !== amount ||
        order.currency !== "INR"
      )
        throw Error("Invalid order");
      const until = Date.now() + 30 * 60000;
      if (stateless)
        return {
          id: order.id,
          amount,
          proof: { until, mac: sign(order.id, amount, until) },
        };
      orders.set(order.id, {
        id: order.id,
        amount,
        until: Date.now() + 30 * 60000,
      });
      return { id: order.id, amount };
    }
    if (path !== "/verify") throw Error("Invalid route");
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      amount,
    } = data;
    let order = orders.get(razorpay_order_id);
    if (stateless) {
      const proof = data.proof;
      if (
        !Number.isSafeInteger(proof?.until) ||
        !Number.isSafeInteger(amount) ||
        typeof razorpay_order_id !== "string" ||
        !/^order_[a-zA-Z0-9]+$/.test(razorpay_order_id) ||
        typeof proof.mac !== "string" ||
        !/^([a-f0-9]{64})$/.test(proof.mac) ||
        !timingSafeEqual(
          Buffer.from(proof.mac),
          Buffer.from(sign(razorpay_order_id, amount, proof.until)),
        )
      )
        return { ok: false };
      order = { id: razorpay_order_id, amount, until: proof.until };
    }
    if (
      !order ||
      order.until < Date.now() ||
      order.amount !== amount ||
      typeof razorpay_payment_id !== "string" ||
      !/^pay_[A-Za-z0-9]{6,64}$/.test(razorpay_payment_id) ||
      typeof razorpay_signature !== "string" ||
      !/^[a-f0-9]{64}$/.test(razorpay_signature)
    )
      return { ok: false };
    const expected = createHmac("sha256", secret)
      .update(order.id + "|" + razorpay_payment_id)
      .digest("hex");
    if (
      !timingSafeEqual(Buffer.from(expected), Buffer.from(razorpay_signature))
    )
      return { ok: false };
    orders.delete(order.id);
    return { ok: true };
  };
}
module.exports = { createGateway };
