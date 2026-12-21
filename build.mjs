import { build } from "esbuild";
import {
  copyFileSync,
  mkdirSync,
  readFileSync as read,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const isTest = process.argv.includes("--test");
const data = (p, mime = "image/webp") =>
  "data:" + mime + ";base64," + read(p).toString("base64");
const licenseComment = () =>
  "<!--\n" +
  ["three", "@fontsource/lilita-one"]
    .map((lib) => read("node_modules/" + lib + "/LICENSE", "utf8"))
    .join("\n") +
  "\n-->\n";
const fontFile =
  "node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2";
const shell = read("shell.html", "utf8");

// 1. Standalone single-file bundle (test.html or offline index.html).
const single = await build({
  entryPoints: ["main.js"],
  bundle: true,
  minify: true,
  write: false,
  define: {
    SAND: JSON.stringify(data("art/sand.webp")),
    OCEAN: JSON.stringify(data("art/sea.webp")),
    SKY: JSON.stringify(data("art/sky.webp")),
    SPLIT: "false",
    TEST: isTest ? "true" : "false",
  },
});
writeFileSync(
  isTest ? "test.html" : "index.html",
  shell
    .replace("</body>", () => licenseComment() + "</body>")
    .replace("FONT", data(fontFile, "font/woff2"))
    .replace("LOGO", data("art/logo.webp"))
    .replace(
      "<script>GAME",
      () =>
        "<script>" +
        single.outputFiles[0].text.replaceAll("</script", "<\\/script"),
    ),
);

if (isTest) process.exit(0);

// 2. Code-split web bundle in publish/ for fast CDN delivery.
rmSync("publish", { recursive: true, force: true });
mkdirSync("publish/assets", { recursive: true });

for (const name of ["logo.webp", "sky.webp", "sand.webp", "sea.webp"]) {
  copyFileSync(`art/${name}`, `publish/assets/${name}`);
}
copyFileSync(fontFile, "publish/assets/lilita.woff2");

const split = await build({
  entryPoints: ["main.js"],
  bundle: true,
  minify: true,
  format: "esm",
  splitting: true,
  metafile: true,
  outdir: "publish/assets",
  entryNames: "app-[hash]",
  chunkNames: "c-[hash]",
  define: {
    SAND: '"./assets/sand.webp"',
    OCEAN: '"./assets/sea.webp"',
    SKY: '"./assets/sky.webp"',
    SPLIT: "true",
    TEST: "false",
  },
});

const entryOut = Object.entries(split.metafile.outputs).find(
  ([, info]) => info.entryPoint === "main.js",
);
if (!entryOut) throw new Error("Missing main.js entry in split metafile.");
const [entryRel, entryInfo] = entryOut;
const entryName = path.basename(entryRel);
const preloadChunks = [
  entryName,
  ...entryInfo.imports
    .filter((imp) => imp.kind === "import-statement" && !imp.external)
    .map((imp) => path.basename(imp.path)),
];
const headHints = [
  '<link rel="preload" as="font" type="font/woff2" href="./assets/lilita.woff2" crossorigin>',
  '<link rel="preload" as="image" href="./assets/logo.webp">',
  '<link rel="preload" as="image" href="./assets/sky.webp" crossorigin>',
  ...[...new Set(preloadChunks)].map(
    (file) => `<link rel="modulepreload" href="./assets/${file}">`,
  ),
].join("");

writeFileSync(
  "publish/index.html",
  shell
    .replace("</head>", () => headHints + "</head>")
    .replace("</body>", () => licenseComment() + "</body>")
    .replace("FONT", "./assets/lilita.woff2")
    .replace("LOGO", "./assets/logo.webp")
    .replace(
      "<script>GAME",
      `<script type="module" src="./assets/${entryName}"></script>`,
    ),
);

writeFileSync(
  "publish/_headers",
  [
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/",
    "  Cache-Control: no-cache",
    "/index.html",
    "  Cache-Control: no-cache",
    "",
  ].join("\n"),
);
