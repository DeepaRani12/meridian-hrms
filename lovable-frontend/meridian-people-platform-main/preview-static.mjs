import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(".output/public");
const port = 4173;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
};

http
  .createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);

    let filePath = path.resolve(root, `.${pathname}`);

    // Prevent requests outside the public directory.
    if (!filePath.startsWith(root + path.sep) && filePath !== root) {
      res.writeHead(403);
      return res.end("Forbidden");
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }

    // SPA fallback only for browser page navigation.
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      const acceptsHtml = req.headers.accept?.includes("text/html");

      if (acceptsHtml) {
        filePath = path.join(root, "_shell.html");
      } else {
        console.error("Missing asset:", pathname);
        res.writeHead(404, {
          "Content-Type": "text/plain",
        });
        return res.end("File not found: " + pathname);
      }
    }

    if (!fs.existsSync(filePath)) {
      res.writeHead(404);
      return res.end("SPA shell not found");
    }

    const contentType =
      mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";

    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    });

    if (req.method === "HEAD") {
      return res.end();
    }

    fs.createReadStream(filePath).pipe(res);
  })
  .listen(port, () => {
    console.log(`Static preview: http://localhost:${port}`);
  });
