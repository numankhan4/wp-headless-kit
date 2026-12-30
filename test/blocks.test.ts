import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBlocks, passthroughHtml, renderBlocks, renderImage } from "../src/index.js";
import type { ParsedBlock } from "../src/index.js";

test("renderImage outputs lazy img with dimensions and escaped alt", () => {
  const html = `<!-- wp:image {"width":640,"height":480} -->
<figure class="wp-block-image"><img src="/a.jpg?x=1&amp;y=2" alt="A &quot;<b>&quot; &amp; c"/></figure>
<!-- /wp:image -->`;
  const [out] = renderBlocks(parseBlocks(html), { renderers: { "core/image": renderImage }, fallback: passthroughHtml });
  assert.equal(
    out,
    '<img src="/a.jpg?x=1&amp;y=2" alt="A &quot;&lt;b&gt;&quot; &amp; c" width="640" height="480" loading="lazy">',
  );
});

test("renderImage drops javascript: URLs and escapes attribute breakouts", () => {
  const bad: ParsedBlock = {
    blockName: "core/image",
    attrs: { url: "javascript:alert(1)" },
    innerBlocks: [],
    innerHTML: "",
    innerContent: [],
  };
  assert.equal(renderImage(bad, [], "k"), "");
  const q = { ...bad, attrs: { url: "https://x/a.png", alt: '" onerror="x', width: "10px" } };
  assert.equal(
    renderImage(q, [], "k"),
    '<img src="https://x/a.png" alt="&quot; onerror=&quot;x" width="10" loading="lazy">',
  );
});

const doc = `<!-- wp:heading {"level":2} -->
<h2>Title</h2>
<!-- /wp:heading -->

<!-- wp:columns -->
<div class="wp-block-columns"><!-- wp:column -->
<div class="wp-block-column"><!-- wp:paragraph -->
<p>Left</p>
<!-- /wp:paragraph --></div>
<!-- /wp:column --></div>
<!-- /wp:columns -->

<!-- wp:acme/cta {"href":"/contact"} /-->
<p>freeform</p>`;

test("parseBlocks builds a nested tree with attrs and namespaces", () => {
  const blocks = parseBlocks(doc);
  assert.deepEqual(
    blocks.map((b) => b.blockName),
    ["core/heading", "core/columns", "acme/cta", null],
  );
  assert.deepEqual(blocks[0]!.attrs, { level: 2 });
  assert.equal(blocks[1]!.innerBlocks[0]!.blockName, "core/column");
  assert.equal(blocks[1]!.innerBlocks[0]!.innerBlocks[0]!.blockName, "core/paragraph");
  assert.deepEqual(blocks[2]!.attrs, { href: "/contact" });
  assert.equal(blocks[3]!.innerHTML.trim(), "<p>freeform</p>");
});

test("passthroughHtml keeps inner blocks inside their wrapper markup", () => {
  const html = renderBlocks(parseBlocks(doc), { renderers: {}, fallback: passthroughHtml }).join("");
  assert.match(
    html,
    /<div class="wp-block-columns">\s*<div class="wp-block-column">\s*<p>Left<\/p>\s*<\/div>\s*<\/div>/,
  );
  const columns = parseBlocks(doc)[1]!;
  assert.deepEqual(
    columns.innerContent.map((c) => (c === null ? null : "html")),
    ["html", null, "html"],
  );
});

test("parseBlocks tolerates invalid JSON attributes", () => {
  const [block] = parseBlocks(`<!-- wp:image {bad json} /-->`);
  assert.equal(block?.blockName, "core/image");
  assert.deepEqual(block?.attrs, {});
});

test("renderBlocks applies custom renderers and falls back to passthrough", () => {
  const html = renderBlocks(parseBlocks(doc), {
    renderers: { "acme/cta": (b) => `<a href="${String(b.attrs.href)}">CTA</a>` },
    fallback: passthroughHtml,
  }).join("");
  assert.match(html, /<h2>Title<\/h2>/);
  assert.match(html, /<p>Left<\/p>/);
  assert.match(html, /<a href="\/contact">CTA<\/a>/);
});

test("extractToc returns headings and adds unique slug ids", async () => {
  const { extractToc } = await import("../src/index.js");
  const blocks = parseBlocks(`<!-- wp:heading -->
<h2>Hello &amp; World</h2>
<!-- /wp:heading -->
<!-- wp:heading {"level":3} -->
<h3>Hello &amp; World</h3>
<!-- /wp:heading -->
<!-- wp:heading {"anchor":"intro"} -->
<h2 id="intro">Intro</h2>
<!-- /wp:heading -->
<!-- wp:paragraph --><p>x</p><!-- /wp:paragraph -->`);
  const toc = extractToc(blocks);
  assert.deepEqual(toc, [
    { level: 2, text: "Hello & World", id: "hello-world" },
    { level: 3, text: "Hello & World", id: "hello-world-2" },
    { level: 2, text: "Intro", id: "intro" },
  ]);
  const h = blocks.filter((b) => b.blockName === "core/heading");
  assert.match(h[0]!.innerHTML, /<h2 id="hello-world">/);
  assert.equal(h[1]!.attrs.anchor, "hello-world-2");
  assert.deepEqual(extractToc(blocks), toc);
});

test("renderGallery wraps image children in a figure grid with escaped captions", async () => {
  const { renderGallery } = await import("../src/index.js");
  const html = `<!-- wp:gallery {"columns":2} --><figure class="wp-block-gallery"><!-- wp:image -->
<figure class="wp-block-image"><img src="/a.jpg" alt="a"/><figcaption>Hi &lt;b&gt; <em>x</em></figcaption></figure>
<!-- /wp:image --><!-- wp:image -->
<figure class="wp-block-image"><img src="javascript:alert(1)" alt="b"/></figure>
<!-- /wp:image --></figure><!-- /wp:gallery -->`;
  const [out] = renderBlocks(parseBlocks(html), {
    renderers: { "core/gallery": renderGallery, "core/image": renderImage },
    fallback: passthroughHtml,
  });
  assert.equal(
    out,
    `<figure class="wp-block-gallery" style="--gallery-columns:2"><figure class="wp-block-gallery-item"><img src="/a.jpg" alt="a" loading="lazy"><figcaption>Hi &lt;b&gt; x</figcaption></figure></figure>`,
  );
});

import { renderEmbed } from "../src/index.js";

test("renderEmbed renders YouTube/Vimeo as thumbnail links and falls back otherwise", () => {
  const mk = (url: string) =>
    parseBlocks(`<!-- wp:embed {"url":"${url}"} -->\n<figure>saved</figure>\n<!-- /wp:embed -->`);
  const opts = { renderers: { "core/embed": renderEmbed }, fallback: passthroughHtml };
  const yt = renderBlocks(mk("https://youtu.be/dQw4w9WgXcQ"), opts)[0]!;
  assert.match(yt, /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg/);
  assert.ok(!yt.includes("<iframe"));
  assert.match(renderBlocks(mk("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), opts)[0]!, /watch\?v=dQw4w9WgXcQ/);
  assert.match(renderBlocks(mk("https://vimeo.com/123456"), opts)[0]!, /vimeo\.com\/123456/);
  assert.match(renderBlocks(mk("https://example.com/x"), opts)[0]!, /saved/);
});
