// Выкачивает Google-документы, на которые ссылаются темы законодательной базы,
// и составляет список картинок, в которых может быть текст.
//
// На многих серверах поправку публикуют не правкой основного поста, а отдельным
// постом со ссылкой на Google Doc («Было / Стало») — основной текст кодекса при
// этом остаётся старым. Документы с доступом «по ссылке» отдаются без
// авторизации через /export, браузер не нужен: ссылки берутся из уже выкачанных
// data/raw/<server>/*.html (см. scrape-forum.mjs).
//
// Использование:
//   node scripts/fetch-gdocs.mjs [--only=lasvegas,washington]
//
// Результат: data/raw/<server>/gdocs/<id>.txt|.csv и data/raw/<server>/_attachments.json

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyRawFile } from "./lib/classify.mjs";

const RAW_ROOT = "data/raw";
const POST_SEP = "\n<!-- POST -->\n";
// ссылка из приложения на телефоне — с номером аккаунта: /document/u/0/d/<id>/mobilebasic
const GOOGLE_RE =
  /https?:\/\/(?:docs|drive)\.google\.com\/(document|spreadsheets|presentation|file)\/(?:u\/\d+\/)?d\/([\w-]{20,})/g;
const IMG_RE = /<img\b[^>]*\bclass="bbImage"[^>]*>/g;

const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");

function exportUrl(kind, id) {
  if (kind === "spreadsheets") return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv`;
  if (kind === "presentation") return `https://docs.google.com/presentation/d/${id}/export/txt`;
  // drive.google.com/file/d/<id> часто оказывается .docx — Docs отдаёт его тем же экспортом
  return `https://docs.google.com/document/d/${id}/export?format=txt`;
}

function attr(tag, name) {
  return tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
}

async function fetchDoc(kind, id, outDir) {
  const resp = await fetch(exportUrl(kind, id), { redirect: "follow" });
  const type = resp.headers.get("content-type") ?? "";
  // закрытый документ отвечает HTML-страницей входа, а не текстом
  if (!resp.ok || !/text\/(plain|csv)/.test(type)) {
    return { status: resp.ok ? "закрыт или не экспортируется" : `HTTP ${resp.status}` };
  }
  const text = (await resp.text()).replace(/^﻿/, "");
  const file = `${id}.${kind === "spreadsheets" ? "csv" : "txt"}`;
  writeFileSync(join(outDir, file), text, "utf-8");
  return { status: "ok", file, chars: text.length, heading: text.trim().split("\n")[0].trim().slice(0, 120) };
}

async function processServer(serverId) {
  const rawDir = join(RAW_ROOT, serverId);
  const gdocsDir = join(rawDir, "gdocs");
  mkdirSync(gdocsDir, { recursive: true });

  const threads = [];
  const imageUse = new Map(); // url -> сколько раз встречается на сервере (повторы — оформление)
  for (const file of readdirSync(rawDir).filter((f) => f.endsWith(".html")).sort()) {
    const base = file.replace(/\.html$/, "");
    const txtPath = join(rawDir, `${base}.txt`);
    if (!existsSync(txtPath)) continue;
    const { codex, title } = classifyRawFile(txtPath);
    const posts = readFileSync(join(rawDir, file), "utf-8").split(POST_SEP);

    const docs = [];
    const images = [];
    posts.forEach((html, post) => {
      for (const [, kind, id] of html.matchAll(GOOGLE_RE)) {
        if (!docs.some((d) => d.id === id)) docs.push({ kind, id, post });
      }
      for (const [tag] of html.matchAll(IMG_RE)) {
        const url = attr(tag, "data-url") ?? attr(tag, "src");
        if (!url) continue;
        images.push({ url, post, width: Number(attr(tag, "width")) || null, height: Number(attr(tag, "height")) || null });
        imageUse.set(url, (imageUse.get(url) ?? 0) + 1);
      }
    });
    threads.push({ file: base, title, codex, posts: posts.length, docs, images });
  }

  // картинка-кандидат на текст: не повторяющийся декор и не узкая полоска-разделитель
  for (const t of threads) {
    for (const img of t.images) {
      img.maybeText = imageUse.get(img.url) <= 2 && (img.height == null || img.height > 150);
    }
  }

  const cache = new Map();
  for (const t of threads) {
    for (const doc of t.docs) {
      if (!cache.has(doc.id)) {
        try {
          cache.set(doc.id, await fetchDoc(doc.kind, doc.id, gdocsDir));
        } catch (e) {
          cache.set(doc.id, { status: e.message });
        }
        await new Promise((r) => setTimeout(r, 300)); // вежливая пауза
      }
      Object.assign(doc, cache.get(doc.id));
    }
  }

  writeFileSync(
    join(rawDir, "_attachments.json"),
    JSON.stringify({ fetchedAt: new Date().toISOString(), threads }, null, 2),
    "utf-8",
  );

  const docs = threads.flatMap((t) => t.docs);
  const ok = docs.filter((d) => d.status === "ok");
  const textImages = threads.flatMap((t) => t.images.filter((i) => i.maybeText));
  console.log(
    `${serverId.padEnd(14)} документов: ${ok.length}/${docs.length} выкачано` +
      ` · картинок с возможным текстом: ${textImages.length}`,
  );
  for (const t of threads.filter((x) => x.docs.length)) {
    const amendments = t.docs.filter((d) => /поправ|изменени|редакци/i.test(d.heading ?? "")).length;
    console.log(`    ${t.codex.padEnd(15)} ${t.title.slice(0, 60).padEnd(60)} док.: ${t.docs.length}, из них поправок: ${amendments}`);
  }
  for (const d of docs.filter((x) => x.status !== "ok")) {
    console.log(`    ✗ ${d.kind}/${d.id}: ${d.status}`);
  }
}

let servers = readdirSync(RAW_ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
  .map((d) => d.name);
if (only) servers = servers.filter((s) => only.includes(s));
if (!servers.length) {
  console.error(`Нет raw-каталогов в ${RAW_ROOT} (проверь --only).`);
  process.exit(1);
}
for (const s of servers) await processServer(s);
