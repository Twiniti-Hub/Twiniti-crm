import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const landingRoot = fileURLToPath(new URL("..", import.meta.url));
const publicDir = path.join(landingRoot, "public");
const robotsPath = path.join(publicDir, "robots.txt");
const sitemapPath = path.join(publicDir, "sitemap.xml");
const productionOrigin = "https://loop.twiniti.ai";

const requiredAiUserAgents = [
  "GPTBot",
  "OAI-SearchBot",
  "Claude-Web",
  "Google-Extended",
  "Amazonbot",
  "anthropic-ai",
  "Bytespider",
  "CCBot",
  "Applebot-Extended"
] as const;

function parseRobotGroups(source: string): Array<{ userAgents: string[]; rules: string[] }> {
  const groups: Array<{ userAgents: string[]; rules: string[] }> = [];
  let current: { userAgents: string[]; rules: string[] } | null = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0]?.trim() ?? "";
    if (!line) {
      continue;
    }

    const separator = line.indexOf(":");
    assert.notEqual(separator, -1, `robots.txt line is not a field: ${rawLine}`);
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (field === "user-agent") {
      if (!current || current.rules.length > 0) {
        current = { userAgents: [], rules: [] };
        groups.push(current);
      }
      current.userAgents.push(value);
      continue;
    }

    if (field === "allow" || field === "disallow") {
      assert.ok(current, "Allow/Disallow must follow a User-agent group");
      current.rules.push(`${field}:${value}`);
      continue;
    }

    if (field === "sitemap") {
      continue;
    }

    assert.fail(`unsupported robots.txt field: ${field}`);
  }

  return groups;
}

test("robots.txt allows search and named AI crawlers and points at the sitemap", () => {
  const robots = fs.readFileSync(robotsPath, "utf8");
  assert.match(robots, /^User-agent:/m);
  assert.match(robots, /^Allow:/m);
  assert.match(robots, new RegExp(`^Sitemap:\\s*${productionOrigin}/sitemap\\.xml\\s*$`, "m"));

  const groups = parseRobotGroups(robots);
  const wildcard = groups.find((group) => group.userAgents.includes("*"));
  assert.ok(wildcard, "robots.txt must include a wildcard User-agent group");
  assert.ok(
    wildcard.rules.some((rule) => rule === "allow:/" || rule === "disallow:"),
    "wildcard group must allow the public site"
  );

  for (const userAgent of requiredAiUserAgents) {
    const group = groups.find((candidate) => candidate.userAgents.includes(userAgent));
    assert.ok(group, `robots.txt must include an explicit User-agent group for ${userAgent}`);
    assert.ok(
      group.rules.some((rule) => rule.startsWith("allow:") || rule.startsWith("disallow:")),
      `${userAgent} must have Allow or Disallow rules`
    );
    assert.ok(
      group.rules.some((rule) => rule === "allow:/" || rule === "allow:" || rule === "disallow:"),
      `${userAgent} must be allowed to index the public landing page`
    );
  }
});

test("sitemap.xml lists the canonical Loop landing URL", () => {
  const sitemap = fs.readFileSync(sitemapPath, "utf8");
  assert.match(sitemap, /<urlset\s+xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, new RegExp(`<loc>${productionOrigin}/</loc>`));
  assert.match(sitemap, new RegExp(`<loc>${productionOrigin}/pricing</loc>`));
  assert.doesNotMatch(sitemap, /<loc>https?:\/\/localhost/);
});

const findLoopOnTitle = "Find Loop on";

const findLoopDirectoryLinks: ReadonlyArray<{ href: string; text: string; rel?: string }> = [
  { href: "https://twelve.tools", text: "Twelve Tools" },
  { href: "https://www.showmysites.com", text: "ShowMySites" },
  { href: "https://dailypings.com/p/twiniti-loop", text: "Featured on DailyPings" },
  { href: "https://firstlook.tools", text: "Featured on First Look" },
  {
    href: "https://saaslineup.com/product/twiniti-loop?ref=badge",
    text: "Featured on SaaSLineup",
    rel: "dofollow"
  },
  { href: "https://saascubes.com", text: "Listed on SaaS Cubes" },
  { href: "https://www.realrank.lol/listed/loop.twiniti.ai", text: "Listed on RealRank" },
  { href: "https://launchtory.com/projects/loop-twiniti-ai", text: "Twiniti Loop on Launchtory" },
  {
    href: "https://launched.tools/tools/twiniti-loop",
    text: "Featured on launched.tools",
    rel: "noopener"
  },
  {
    href: "https://yo.directory",
    text: "Featured on Yo.directory",
    rel: "dofollow noopener"
  },
  {
    href: "https://shiporsleep.com/launches/twiniti-loop",
    text: "Listed on ShipOrSleep",
    rel: "noopener"
  },
  {
    href: "https://findtoolfor.com/projects/twiniti-loop?utm_source=badge",
    text: "Featured on Find Tool For",
    rel: "noopener noreferrer"
  }
];

const hiddenLinkPatterns = [
  /display\s*:\s*none/i,
  /visibility\s*:\s*hidden/i,
  /opacity\s*:\s*0\b/i,
  /font-size\s*:\s*0\b/i,
  /\bsr-only\b/i,
  /clip-path\s*:\s*[^;]*inset\s*\(\s*100%/i,
  /position\s*:\s*absolute[^;]*left\s*:\s*-9999/i
] as const;

function extractFindLoopOnFooterMarkup(html: string): string {
  const match = html.match(/<footer[^>]*find-loop-on[^>]*>[\s\S]*?<\/footer>/i);
  assert.ok(match, "index HTML must include the Find Loop on footer after #root");
  return match[0];
}

function assertFindLoopOnFooter(html: string, label: string): void {
  const block = extractFindLoopOnFooterMarkup(html);
  assert.match(block, new RegExp(`<h2[^>]*>\\s*${findLoopOnTitle}\\s*</h2>`, "i"), `${label}: missing heading`);

  for (const pattern of hiddenLinkPatterns) {
    assert.doesNotMatch(block, pattern, `${label}: directory footer must stay visible`);
  }
  assert.doesNotMatch(block, /\shidden(?:\s|>|=)/i, `${label}: must not use the hidden attribute`);
  assert.doesNotMatch(block, /\bnofollow\b/i, `${label}: must not include nofollow`);
  assert.doesNotMatch(block, /\bugc\b/i, `${label}: must not include ugc`);
  assert.doesNotMatch(block, /\bsponsored\b/i, `${label}: must not include sponsored`);

  for (const link of findLoopDirectoryLinks) {
    const hrefPattern = link.href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (link.rel) {
      assert.match(
        block,
        new RegExp(
          `<a\\s+[^>]*href="${hrefPattern}"[^>]*rel="${link.rel}"[^>]*>${link.text}</a>`,
          "i"
        ),
        `${label}: expected link ${link.href} with rel="${link.rel}"`
      );
    } else {
      const anchor = block.match(new RegExp(`<a\\s+[^>]*href="${hrefPattern}"[^>]*>[^<]+</a>`, "i"));
      assert.ok(anchor, `${label}: expected link ${link.href}`);
      assert.doesNotMatch(anchor[0], /\brel=/i, `${label}: ${link.href} must not have a rel attribute`);
      assert.match(anchor[0], new RegExp(`>${link.text}</a>`), `${label}: expected anchor text for ${link.href}`);
    }

    const anchorTag = block.match(new RegExp(`<a\\s+[^>]*href="${hrefPattern}"[^>]*>`, "i"));
    assert.ok(anchorTag, `${label}: missing anchor tag for ${link.href}`);
    const tag = anchorTag[0];
    assert.doesNotMatch(
      tag,
      /style\s*=\s*["'][^"']*color\s*:\s*(?:#f9f9f9|var\(--surface-alt\))/i,
      `${label}: ${link.href} must not hide link text with background-matching color`
    );
  }
}

test("Find Loop on footer styles use readable link color", () => {
  const styles = fs.readFileSync(path.join(landingRoot, "src", "styles.css"), "utf8");
  assert.match(styles, /\.find-loop-on-links a\s*\{[^}]*color:\s*var\(--ink-muted\)/);
  assert.doesNotMatch(
    styles,
    /\.find-loop-on-links a\s*\{[^}]*color:\s*var\(--surface-alt\)/,
    "directory links must not match the section background"
  );
});

test("landing HTML advertises the sitemap and canonical production URL", () => {
  const html = fs.readFileSync(path.join(landingRoot, "index.html"), "utf8");
  assert.match(html, /rel="canonical"\s+href="https:\/\/loop\.twiniti\.ai\/"/);
  assert.match(html, /rel="sitemap"[^>]*href="\/sitemap\.xml"/);
});

test("landing HTML includes visible Find Loop on directory footer", () => {
  const sourceHtml = fs.readFileSync(path.join(landingRoot, "index.html"), "utf8");
  assertFindLoopOnFooter(sourceHtml, "source index.html");

  const builtPath = path.join(landingRoot, "dist", "index.html");
  if (fs.existsSync(builtPath)) {
    const builtHtml = fs.readFileSync(builtPath, "utf8");
    assertFindLoopOnFooter(builtHtml, "dist/index.html");
  }
});

test("landing bundle source embeds the Loop intro YouTube video for SEO", () => {
  const introVideoSource = fs.readFileSync(path.join(landingRoot, "src/intro-video.ts"), "utf8");
  const mainSource = fs.readFileSync(path.join(landingRoot, "src/main.ts"), "utf8");

  assert.match(introVideoSource, /0jkmQhBqdpg/);
  assert.match(introVideoSource, /youtube\.com\/watch\?v=\$\{LOOP_INTRO_VIDEO_ID\}/);
  assert.match(introVideoSource, /VideoObject/);
  assert.match(mainSource, /renderLoopIntroVideoMarkup/);
  assert.match(mainSource, /injectLoopIntroVideoJsonLd/);
});
