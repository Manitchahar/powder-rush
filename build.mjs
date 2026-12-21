import { build } from "esbuild";
import { readFileSync as read, writeFileSync } from "node:fs";
const data = (path, mime = "image/webp") =>
  "data:" + mime + ";base64," + read(path).toString("base64");
const result = await build({
  entryPoints: ["main.js"],
  bundle: true,
  minify: true,
  write: false,
  define: {
    SAND: JSON.stringify(data("art/sand.webp")),
    OCEAN: JSON.stringify(data("art/sea.webp")),
    SKY: JSON.stringify(data("art/sky.webp")),
    TEST: process.argv.includes("--test") ? "true" : "false",
  },
});
writeFileSync(
  process.argv.includes("--test") ? "test.html" : "index.html",
  read("shell.html", "utf8")
    .replace(
      "</body>",
      () =>
        "<\x21--\n" +
        ["three", "@fontsource/lilita-one"]
          .map((lib) => read("node_modules/" + lib + "/LICENSE", "utf8"))
          .join("\n") +
        "\n-->\n</body>",
    )
    .replace(
      "FONT",
      data(
        "node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2",
        "font/woff2",
      ),
    )
    .replace("LOGO", data("art/logo.webp"))
    .replace(
      "<script>GAME",
      () =>
        "<script>" +
        result.outputFiles[0].text.replaceAll("</script", "<\\/script"),
    ),
);