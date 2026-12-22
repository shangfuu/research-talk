// Render the original scene at each manifest stop independently of the encoded video.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { findChrome, loadPuppeteer } from "./browser.mjs";

const [project, plan, dest] = process.argv.slice(2).map(arg => path.resolve(arg));
const index = path.join(project, "index.html");
const url = pathToFileURL(index).href;
const html = fs.readFileSync(index, "utf8");
const samples = JSON.parse(fs.readFileSync(plan, "utf8"));
const browser = await loadPuppeteer(project).launch({
  executablePath: findChrome(), headless: true,
  args: ["--allow-file-access-from-files", "--no-sandbox"]
});
try {
  for (const scene of new Set(samples.map(s => s.scene))) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080 });
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    const source = html.replace(/<div\b[^>]*data-composition-src="([^"]+)"[^>]*>\s*<\/div>/g, (tag, src) => {
      const id = tag.match(/data-composition-id="([^"]+)"/)?.[1];
      if (id !== scene) return "";
      const file = path.resolve(project, src);
      if (!file.startsWith(project + path.sep)) throw Error("External scene path");
      return fs.readFileSync(file, "utf8").replace(/^\s*<template[^>]*>|<\/template>\s*$/g, "");
    }).replace(/<head[^>]*>/i, "$&<script>window.__timelines = {};</script>");
    await page.setRequestInterception(true);
    page.on("request", r => r.url() === url && r.isNavigationRequest()
      ? r.respond({contentType: "text/html; charset=utf-8", body: source}) : r.continue());
    await page.goto(url, {waitUntil:"load", timeout:30000});
    await page.evaluate(() => window.__pptxReady || true);
    await page.evaluate(() => document.fonts.ready);
    for (const [i, sample] of samples.entries()) {
      if (sample.scene !== scene) continue;
      await page.evaluate(async ({scene, time, start}) => {
        const tls = window.__timelines;
        if (!tls[scene]) throw Error("Missing timeline for " + scene);
        const main = document.querySelector("[data-composition-id]")?.dataset.compositionId;
        if (main !== scene && tls[main]) tls[main].pause(time, false);
        tls[scene].pause(time - start, false);
        for (const movie of document.querySelectorAll("video")) {
          const t = time - start - Number(movie.dataset.start || 0);
          movie.pause();
          if (t >= 0 && t < movie.duration) {
            movie.currentTime = t;
            await new Promise((resolve, reject) => {
              movie.onseeked = resolve;
              setTimeout(() => reject(Error("Media seek timed out")), 5000);
            });
          }
        }
        await Promise.all(Array.from(document.images, img => img.decode()));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, sample);
      if (errors.length) throw Error(errors.join("; "));
      await page.screenshot({path: path.join(dest, "html-" + i + ".png")});
    }
    await page.close();
  }
} finally { await browser.close(); }
