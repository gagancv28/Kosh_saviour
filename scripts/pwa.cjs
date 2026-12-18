const fs = require("node:fs");
const file = "dist/index.html";
let html = fs.readFileSync(file, "utf8");
html = html.replace(
  /<link[^>]+rel="manifest"[^>]*>|<meta[^>]+name="theme-color"[^>]*>/gi,
  "",
);
fs.writeFileSync(
  file,
  html.replace(
    "</head>",
    '<link rel="manifest" href="/manifest.json"/><link rel="apple-touch-icon" href="/kosh-192.png"/><meta name="theme-color" content="#0F766E"/></head>',
  ),
);
