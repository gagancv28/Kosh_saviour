const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const standalone = process.argv.includes("--dist");
const root = path.resolve(__dirname, standalone ? "../dist" : "../web-dist");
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
http
  .createServer(async (req, res) => {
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
  .listen(standalone ? 4175 : 4173, "127.0.0.1");
