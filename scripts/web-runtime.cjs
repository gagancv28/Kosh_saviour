const fs = require("node:fs");
fs.mkdirSync("public", { recursive: true });
fs.copyFileSync(require.resolve("sql.js/dist/sql-asm.js"), "public/sql-asm.js");
