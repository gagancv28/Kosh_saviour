const { createGateway } = require("../../preview/razorpay.cjs");
const gateway = createGateway(
  process.env.KOSH_TEST_KEY_ID,
  process.env.KOSH_TEST_SECRET,
  fetch,
  true,
);
exports.handler = async (event) => {
  const response = (statusCode, data) => ({
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(data),
  });
  try {
    if (
      event.httpMethod !== "POST" ||
      !event.headers["content-type"]?.startsWith("application/json") ||
      event.body.length > 4096
    )
      throw Error();
    const result = await gateway(
      "/" + event.path.split("/").pop(),
      JSON.parse(event.body),
    );
    return response(200, result);
  } catch {
    return response(400, { ok: false });
  }
};
