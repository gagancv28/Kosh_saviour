const { createHmac, timingSafeEqual } = require("node:crypto");
function createGateway(key, secret, request = fetch) {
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
    const order = orders.get(razorpay_order_id);
    if (
      !order ||
      order.until < Date.now() ||
      order.amount !== amount ||
      !/^pay_[A-Za-z0-9]{6,64}$/.test(razorpay_payment_id) ||
      !/^\w{64}$/.test(razorpay_signature)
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
