const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const standalone=process.argv.includes('--dist')
const root = path.resolve(
  __dirname,
  standalone?'../dist':process.env.KOSH_TEST_SECRET ? "../test-dist" : "../web-dist",
);
const files = new Map();
for (const file of fs.readdirSync(root, { recursive: true })) {
  const full = path.join(root, file);
  if (fs.statSync(full).isFile())
    files.set("/" + file.replaceAll("\\", "/"), full);
}
files.set("/", files.get("/index.html"));
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".ttf": "font/ttf",
  ".css": "text/css",
  ".png": "image/png",
};
const local = !!process.env.KOSH_TEST_SECRET;
const gateway = require("./razorpay.cjs").createGateway(
  process.env.KOSH_TEST_KEY_ID,
  process.env.KOSH_TEST_SECRET,
);
delete process.env.KOSH_TEST_SECRET;
http
  .createServer(async (req, res) => {
    if (req.url.startsWith("/api/razorpay/")) {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      try {
        if (
          !local ||
          req.method !== "POST" ||
          !["localhost:4174", "127.0.0.1:4174"].includes(req.headers.host) ||
          (req.headers.origin &&
            req.headers.origin !== "http://" + req.headers.host) ||
          req.headers["content-type"] !== "application/json"
        )
          throw Error();
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4096) throw Error();
        }
        const result = await gateway(
          req.url.slice("/api/razorpay".length),
          JSON.parse(body),
        );
        return res.end(JSON.stringify(result));
      } catch {
        res.statusCode = 400;
        return res.end('{"ok":false}');
      }
    }
    const file = files.get(req.url.split("?")[0]);
    if (!file) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    fs.createReadStream(file).pipe(res);
  })
  .listen(standalone?4175:local ? 4174 : 4173, "127.0.0.1");
