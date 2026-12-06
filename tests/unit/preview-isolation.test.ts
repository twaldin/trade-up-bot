import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { CONSOLE_BASE, previewSkinHref } from "../../src/preview/lib/board.js";
import { consoleTargetFor, pageFor, resolveConsolePage } from "../../src/preview/lib/console-routes.js";
import { ROBOTS_TXT, buildStaticSitemap } from "../../server/routes/sitemap.js";
import { PREVIEW_FAQ, PREVIEW_HEADLINE } from "../../src/preview/lib/copy.js";
import { CACHEABLE_READ_MAX, RATE_WINDOW_MS, SHARED_API_MAX, isCacheableRead, usesSharedApiBucket } from "../../server/rate-limit-buckets.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const appSource = readFileSync(resolve(testDir, "../../src/App.tsx"), "utf8");
const siteNavSource = readFileSync(resolve(testDir, "../../src/components/SiteNav.tsx"), "utf8");
const landingSource = readFileSync(resolve(testDir, "../../src/pages/LandingPage.tsx"), "utf8");
const calculatorSource = readFileSync(resolve(testDir, "../../src/pages/CalculatorPage.tsx"), "utf8");
const previewAppSource = readFileSync(resolve(testDir, "../../src/preview/PreviewApp.tsx"), "utf8");
const shellSource = readFileSync(resolve(testDir, "../../src/preview/PreviewShell.tsx"), "utf8");
const publicRobots = readFileSync(resolve(testDir, "../../public/robots.txt"), "utf8");

describe("console cutover", () => {
  it("serves the console routes from the kit shell", () => {
    const pages: [string, string][] = [
      ["/", "landing"],
      ["/trade-ups", "board"],
      ["/skins", "skins"],
      ["/skins/:slug", "skin"],
      ["/collections", "collections"],
      ["/collections/:name", "collection"],
      ["/calculator", "calculator"],
      ["/account", "account"],
      ["/my-trade-ups", "account"],
      ["/pricing", "pricing"],
      ["/faq", "faq"],
      ["/features", "features"],
      ["/blog", "blog"],
      ["/blog/:slug", "post"],
      ["/terms", "terms"],
      ["/privacy", "privacy"],
      ["/trade-ups/:id", "share"],
      ["/best-cs2-trade-ups", "intent"],
      ["/trade-ups/tiers", "intent"],
      ["/trade-ups/tiers/:slug", "intent"],
      ["/trade-ups/collection/:slug", "collectionTradeUps"],
      ["/listing-sniper", "sniper"],
    ];
    for (const [path, page] of pages) {
      expect(appSource, `App missing ${path}`).toContain(`path="${path}" element={<ConsoleApp page="${page}" />}`);
      expect(previewAppSource, `shell cannot render ${page}`).toContain(`case "${page}"`);
    }
    // leftover marketing pages must not keep the old SiteNav chrome
    for (const old of ["FaqPage", "FeaturesPage", "PricingPage", "BlogPage", "BlogPostPage", "TermsPage", "PrivacyPage", "TradeUpSharePage", "ListingSniperPage"]) {
      expect(appSource, `${old} still routed`).not.toContain(`element={<${old}`);
    }
    expect(appSource).not.toContain('path="/listing-sniper" element={<AuthGatedApp />}');
    // the page comes from the outer match, so useParams reads the real route
    expect(previewAppSource).toContain("pageFor(props.page");
  });

  it("redirects the retired preview prefix instead of serving it", () => {
    expect(appSource).toContain('path="/preview/*"');
    expect(appSource).toContain("RetiredPreviewPrefixRedirect");
    expect(consoleTargetFor("/preview/faq")).toBe("/faq");
    expect(consoleTargetFor("/preview//faq")).toBe("/faq");
    expect(consoleTargetFor("/preview/trade-ups")).toBe("/trade-ups");
    expect(consoleTargetFor("/preview/skins/ak-47-redline")).toBe("/skins/ak-47-redline");
    expect(consoleTargetFor("/preview")).toBe("/");
    expect(consoleTargetFor("/preview/")).toBe("/");
  });

  it("reads the page off the path when no page is passed", () => {
    expect(pageFor(undefined, "/trade-ups")).toBe("board");
    expect(pageFor(undefined, "/trade-ups/")).toBe("board");
    expect(pageFor(undefined, "/trade-ups//")).toBe("share");
    expect(resolveConsolePage("board", "/trade-ups", "/trade-ups")).toBe("board");
    expect(resolveConsolePage("board", "/trade-ups/", "/trade-ups//")).toBe("share");
    expect(appSource).toContain("resolveConsolePage");
    expect(pageFor(undefined, "/skins/ak-47-redline")).toBe("skin");
    expect(pageFor(undefined, "/skins")).toBe("skins");
    expect(pageFor(undefined, "/collections/dreams-nightmares")).toBe("collection");
    expect(pageFor(undefined, "/collections")).toBe("collections");
    expect(pageFor(undefined, "/my-trade-ups")).toBe("account");
    expect(pageFor(undefined, "/pricing")).toBe("pricing");
    expect(pageFor(undefined, "/faq")).toBe("faq");
    expect(pageFor(undefined, "/features")).toBe("features");
    expect(pageFor(undefined, "/blog")).toBe("blog");
    expect(pageFor(undefined, "/blog/how-cs2-trade-ups-work/")).toBe("post");
    expect(pageFor(undefined, "/terms")).toBe("terms");
    expect(pageFor(undefined, "/privacy")).toBe("privacy");
    expect(pageFor(undefined, "/trade-ups/12345")).toBe("share");
    expect(pageFor(undefined, "/trade-ups/collection/dreams-nightmares")).toBe("collectionTradeUps");
    expect(pageFor(undefined, "/best-cs2-trade-ups")).toBe("intent");
    expect(pageFor(undefined, "/trade-ups/tiers")).toBe("intent");
    expect(pageFor(undefined, "/trade-ups/tiers/covert")).toBe("intent");
    expect(pageFor(undefined, "/listing-sniper")).toBe("sniper");
    expect(pageFor(undefined, "/")).toBe("landing");
    expect(pageFor("board", "/")).toBe("board");
  });

  it("no longer noindexes the console now that it is production", () => {
    expect(previewAppSource).not.toMatch(/noindex/);
    expect(shellSource).not.toMatch(/noindex/);
  });

  it("links inside the console carry no preview prefix", () => {
    const files = [
      "PreviewApp.tsx",
      "PreviewChrome.tsx",
      "PreviewShell.tsx",
      "pages/PreviewBoard.tsx",
      "pages/PreviewSkins.tsx",
      "pages/PreviewLanding.tsx",
      "pages/PreviewAccount.tsx",
      "pages/PreviewCalculator.tsx",
      "pages/PreviewPricing.tsx",
      "pages/PreviewFaq.tsx",
      "pages/PreviewFeatures.tsx",
      "pages/PreviewBlog.tsx",
      "pages/PreviewLegal.tsx",
      "pages/PreviewShare.tsx",
      "pages/PreviewSniper.tsx",
      "pages/PreviewCollectionTradeUps.tsx",
      "lib/my-trade-ups.ts",
    ];
    for (const file of files) {
      const source = readFileSync(resolve(testDir, `../../src/preview/${file}`), "utf8");
      const links = [...source.matchAll(/to="(\/preview[^"]*)"/g)].map((match) => match[1]);
      expect(links, `${file} still links into /preview`).toEqual([]);
    }
    expect(CONSOLE_BASE).toBe("");
    expect(previewSkinHref("AK-47 | Nightwish")).toBe("/skins/ak-47-nightwish");
  });

  it("keeps the shared CurrencyPicker untouched and ships the lime mark", () => {
    const favicon = readFileSync(resolve(testDir, "../../public/favicon.svg"), "utf8");
    const picker = readFileSync(resolve(testDir, "../../src/components/CurrencyPicker.tsx"), "utf8");
    expect(favicon).toContain("#d7fe52");
    expect(favicon).not.toContain("<rect");
    expect(picker).toContain("rounded-md");
  });

  it("leaves the engine, fees, scoring and D&N untouched", () => {
    const files = [
      "../../server/engine/scoring.ts",
      "../../server/engine/ev.ts",
      "../../server/engine/math.ts",
    ];
    for (const file of files) {
      const path = resolve(testDir, file);
      if (!existsSync(path)) continue;
      const source = readFileSync(path, "utf8");
      expect(source).not.toContain("preview");
    }
  });

  it("backs off the Express per-IP limiter, not CSFloat", () => {
    const index = readFileSync(resolve(testDir, "../../server/index.ts"), "utf8");
    expect(index).toContain("Too many requests, please try again later.");
    expect(index).toContain("skip: (req) => !usesSharedApiBucket(req.path, req.method)");
    const sharedLimiter = index.slice(
      index.indexOf("app.use(rateLimit({"),
      index.indexOf("skip: (req) => !usesSharedApiBucket(req.path, req.method)") + "skip: (req) => !usesSharedApiBucket(req.path, req.method)".length,
    );
    expect(sharedLimiter).toContain("max: SHARED_API_MAX");
    expect(sharedLimiter).toContain("windowMs: RATE_WINDOW_MS");
    expect(sharedLimiter).not.toMatch(/max:\s*10/);
    expect(sharedLimiter).not.toContain("CACHEABLE_READ_MAX");
    expect(SHARED_API_MAX).toBe(120);
    expect(RATE_WINDOW_MS).toBe(60_000);
    expect(index).toMatch(/app\.use\("\/auth", rateLimit\(\{ windowMs: 60_000, max: 10/);
    expect(index).toMatch(/\/api\/subscribe", rateLimit\(\{ windowMs: 60_000, max: 5/);
    const buckets = readFileSync(resolve(testDir, "../../server/rate-limit-buckets.ts"), "utf8");
    expect(buckets).toContain("export const SHARED_API_MAX = 120");
    expect(buckets).toContain("export const CACHEABLE_READ_MAX = 600");
    expect(buckets).toContain("export const RATE_WINDOW_MS = 60_000");
    const claims = readFileSync(resolve(testDir, "../../server/routes/claims.ts"), "utf8");
    expect(claims).toContain("const claimMax = 10");
    expect(claims).toContain("const claimWindow = 3600");
    const tradeUps = readFileSync(resolve(testDir, "../../server/routes/trade-ups.ts"), "utf8");
    expect(tradeUps).toContain("const verifyMax = 20");
    expect(tradeUps).toContain('checkRL(userId, "verify", verifyMax, 3600)');
    const helper = readFileSync(resolve(testDir, "../../src/preview/lib/page-fetch.ts"), "utf8");
    expect(helper).toContain("Too many requests, please try again later.");
    expect(helper).toContain("canLoadMore");
  });

  it("counts trade-up list, pagination, and inputs on the shared 120 bucket", () => {
    const listPaths = ["/api/trade-ups", "/api/trade-ups?page=2&per_page=12", "/api/trade-ups/42/inputs"];
    for (const path of listPaths) {
      expect(usesSharedApiBucket(path)).toBe(true);
      expect(isCacheableRead(path)).toBe(false);
    }
    expect(usesSharedApiBucket("/api/preview/faces")).toBe(false);
    expect(isCacheableRead("/api/preview/faces")).toBe(true);
    expect(SHARED_API_MAX).toBe(120);
    expect(CACHEABLE_READ_MAX).toBe(600);
    expect(RATE_WINDOW_MS).toBe(60_000);
  });

  it("sends POST on face and stats paths to the shared 120 bucket", () => {
    const paths = ["/api/global-stats", "/api/preview/faces", "/api/outcome-stats"];
    for (const path of paths) {
      expect(isCacheableRead(path, "POST")).toBe(false);
      expect(usesSharedApiBucket(path, "POST")).toBe(true);
      expect(isCacheableRead(path, "GET")).toBe(true);
      expect(usesSharedApiBucket(path, "GET")).toBe(false);
      expect(isCacheableRead(path, "HEAD")).toBe(true);
      expect(usesSharedApiBucket(path, "HEAD")).toBe(false);
    }
  });

  it("does not iframe production chrome", () => {
    const previewDir = resolve(testDir, "../../src/preview");
    const shell = readFileSync(resolve(previewDir, "PreviewShell.tsx"), "utf8");
    const chrome = readFileSync(resolve(previewDir, "PreviewChrome.tsx"), "utf8");
    const app = readFileSync(resolve(previewDir, "PreviewApp.tsx"), "utf8");
    const board = readFileSync(resolve(previewDir, "pages/PreviewBoard.tsx"), "utf8");
    expect(app).not.toContain("pv-embed");
    expect(shell).not.toContain("pv-embed");
    expect(chrome).not.toContain("pv-embed");
    expect(shell).toContain("o-nav-item");
    expect(board).not.toContain("/skins/${");
    expect(board).not.toContain("`/trade-ups/");
  });

  it("does not change production landing or calculator, and no route mounts the legacy trade-ups page", () => {
    expect(landingSource).toContain("CS2 trade-ups built from");
    expect(landingSource).toContain("<DemoAnimation");
    expect(calculatorSource).toContain("export function CalculatorPage");
    expect(existsSync(resolve(testDir, "../../src/pages/TradeUpsPage.tsx"))).toBe(false);
    expect(appSource).not.toContain("pages/TradeUpsPage");
    expect(appSource).not.toContain("<TradeUpsPage");
    expect(appSource).toContain('path="/trade-ups" element={<ConsoleApp page="board" />}');
  });

  it("keeps production headlines and FAQ copy in the preview landing", () => {
    expect(PREVIEW_HEADLINE).toBe("CS2 trade-ups built from real, buyable listings");
    expect(PREVIEW_FAQ).toHaveLength(5);
    expect(PREVIEW_FAQ[0]?.q).toBe("How does TradeUpBot find trade-ups?");
    expect(previewAppSource).toContain("PREVIEW_HEADLINE");
    expect(previewAppSource).toContain("PREVIEW_FAQ");
  });

  it("says trade-up, not contract, on the preview surface", () => {
    const files = [
      "PreviewApp.tsx",
      "PreviewChrome.tsx",
      "PreviewShell.tsx",
      "lib/copy.ts",
      "lib/landing-stats.ts",
      "lib/board.ts",
      "lib/collection-skins.ts",
      "lib/page-fetch.ts",
      "pages/PreviewBoard.tsx",
      "pages/PreviewCalculator.tsx",
      "pages/PreviewAccount.tsx",
      "pages/PreviewLanding.tsx",
      "pages/PreviewSkins.tsx",
      "pages/PreviewShare.tsx",
      "pages/PreviewSniper.tsx",
      "lib/my-trade-ups.ts",
      "components/DeviceScreen.tsx",
      "components/PreviewCurrency.tsx",
      "components/PreviewMark.tsx",
      "components/PreviewFilters.tsx",
      "components/PreviewTable.tsx",
      "components/PriceScatter.tsx",
      "components/SteamInterstitial.tsx",
      "components/ManageSubscription.tsx",
      "lib/seo-pages.ts",
      "lib/billing.ts",
      "lib/pro-pricing.ts",
      "lib/steam-interstitial.ts",
      "lib/auth-state.ts",
    ];
    for (const file of files) {
      const source = readFileSync(resolve(testDir, `../../src/preview/${file}`), "utf8");
      expect(source, file).not.toMatch(/\b[Cc]ontracts?\b/);
    }
    expect(PREVIEW_HEADLINE).toBe("CS2 trade-ups built from real, buyable listings");
  });

  it("keeps the retired preview prefix out of the sitemap", () => {
    expect(ROBOTS_TXT).toContain("Disallow: /preview");
    expect(publicRobots).toContain("Disallow: /preview");
    const xml = buildStaticSitemap("https://tradeupbot.app", "2026-08-18");
    expect(xml).not.toContain("/preview");
    // the real console routes stay crawlable
    expect(xml).toContain("/trade-ups");
    expect(xml).toContain("/skins");
  });
});
