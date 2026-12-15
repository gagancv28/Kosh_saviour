const { createGateway } = require("../../preview/razorpay.cjs");
const gateway = createGateway(
  process.env.KOSH_TEST_KEY_ID,
  process.env.KOSH_TEST_SECRET,
  fetch,
  true,
);
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const action = req.query.action;
  if (
    req.method !== "POST" ||
    !["order", "verify"].includes(action) ||
    !req.headers["content-type"]?.startsWith("application/json") ||
    JSON.stringify(req.body ?? {}).length > 4096
  ) {
    return res.status(400).json({ ok: false });
  }
  try {
    return res.status(200).json(await gateway("/" + action, req.body));
  } catch {
    return res.status(400).json({ ok: false });
  }
};
