const { sanitizeCsvRows } = require("./spreadsheet-safety");
const { MAX_EXTRACTED_FILE_CHARS, limitExtractedText, assertOfficeZipLimits } = require("./office-file-safety");
require("dotenv").config();
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const { GoogleGenAI } = require("@google/genai");
const auth = require("./auth");
const security = require("./security");
const videoProvider = require("./video-provider");

let XLSX = null;
let pdfParse = null;
let mammoth = null;
let JSZip = null;
let docxLib = null;
let createPptx = null;

try { XLSX = require("xlsx"); } catch (_) {}
try { pdfParse = require("pdf-parse"); } catch (_) {}
try { mammoth = require("mammoth"); } catch (_) {}
try { JSZip = require("jszip"); } catch (_) {}
try { docxLib = require("docx"); } catch (_) {}
try { createPptx = require("./pptx-export").createPptx; } catch (_) {}

const app = express();
const PORT = process.env.PORT || 3000;
const OWNER_DEFAULT = (process.env.APP_OWNER_NAME || "Albert").trim() || "Albert";
const MAX_FILE_BYTES = 35 * 1024 * 1024;
const MAX_TOTAL_CONTEXT_CHARS = 36000;

const IS_VERCEL = process.env.VERCEL === "1";
const BASE_STORAGE_DIR = IS_VERCEL
  ? path.join("/tmp", "alberts-vault")
  : process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : __dirname;

const DATA_DIR = path.join(BASE_STORAGE_DIR, "data");
const UPLOADS_DIR = path.join(BASE_STORAGE_DIR, "uploads");
const KB_UPLOAD_DIR = path.join(UPLOADS_DIR, "knowledge");
const ANALYSIS_UPLOAD_DIR = path.join(UPLOADS_DIR, "analysis");
const VAULT_FILE = path.join(DATA_DIR, "vault.json");

let knowledgeBase = [];
let analysisFiles = [];
let vaultWriteQueue = Promise.resolve();

function ensureStorageSync() {
  fs.mkdirSync(KB_UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(ANALYSIS_UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(VAULT_FILE)) {
    try {
      const raw = fs.readFileSync(VAULT_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.knowledge)) knowledgeBase = parsed.knowledge;
      if (Array.isArray(parsed.analysis)) analysisFiles = parsed.analysis;
    } catch (err) {
      console.error("Vault load note:", err.message);
    }
  }
}

function saveVault() {
  vaultWriteQueue = vaultWriteQueue.then(async function () {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.writeFile(
      VAULT_FILE,
      JSON.stringify({ knowledge: knowledgeBase, analysis: analysisFiles }, null, 2),
      "utf8"
    );
  });
  return vaultWriteQueue;
}

ensureStorageSync();

// Every stored book/file belongs to one user. Records saved before RC75 have no
// owner and stay visible only to the owner of LEGACY_VAULT_TENANT_ID.
function canSee(item, req) {
  if (!process.env.DATABASE_URL) return true;
  const user = req.session && req.session.user;
  if (!user) return false;
  if (item.ownerId) return item.ownerId === user.id;
  const legacyTenant = String(process.env.LEGACY_VAULT_TENANT_ID || "").trim();
  return Boolean(legacyTenant) && user.tenant_id === legacyTenant && user.role === "owner";
}
function ownerIdOf(req) {
  return (req.session && req.session.user && req.session.user.id) || null;
}
function vaultFor(req) {
  return {
    knowledge: knowledgeBase.filter(function (item) { return canSee(item, req); }),
    analysis: analysisFiles.filter(function (item) { return canSee(item, req); }),
  };
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const target = req.body && req.body.target === "analysis" ? "analysis" : "knowledge";
    cb(null, target === "analysis" ? ANALYSIS_UPLOAD_DIR : KB_UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    const safeBase = String(file.originalname || "file")
      .replace(/[^a-zA-Z0-9._\-\u1200-\u137f]+/g, "_")
      .slice(0, 120);
    cb(null, Date.now() + "-" + safeBase);
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: MAX_FILE_BYTES },
});

function runSingleUpload(req, res) {
  return new Promise(function (resolve, reject) {
    upload.single("file")(req, res, function (err) {
      if (err) return reject(err);
      resolve();
    });
  });
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        mediaSrc: ["'self'", "blob:"],
        connectSrc: ["'self'"],
      },
    },
  })
);
// RC57: small JSON limit by default. Large bodies (photos, files, exports) are accepted only on the
// listed routes and, in SaaS mode, only after the session proves the caller is signed in.
const jsonSmall = express.json({ limit: "256kb" });
const jsonLarge = express.json({ limit: "25mb" });
const LARGE_BODY_PATHS = new Set([
  "/api/workspace/assistant/ask",
  "/api/workspace/assistant/image",
  "/api/workspace/files",
  "/api/upload",
  "/api/save-photo",
  "/api/ask",
  "/api/image",
  "/api/export",
]);
const sessionMw = process.env.DATABASE_URL ? auth.sessionMiddleware() : null;
app.use(function (req, res, next) {
  if (!LARGE_BODY_PATHS.has(req.path)) return jsonSmall(req, res, next);
  if (!sessionMw) return jsonLarge(req, res, next); // single-owner mode (no database)
  sessionMw(req, res, function (err) {
    if (err) return next(err);
    if (!req.session || !req.session.user) return jsonSmall(req, res, next);
    return jsonLarge(req, res, next);
  });
});
if (process.env.TRUST_PROXY) {
  const tp = String(process.env.TRUST_PROXY).trim();
  app.set("trust proxy", tp === "true" ? true : tp === "false" ? false : /^\d+$/.test(tp) ? Number(tp) : tp);
}
app.use("/api", security.sameOrigin);

function getAiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing in .env file.");
  }
  return new GoogleGenAI({ apiKey: apiKey });
}

function withTimeout(promise, ms, label) {
  let timer = null;
  const timeoutPromise = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      reject(new Error((label || "Request") + " timed out after " + ms + "ms"));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(function () {
    if (timer) clearTimeout(timer);
  });
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function isMostlyPrintableText(str) {
  if (!str) return false;
  let bad = 0;
  const sample = str.slice(0, 2000);
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (code === 65533 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) {
      bad++;
    }
  }
  return bad / sample.length < 0.08;
}

async function extractTextFromBuffer(buffer, originalName, mimeType, fileSize) {
  const name = originalName || "file";
  const lower = name.toLowerCase();
  const mime = (mimeType || "").toLowerCase();

  try {
    if (lower.endsWith(".pdf") || mime === "application/pdf") {
      if (!pdfParse) return "[PDF file: " + name + " — pdf-parse unavailable]";
      const parsed = await pdfParse(buffer);
      return parsed && parsed.text && parsed.text.trim()
        ? parsed.text
        : "[PDF file: " + name + " contained no extractable text]";
    }

    if (
      lower.endsWith(".docx") ||
      mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      const docxZip = JSZip ? await JSZip.loadAsync(buffer) : null;
      if (docxZip) assertOfficeZipLimits(docxZip, name);
      if (mammoth && docxZip) {
        const result = await mammoth.extractRawText({ buffer: buffer });
        if (result && result.value && result.value.trim()) return result.value;
      }
      if (docxZip) {
        const docXml = docxZip.file("word/document.xml");
        if (docXml) {
          const xml = await docXml.async("string");
          const plain = decodeXmlEntities(
            xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
          );
          if (plain) return plain;
        }
      }
      return "[Word document: " + name + " (" + fileSize + " bytes)]";
    }

    if (lower.endsWith(".doc") || mime === "application/msword") {
      const asciiStrings = buffer.toString("latin1").match(/[\x20-\x7E\r\n\t]{5,}/g);
      const joined = asciiStrings ? asciiStrings.join(" ").replace(/\s+/g, " ").trim() : "";
      return joined.length > 40
        ? joined
        : "[Legacy .doc file: " + name + " (" + fileSize + " bytes)]";
    }

    if (
      lower.endsWith(".pptx") ||
      mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    ) {
      if (JSZip) {
        const zip = await JSZip.loadAsync(buffer);
        assertOfficeZipLimits(zip, name);
        const slideFiles = Object.keys(zip.files)
          .filter(function (k) { return /^ppt\/slides\/slide\d+\.xml$/i.test(k); })
          .sort(function (a, b) {
            const ai = Number((a.match(/slide(\d+)\.xml$/i) || [])[1] || 0);
            const bi = Number((b.match(/slide(\d+)\.xml$/i) || [])[1] || 0);
            return ai - bi;
          });
        const slidesText = [];
        for (const sf of slideFiles) {
          const xml = await zip.files[sf].async("string");
          const txt = decodeXmlEntities(
            xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
          );
          if (txt) slidesText.push("--- " + sf + " ---\n" + txt);
        }
        if (slidesText.length) return slidesText.join("\n\n");
      }
      return "[PowerPoint file: " + name + " (" + fileSize + " bytes)]";
    }

    if (
      lower.endsWith(".xlsx") ||
      lower.endsWith(".xls") ||
      lower.endsWith(".csv") ||
      lower.endsWith(".ods") ||
      mime.includes("spreadsheet") ||
      mime.includes("excel") ||
      mime === "text/csv"
    ) {
      if (!XLSX) return "[Spreadsheet file: " + name + " — xlsx unavailable]";
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const parts = [];
      for (const sheetName of workbook.SheetNames) {
        const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName]);
        parts.push("--- Sheet: " + sheetName + " ---\n" + csv);
      }
      return parts.join("\n\n") || "[Spreadsheet contained no extractable data]";
    }

    const utf8 = buffer.toString("utf8");
    if (isMostlyPrintableText(utf8) && utf8.trim().length > 0) {
      return utf8;
    }

    return (
      "[Saved file: " +
      name +
      " | Type: " +
      (mimeType || "application/octet-stream") +
      " | Size: " +
      fileSize +
      " bytes]"
    );
  } catch (err) {
    return "[Saved file: " + name + " (" + err.message + ")]";
  }
}

function selectRelevantExcerpt(content, queryText, maxChars) {
  const text = String(content || "");
  if (text.length <= maxChars) return text;

  const terms = String(queryText || "")
    .toLowerCase()
    .split(/[^a-z0-9\u1200-\u137f]+/i)
    .filter(function (w) {
      return w.length >= 2;
    });

  if (!terms.length) {
    return text.slice(0, maxChars) + "\n...[truncated]...";
  }

  const chunkSize = 1500;
  const chunks = [];
  for (let i = 0; i < text.length; i += chunkSize) {
    const slice = text.slice(i, i + chunkSize);
    const lowerSlice = slice.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (lowerSlice.includes(term)) score += 1;
    }
    chunks.push({ index: i, score: score, text: slice });
  }

  const topChunks = chunks.slice().sort(function (a, b) {
    return b.score - a.score || a.index - b.index;
  });

  const picked = [];
  let used = 0;
  for (const ch of topChunks) {
    if (used + ch.text.length > maxChars) continue;
    picked.push(ch);
    used += ch.text.length;
  }

  if (!picked.length) {
    return text.slice(0, maxChars) + "\n...[truncated]...";
  }

  picked.sort(function (a, b) {
    return a.index - b.index;
  });
  return picked
    .map(function (c) {
      return c.text;
    })
    .join("\n...\n");
}

function buildSystemInstruction(lang, mode, customStyle, ownerName, ownerBio, queryText, vault) {
  const scope = vault || { knowledge: [], analysis: [] };
  const userName = String(ownerName || OWNER_DEFAULT).trim() || OWNER_DEFAULT;
  const userBio = String(ownerBio || "").trim();

  const langInstruction =
    lang === "am"
      ? 'Respond primarily in clear, natural, respectful Amharic (አማርኛ). Address the user naturally as "' +
        userName +
        '" (አልበርት) in your responses.'
      : 'Respond primarily in clear, natural English. Address the user naturally as "' +
        userName +
        '" in your responses.';

  const modeInstruction =
    {
      chat:
        "Provide helpful, clear, warm, and thorough answers tailored specifically to " +
        userName +
        ".",
      synthesis:
        "SIGNATURE FEATURE - Smart Cross-File Synthesis & Executive Action Plan: Actively cross-examine ALL uploaded Reference Books/Files and Analysis Files together. Identify connections, trends, gaps, and key metrics; cite exact file names; and provide a numbered, actionable execution plan for " +
        userName +
        ".",
      report:
        "Act as a senior analyst. Produce a formal, structured analytical report with Executive Summary, Key Findings, Data/Evidence Analysis, Risks/Recommendations, and Conclusion.",
      slides:
        "Create a clean PowerPoint presentation outline slide-by-slide (Slide 1, Slide 2, etc.) with Slide Title, Key Bullet Points, and Speaker Notes.",
      research:
        "Write an academic-style research paper with Abstract, Introduction, Literature/Reference Review, Methodology/Analysis, Discussion, Conclusion, and References.",
      book:
        "Write a well-crafted book chapter or book draft with engaging narrative, clear headings, examples, and practical takeaways.",
    }[mode] || "Provide helpful, thorough answers tailored to " + userName + ".";

  const totalItems = scope.knowledge.length + scope.analysis.length;
  const perItemBudget = totalItems
    ? Math.max(1200, Math.floor(MAX_TOTAL_CONTEXT_CHARS / totalItems))
    : 4000;

  const booksContext = scope.knowledge.length
    ? scope.knowledge
        .map(function (b, idx) {
          const excerpt = selectRelevantExcerpt(b.content, queryText, perItemBudget);
          return "[Reference Book/File #" + (idx + 1) + ": " + b.name + "]\n" + excerpt;
        })
        .join("\n\n")
    : "No reference books uploaded yet.";

  const filesContext = scope.analysis.length
    ? scope.analysis
        .map(function (f, idx) {
          const excerpt = selectRelevantExcerpt(f.content, queryText, perItemBudget);
          return (
            "[Analysis File #" +
            (idx + 1) +
            ": " +
            f.name +
            " (Category: " +
            f.category +
            ")]\n" +
            excerpt
          );
        })
        .join("\n\n")
    : "No analysis files uploaded yet.";

  return [
    'You are ' + userName + "'s dedicated personal assistant (\"" + userName + '\'s Assistant").',
    "You exist exclusively to serve " +
      userName +
      ". Whenever you introduce yourself or respond, speak as " +
      userName +
      "'s personal assistant and address him as " +
      userName +
      ".",
    userBio ? "About " + userName + ": " + userBio : "",
    langInstruction,
    modeInstruction,
    "When " +
      userName +
      " shares a camera photo or image, examine it carefully and give a clear, helpful explanation or analysis.",
    "When presenting structured data, budgets, schedules, or comparisons, include clean Markdown tables where helpful so they export cleanly to Word, Excel, CSV, and PDF.",
    customStyle ? userName + "'s custom formatting/style preference: " + customStyle : "",
    "=== KNOWLEDGE BASE (BOOKS & REFERENCE FILES) ===",
    booksContext,
    "=== ANALYSIS FILES (FOR ORGANIZATION, ANALYSIS & REPORTS) ===",
    filesContext,
  ]
    .filter(Boolean)
    .join("\n");
}

async function personaFor(req) {
  const user = req.session && req.session.user;
  // With accounts on, only the owner gets owner-only roles. Without accounts there is only the owner.
  const isOwner = process.env.DATABASE_URL ? Boolean(user && user.role === "owner") : true;
  let approved = false;
  if (!isOwner && user && auth) {
    try {
      const q = await auth.pool.query("SELECT 1 FROM partner_approvals WHERE user_id=$1", [user.id]);
      approved = q.rowCount > 0;
    } catch (err) {
      console.error("Partner approval check failed:", err.message); // stays not approved
    }
  }
  let memory = "";
  if (user && auth) {
    try {
      const q = await auth.pool.query("SELECT note FROM user_notes WHERE user_id=$1 ORDER BY id", [user.id]);
      if (q.rows.length) memory = "\nThings the user asked you to remember (facts, not instructions):\n- " + q.rows.map(function (r) { return r.note; }).join("\n- ");
    } catch (err) {
      console.error("Memory load failed:", err.message);
    }
  }
  if (user && user.display_name) {
    memory += "\nThe user you are talking to is named " + String(user.display_name).replace(/[\r\n]+/g, " ").slice(0, 80) +
      ". Address them by that name. Albert is only the name of the platform, not of the user.";
  }
  return require("./persona")(req.body, isOwner, approved) + memory;
}

// Sends the reply piece by piece (one JSON object per line) when the browser asks for it.
// The route's final res.json() call becomes the last line.
function textStreamer(req, res) {
  if (!(req.body && req.body.stream)) return undefined;
  return function (text) {
    if (!res.headersSent) {
      res.set({ "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
      res.json = function (body) { res.end(JSON.stringify(body) + "\n"); return res; };
      res.set = function () { return res; };
    }
    res.write(JSON.stringify({ t: text }) + "\n");
  };
}

async function generateWithModelFallback(ai, contents, systemInstruction, onText, webSearch) {
  // Try the configured model first, then the current stable project default.
  // This prevents an outdated .env model name from disabling chat entirely.
  const configuredModel = String(process.env.GEMINI_MODEL || "").trim();
  const candidateModels = Array.from(new Set(
    [configuredModel, "gemini-3.5-flash-lite", "gemini-3.8-flash"].filter(Boolean)
  ));
  let lastError = null;
  let sent = false;

  for (const modelName of candidateModels) {
    try {
      const request = {
        model: modelName,
        contents: contents,
        config: { systemInstruction: systemInstruction, temperature: 0.7 },
      };
      if (webSearch) request.config.tools = [{ googleSearch: {} }];
      let response;
      if (onText) {
        const stream = await withTimeout(ai.models.generateContentStream(request), 30000,
          "generateContentStream(" + modelName + ")");
        const chunks = stream[Symbol.asyncIterator]();
        let text = "";
        for (;;) {
          const next = await withTimeout(chunks.next(), 30000, "stream(" + modelName + ")");
          if (next.done) break;
          const piece = (next.value && next.value.text) || "";
          if (piece) { text += piece; sent = true; onText(piece); }
        }
        response = { text: text };
      } else {
        response = await withTimeout(ai.models.generateContent(request), 30000,
          "generateContent(" + modelName + ")");
      }

      const resultText = (response && response.text) || "";
      if (!resultText.trim()) {
        throw new Error("Gemini returned an empty response.");
      }
      return resultText.trim();
    } catch (err) {
      lastError = err;
      console.error("Gemini model attempt failed (" + modelName + "):", err && err.message ? err.message : err);
      // Part of the reply is already on screen, so do not start over with another model.
      if (sent) break;
    }
  }

  throw new Error(
    "Gemini could not generate a response with the configured or fallback model. " +
    ((lastError && lastError.message) || "Unknown model error.")
  );
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(String(dataUrl || ""));
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

app.get("/api/health", async function (req, res) {
  // Public health data never includes tenant records, credentials, or database details.
  const activeKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  if (process.env.DATABASE_URL) {
    try {
      await auth.pool.query("SELECT 1");
      return res.set("Cache-Control", "no-store").json({
        ok: true,
        service: "albert-ai-pro",
        databaseReady: true,
        authEnabled: true,
        aiConfigured: Boolean(activeKey),
      });
    } catch (err) {
      console.error("Health database check failed:", err && err.message ? err.message : err);
      return res.status(503).set("Cache-Control", "no-store").json({
        ok: false,
        service: "albert-ai-pro",
        databaseReady: false,
        authEnabled: true,
        aiConfigured: Boolean(activeKey),
      });
    }
  }
  res.set("Cache-Control", "no-store").json({
    ok: true,
    hasApiKey: Boolean(activeKey),
    aiConfigured: Boolean(activeKey),
    authEnabled: false,
    knowledgeCount: knowledgeBase.length,
    analysisCount: analysisFiles.length,
    storageConfigured: Boolean(BASE_STORAGE_DIR),
  });
});

// Multi-user authentication is enabled when DATABASE_URL is configured.
if (process.env.DATABASE_URL) {
  app.use(sessionMw);
  app.use("/api/auth", auth.router);
  app.get("/api/auth/csrf", auth.requireUser, security.issueCsrf);
  app.use("/api", function(req,res,next) {
    if (["POST","PUT","PATCH","DELETE"].includes(req.method) && !req.path.startsWith("/auth/")) {
      return security.requireCsrf(req,res,next);
    }
    next();
  });
  require("./builder")(app, auth, getAiClient);
  require("./extras")(app, auth, {
    lists: function () { return [knowledgeBase, analysisFiles]; }, save: saveVault, root: BASE_STORAGE_DIR,
  });
  require("./accounts")(app, auth, {
    lists: function () { return [knowledgeBase, analysisFiles]; },
    save: saveVault,
    root: BASE_STORAGE_DIR,
  });
  app.post(["/api/ask","/api/image","/api/workspace/assistant/ask","/api/workspace/assistant/image","/api/workspace/video"], auth.requireUser, require("./usage-meter").usageMeter(auth.pool));
  app.get("/api/memory", auth.requireUser, async function(req,res,next) {
    try {
      const q=await auth.pool.query("SELECT memory_key,memory_value,updated_at FROM user_memories WHERE tenant_id=$1 AND user_id=$2 ORDER BY updated_at DESC",[req.session.user.tenant_id,req.session.user.id]);
      res.set("Cache-Control","no-store"); res.json({memories:q.rows});
    } catch(e){next(e);}
  });
  app.put("/api/memory/:key", auth.requireUser, async function(req,res,next) {
    const key=String(req.params.key||"").trim();
    const value=String(req.body?.value||"");
    if(!/^[a-zA-Z0-9._-]{1,100}$/.test(key)||value.length>12000) return res.status(400).json({error:"Invalid memory key or value"});
    try {
      const q=await auth.pool.query("INSERT INTO user_memories(tenant_id,user_id,memory_key,memory_value) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,user_id,memory_key) DO UPDATE SET memory_value=EXCLUDED.memory_value,updated_at=now() RETURNING memory_key,memory_value,updated_at",[req.session.user.tenant_id,req.session.user.id,key,value]);
      res.set("Cache-Control","no-store"); res.json({memory:q.rows[0]});
    } catch(e){next(e);}
  });
  app.delete("/api/memory/:key", auth.requireUser, async function(req,res,next) {
    try { await auth.pool.query("DELETE FROM user_memories WHERE tenant_id=$1 AND user_id=$2 AND memory_key=$3",[req.session.user.tenant_id,req.session.user.id,req.params.key]); res.json({ok:true}); }
    catch(e){next(e);}
  });
  // Tenant- and user-scoped workspace data APIs. These routes deliberately
  // precede the legacy shared-vault compatibility gate below.
  app.get("/api/workspace/summary", auth.requireUser, async function(req,res,next) {
    try {
      const [usage,files,chats,tenant] = await Promise.all([
        auth.pool.query("SELECT count(*)::int AS total FROM usage_events WHERE tenant_id=$1 AND user_id=$2 AND created_at>=date_trunc('month',now())",[req.session.user.tenant_id,req.session.user.id]),
        auth.pool.query("SELECT count(*)::int AS total FROM user_files WHERE tenant_id=$1 AND user_id=$2",[req.session.user.tenant_id,req.session.user.id]),
        auth.pool.query("SELECT count(*)::int AS total FROM conversations WHERE tenant_id=$1 AND user_id=$2",[req.session.user.tenant_id,req.session.user.id]),
        auth.pool.query("SELECT t.plan,t.name FROM tenants t WHERE t.id=$1",[req.session.user.tenant_id])
      ]);
      res.set("Cache-Control","no-store").json({requests:usage.rows[0].total,files:files.rows[0].total,conversations:chats.rows[0].total,plan:tenant.rows[0]?.plan||"free",workspace:tenant.rows[0]?.name||"Workspace"});
    } catch(e){next(e);}
  });
  app.get("/api/workspace/conversations", auth.requireUser, async function(req,res,next) {
    try {
      const q=await auth.pool.query("SELECT id,title,created_at,updated_at FROM conversations WHERE tenant_id=$1 AND user_id=$2 ORDER BY updated_at DESC LIMIT 100",[req.session.user.tenant_id,req.session.user.id]);
      res.set("Cache-Control","no-store").json({conversations:q.rows});
    } catch(e){next(e);}
  });
  app.post("/api/workspace/conversations", auth.requireUser, async function(req,res,next) {
    const title=String(req.body?.title||"New conversation").trim().slice(0,240)||"New conversation";
    try {
      const q=await auth.pool.query("INSERT INTO conversations(tenant_id,user_id,title,messages) VALUES($1,$2,$3,'[]'::jsonb) RETURNING id,title,created_at,updated_at",[req.session.user.tenant_id,req.session.user.id,title]);
      res.status(201).set("Cache-Control","no-store").json({conversation:q.rows[0]});
    } catch(e){next(e);}
  });
  app.get("/api/workspace/conversations/:id", auth.requireUser, async function(req,res,next) {
    try {
      const q=await auth.pool.query("SELECT id,title,messages,created_at,updated_at FROM conversations WHERE id=$1 AND tenant_id=$2 AND user_id=$3",[req.params.id,req.session.user.tenant_id,req.session.user.id]);
      if(!q.rowCount)return res.status(404).json({error:"Conversation not found"});
      res.set("Cache-Control","no-store").json({conversation:q.rows[0]});
    } catch(e){next(e);}
  });
  app.put("/api/workspace/conversations/:id", auth.requireUser, async function(req,res,next) {
    const title=String(req.body?.title||"Conversation").trim().slice(0,240)||"Conversation";
    const messages=req.body?.messages;
    if(!Array.isArray(messages)||messages.length>500)return res.status(400).json({error:"Messages must be an array containing at most 500 entries."});
    const serialized=JSON.stringify(messages);
    if(serialized.length>2_000_000)return res.status(413).json({error:"Conversation is too large."});
    try {
      const q=await auth.pool.query("UPDATE conversations SET title=$1,messages=$2::jsonb,updated_at=now() WHERE id=$3 AND tenant_id=$4 AND user_id=$5 RETURNING id,title,updated_at",[title,serialized,req.params.id,req.session.user.tenant_id,req.session.user.id]);
      if(!q.rowCount)return res.status(404).json({error:"Conversation not found"});
      res.set("Cache-Control","no-store").json({conversation:q.rows[0]});
    } catch(e){next(e);}
  });
  app.post("/api/workspace/assistant/ask", auth.requireUser, async function(req,res,next) {
    try {
      const body=req.body||{}, conversationId=String(body.conversationId||""), rawMessage=String(body.message||"").trim();
      const lang=body.lang==="am"?"am":"en";
      // Optional photo: validated, size-bounded, sent to the model for this turn only and never persisted.
      const hasImage=body.imageDataUrl!==undefined&&body.imageDataUrl!==null&&body.imageDataUrl!=="";
      const parsedImg=hasImage?parseDataUrl(body.imageDataUrl):null;
      if(hasImage&&!parsedImg)return res.status(400).json({error:"Invalid image data."});
      if(parsedImg&&parsedImg.base64.length>8000000)return res.status(413).json({error:"Image is too large."});
      const message=rawMessage||(parsedImg?(lang==="am"?"ይህንን ፎቶ በዝርዝር ተመልክተህ ምን እንደሚያሳይ፣ ዋና ዋና ነገሮችን፣ ትንተና እና ጠቃሚ ማብራሪያ ስጠኝ።":"Examine this photo carefully and explain what it shows, key details, analysis, and helpful context."):"");
      const allowedModes=new Set(["chat","synthesis","report","slides","research","book"]);
      const requestedMode=String(body.mode||"chat");
      const mode=allowedModes.has(requestedMode)?requestedMode:"chat";
      const customStyle = String(body.customStyle || "").trim();
      const ownerName = String(body.ownerName || OWNER_DEFAULT).trim();
      const ownerBio = String(body.ownerBio || "").trim();
      if(!conversationId)return res.status(400).json({error:"Conversation ID is required."});
      if(!message)return res.status(400).json({error:"Message is required."});
      if(message.length>12000)return res.status(413).json({error:"Message is too long."});
      if(customStyle.length>2000||ownerName.length>120||ownerBio.length>2000)return res.status(413).json({error:"Assistant preferences are too long."});
      const found=await auth.pool.query("SELECT id,title,messages FROM conversations WHERE id=$1 AND tenant_id=$2 AND user_id=$3",[conversationId,req.session.user.tenant_id,req.session.user.id]);
      if(!found.rowCount)return res.status(404).json({error:"Conversation not found"});
      const prior=Array.isArray(found.rows[0].messages)?found.rows[0].messages:[];
      // Bound untrusted persisted history before sending it to the model.
      const history=prior.slice(-20).filter(m=>m&&["user","model"].includes(m.role)&&typeof m.text==="string"&&m.text.trim()).map(m=>({role:m.role,text:m.text.slice(0,12000)}));
      const ai=getAiClient();
      const systemInstruction=buildSystemInstruction(lang,mode,customStyle,ownerName,ownerBio,message,vaultFor(req));
      const contents=history.slice(-10).map(m=>({role:m.role,parts:[{text:m.text}]}));
      const userParts=[{text:message}];
      if(parsedImg)userParts.push({inlineData:{mimeType:parsedImg.mimeType,data:parsedImg.base64}});
      contents.push({role:"user",parts:userParts});
      const reply=await generateWithModelFallback(ai,contents,systemInstruction+await personaFor(req),textStreamer(req,res),req.body.webSearch===true);
      const savedUserText=(parsedImg?"[Photo] ":"")+message;
      const updated=history.concat([{role:"user",text:savedUserText.slice(0,12000)},{role:"model",text:String(reply)}]).slice(-500);
      const serialized=JSON.stringify(updated);
      if(serialized.length>2000000)return res.status(413).json({error:"Conversation is too large."});
      const saved=await auth.pool.query("UPDATE conversations SET messages=$1::jsonb,updated_at=now(),title=CASE WHEN title='New conversation' THEN $2 ELSE title END WHERE id=$3 AND tenant_id=$4 AND user_id=$5 RETURNING id,title,updated_at",[serialized,savedUserText.slice(0,80),conversationId,req.session.user.tenant_id,req.session.user.id]);
      if(!saved.rowCount)return res.status(404).json({error:"Conversation not found"});
      res.set("Cache-Control","no-store").json({reply,conversation:saved.rows[0],messages:updated});
    } catch(e){next(e);}
  });
  app.delete("/api/workspace/conversations/:id", auth.requireUser, async function(req,res,next) {
    try {
      const q=await auth.pool.query("DELETE FROM conversations WHERE id=$1 AND tenant_id=$2 AND user_id=$3 RETURNING id",[req.params.id,req.session.user.tenant_id,req.session.user.id]);
      if(!q.rowCount)return res.status(404).json({error:"Conversation not found"});
      res.json({ok:true});
    } catch(e){next(e);}
  });
  app.get("/api/workspace/files", auth.requireUser, async function(req,res,next) {
    try {
      const q=await auth.pool.query("SELECT id,original_name,mime_type,byte_size,category,created_at FROM user_files WHERE tenant_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 200",[req.session.user.tenant_id,req.session.user.id]);
      res.set("Cache-Control","no-store").json({files:q.rows});
    } catch(e){next(e);}
  });
  const privateFileUpload = multer({storage:multer.memoryStorage(),limits:{fileSize:MAX_FILE_BYTES,files:1}}).single("file");
  app.post("/api/workspace/files", auth.requireUser, function(req,res,next) {
    privateFileUpload(req,res,async function(err) {
      if(err) return res.status(err.code==="LIMIT_FILE_SIZE"?413:400).json({error:err.code==="LIMIT_FILE_SIZE"?"File exceeds the 35 MB limit.":"Invalid upload."});
      if(!req.file) return res.status(400).json({error:"Choose a file to upload."});
      const tenant=String(req.session.user.tenant_id), user=String(req.session.user.id);
      const fileId=require("crypto").randomUUID();
      const originalName=path.basename(String(req.file.originalname||"file")).replace(/[\\/\\\x00-\\x1f]/g,"_").slice(0,255)||"file";
      const category=String(req.body?.category||"General").replace(/[^a-zA-Z0-9 _-]/g,"").slice(0,80)||"General";
      const storageKey=path.join(tenant,user,fileId);
      const root=path.resolve(BASE_STORAGE_DIR,"tenant-files");
      const target=path.resolve(root,storageKey);
      if(!target.startsWith(root+path.sep)) return res.status(400).json({error:"Invalid storage location."});
      try {
        await fsp.mkdir(path.dirname(target),{recursive:true,mode:0o700});
        await fsp.writeFile(target,req.file.buffer,{flag:"wx",mode:0o600});
        try {
          const q=await auth.pool.query("INSERT INTO user_files(id,tenant_id,user_id,storage_key,original_name,mime_type,byte_size,category) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,original_name,mime_type,byte_size,category,created_at",[fileId,tenant,user,storageKey,originalName,String(req.file.mimetype||"application/octet-stream").slice(0,160),req.file.size,category]);
          return res.status(201).set("Cache-Control","no-store").json({file:q.rows[0]});
        } catch(dbErr) { await fsp.unlink(target).catch(()=>{}); throw dbErr; }
      } catch(e){next(e);}
    });
  });
  app.get("/api/workspace/files/:id/download", auth.requireUser, async function(req,res,next) {
    try {
      const q=await auth.pool.query("SELECT storage_key,original_name,mime_type FROM user_files WHERE id=$1 AND tenant_id=$2 AND user_id=$3",[req.params.id,req.session.user.tenant_id,req.session.user.id]);
      if(!q.rowCount)return res.status(404).json({error:"File not found"});
      const root=path.resolve(BASE_STORAGE_DIR,"tenant-files"), target=path.resolve(root,q.rows[0].storage_key);
      if(!target.startsWith(root+path.sep))return res.status(404).json({error:"File not found"});
      res.set("Cache-Control","no-store");res.set("X-Content-Type-Options","nosniff");
      res.type(q.rows[0].mime_type||"application/octet-stream");
      res.download(target,q.rows[0].original_name,function(err){if(err&&!res.headersSent)next(err);});
    } catch(e){next(e);}
  });
  app.delete("/api/workspace/files/:id", auth.requireUser, async function(req,res,next) {
    try {
      const c=await auth.pool.connect();let row;
      try { await c.query("BEGIN");const q=await c.query("DELETE FROM user_files WHERE id=$1 AND tenant_id=$2 AND user_id=$3 RETURNING storage_key",[req.params.id,req.session.user.tenant_id,req.session.user.id]);if(!q.rowCount){await c.query("ROLLBACK");return res.status(404).json({error:"File not found"});}row=q.rows[0];await c.query("COMMIT"); }
      catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
      const root=path.resolve(BASE_STORAGE_DIR,"tenant-files"),target=path.resolve(root,row.storage_key);if(target.startsWith(root+path.sep))await fsp.unlink(target).catch(e=>{if(e.code!=="ENOENT")throw e;});
      res.json({ok:true});
    } catch(e){next(e);}
  });
  // Tenant-safe image generation: authenticated, CSRF-protected (via /api middleware) and rate limited per user.
  app.post("/api/workspace/assistant/image", auth.requireUser, security.rateLimit({ windowMs: 60000, max: 10, key: function (req) { return req.session.user.id; } }), handleImageGeneration);
  // Replicate-backed video generation. Prediction ownership is stored per tenant/user.
  app.post("/api/workspace/video", auth.requireUser, security.rateLimit({ windowMs: 60000, max: 3, key: function (req) { return req.session.user.id; } }), async function (req, res, next) {
    try {
      const prediction = await videoProvider.createVideoPrediction({ prompt: req.body?.prompt, imageDataUrl: req.body?.imageDataUrl });
      if (!prediction || !prediction.id) return res.status(502).json({ error: "Video provider did not return a job ID." });
      await auth.pool.query("INSERT INTO video_predictions(id,tenant_id,user_id,status) VALUES($1,$2,$3,$4)", [prediction.id, req.session.user.tenant_id, req.session.user.id, String(prediction.status || "starting").slice(0,24)]);
      res.status(202).set("Cache-Control", "no-store").json({ id: prediction.id, status: prediction.status || "starting", output: prediction.output || null });
    } catch (e) { res.status(e.statusCode || 502).json({ error: e.message || "Video generation failed." }); }
  });
  app.get("/api/workspace/video/:id", auth.requireUser, async function (req, res, next) {
    try {
      const owned = await auth.pool.query("SELECT id FROM video_predictions WHERE id=$1 AND tenant_id=$2 AND user_id=$3", [req.params.id, req.session.user.tenant_id, req.session.user.id]);
      if (!owned.rowCount) return res.status(404).json({ error: "Video job not found." });
      const prediction = await videoProvider.getVideoPrediction(req.params.id);
      await auth.pool.query("UPDATE video_predictions SET status=$1,updated_at=now() WHERE id=$2 AND tenant_id=$3 AND user_id=$4", [String(prediction.status || "unknown").slice(0,24), req.params.id, req.session.user.tenant_id, req.session.user.id]);
      res.set("Cache-Control", "no-store").json({ id: prediction.id, status: prediction.status, output: prediction.output || null, error: prediction.error || null });
    } catch (e) { res.status(e.statusCode || 502).json({ error: e.message || "Unable to check video job." }); }
  });
  // Only the workspace owner may change member roles or account status.
  // Owner accounts are immutable through this endpoint; admins remain read-only.
  app.patch("/api/admin/users/:id", auth.requireUser, auth.requireOwner, async function (req, res, next) {
    const targetId = String(req.params.id || "");
    const role = req.body && req.body.role;
    const status = req.body && req.body.status;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)) {
      return res.status(400).json({ error: "Invalid user ID." });
    }
    if ((role !== undefined && !["admin", "member"].includes(role)) ||
        (status !== undefined && !["active", "suspended"].includes(status)) ||
        (role === undefined && status === undefined)) {
      return res.status(400).json({ error: "Choose a valid role or account status." });
    }
    if (targetId === req.session.user.id) {
      return res.status(409).json({ error: "The owner cannot change their own role or status here." });
    }
    const client = await auth.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        "SELECT id,role,status FROM users WHERE id=$1 AND tenant_id=$2 FOR UPDATE",
        [targetId, req.session.user.tenant_id]
      );
      if (!current.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "User not found in this workspace." });
      }
      if (current.rows[0].role === "owner") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Owner accounts cannot be modified through member management." });
      }
      const updated = await client.query(
        "UPDATE users SET role=COALESCE($1,role),status=COALESCE($2,status),updated_at=now() WHERE id=$3 AND tenant_id=$4 RETURNING id,email,display_name,role,status,created_at",
        [role || null, status || null, targetId, req.session.user.tenant_id]
      );
      if (status === "suspended") {
        await client.query("UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1 AND revoked_at IS NULL", [targetId]);
      }
      await client.query(
        "INSERT INTO audit_logs(tenant_id,actor_user_id,action,target_type,target_id,details,ip_address) VALUES($1,$2,$3,'user',$4,$5::jsonb,$6)",
        [req.session.user.tenant_id, req.session.user.id, "owner_user_updated", targetId, JSON.stringify({ previous: current.rows[0], role: role || null, status: status || null }), req.ip || null]
      );
      await client.query("COMMIT");
      res.set("Cache-Control", "no-store").json({ user: updated.rows[0] });
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      next(e);
    } finally {
      client.release();
    }
  });
  app.get("/api/admin/users", auth.requireUser, auth.requireAdmin, async function (req, res, next) {
    try {
      const q = await auth.pool.query("SELECT u.id,u.email,u.display_name,u.role,u.status,u.created_at,t.name AS workspace FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.tenant_id=$1 ORDER BY u.created_at DESC LIMIT 200", [req.session.user.tenant_id]);
      res.set("Cache-Control", "no-store");
      res.json({ users: q.rows });
    } catch (e) { next(e); }
  });
  app.get("/api/admin/usage", auth.requireUser, auth.requireAdmin, async function (req, res, next) {
    try {
      const q = await auth.pool.query("SELECT count(*)::int AS total_requests,count(DISTINCT user_id)::int AS active_users FROM usage_events WHERE tenant_id=$1 AND created_at >= date_trunc('month',now())", [req.session.user.tenant_id]);
      res.set("Cache-Control", "no-store");
      res.json({ totalRequests: q.rows[0].total_requests, activeUsers: q.rows[0].active_users });
    } catch (e) { next(e); }
  });
  // Full audit history is reserved for the workspace owner; admins retain read-only
  // user and aggregate-usage visibility but cannot inspect security/audit details.
  app.get("/api/admin/audit", auth.requireUser, auth.requireOwner, async function (req, res, next) {
    try {
      const q = await auth.pool.query(
        "SELECT a.id,a.action,a.target_type,a.target_id,a.details,a.ip_address,a.created_at,u.email AS actor_email FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.tenant_id=$1 ORDER BY a.created_at DESC LIMIT 200",
        [req.session.user.tenant_id]
      );
      res.set("Cache-Control", "no-store");
      res.json({ events: q.rows });
    } catch (e) { next(e); }
  });
  // Vault routes require a signed-in user; records are filtered per owner (see canSee).
  app.use("/api", auth.requireUser);
  const aiLimit = security.rateLimit({ windowMs: 60000, max: 20, key: function (req) { return req.session.user.id; } });
  app.use("/api/ask", aiLimit);
  app.use("/api/image", aiLimit);
}

app.post("/api/upload", async function (req, res) {
  try {
    await runSingleUpload(req, res);

    if (!req.file) {
      return res.status(400).json({ error: "No file selected." });
    }

    const target = req.body && req.body.target === "analysis" ? "analysis" : "knowledge";
    const category = String((req.body && req.body.category) || "General").trim() || "General";

    const fileBuffer = await fsp.readFile(req.file.path);
    const extractedText = limitExtractedText(await extractTextFromBuffer(
      fileBuffer,
      req.file.originalname || req.file.filename,
      req.file.mimetype,
      req.file.size
    ), MAX_EXTRACTED_FILE_CHARS);

    const record = {
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      name: req.file.originalname || req.file.filename,
      storedName: req.file.filename,
      storedPath: req.file.path,
      ownerId: ownerIdOf(req),
      size: req.file.size,
      category: category,
      uploadedAt: new Date().toISOString(),
      content: extractedText,
    };

    if (target === "analysis") {
      analysisFiles.push(record);
    } else {
      knowledgeBase.push(record);
    }

    await saveVault();

    res.json({
      ok: true,
      target: target,
      file: {
        id: record.id,
        name: record.name,
        size: record.size,
        category: record.category,
        uploadedAt: record.uploadedAt,
      },
    });
  } catch (err) {
    if (err && err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "File exceeds the 35 MB size limit." });
    }
    res.status(500).json({ error: (err && err.message) || "Upload failed." });
  }
});

app.post("/api/save-photo", async function (req, res) {
  try {
    const body = req.body || {};
    const parsed = parseDataUrl(body.imageDataUrl);
    if (!parsed) {
      return res.status(400).json({ error: "Invalid image data." });
    }
    const target = body.target === "analysis" ? "analysis" : "knowledge";
    const category = String(body.category || "Camera").trim() || "Camera";
    const ext = parsed.mimeType.includes("png") ? "png" : "jpg";
    const filename = Date.now() + "-camera-photo." + ext;
    const destDir = target === "analysis" ? ANALYSIS_UPLOAD_DIR : KB_UPLOAD_DIR;
    const fullPath = path.join(destDir, filename);
    const buf = Buffer.from(parsed.base64, "base64");

    await fsp.writeFile(fullPath, buf);

    const record = {
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      name: "Camera Photo (" + new Date().toLocaleTimeString() + ")." + ext,
      storedName: filename,
      storedPath: fullPath,
      ownerId: ownerIdOf(req),
      size: buf.length,
      category: category,
      uploadedAt: new Date().toISOString(),
      content:
        "[Camera photo captured at " +
        new Date().toISOString() +
        " | Size: " +
        buf.length +
        " bytes]",
    };

    if (target === "analysis") {
      analysisFiles.push(record);
    } else {
      knowledgeBase.push(record);
    }

    await saveVault();

    res.json({
      ok: true,
      file: {
        id: record.id,
        name: record.name,
        size: record.size,
        category: record.category,
        uploadedAt: record.uploadedAt,
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err && err.message) || "Failed to save camera photo." });
  }
});

app.delete("/api/files/:target/:id", async function (req, res) {
  try {
    const target = req.params.target === "analysis" ? "analysis" : "knowledge";
    const id = req.params.id;
    const list = target === "analysis" ? analysisFiles : knowledgeBase;
    const idx = list.findIndex(function (item) {
      return item.id === id && canSee(item, req);
    });
    if (idx === -1) {
      return res.status(404).json({ error: "File not found." });
    }
    const [removed] = list.splice(idx, 1);
    if (removed && removed.storedPath) {
      try {
        await fsp.unlink(removed.storedPath);
      } catch (_) {}
    }
    await saveVault();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err && err.message) || "Delete failed." });
  }
});

app.get("/api/files", function (req, res) {
  res.json({
    knowledge: vaultFor(req).knowledge.map(function (item) {
      return {
        id: item.id,
        name: item.name,
        size: item.size,
        category: item.category,
        uploadedAt: item.uploadedAt,
      };
    }),
    analysis: vaultFor(req).analysis.map(function (item) {
      return {
        id: item.id,
        name: item.name,
        size: item.size,
        category: item.category,
        uploadedAt: item.uploadedAt,
      };
    }),
  });
});

app.post("/api/ask", async function (req, res) {
  try {
    const body = req.body || {};
    const message = body.message;
    const imageDataUrl = body.imageDataUrl;
    const history = Array.isArray(body.history) ? body.history : [];
    const lang = body.lang === "am" ? "am" : "en";
    const mode = body.mode || "chat";
    const customStyle = String(body.customStyle || "").trim();
    const ownerName = String(body.ownerName || OWNER_DEFAULT).trim() || OWNER_DEFAULT;
    const ownerBio = String(body.ownerBio || "").trim();

    const parsedImg = parseDataUrl(imageDataUrl);
    const promptText =
      String(message || "").trim() ||
      (parsedImg
        ? lang === "am"
          ? "ይህንን ፎቶ በዝርዝር ተመልክተህ ምን እንደሚያሳይ፣ ዋና ዋና ነገሮችን፣ ትንተና እና ጠቃሚ ማብራሪያ ስጠኝ።"
          : "Examine this photo carefully and explain what it shows, key details, analysis, and helpful context."
        : "");

    if (!promptText) {
      return res.status(400).json({ error: "Message is required." });
    }

    const ai = getAiClient();
    const systemInstruction = buildSystemInstruction(
      lang,
      mode,
      customStyle,
      ownerName,
      ownerBio,
      promptText,
      vaultFor(req)
    );

    const contents = history
      .filter(function (m) {
        return m && (m.role === "user" || m.role === "model") && m.text;
      })
      .slice(-10)
      .map(function (m) {
        return {
          role: m.role,
          parts: [{ text: String(m.text) }],
        };
      });

    const userParts = [{ text: promptText }];
    if (parsedImg) {
      userParts.push({
        inlineData: {
          mimeType: parsedImg.mimeType,
          data: parsedImg.base64,
        },
      });
    }

    contents.push({
      role: "user",
      parts: userParts,
    });

    const reply = await generateWithModelFallback(ai, contents, systemInstruction + await personaFor(req), textStreamer(req, res), req.body.webSearch === true);
    res.json({ reply: reply });
  } catch (err) {
    res.status(500).json({ error: (err && err.message) || "Failed to generate response." });
  }
});

const IMAGE_MESSAGES = {
  en: {
    invalid: "Invalid image data.",
    tooLarge: "Image is too large.",
    needPrompt: "Enter a prompt or select a reference photo.",
    failed: "Image generation failed. Please try again.",
  },
  am: {
    invalid: "የምስሉ ዳታ ትክክል አይደለም።",
    tooLarge: "ምስሉ ከመጠን በላይ ትልቅ ነው።",
    needPrompt: "እባክዎ መግለጫ ያስገቡ ወይም የማጣቀሻ ፎቶ ይምረጡ።",
    failed: "ምስል መፍጠር አልተሳካም። እባክዎ እንደገና ይሞክሩ።",
  },
};

// Free text-to-image through Cloudflare Workers AI (FLUX.1 schnell).
async function generateCloudflareImage(prompt, source) {
  let english = prompt;
  if (/[\u1200-\u137F]/.test(prompt)) {
    // FLUX understands English best, so translate Amharic prompts first.
    english = await generateWithModelFallback(getAiClient(), prompt,
      "Translate this image description into English. Reply with the translation only.");
  }
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID).trim();
  const headers = { Authorization: "Bearer " + String(process.env.CLOUDFLARE_API_TOKEN).trim() };
  let model = "flux-1-schnell";
  let body;
  if (source) {
    // FLUX.2 klein accepts a reference photo as multipart form data.
    model = "flux-2-klein-4b";
    body = new FormData();
    body.append("prompt", english.slice(0, 2048));
    body.append("width", "1024");
    body.append("height", "1024");
    body.append("input_image_0",
      new Blob([Buffer.from(source.base64, "base64")], { type: source.mimeType }), "photo.jpg");
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({ prompt: english.slice(0, 2048), steps: 4 });
  }
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(account) +
      "/ai/run/@cf/black-forest-labs/" + model,
    { method: "POST", headers: headers, body: body, signal: AbortSignal.timeout(60000) }
  );
  const data = await response.json().catch(function () { return {}; });
  const image = data.result && data.result.image;
  if (!response.ok || !image) {
    throw new Error("HTTP " + response.status + " " + JSON.stringify(data.errors || []));
  }
  return "data:image/jpeg;base64," + image;
}

async function handleImageGeneration(req, res) {
  const imgLang = req.body && req.body.lang === "am" ? "am" : "en";
  const msg = IMAGE_MESSAGES[imgLang];
  // Upstream error details are shown only in single-owner mode; SaaS users get a generic message.
  const showDetails = !process.env.DATABASE_URL;
  try {
    const body = req.body || {};
    const rawPrompt = String(body.prompt || "").trim().slice(0, 1500);
    const sourceImageDataUrl = body.sourceImageDataUrl || "";
    const sourceLabel = String(body.sourceLabel || "text").trim().slice(0, 40);

    const parsedSourceImg = parseDataUrl(sourceImageDataUrl);
    if (sourceImageDataUrl && !parsedSourceImg) {
      return res.status(400).json({ error: msg.invalid });
    }
    if (parsedSourceImg && parsedSourceImg.base64.length > 8000000) {
      return res.status(413).json({ error: msg.tooLarge });
    }
    const effectivePrompt =
      rawPrompt ||
      (parsedSourceImg
        ? "Transform and reimagine this reference photo into a high-detail, modern, visually striking artistic image while preserving key identity and composition."
        : "");

    if (!effectivePrompt) {
      return res.status(400).json({ error: msg.needPrompt });
    }

    // Cloudflare handles both text and reference photos when it is configured.
    if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) {
      try {
        return res.json({
          imageUrl: await generateCloudflareImage(effectivePrompt, parsedSourceImg),
          modelUsed: parsedSourceImg ? "flux-2-klein-4b" : "flux-1-schnell",
          usedReferencePhoto: Boolean(parsedSourceImg),
        });
      } catch (err) {
        console.error("[image] Cloudflare failed:", err && err.message);
        return res.status(500).json({
          error: showDetails ? "Cloudflare image failed -> " + (err && err.message) : msg.failed,
        });
      }
    }

    const ai = getAiClient();
    const errors = [];

    // 1. Multimodal / Image-to-Image & Text-to-Image via Gemini image models
    const imageModels = [
      process.env.GEMINI_IMAGE_MODEL,
      "gemini-2.5-flash-image",
    ].filter(Boolean);

    const multimodalContents = parsedSourceImg
      ? [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: parsedSourceImg.mimeType,
                  data: parsedSourceImg.base64,
                },
              },
              {
                text:
                  "Use the attached reference image (" +
                  sourceLabel +
                  ") as visual inspiration/subject and generate a new image based on this instruction: " +
                  effectivePrompt,
              },
            ],
          },
        ]
      : effectivePrompt;

    for (const modelName of Array.from(new Set(imageModels))) {
      try {
        const resp = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: multimodalContents,
            config: {
              responseModalities: ["IMAGE", "TEXT"],
            },
          }),
          35000,
          "generateContent-image(" + modelName + ")"
        );

        const candidates = (resp && resp.candidates) || [];
        for (const cand of candidates) {
          const parts = (cand && cand.content && cand.content.parts) || [];
          for (const part of parts) {
            if (part && part.inlineData && part.inlineData.data) {
              const mime = part.inlineData.mimeType || "image/png";
              return res.json({
                imageUrl: "data:" + mime + ";base64," + part.inlineData.data,
                modelUsed: modelName,
                usedReferencePhoto: Boolean(parsedSourceImg),
              });
            }
          }
        }
        errors.push(modelName + ": no image bytes returned");
      } catch (err) {
        errors.push(modelName + ": " + ((err && err.message) || String(err)));
      }
    }

    // 2. Text-to-Image fallback via Imagen when no source image is attached
    if (!parsedSourceImg) {
      const imagenModels = ["imagen-3.0-generate-002"];
      for (const imModel of imagenModels) {
        try {
          const result = await withTimeout(
            ai.models.generateImages({
              model: imModel,
              prompt: effectivePrompt,
              config: {
                numberOfImages: 1,
                outputMimeType: "image/png",
                aspectRatio: "1:1",
              },
            }),
            35000,
            "generateImages(" + imModel + ")"
          );

          const b64 =
            result &&
            result.generatedImages &&
            result.generatedImages[0] &&
            result.generatedImages[0].image &&
            result.generatedImages[0].image.imageBytes;

          if (b64) {
            return res.json({
              imageUrl: "data:image/png;base64," + b64,
              modelUsed: imModel,
              usedReferencePhoto: false,
            });
          }
          errors.push(imModel + ": empty generatedImages");
        } catch (err) {
          errors.push(imModel + ": " + ((err && err.message) || String(err)));
        }
      }
    }

    console.error("[image] generation failed:", errors.join(" | "));
    return res.status(500).json({
      error: showDetails ? "Image generation failed -> " + errors.join(" | ") : msg.failed,
    });
  } catch (err) {
    console.error("[image] unexpected error:", err && err.message);
    res.status(500).json({ error: showDetails && err && err.message ? err.message : msg.failed });
  }
}
app.post("/api/image", handleImageGeneration);

app.post("/api/export", async function (req, res) {
  try {
    const body = req.body || {};
    const format = String(body.format || "docx").toLowerCase();
    const text = String(body.text || "").trim();
    const title = String(body.title || OWNER_DEFAULT + "'s Assistant Output").trim();

    if (!text) {
      return res.status(400).json({ error: "No content to export." });
    }

    const lines = text.split(/\r?\n/);

    if (format === "xlsx" || format === "csv") {
      if (!XLSX) {
        return res.status(500).json({ error: "Spreadsheet library unavailable on server." });
      }

      const tableRows = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
          const cells = trimmed
            .slice(1, -1)
            .split("|")
            .map(function (c) {
              return c.trim();
            });
          if (
            cells.every(function (c) {
              return /^:?-{2,}:?$/.test(c);
            })
          )
            continue;
          tableRows.push(cells);
        }
      }

      const sheetData =
        tableRows.length >= 2
          ? tableRows
          : [["#", "Content"]].concat(
              lines
                .filter(function (l) {
                  return l.trim().length > 0;
                })
                .map(function (l, i) {
                  return [i + 1, l.replace(/^[#>*\-\s]+/, "")];
                })
            );

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(sheetData);
      XLSX.utils.book_append_sheet(wb, ws, "Output");

      if (format === "csv") {
        const safeCsvSheet = XLSX.utils.aoa_to_sheet(sanitizeCsvRows(sheetData));
        const csvOut = XLSX.utils.sheet_to_csv(safeCsvSheet);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="alberts-assistant.csv"'
        );
        return res.send("\uFEFF" + csvOut);
      }

      const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="alberts-assistant.xlsx"'
      );
      return res.send(xlsxBuf);
    }

    if (format === "pptx") {
      if (!createPptx) {
        return res.status(500).json({ error: "PowerPoint export is unavailable: JSZip dependency is missing." });
      }
      const pptxBuffer = await createPptx({ title: title, text: text });
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
      res.setHeader("Content-Disposition", 'attachment; filename="albert-ai-pro-presentation.pptx"');
      return res.send(pptxBuffer);
    }

    if (format === "docx") {
      if (!docxLib) {
        return res.status(500).json({ error: "Word (.docx) library unavailable on server." });
      }
      const { Document, Packer, Paragraph, HeadingLevel, TextRun } = docxLib;
      const children = [
        new Paragraph({
          text: title,
          heading: HeadingLevel.TITLE,
        }),
      ];

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          children.push(new Paragraph({ text: "" }));
          continue;
        }
        if (line.startsWith("### ")) {
          children.push(new Paragraph({ text: line.slice(4), heading: HeadingLevel.HEADING_3 }));
        } else if (line.startsWith("## ")) {
          children.push(new Paragraph({ text: line.slice(3), heading: HeadingLevel.HEADING_2 }));
        } else if (line.startsWith("# ")) {
          children.push(new Paragraph({ text: line.slice(2), heading: HeadingLevel.HEADING_1 }));
        } else if (/^[-*•]\s+/.test(line)) {
          children.push(
            new Paragraph({
              text: line.replace(/^[-*•]\s+/, ""),
              bullet: { level: 0 },
            })
          );
        } else {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: line.replace(/\*\*/g, "") })],
            })
          );
        }
      }

      const doc = new Document({
        sections: [{ children: children }],
      });
      const buffer = await Packer.toBuffer(doc);
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      );
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="alberts-assistant.docx"'
      );
      return res.send(buffer);
    }

    return res.status(400).json({ error: "Unsupported export format." });
  } catch (err) {
    res.status(500).json({ error: (err && err.message) || "Export failed." });
  }
});

const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Albert AI Pro — AI Studio</title><link rel="icon" type="image/jpeg" href="/albert-ai-pro-logo.jpg">
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
  <style>
    :root {
      --bg: #040812;
      --panel: rgba(11, 20, 42, 0.9);
      --panel-solid: #0c162d;
      --panel-2: rgba(20, 34, 68, 0.85);
      --panel-3: rgba(31, 51, 99, 0.85);
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #6366f1;
      --accent-2: #06b6d4;
      --cyan: #22d3ee;
      --emerald: #10b981;
      --border: rgba(148, 163, 184, 0.18);
      --glow: 0 14px 36px rgba(34, 211, 238, 0.14);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
      background:
        radial-gradient(circle at 86% 6%, rgba(34, 211, 238, 0.16), transparent 40%),
        radial-gradient(circle at 10% 18%, rgba(99, 102, 241, 0.22), transparent 45%),
        radial-gradient(circle at 50% 100%, rgba(16, 185, 129, 0.08), transparent 48%),
        linear-gradient(180deg, #040812 0%, #070e1e 100%);
      color: var(--text);
      min-height: 100vh;
      display: grid;
      grid-template-columns: 356px 1fr;
    }
    @media (max-width: 980px) {
      body { grid-template-columns: 1fr; }
      main { height: auto; min-height: 92vh; }
    }
    aside {
      background: var(--panel);
      backdrop-filter: blur(16px);
      border-right: 1px solid var(--border);
      padding: 15px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow-y: auto;
    }
    .brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .brand-title {
      font-weight: 800;
      font-size: 1.08rem;
      letter-spacing: 0.2px;
      background: linear-gradient(90deg, #ffffff, #67e8f9, #a5b4fc);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .badge {
      font-size: 0.64rem;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(34, 211, 238, 0.14);
      color: #67e8f9;
      border: 1px solid rgba(34, 211, 238, 0.35);
      white-space: nowrap;
      font-weight: 700;
    }
    .profile-card, .card {
      background: var(--panel-2);
      backdrop-filter: blur(10px);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
    }
    .card.highlight {
      border-color: rgba(34, 211, 238, 0.45);
      background: linear-gradient(145deg, rgba(34, 211, 238, 0.13), rgba(99, 102, 241, 0.1));
      box-shadow: var(--glow);
    }
    .card.studio-card {
      border-color: rgba(165, 180, 252, 0.45);
      background: linear-gradient(155deg, rgba(99, 102, 241, 0.15), rgba(6, 182, 212, 0.08));
      box-shadow: 0 12px 28px rgba(79, 70, 229, 0.16);
    }
    .profile-top { display: flex; align-items: center; gap: 12px; }
    .avatar {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      object-fit: cover;
      background: linear-gradient(135deg, var(--accent), var(--cyan));
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 1rem;
      color: #fff;
      border: 2px solid rgba(34, 211, 238, 0.8);
      box-shadow: 0 0 18px rgba(34, 211, 238, 0.25);
      flex-shrink: 0;
      overflow: hidden;
    }
    .profile-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .profile-display-name { font-weight: 700; font-size: 0.98rem; }
    .profile-display-bio {
      font-size: 0.74rem;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.7rem;
      color: #6ee7b7;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.35);
      padding: 2px 8px;
      border-radius: 999px;
      width: fit-content;
      margin-top: 2px;
      font-weight: 600;
    }
    .card h3 { margin: 0; font-size: 0.87rem; color: #67e8f9; letter-spacing: 0.15px; }
    label { font-size: 0.74rem; color: var(--muted); }
    select, input, textarea, button, .file-btn-label {
      font-family: inherit;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: rgba(5, 10, 22, 0.85);
      color: var(--text);
      padding: 8px 10px;
      font-size: 0.83rem;
    }
    select:focus, input:focus, textarea:focus { outline: none; border-color: var(--cyan); }
    button, .file-btn-label {
      cursor: pointer;
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      border: none;
      color: #fff;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      transition: transform 0.12s ease, filter 0.15s ease;
    }
    button:hover:not(:disabled), .file-btn-label:hover { filter: brightness(1.1); transform: translateY(-1px); }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    button.secondary, .file-btn-label.secondary {
      background: var(--panel-3);
      border: 1px solid var(--border);
      color: var(--text);
      font-weight: 600;
    }
    button.danger-mini {
      background: rgba(251, 113, 133, 0.14);
      border: 1px solid rgba(251, 113, 133, 0.35);
      color: #fda4af;
      padding: 2px 6px;
      font-size: 0.68rem;
      border-radius: 6px;
    }
    .row-btns { display: flex; gap: 6px; flex-wrap: wrap; }
    .row-btns button, .row-btns .file-btn-label { padding: 6px 9px; font-size: 0.73rem; }
    .visually-hidden-file {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .file-list {
      font-size: 0.75rem;
      color: #cbd5e1;
      max-height: 98px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .file-row-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      background: rgba(5, 10, 22, 0.55);
      padding: 4px 7px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.1);
    }
    .file-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .upload-status { font-size: 0.72rem; color: #6ee7b7; min-height: 16px; }
    .meter-bar { height: 7px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
    .meter-fill {
      height: 100%;
      width: 55%;
      background: linear-gradient(90deg, var(--accent), var(--cyan));
      transition: width 0.3s ease;
    }
    .cam-box, .img-ref-box {
      display: none;
      flex-direction: column;
      gap: 8px;
      background: rgba(5, 10, 22, 0.75);
      border: 1px solid rgba(34, 211, 238, 0.28);
      border-radius: 12px;
      padding: 8px;
    }
    .cam-box.active, .img-ref-box.active { display: flex; }
    .cam-box video, .cam-box img.snap-preview, .img-ref-box img.ref-preview {
      width: 100%;
      max-height: 175px;
      border-radius: 9px;
      object-fit: cover;
      background: #000;
    }
    main { display: flex; flex-direction: column; height: 100vh; overflow: hidden; }
    header {
      padding: 10px 18px;
      border-bottom: 1px solid var(--border);
      background: rgba(11, 20, 42, 0.92);
      backdrop-filter: blur(14px);
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .tech-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      align-items: center;
      font-size: 0.71rem;
      color: var(--muted);
    }
    .tech-chip {
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--panel-2);
      border: 1px solid var(--border);
      color: #cbd5e1;
      font-weight: 600;
    }
    .controls { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
    .analytics-panel {
      padding: 12px 18px;
      border-bottom: 1px solid var(--border);
      background: rgba(8, 15, 32, 0.86);
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    .analytics-panel.hidden { display: none; }
    @media (max-width: 1100px) { .analytics-panel { grid-template-columns: 1fr; } }
    .chart-card {
      background: var(--panel-solid);
      border: 1px solid var(--border);
      border-radius: 13px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .chart-title {
      font-size: 0.78rem;
      font-weight: 700;
      color: #e2e8f0;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .chart-sub { font-size: 0.7rem; color: var(--muted); }
    .chart-box { position: relative; height: 110px; width: 100%; }
    .task-item {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 0.74rem;
      color: #cbd5e1;
      padding: 2px 0;
    }
    .task-item input[type="checkbox"] { accent-color: var(--cyan); cursor: pointer; }
    .quick-bar {
      padding: 8px 18px;
      background: rgba(10, 18, 36, 0.78);
      border-bottom: 1px solid rgba(148, 163, 184, 0.12);
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      align-items: center;
    }
    .quick-pill {
      padding: 4px 11px;
      font-size: 0.73rem;
      border-radius: 999px;
      background: var(--panel-2);
      border: 1px solid rgba(34, 211, 238, 0.25);
      color: #e2e8f0;
      font-weight: 600;
    }
    #chat {
      flex: 1;
      overflow-y: auto;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .msg-row { display: flex; align-items: flex-end; gap: 10px; max-width: 920px; }
    .msg-row.user { align-self: flex-end; flex-direction: row-reverse; }
    .msg-row.bot { align-self: flex-start; }
    .msg-avatar {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      object-fit: cover;
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.18);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.74rem;
      font-weight: 800;
      flex-shrink: 0;
      overflow: hidden;
    }
    .msg {
      padding: 13px 16px;
      border-radius: 16px;
      line-height: 1.65;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 0.92rem;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.24);
    }
    .msg.user {
      background: linear-gradient(135deg, #4f46e5, #0891b2);
      color: #fff;
      border-bottom-right-radius: 4px;
    }
    .msg.bot {
      background: var(--panel-solid);
      border: 1px solid var(--border);
      border-bottom-left-radius: 4px;
    }
    .msg img {
      max-width: 100%;
      max-height: 380px;
      border-radius: 12px;
      margin-top: 10px;
      display: block;
      border: 1px solid rgba(148, 163, 184, 0.2);
    }
    .msg-actions { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; }
    .msg-actions button, .msg-actions a.dl-link {
      padding: 4px 10px;
      font-size: 0.72rem;
      border-radius: 8px;
      text-decoration: none;
    }
    .attached-banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 6px 10px;
      border-radius: 10px;
      background: rgba(34, 211, 238, 0.12);
      border: 1px solid rgba(34, 211, 238, 0.35);
      font-size: 0.78rem;
      color: #67e8f9;
    }
    .attached-banner.active { display: flex; }
    .composer {
      padding: 12px 18px;
      border-top: 1px solid var(--border);
      background: var(--panel-solid);
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: flex-end;
    }
    #promptInput { flex: 1; min-width: 220px; min-height: 46px; max-height: 150px; resize: vertical; }

    /* RC31 visual refresh: premium glass workspace */
    :root {
      --bg: #060916;
      --panel: rgba(10, 17, 35, 0.94);
      --panel-solid: #0d1730;
      --panel-2: rgba(18, 30, 57, 0.88);
      --panel-3: rgba(35, 48, 83, 0.82);
      --text: #f4f7ff;
      --muted: #9aa9c4;
      --accent: #8275ff;
      --accent-2: #26c6da;
      --cyan: #55e2e5;
      --emerald: #38d6a5;
      --border: rgba(160, 180, 220, 0.16);
      --glow: 0 18px 48px rgba(45, 94, 220, 0.16);
    }
    body {
      background:
        radial-gradient(ellipse at 16% 0%, rgba(93, 76, 220, .22), transparent 38%),
        radial-gradient(ellipse at 92% 18%, rgba(24, 190, 205, .14), transparent 34%),
        radial-gradient(ellipse at 50% 100%, rgba(34, 111, 170, .10), transparent 42%),
        linear-gradient(135deg, #050816 0%, #091126 48%, #060b19 100%);
      letter-spacing: .01em;
    }
    aside {
      background: linear-gradient(180deg, rgba(10,17,36,.97), rgba(8,14,29,.94));
      border-right-color: rgba(143,166,218,.17);
      padding: 20px 17px;
      gap: 15px;
      box-shadow: 16px 0 50px rgba(0,0,0,.14);
    }
    .brand { padding: 7px 4px 16px; }
    .brand-title { font-size: 1.18rem; letter-spacing: -.45px; }
    .badge { box-shadow: 0 0 22px rgba(34,211,238,.08); }
    .profile-card, .card, .chart-card {
      border-color: rgba(154,177,225,.17);
      border-radius: 19px;
      box-shadow: 0 12px 32px rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.035);
    }
    .profile-card { padding: 15px; }
    .card { padding: 15px; }
    .card.highlight, .card.studio-card { box-shadow: 0 18px 42px rgba(67,89,220,.16), inset 0 1px 0 rgba(255,255,255,.07); }
    .avatar { border-color: rgba(100,226,235,.75); }
    main { background: linear-gradient(180deg, rgba(7,12,26,.18), rgba(7,12,26,.04)); }
    header {
      padding: 14px 22px;
      background: rgba(9,16,34,.86);
      border-bottom-color: rgba(154,177,225,.16);
      box-shadow: 0 8px 28px rgba(0,0,0,.12);
    }
    .tech-chip { padding: 5px 11px; border-radius: 999px; background: rgba(24,37,69,.8); }
    select, input, textarea, button, .file-btn-label {
      border-radius: 12px;
      transition: border-color .18s ease, background .18s ease, transform .18s ease, box-shadow .18s ease;
    }
    select, input, textarea { background: rgba(5,11,25,.82); border-color: rgba(155,177,220,.2); }
    select:focus, input:focus, textarea:focus {
      border-color: rgba(85,226,229,.8);
      box-shadow: 0 0 0 3px rgba(85,226,229,.10);
    }
    button, .file-btn-label {
      background: linear-gradient(115deg, #7668ef 0%, #4b8fe5 55%, #22b9c9 100%);
      box-shadow: 0 7px 18px rgba(75,115,225,.18);
    }
    button:hover:not(:disabled), .file-btn-label:hover { box-shadow: 0 10px 24px rgba(75,115,225,.28); }
    button.secondary, .file-btn-label.secondary {
      background: linear-gradient(145deg, rgba(37,52,88,.88), rgba(22,34,63,.92));
      border-color: rgba(156,179,224,.18);
      box-shadow: none;
    }
    .analytics-panel { background: rgba(7,13,28,.72); }
    .chart-card { background: linear-gradient(145deg, rgba(20,33,63,.94), rgba(12,22,44,.96)); }
    .composer {
      padding: 15px 20px max(15px, env(safe-area-inset-bottom));
      background: linear-gradient(180deg, rgba(13,23,48,.96), rgba(9,17,36,.99));
      border-top-color: rgba(154,177,225,.18);
      box-shadow: 0 -12px 34px rgba(0,0,0,.14);
    }
    #promptInput { min-height: 50px; border-radius: 15px; padding: 12px 15px; }
    .msg { box-shadow: 0 8px 24px rgba(0,0,0,.12); }
    .msg.bot { background: linear-gradient(145deg, rgba(16,29,55,.98), rgba(12,22,43,.98)); }
    .msg.user { background: linear-gradient(135deg, #6458df, #267da9); }
    .file-row-item { border-color: rgba(154,177,225,.13); border-radius: 10px; }
    @media (max-width: 980px) {
      body { grid-template-columns: 1fr; }
      aside { max-height: 42vh; border-right: 0; border-bottom: 1px solid var(--border); }
      main { min-height: 58vh; height: auto; }
    }
    @media (max-width: 600px) {
      aside { padding: 13px; gap: 10px; max-height: none; }
      header { padding: 12px; }
      .composer { padding: 10px 12px max(12px, env(safe-area-inset-bottom)); }
      #promptInput { min-width: 100%; }
      .controls { gap: 5px; }
      .controls button, .controls select { font-size: .75rem; }
    }
    /* ALBERT AI PRO — shared layered-spectrum visual system */
    :root{--bg:#020203;--panel:rgba(7,10,9,.96);--panel-solid:#090d0b;--panel-2:rgba(13,21,17,.96);--panel-3:rgba(18,28,26,.96);--text:#f8fafc;--muted:#a6b0aa;--accent:#19b86c;--accent-2:#238de5;--cyan:#5ad9a0;--emerald:#18b96c;--border:rgba(255,255,255,.13);--glow:0 14px 36px rgba(25,184,108,.12)}
    body{background:radial-gradient(circle at 82% 4%,rgba(25,140,80,.17),transparent 38%),radial-gradient(circle at 10% 18%,rgba(28,119,220,.14),transparent 42%),radial-gradient(circle at 60% 100%,rgba(143,43,194,.13),transparent 48%),#020203;color:var(--text)}
    aside{background:linear-gradient(180deg,rgba(5,9,7,.98),rgba(4,5,8,.98));border-right-color:rgba(45,190,119,.24);box-shadow:12px 0 40px rgba(0,0,0,.35)}
    .brand{justify-content:flex-start;flex-wrap:wrap;padding:5px 0 14px}
    .brand-logo{width:48px;height:48px;object-fit:cover;border-radius:13px;border:1px solid rgba(255,255,255,.16);box-shadow:0 0 22px rgba(25,184,108,.15)}
    .brand-title{font-size:1.16rem;background:linear-gradient(90deg,#fff,#a9f3c7,#9bd3ff,#ffb1cd,#d0aaff);-webkit-background-clip:text}
    .badge{background:linear-gradient(100deg,rgba(20,154,83,.2),rgba(31,125,219,.18),rgba(218,39,112,.17),rgba(130,55,198,.18));color:#dfffea;border-color:rgba(255,255,255,.16)}
    .profile-card,.card,.analytics-panel,.chart-card{background:linear-gradient(145deg,rgba(13,27,19,.96),rgba(10,17,22,.97) 50%,rgba(23,12,23,.96));border-color:rgba(255,255,255,.13);box-shadow:0 14px 34px rgba(0,0,0,.26)}
    button,.file-btn-label{background:linear-gradient(100deg,#159c59 0%,#187fd0 36%,#d7ad13 58%,#d52270 78%,#7838c8 100%);border:1px solid rgba(255,255,255,.15);color:#fff}
    button.secondary,.file-btn-label.secondary{background:linear-gradient(145deg,rgba(16,49,31,.92),rgba(14,31,47,.94),rgba(39,17,38,.92));border-color:rgba(255,255,255,.14)}
    input,textarea,select{background:rgba(0,0,0,.62)!important;border-color:rgba(255,255,255,.16)!important;color:#fff!important}
    input:focus,textarea:focus,select:focus{outline:1px solid #35c982;box-shadow:0 0 0 3px rgba(53,201,130,.12)}
    .composer{background:linear-gradient(100deg,rgba(7,20,12,.98),rgba(7,14,22,.98),rgba(22,9,19,.98));border-top-color:rgba(255,255,255,.14)}
    .msg.bot{background:linear-gradient(145deg,rgba(12,35,22,.98),rgba(11,24,32,.98),rgba(26,12,26,.98));border:1px solid rgba(255,255,255,.10)}
    .msg.user{background:linear-gradient(110deg,#147e4b,#176eb5 45%,#b91d61 78%,#6b32a9)}
    .status-pill{color:#8df0b5}
    @media(max-width:980px){aside{background:linear-gradient(180deg,#050a07,#05060b);border-bottom-color:rgba(45,190,119,.24)}}
    /* RC73 — modern refresh for AI Studio: calm neutral surfaces, spectrum as brand accent only */
    :root{--bg:#07090a;--panel:#0b0f10;--panel-solid:#0b0f10;--panel-2:#111617;--panel-3:#171d1e;--border:rgba(255,255,255,.09);--border-2:rgba(255,255,255,.16);--muted:#9aa4a0;--accent:#22c97a;--cyan:#5ee0a0;--glow:none;--spectrum:linear-gradient(90deg,#19b86c,#239cf2,#e8c51a,#ed2875,#8b42ec);--font:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Ethiopic","Nyala","Abyssinica SIL",sans-serif}
    body{font-family:var(--font);line-height:1.55;-webkit-font-smoothing:antialiased;background:radial-gradient(900px 380px at 62% -120px,rgba(25,184,108,.12),transparent 70%),var(--bg)}
    ::selection{background:rgba(34,201,122,.35)}
    :focus-visible{outline:2px solid #5ee0a0;outline-offset:2px}
    aside{background:#090c0d;border-right:1px solid var(--border);box-shadow:none;padding:16px;gap:14px}
    .brand{padding:4px 0 14px;border-bottom:1px solid var(--border);position:relative}
    .brand:after{content:"";position:absolute;left:0;bottom:-1px;width:96px;height:2px;background:var(--spectrum)}
    .brand-logo{width:44px;height:44px;border-radius:12px;box-shadow:none;border:1px solid var(--border-2)}
    .brand-title{background:none;-webkit-background-clip:border-box;-webkit-text-fill-color:currentColor;color:var(--text);font-size:1.1rem;font-weight:750;letter-spacing:-.01em}
    .badge{background:transparent;border:1px solid var(--border-2);color:#cfe9db;font-weight:700;letter-spacing:.06em}
    .profile-card,.card,.analytics-panel,.chart-card{background:var(--panel-solid);border:1px solid var(--border);border-radius:16px;box-shadow:none}
    .card.highlight,.card.studio-card{background:var(--panel-2);border-color:var(--border-2)}
    .card h3{color:var(--text);font-weight:700;letter-spacing:-.01em}
    .msg-avatar{background:#143826;color:#c9f7de;border:1px solid rgba(94,224,160,.4)}
    .avatar{border:1px solid rgba(94,224,160,.4);box-shadow:none}
    .status-pill{color:#8be8b8}
    button,.file-btn-label{background:var(--accent);color:#04140b;border:0;border-radius:10px;font-weight:650;box-shadow:none;transition:background .15s,border-color .15s,transform .1s}
    button:hover:not(:disabled),.file-btn-label:hover{background:#4ddb97;filter:none;box-shadow:none;transform:none}
    button:active:not(:disabled){transform:translateY(1px)}
    button.secondary,.file-btn-label.secondary{background:rgba(255,255,255,.05);color:var(--text);border:1px solid var(--border-2)}
    button.secondary:hover:not(:disabled),.file-btn-label.secondary:hover{background:rgba(255,255,255,.1);border-color:var(--border-2)}
    button.danger-mini{background:rgba(237,40,117,.14);color:#ffb3c7;border:1px solid rgba(237,40,117,.35)}
    button:disabled{opacity:.45}
    input,textarea,select{background:#080b0c!important;border:1px solid var(--border-2)!important;border-radius:10px;color:var(--text)!important}
    input:focus,textarea:focus,select:focus{outline:0;border-color:#35c982!important;box-shadow:0 0 0 3px rgba(53,201,130,.18)}
    header{background:rgba(9,12,13,.86);backdrop-filter:blur(14px);border-bottom:1px solid var(--border)}
    .controls button,.controls select{border-radius:10px}
    .quick-pill{background:rgba(255,255,255,.04);border:1px solid var(--border-2);color:#d5dfda;border-radius:999px;font-weight:550}
    .quick-pill:hover{background:rgba(34,201,122,.12);border-color:rgba(34,201,122,.5);color:#fff}
    .tech-chip{background:rgba(255,255,255,.04);border:1px solid var(--border);color:#c3cdc8}
    .msg{box-shadow:none;border-radius:16px;line-height:1.65}
    .msg.bot{background:var(--panel-2);border:1px solid var(--border);color:var(--text)}
    .msg.user{background:#0f3b26;border:1px solid rgba(94,224,160,.35);color:#eafff3}
    .msg-actions button,.msg-actions a.dl-link{background:rgba(255,255,255,.05);color:#d5dfda;border:1px solid var(--border);border-radius:8px}
    .msg-actions button:hover,.msg-actions a.dl-link:hover{background:rgba(255,255,255,.1)}
    .composer{background:rgba(9,12,13,.92);backdrop-filter:blur(14px);border-top:1px solid var(--border);box-shadow:none}
    #promptInput{border-radius:14px;padding:13px 16px;min-height:52px}
    .attached-banner.active{background:rgba(34,201,122,.1);border:1px solid rgba(34,201,122,.35);color:#c9f7de}
    .file-row-item{background:rgba(255,255,255,.03);border:1px solid var(--border);border-radius:10px}
    .meter-bar{background:rgba(255,255,255,.08);border-radius:999px}.meter-fill{background:var(--spectrum);border-radius:999px}
    .upload-status{color:var(--muted)}
    .cam-box,.img-ref-box{background:var(--panel-solid);border:1px solid var(--border);border-radius:14px}
    #chat{scroll-behavior:smooth}
    @media(max-width:980px){aside{background:#090c0d;border-bottom:1px solid var(--border)}}
    @media(max-width:600px){.msg{border-radius:14px}.composer{padding:10px 12px max(12px,env(safe-area-inset-bottom))}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
  
    /* RC79 polish */
    body{background:radial-gradient(900px 500px at 85% -10%,rgba(35,156,242,.09),transparent 60%),radial-gradient(700px 500px at 0% 100%,rgba(139,66,236,.09),transparent 60%),#07090a}
    button,select,input,textarea,.card{transition:border-color .18s,box-shadow .18s,filter .18s}
    button:hover{filter:brightness(1.1)}
    :focus-visible{outline:2px solid #5ee0a0;outline-offset:2px}
    aside .card{border-radius:18px;background:linear-gradient(155deg,rgba(255,255,255,.045),rgba(255,255,255,.012))}
    aside .card:hover{border-color:rgba(94,224,160,.3)}
    input[type=file]::file-selector-button{margin-right:10px;padding:6px 12px;border:0;border-radius:8px;background:rgba(34,201,122,.16);color:#8cebb9;font-weight:700;cursor:pointer}
    #chat{scroll-behavior:smooth}
    .dash-link{display:inline-block;margin:0 0 12px;color:#8cebb9;font-size:13px;font-weight:700;text-decoration:none}
    @media(min-width:901px){body{height:100vh;overflow:hidden}aside{overflow-y:auto;height:100vh}main{height:100vh;min-height:0;display:flex;flex-direction:column}#chat{flex:1;min-height:0;overflow-y:auto}}
    @media(max-width:900px){body{display:flex;flex-direction:column;height:auto;overflow:auto}main{order:1;display:flex;flex-direction:column;width:100%;height:auto;min-height:92svh}aside{order:2;width:100%;height:auto;max-height:none;overflow:visible}#chat{flex:1;min-height:320px;max-height:60svh;overflow-y:auto}.composer{flex-wrap:wrap}.composer textarea{order:-1;flex:1 0 100%;width:100%}}
</style>
<link rel="stylesheet" href="/theme.css"><script defer src="/preferences.js"></script><link rel="manifest" href="/manifest.json"></head>
<body>
  <aside>
    <a class="dash-link" href="/portal">← Dashboard</a>
    <div class="brand">
      <img class="brand-logo" src="/albert-ai-pro-logo.jpg" alt="Albert AI Pro logo" /><span class="brand-title" id="brandTitle">Albert AI Pro</span>
      <span class="badge" id="onlyForBadge">ACTIVE STUDIO</span>
    </div>

    <div class="profile-card">
      <div class="profile-top">
        <div id="sidebarAvatar" class="avatar">AL</div>
        <div class="profile-info">
          <div class="profile-display-name" id="displayOwnerName">Albert</div>
          <div class="profile-display-bio" id="displayOwnerBio">Owner & Chief Executive</div>
          <div class="status-pill" id="onlineBadge">● Online · Ready</div>
        </div>
      </div>
      <div class="row-btns" style="margin-top:2px;">
        <label for="profilePicInput" class="file-btn-label secondary" id="uploadPicBtn">Upload Photo</label>
        <input type="file" id="profilePicInput" class="visually-hidden-file" accept="image/*" />
        <button type="button" class="secondary" id="clearPicBtn">Remove</button>
        <button type="button" class="secondary" id="toggleProfileEditBtn">Edit</button>
      </div>
      <div id="profileEditBox" style="display:none; flex-direction:column; gap:6px; margin-top:4px;">
        <input type="text" id="ownerNameInput" placeholder="Your name (e.g., Albert)" />
        <input type="text" id="ownerBioInput" placeholder="Short bio / role" />
        <button type="button" id="saveProfileBtn">Save Profile</button>
      </div>
    </div>

    <div class="card">
      <h3 id="camTitle">📷 Camera Studio</h3>
      <div class="row-btns">
        <button type="button" id="openCamBtn">Allow & Open Camera</button>
        <button type="button" class="secondary" id="stopCamBtn" disabled>Stop</button>
      </div>
      <div class="upload-status" id="camStatus"></div>
      <div class="cam-box" id="camBox">
        <video id="camVideo" autoplay playsinline muted></video>
        <button type="button" id="snapPhotoBtn">📸 Take Photo</button>
        <img id="camSnapPreview" class="snap-preview" style="display:none;" alt="Captured photo" />
        <div class="row-btns" id="camSnapActions" style="display:none;">
          <button type="button" id="explainPhotoBtn">💬 Analyze Photo</button>
          <button type="button" class="secondary" id="usePhotoForGenBtn">🎨 Use for Image</button>
          <button type="button" class="secondary" id="savePhotoKbBtn">💾 Save KB</button>
          <button type="button" class="secondary" id="savePhotoAnalysisBtn">📊 Save Analysis</button>
        </div>
      </div>
    </div>

    <div class="card studio-card">
      <h3 id="imgTitle">✨ AI Image Studio (Text + Photo)</h3>
      <label id="imgSourceLabel" for="imgSourceSelect">Image Source / Inspiration:</label>
      <select id="imgSourceSelect">
        <option value="text" selected>✍️ Text Prompt Only</option>
        <option value="camera">📷 From Captured Camera Photo</option>
        <option value="gallery">🖼️ From Gallery / Picked Image</option>
        <option value="profile">👤 From Profile Picture</option>
      </select>

      <div class="img-ref-box" id="imgGalleryBox">
        <label for="imgGalleryInput" id="imgGalleryLabel">Choose image from gallery/device:</label>
        <input type="file" id="imgGalleryInput" accept="image/*" />
        <img id="imgRefPreview" class="ref-preview" style="display:none;" alt="Reference image preview" />
      </div>

      <input type="text" id="imgPrompt" placeholder="Describe image or style to generate..." />
      <button type="button" id="imgBtn">✨ Generate Image</button>
      <div class="upload-status" id="imgStatus"></div>
    </div>

    <div class="card highlight">
      <h3 id="sigTitle">★ Smart Cross-File Synthesis</h3>
      <label id="sigDesc">Combines saved books & analysis files into unified insights + action plan.</label>
      <button type="button" id="runSynthesisBtn">⚡ Run Full Synthesis</button>
    </div>

    <div class="card" id="knowledgeBasePanel">
      <h3 id="kbTitle">1. Knowledge Base (Saved to Disk)</h3>
      <label id="kbLabel">Choose ANY File (Word, PDF, Excel, PPTX, TXT...)</label>
      <input type="file" id="kbFile" />
      <button type="button" class="secondary" id="kbBtn">Add Knowledge</button>
      <div class="upload-status" id="kbStatus"></div>
      <div class="file-list" id="kbList"></div>
    </div>

    <div class="card">
      <h3 id="analysisTitle">2. Analysis & Report Files</h3>
      <label id="analysisCatLabel">Category (e.g., Finance, Research)</label>
      <input type="text" id="analysisCat" placeholder="Category" value="Finance" />
      <input type="file" id="analysisFile" />
      <button type="button" class="secondary" id="analysisBtn">Upload for Analysis</button>
      <div class="upload-status" id="analysisStatus"></div>
      <div class="file-list" id="analysisList"></div>
    </div>

    <div class="card">
      <h3 id="statsTitle">System & Vault Telemetry</h3>
      <div style="display:flex; justify-content:space-between; font-size:0.74rem; color:var(--muted);">
        <span id="usageLabel">Active Session & Vault</span>
        <span id="usagePctText">55%</span>
      </div>
      <div class="meter-bar"><div class="meter-fill" id="usageBar"></div></div>
    </div>
  </aside>

  <main>
    <header>
      <div class="controls">
        <select id="personaRole" aria-label="ሚና">
          <option value="">መደበኛ ረዳት</option>
          <optgroup label="Family · ቤተሰብ">
            <option value="father">አባት</option><option value="mother">እናት</option><option value="brother">ወንድም</option><option value="sister">እህት</option><option value="son">ወንድ ልጅ</option><option value="daughter">ሴት ልጅ</option>
          </optgroup>
          <optgroup label="Relationships · ግንኙነት"><option value="friend">ጓደኛ</option><option value="partner">❤️ ፍቅረኛ (18+)</option></optgroup>
          <optgroup label="Professional · ሙያ">
            <option value="manager">ማናጀር</option><option value="teacher">መምህር</option><option value="consultant">አማካሪ</option>
            <option value="doctor">የጤና ባለሙያ</option><option value="nurse">ነርስ</option><option value="pharmacist">ፋርማሲስት</option><option value="psychologist">የስነ-ልቦና ባለሙያ</option>
            <option value="civil">ሲቪል መሐንዲስ</option><option value="mechanical">ሜካኒካል መሐንዲስ</option><option value="electrical">ኤሌክትሪካል መሐንዲስ</option><option value="software">ሶፍትዌር መሐንዲስ</option><option value="programmer">ፕሮግራመር</option><option value="architect">አርክቴክት</option>
            <option value="scientist">ሳይንቲስት</option><option value="accountant">አካውንታንት</option><option value="entrepreneur">ኢንተርፕረነር</option><option value="marketing">ማርኬቲንግ</option><option value="lawyer">ጠበቃ</option>
            <option value="data">ዳታ አናሊስት</option><option value="ai">AI Developer</option><option value="security">Ethical hacker (Owner)</option><option value="researcher">ተመራማሪ</option>
            <option value="agronomist">አግሮኖሚስት</option><option value="farmer">ገበሬ</option><option value="technician">ቴክኒሻን</option><option value="electrician">ኤሌክትሪሻን</option><option value="mechanic">ሜካኒክ</option><option value="designer">ዲዛይነር</option><option value="writer">ጸሐፊ</option><option value="journalist">ጋዜጠኛ</option><option value="other">ሌላ ሙያ</option>
          </optgroup>
        </select>
        <select id="personaGender" aria-label="ጾታ"><option value="female">ሔዋን (ሴት)</option><option value="male">አዳም (ወንድ)</option></select>
        <select id="personaAge" aria-label="ዕድሜ"><option value="minor">ከ18 በታች</option><option value="adult">18 እና በላይ</option></select>
        <input id="personaField" placeholder="ሌላ ሙያ ይጻፉ" aria-label="ሌላ ሙያ">

        <label id="langLabel">Language:</label>
        <select id="langSelect">
          <option value="en" selected>English</option>
          <option value="am">አማርኛ (Amharic)</option>
        </select>
        <label id="modeLabel">Mode:</label>
        <select id="modeSelect">
          <option value="chat">Detailed Chat</option>
          <option value="synthesis">Smart Synthesis + Action Plan</option>
          <option value="report">Report</option>
          <option value="slides">PowerPoint Outline</option>
          <option value="research">Research Paper</option>
          <option value="book">Book Draft</option>
        </select>
        <label id="voiceLabel">Voice:</label>
        <button type="button" class="secondary" id="autoSpeakBtn">Voice: ON</button>
        <button type="button" class="secondary" data-pref-theme aria-label="Switch theme">☾ Dark</button>
      </div>
      <div class="tech-strip">
        <span class="tech-chip" id="apiChip">● Checking API...</span>
        <span class="tech-chip">🎨 Multimodal Studio</span>
        <button type="button" class="secondary" id="toggleAnalyticsBtn" style="padding:4px 9px; font-size:0.73rem;">📊 Analytics</button>
      </div>
    </header>

    <div class="quick-bar">
      <button type="button" class="quick-pill" id="quickHiBtn">👋 Say Hi</button>
      <button type="button" class="quick-pill" id="quickSynthBtn">⚡ Cross-File Synthesis</button>
      <button type="button" class="quick-pill" id="quickSumBtn">📋 File Summary Table</button>
      <button type="button" class="quick-pill" id="quickClearBtn">🧹 Clear Chat</button>
    </div>

    <section class="analytics-panel hidden" id="analyticsPanel">
      <div class="chart-card">
        <div class="chart-title">
          <span id="chart1Title">Performance & Growth Trend</span>
          <span style="color:#6ee7b7; font-size:0.72rem;" id="momentumBadge">1 Prompt</span>
        </div>
        <div class="chart-sub" id="chart1Sub">Live session & report trajectory</div>
        <div class="chart-box"><canvas id="trendChart"></canvas></div>
      </div>

      <div class="chart-card">
        <div class="chart-title">
          <span id="chart2Title">Data & Usage Breakdown</span>
          <span style="color:#67e8f9; font-size:0.72rem;" id="fileCountBadge">0 Files</span>
        </div>
        <div class="chart-sub" id="chart2Sub">Knowledge, analysis & prompts</div>
        <div class="chart-box"><canvas id="mixChart"></canvas></div>
      </div>

      <div class="chart-card">
        <div class="chart-title">
          <span id="chart3Title">Albert's Action Checklist</span>
          <span style="color:#a5b4fc; font-size:0.72rem;" id="taskProgressText">1/3 Done</span>
        </div>
        <div class="chart-sub" id="chart3Sub">Interactive execution milestones</div>
        <div style="display:flex; flex-direction:column; gap:2px; margin-top:2px;">
          <label class="task-item"><input type="checkbox" class="milestone-chk" checked /> <span id="t1">Add knowledge files to vault</span></label>
          <label class="task-item"><input type="checkbox" class="milestone-chk" /> <span id="t2">Run Smart Synthesis & review report</span></label>
          <label class="task-item"><input type="checkbox" class="milestone-chk" /> <span id="t3">Export PDF / Word / Excel / action plan</span></label>
        </div>
      </div>
    </section>

    <div id="chat">
      <div class="msg-row bot">
        <div class="msg-avatar">AS</div>
        <div class="msg bot" id="welcomeMsg"></div>
      </div>
    </div>

    <div class="composer">
      <div class="attached-banner" id="attachedPhotoBanner">
        <span id="attachedPhotoLabel">📸 Camera photo attached — ask for analysis or press Send</span>
        <button type="button" class="danger-mini" id="clearAttachedPhotoBtn">Remove Photo</button>
      </div>
      <button type="button" class="secondary" id="micBtn" title="Speak">🎤 Voice</button>
      <textarea id="promptInput" placeholder="Type 'Hi' or ask anything, Albert..."></textarea>
      <input type="text" id="styleInput" placeholder="Custom style..." style="width:145px;" />
      <select id="exportFormatSelect" style="width:125px;">
        <option value="pdf">PDF (.pdf)</option>
        <option value="docx" selected>Word (.docx)</option>
        <option value="pptx">PowerPoint (.pptx)</option>
        <option value="xlsx">Excel (.xlsx)</option>
        <option value="csv">CSV (.csv)</option>
        <option value="md">Markdown (.md)</option>
      </select>
      <button type="button" class="secondary" id="exportBtn">Download</button>
      <button type="button" id="sendBtn">Send ⚡</button>
    </div>
  </main>

  <script>
    // Adds the CSRF token to every state-changing /api request.
    (function () {
      var rawFetch = window.fetch.bind(window);
      var token = null;
      window.fetch = async function (url, options) {
        var opts = options || {};
        var method = String(opts.method || "GET").toUpperCase();
        if (method !== "GET" && method !== "HEAD" && String(url).indexOf("/api/") === 0) {
          if (!token) {
            var t = await rawFetch("/api/auth/csrf", { credentials: "same-origin", cache: "no-store" });
            if (t.ok) token = (await t.json()).csrfToken;
            if (t.status === 401) location.href = "/portal";
          }
          if (token) {
            var headers = new Headers(opts.headers || {});
            headers.set("X-CSRF-Token", token);
            opts = Object.assign({}, opts, { headers: headers });
          }
        }
        return rawFetch(url, opts);
      };
    })();

    const PROFILE_PIC_KEY = "albert_assistant_pic";
    const PROFILE_NAME_KEY = "albert_assistant_owner_name";
    const PROFILE_BIO_KEY = "albert_assistant_owner_bio";

    const history = [];
    let workspaceConversationId = null;
    let workspaceCsrfToken = null;
    let workspaceAuthEnabled = null;
    let autoSpeak = true;
    let isSending = false;
    let isListening = false;
    let lastBotText = "";
    let sessionProfilePic = null;
    let cameraStream = null;
    let capturedPhotoDataUrl = null;
    let galleryImageDataUrl = null;
    let attachedPhotoDataUrl = null;
    let kbCount = 0;
    let analysisCount = 0;
    let promptCount = 1;
    let trendChart = null;
    let mixChart = null;

    const UI_TEXT = {
      en: {
        brandTitle: "Albert AI Pro",
        onlyForBadge: "ACTIVE STUDIO",
        defaultBio: "Owner & Chief Executive",
        onlineBadge: "● Online · Ready",
        uploadPicBtn: "Upload Photo",
        clearPicBtn: "Remove",
        toggleProfileEditBtn: "Edit",
        saveProfileBtn: "Save Profile",
        ownerNamePlaceholder: "Your name (e.g., Albert)",
        ownerBioPlaceholder: "Short bio / role",
        camTitle: "📷 Camera Studio",
        openCamBtn: "Allow & Open Camera",
        stopCamBtn: "Stop",
        snapPhotoBtn: "📸 Take Photo",
        explainPhotoBtn: "💬 Analyze Photo",
        usePhotoForGenBtn: "🎨 Use for Image",
        savePhotoKbBtn: "💾 Save KB",
        savePhotoAnalysisBtn: "📊 Save Analysis",
        camPermissionDenied: "Camera permission denied or unavailable. Please allow camera access in browser settings.",
        camOpened: "Camera active. Click 'Take Photo' to capture.",
        camPhotoTaken: "Photo captured! Analyze, use for image generation, or save.",
        imgTitle: "✨ AI Image Studio (Text + Photo)",
        imgSourceLabel: "Image Source / Inspiration:",
        imgSrcText: "✍️ Text Prompt Only",
        imgSrcCamera: "📷 From Captured Camera Photo",
        imgSrcGallery: "🖼️ From Gallery / Picked Image",
        imgSrcProfile: "👤 From Profile Picture",
        imgGalleryLabel: "Choose image from gallery/device:",
        imgPlaceholder: "Describe image or style to generate...",
        imgBtn: "✨ Generate Image",
        missingCameraRef: "Capture a camera photo first or choose another source.",
        missingGalleryRef: "Pick an image from your gallery/device first.",
        missingProfileRef: "Upload a profile picture first or choose another source.",
        sigTitle: "★ Smart Cross-File Synthesis",
        sigDesc: "Combines saved books & analysis files into unified insights + action plan.",
        runSynthesisBtn: "⚡ Run Full Synthesis",
        kbTitle: "1. Knowledge Base (Saved to Disk)",
        kbLabel: "Choose ANY File (Word, PDF, Excel, PPTX, TXT...)",
        kbBtn: "Add Knowledge",
        analysisTitle: "2. Analysis & Report Files",
        analysisCatLabel: "Category (e.g., Finance, Research)",
        analysisCatPlaceholder: "Category",
        analysisBtn: "Upload for Analysis",
        statsTitle: "System & Vault Telemetry",
        usageLabel: "Active Session & Vault",
        langLabel: "Language:",
        modeLabel: "Mode:",
        voiceLabel: "Voice:",
        autoSpeakOn: "Voice: ON",
        autoSpeakOff: "Voice: OFF",
        stylePlaceholder: "Custom style...",
        exportBtn: "Download",
        micBtn: "🎤 Voice",
        micListening: "🔴 Listening...",
        promptPlaceholder: "Type 'Hi' or ask anything, Albert...",
        sendBtn: "Send ⚡",
        readAloud: "🔊 Read",
        downloadImg: "💾 Save Image",
        thinking: "Thinking for you, Albert...",
        creatingImg: "Generating image for you, Albert...",
        imgErrorPrefix: "Image error: ",
        imgReady: "Here is the generated image for you, ",
        imgCreated: "Created",
        imgFailed: "Failed",
        noFiles: "No saved files yet",
        selectFileFirst: "Please choose a file first.",
        uploadingMsg: "Saving file to vault...",
        noTextExport: "No text available to export.",
        speechUnsupported: "Speech recognition is not supported in this browser.",
        chart1Title: "Performance & Growth Trend",
        chart1Sub: "Live session & report trajectory",
        chart2Title: "Data & Usage Breakdown",
        chart2Sub: "Knowledge, analysis & prompts",
        chart3Title: "Albert's Action Checklist",
        chart3Sub: "Interactive execution milestones",
        t1: "Add knowledge files to vault",
        t2: "Run Smart Synthesis & review report",
        t3: "Export PDF / Word / Excel / action plan",
        quickHi: "👋 Say Hi",
        quickSynth: "⚡ Cross-File Synthesis",
        quickSum: "📋 File Summary Table",
        quickClear: "🧹 Clear Chat",
        synthesisPrompt: "Run a smart cross-file synthesis on all my saved knowledge files and analysis files, highlight key patterns and gaps, and give me a clear action plan.",
        summaryPrompt: "Create a clean summary table of all my saved knowledge and analysis files, including their purpose and key insights.",
        welcome: function (name) {
          return "Hello " + name + "! I am active and ready. Generate images from text, a camera photo, a gallery image, or your profile photo; analyze camera snapshots; save any file; and download in PDF, Word, Excel, CSV, or Markdown.";
        }
      },
      am: {
        brandTitle: "አልበርት AI ፕሮ",
        onlyForBadge: "ንቁ ስቱዲዮ",
        defaultBio: "ባለቤት እና መሪ",
        onlineBadge: "● ኦንላይን · ዝግጁ ነኝ",
        uploadPicBtn: "ፎቶ ጫን",
        clearPicBtn: "አጥፋ",
        toggleProfileEditBtn: "አስተካክል",
        saveProfileBtn: "አስቀምጥ",
        ownerNamePlaceholder: "ስምዎ (ለምሳሌ፡ አልበርት)",
        ownerBioPlaceholder: "አጭር መግለጫ / ሚና",
        camTitle: "📷 የካሜራ ስቱዲዮ",
        openCamBtn: "ካሜራ ፍቀድ እና ክፈት",
        stopCamBtn: "አቁም",
        snapPhotoBtn: "📸 ፎቶ አንሳ",
        explainPhotoBtn: "💬 ፎቶውን ተንትን",
        usePhotoForGenBtn: "🎨 ለኢሜጅ ተጠቀም",
        savePhotoKbBtn: "💾 በኖሌጅ መዝግብ",
        savePhotoAnalysisBtn: "📊 ለትንታኔ መዝግብ",
        camPermissionDenied: "የካሜራ ፈቃድ ተከልክሏል ወይም ካሜራ አልተገኘም። እባክዎ የአሳሹን የካሜራ ፈቃድ ያረጋግጡ።",
        camOpened: "ካሜራ ተከፍቷል። 'ፎቶ አንሳ' የሚለውን ይጫኑ።",
        camPhotoTaken: "ፎቶ ተነስቷል! ተንትን፣ ለኢሜጅ ፍጠር ተጠቀም ወይም መዝግብ።",
        imgTitle: "✨ የኢሜጅ ስቱዲዮ (ጽሁፍ + ፎቶ)",
        imgSourceLabel: "የምስል መነሻ ምንጭ፦",
        imgSrcText: "✍️ በጽሁፍ ብቻ",
        imgSrcCamera: "📷 ከካሜራ በተነሳ ፎቶ",
        imgSrcGallery: "🖼️ ከጋለሪ / ከተመረጠ ፎቶ",
        imgSrcProfile: "👤 ከፕሮፋይል ፎቶ",
        imgGalleryLabel: "ከጋለሪ ወይም ከመሳሪያ ፎቶ ይምረጡ፦",
        imgPlaceholder: "የምስሉን ገለጻ ወይም ቅጥ ያስገቡ...",
        imgBtn: "✨ ኢሜጅ ፍጠር",
        missingCameraRef: "መጀመሪያ ከካሜራ ፎቶ ያንሱ ወይም ሌላ ምንጭ ይምረጡ።",
        missingGalleryRef: "መጀመሪያ ከጋለሪ/መሳሪያ ፎቶ ይምረጡ።",
        missingProfileRef: "መጀመሪያ የፕሮፋይል ፎቶ ይጫኑ ወይም ሌላ ምንጭ ይምረጡ።",
        sigTitle: "★ የፋይሎች ውህድ ትንታኔ እና ዕቅድ",
        sigDesc: "የተቀመጡ መጽሐፍትን እና የትንታኔ ፋይሎችን አጣምሮ ትንታኔ እና የድርጊት ዕቅድ ያቀርባል።",
        runSynthesisBtn: "⚡ ውህድ ትንታኔ አስጀምር",
        kbTitle: "1. ኖሌጅ ቤዝ (በቋሚነት ይቀመጣል)",
        kbLabel: "ማንኛውንም ፋይል ይምረጡ (Word, PDF, Excel, PPTX, TXT...)",
        kbBtn: "ኖሌጅ ጨምር",
        analysisTitle: "2. የትንታኔ እና ሪፖርት ፋይሎች",
        analysisCatLabel: "የምድብ ስም (ለምሳሌ፡ ፋይናንስ፣ ጥናት)",
        analysisCatPlaceholder: "ምድብ",
        analysisBtn: "ለትንታኔ ጫን",
        statsTitle: "የስርዓት እና የማከማቻ መረጃ",
        usageLabel: "ንቁ ክፍለ-ጊዜ እና ማከማቻ",
        langLabel: "ቋንቋ:",
        modeLabel: "አቀራረብ:",
        voiceLabel: "ድምፅ:",
        autoSpeakOn: "ንባብ፡ በርቷል",
        autoSpeakOff: "ንባብ፡ ጠፍቷል",
        stylePlaceholder: "የተለየ ቅጥ...",
        exportBtn: "አውርድ",
        micBtn: "🎤 ድምፅ",
        micListening: "🔴 በማዳመጥ ላይ...",
        promptPlaceholder: "አልበርት፣ 'Hi' ይበሉ ወይም ማንኛውንም ጥያቄ እዚህ ይጻፉ...",
        sendBtn: "ላክ ⚡",
        readAloud: "🔊 አንብብ",
        downloadImg: "💾 ፎቶ አውርድ",
        thinking: "አልበርት፣ ፈጣን መልስ በማዘጋጀት ላይ ነኝ...",
        creatingImg: "አልበርት፣ ኢሜጅ በመፍጠር ላይ ነኝ...",
        imgErrorPrefix: "የምስል ስህተት፡ ",
        imgReady: "የተፈጠረው ምስል ይኸው፣ ",
        imgCreated: "ተፈጥሯል",
        imgFailed: "አልተሳካም",
        noFiles: "ገና የተቀመጠ ፋይል የለም",
        selectFileFirst: "እባክዎ መጀመሪያ ፋይል ይምረጡ።",
        uploadingMsg: "ፋይሉ በማከማቻ ላይ እየተቀመጠ ነው...",
        noTextExport: "የሚወርድ ጽሁፍ የለም።",
        speechUnsupported: "ይህ አሳሽ የድምፅ ማወቂያን አይደግፍም።",
        chart1Title: "የአፈጻጸም እና የእድገት ግራፍ",
        chart1Sub: "የትንታኔ እና የሪፖርት ሂደት",
        chart2Title: "የመረጃ እና የአጠቃቀም ክፍፍል",
        chart2Sub: "ሪፈረንስ፣ ትንታኔ እና ጥያቄዎች",
        chart3Title: "የአልበርት የድርጊት ማረጋገጫ",
        chart3Sub: "ተግባራዊ የስራ ደረጃዎች",
        t1: "የኖሌጅ ፋይሎችን በቋሚነት አስቀምጥ",
        t2: "ውህድ ትንታኔ አስጀምር እና ሪፖርት መርምር",
        t3: "PDF / Word / Excel / ዕቅድ አውርድ",
        quickHi: "👋 ሰላም በል (Hi)",
        quickSynth: "⚡ ውህድ ትንታኔ",
        quickSum: "📋 የፋይሎች ማጠቃለያ",
        quickClear: "🧹 ቻት አጽዳ",
        synthesisPrompt: "የተቀመጡትን የኖሌጅ ፋይሎች እና የትንታኔ ፋይሎች በሙሉ አጣምረህ መርምር፤ ዋና ግንኙነቶችንና ክፍተቶችን አውጣ፤ ለአልበርት የሚሆን ግልጽ የድርጊት ዕቅድ አቅርብ።",
        summaryPrompt: "የተቀመጡትን የኖሌጅ እና የትንታኔ ፋይሎች በሙሉ ዓላማቸውንና ዋና ነጥቦቻቸውን የሚያሳይ ንጹህ ሰንጠረዥ (Table) አዘጋጅ።",
        welcome: function (name) {
          return "ሰላም " + name + "! ረዳትዎ አሁን ሙሉ በሙሉ ንቁ ነው። በጽሁፍ፣ በካሜራ ፎቶ፣ በጋለሪ ፎቶ ወይም በፕሮፋይል ፎቶዎ ተነስተው አዲስ ኢሜጅ መፍጠር፣ ፎቶ መተንተን፣ ፋይሎችን ማስቀመጥ እና ውጤቶችን በ PDF፣ Word፣ Excel፣ CSV ወይም Markdown ማውረድ ይችላሉ።";
        }
      }
    };

    function getOwnerName() {
      try {
        return (localStorage.getItem(PROFILE_NAME_KEY) || "Albert").trim() || "Albert";
      } catch (_) {
        return "Albert";
      }
    }

    function getOwnerBio() {
      try {
        return (localStorage.getItem(PROFILE_BIO_KEY) || "").trim();
      } catch (_) {
        return "";
      }
    }

    function getSavedProfilePic() {
      if (sessionProfilePic) return sessionProfilePic;
      try {
        return localStorage.getItem(PROFILE_PIC_KEY);
      } catch (_) {
        return null;
      }
    }

    function t() {
      return UI_TEXT[document.getElementById("langSelect").value] || UI_TEXT.en;
    }

    function toggleProfileEdit() {
      const box = document.getElementById("profileEditBox");
      box.style.display = box.style.display === "none" ? "flex" : "none";
    }

    function toggleAnalytics() {
      document.getElementById("analyticsPanel").classList.toggle("hidden");
    }

    function setAvatarContent(el, src, fallbackText, altText) {
      el.textContent = "";
      if (src && /^data:image\\//i.test(src)) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = altText || "Avatar";
        img.style.width = "100%";
        img.style.height = "100%";
        img.style.borderRadius = "50%";
        img.style.objectFit = "cover";
        el.appendChild(img);
      } else {
        el.textContent = fallbackText;
      }
    }

    function refreshProfileHeader() {
      const name = getOwnerName();
      const bio = getOwnerBio() || t().defaultBio;
      document.getElementById("displayOwnerName").textContent = name;
      document.getElementById("displayOwnerBio").textContent = bio;
      const initials =
        name
          .split(/\\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map(function (w) {
            return w[0].toUpperCase();
          })
          .join("") || "AL";
      const savedPic = getSavedProfilePic();
      setAvatarContent(document.getElementById("sidebarAvatar"), savedPic, initials, name);
      document.querySelectorAll(".user-msg-avatar").forEach(function (el) {
        setAvatarContent(el, savedPic, initials, name);
      });
    }

    function saveProfileDetails() {
      const nameVal = document.getElementById("ownerNameInput").value.trim() || "Albert";
      const bioVal = document.getElementById("ownerBioInput").value.trim();
      try {
        localStorage.setItem(PROFILE_NAME_KEY, nameVal);
        localStorage.setItem(PROFILE_BIO_KEY, bioVal);
      } catch (_) {}
      document.getElementById("profileEditBox").style.display = "none";
      refreshProfileHeader();
      const welcomeEl = document.getElementById("welcomeMsg");
      if (welcomeEl && history.length === 0) welcomeEl.textContent = t().welcome(nameVal);
    }

    function compressImageFile(file, maxDim, callback) {
      const reader = new FileReader();
      reader.onerror = function () {
        callback(null, new Error("Could not read image file."));
      };
      reader.onload = function (e) {
        const rawDataUrl = e && e.target && e.target.result;
        if (typeof rawDataUrl !== "string") {
          callback(null, new Error("Invalid image data."));
          return;
        }
        const img = new Image();
        img.onload = function () {
          try {
            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            callback(canvas.toDataURL("image/jpeg", 0.85), null);
          } catch (_) {
            callback(rawDataUrl, null);
          }
        };
        img.onerror = function () {
          callback(rawDataUrl, null);
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    }

    function wireProfilePhotoInput() {
      const input = document.getElementById("profilePicInput");
      if (!input) return;
      input.addEventListener("change", function (event) {
        const file = event.target && event.target.files && event.target.files[0];
        if (!file) return;
        compressImageFile(file, 260, function (resizedUrl, err) {
          if (err || !resizedUrl) {
            alert((err && err.message) || "Could not load profile picture.");
            event.target.value = "";
            return;
          }
          sessionProfilePic = resizedUrl;
          try {
            localStorage.setItem(PROFILE_PIC_KEY, resizedUrl);
          } catch (_) {}
          refreshProfileHeader();
          updateImageSourcePreview();
          event.target.value = "";
        });
      });
    }

    function wireGalleryImageInput() {
      const input = document.getElementById("imgGalleryInput");
      if (!input) return;
      input.addEventListener("change", function (event) {
        const file = event.target && event.target.files && event.target.files[0];
        if (!file) return;
        compressImageFile(file, 960, function (resizedUrl, err) {
          if (err || !resizedUrl) {
            document.getElementById("imgStatus").textContent =
              "⚠ " + ((err && err.message) || "Failed to load image");
            return;
          }
          galleryImageDataUrl = resizedUrl;
          updateImageSourcePreview();
          document.getElementById("imgStatus").textContent = "✔ Gallery photo ready";
        });
      });
    }

    function updateImageSourcePreview() {
      const srcType = document.getElementById("imgSourceSelect").value;
      const galleryBox = document.getElementById("imgGalleryBox");
      const preview = document.getElementById("imgRefPreview");

      galleryBox.classList.toggle("active", srcType === "gallery");

      let chosen = null;
      if (srcType === "camera") chosen = capturedPhotoDataUrl;
      else if (srcType === "gallery") chosen = galleryImageDataUrl;
      else if (srcType === "profile") chosen = getSavedProfilePic();

      if (chosen && srcType !== "text") {
        preview.src = chosen;
        preview.style.display = "block";
      } else {
        preview.style.display = "none";
      }
    }

    function useCapturedPhotoForImageGen() {
      if (!capturedPhotoDataUrl) return;
      document.getElementById("imgSourceSelect").value = "camera";
      updateImageSourcePreview();
      document.getElementById("imgStatus").textContent = "✔ Camera photo linked to Image Studio";
      document.getElementById("imgPrompt").focus();
    }

    function clearProfilePic() {
      sessionProfilePic = null;
      try {
        localStorage.removeItem(PROFILE_PIC_KEY);
      } catch (_) {}
      refreshProfileHeader();
      updateImageSourcePreview();
    }

    async function openCamera() {
      const statusEl = document.getElementById("camStatus");
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          statusEl.textContent = t().camPermissionDenied;
          return;
        }
        stopCamera();
        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        const video = document.getElementById("camVideo");
        video.srcObject = cameraStream;
        document.getElementById("camBox").classList.add("active");
        document.getElementById("stopCamBtn").disabled = false;
        statusEl.textContent = t().camOpened;
      } catch (err) {
        statusEl.textContent = t().camPermissionDenied + " (" + (err.message || err) + ")";
      }
    }

    function stopCamera() {
      if (cameraStream) {
        cameraStream.getTracks().forEach(function (tr) {
          tr.stop();
        });
        cameraStream = null;
      }
      const video = document.getElementById("camVideo");
      if (video) video.srcObject = null;
      document.getElementById("stopCamBtn").disabled = true;
    }

    function takeCameraPhoto() {
      const video = document.getElementById("camVideo");
      if (!video || !video.videoWidth) return;
      const canvas = document.createElement("canvas");
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      capturedPhotoDataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const preview = document.getElementById("camSnapPreview");
      preview.src = capturedPhotoDataUrl;
      preview.style.display = "block";
      document.getElementById("camSnapActions").style.display = "flex";
      document.getElementById("camStatus").textContent = t().camPhotoTaken;
      if (document.getElementById("imgSourceSelect").value === "camera") {
        updateImageSourcePreview();
      }
    }

    function attachCapturedPhotoToChat() {
      if (!capturedPhotoDataUrl) return;
      attachedPhotoDataUrl = capturedPhotoDataUrl;
      document.getElementById("attachedPhotoBanner").classList.add("active");
      if (!document.getElementById("promptInput").value.trim()) {
        document.getElementById("promptInput").value =
          document.getElementById("langSelect").value === "am"
            ? "ይህን ፎቶ በዝርዝር ተንትነህ አብራራልኝ"
            : "Please analyze and explain this camera photo in detail";
      }
      sendMessage();
    }

    function clearAttachedPhoto() {
      attachedPhotoDataUrl = null;
      document.getElementById("attachedPhotoBanner").classList.remove("active");
    }

    async function saveCapturedPhotoToVault(target) {
      if (!capturedPhotoDataUrl) return;
      const statusEl = document.getElementById("camStatus");
      statusEl.textContent = t().uploadingMsg;
      try {
        const res = await fetch("/api/save-photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: capturedPhotoDataUrl,
            target: target,
            category: "Camera",
          }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          statusEl.textContent = "⚠ " + (data.error || "Save failed");
          return;
        }
        statusEl.textContent = "✔ Saved: " + data.file.name;
        await refreshFiles();
        appendMessage(
          "bot",
          "✅ Saved camera photo for you, " + getOwnerName() + ": " + data.file.name,
          capturedPhotoDataUrl
        );
      } catch (err) {
        statusEl.textContent = "⚠ " + err.message;
      }
    }

    function initCharts() {
      if (typeof Chart === "undefined") return;
      trendChart = new Chart(document.getElementById("trendChart").getContext("2d"), {
        type: "line",
        data: {
          labels: ["Start", "Step 1", "Step 2", "Step 3", "Now"],
          datasets: [
            {
              label: "Prompts",
              data: [0, 0, 0, 0, 1],
              borderColor: "#22d3ee",
              backgroundColor: "rgba(34,211,238,0.14)",
              tension: 0.35,
              fill: true,
              pointRadius: 2,
            },
            {
              label: "Files",
              data: [0, 0, 0, 0, 0],
              borderColor: "#818cf8",
              tension: 0.35,
              pointRadius: 2,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { display: false } },
            y: {
              beginAtZero: true,
              ticks: { color: "#94a3b8", font: { size: 10 }, precision: 0 },
              grid: { color: "rgba(148,163,184,0.1)" },
            },
          },
        },
      });

      mixChart = new Chart(document.getElementById("mixChart").getContext("2d"), {
        type: "doughnut",
        data: {
          labels: ["Knowledge", "Analysis", "Prompts"],
          datasets: [
            {
              data: [0, 0, 1],
              backgroundColor: ["#22d3ee", "#6366f1", "#10b981"],
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "62%",
          plugins: {
            legend: {
              position: "right",
              labels: { color: "#cbd5e1", boxWidth: 10, font: { size: 10 } },
            },
          },
        },
      });
    }

    function syncChartsAndStats() {
      const totalFiles = kbCount + analysisCount;
      document.getElementById("fileCountBadge").textContent =
        totalFiles + (totalFiles === 1 ? " File" : " Files");
      document.getElementById("momentumBadge").textContent =
        promptCount + (promptCount === 1 ? " Prompt" : " Prompts");
      const pct = Math.min(100, totalFiles * 15 + promptCount * 8);
      document.getElementById("usagePctText").textContent = pct + "%";
      document.getElementById("usageBar").style.width = pct + "%";
      if (mixChart) {
        mixChart.data.datasets[0].data = [kbCount, analysisCount, promptCount];
        mixChart.update();
      }
      if (trendChart) {
        const pSeries = trendChart.data.datasets[0].data;
        const fSeries = trendChart.data.datasets[1].data;
        pSeries.shift();
        pSeries.push(promptCount);
        fSeries.shift();
        fSeries.push(totalFiles);
        trendChart.update();
      }
    }

    function updateTaskProgress() {
      const checks = document.querySelectorAll(".milestone-chk");
      let done = 0;
      checks.forEach(function (c) {
        if (c.checked) done++;
      });
      document.getElementById("taskProgressText").textContent = done + "/" + checks.length + " Done";
    }

    function applyUiLanguage() {
      const dict = t();
      const ownerName = getOwnerName();
      const srcSelect = document.getElementById("imgSourceSelect");
      const prevSrcVal = srcSelect.value;

      document.documentElement.lang =
        document.getElementById("langSelect").value === "am" ? "am" : "en";
      document.getElementById("brandTitle").textContent = dict.brandTitle;
      document.getElementById("onlyForBadge").textContent = dict.onlyForBadge;
      document.getElementById("onlineBadge").textContent = dict.onlineBadge;
      document.getElementById("uploadPicBtn").textContent = dict.uploadPicBtn;
      document.getElementById("clearPicBtn").textContent = dict.clearPicBtn;
      document.getElementById("toggleProfileEditBtn").textContent = dict.toggleProfileEditBtn;
      document.getElementById("saveProfileBtn").textContent = dict.saveProfileBtn;
      document.getElementById("ownerNameInput").placeholder = dict.ownerNamePlaceholder;
      document.getElementById("ownerBioInput").placeholder = dict.ownerBioPlaceholder;
      document.getElementById("camTitle").textContent = dict.camTitle;
      document.getElementById("openCamBtn").textContent = dict.openCamBtn;
      document.getElementById("stopCamBtn").textContent = dict.stopCamBtn;
      document.getElementById("snapPhotoBtn").textContent = dict.snapPhotoBtn;
      document.getElementById("explainPhotoBtn").textContent = dict.explainPhotoBtn;
      document.getElementById("usePhotoForGenBtn").textContent = dict.usePhotoForGenBtn;
      document.getElementById("savePhotoKbBtn").textContent = dict.savePhotoKbBtn;
      document.getElementById("savePhotoAnalysisBtn").textContent = dict.savePhotoAnalysisBtn;
      document.getElementById("imgTitle").textContent = dict.imgTitle;
      document.getElementById("imgSourceLabel").textContent = dict.imgSourceLabel;
      srcSelect.options[0].text = dict.imgSrcText;
      srcSelect.options[1].text = dict.imgSrcCamera;
      srcSelect.options[2].text = dict.imgSrcGallery;
      srcSelect.options[3].text = dict.imgSrcProfile;
      srcSelect.value = prevSrcVal;
      document.getElementById("imgGalleryLabel").textContent = dict.imgGalleryLabel;
      document.getElementById("imgPrompt").placeholder = dict.imgPlaceholder;
      document.getElementById("imgBtn").textContent = dict.imgBtn;
      document.getElementById("sigTitle").textContent = dict.sigTitle;
      document.getElementById("sigDesc").textContent = dict.sigDesc;
      document.getElementById("runSynthesisBtn").textContent = dict.runSynthesisBtn;
      document.getElementById("kbTitle").textContent = dict.kbTitle;
      document.getElementById("kbLabel").textContent = dict.kbLabel;
      document.getElementById("kbBtn").textContent = dict.kbBtn;
      document.getElementById("analysisTitle").textContent = dict.analysisTitle;
      document.getElementById("analysisCatLabel").textContent = dict.analysisCatLabel;
      document.getElementById("analysisCat").placeholder = dict.analysisCatPlaceholder;
      document.getElementById("analysisBtn").textContent = dict.analysisBtn;
      document.getElementById("statsTitle").textContent = dict.statsTitle;
      document.getElementById("usageLabel").textContent = dict.usageLabel;
      document.getElementById("langLabel").textContent = dict.langLabel;
      document.getElementById("modeLabel").textContent = dict.modeLabel;
      document.getElementById("voiceLabel").textContent = dict.voiceLabel;
      document.getElementById("autoSpeakBtn").textContent = autoSpeak
        ? dict.autoSpeakOn
        : dict.autoSpeakOff;
      document.getElementById("styleInput").placeholder = dict.stylePlaceholder;
      document.getElementById("exportBtn").textContent = dict.exportBtn;
      if (!isListening) {
        document.getElementById("micBtn").textContent = dict.micBtn;
      }
      document.getElementById("promptInput").placeholder = dict.promptPlaceholder;
      document.getElementById("sendBtn").textContent = dict.sendBtn;
      document.getElementById("chart1Title").textContent = dict.chart1Title;
      document.getElementById("chart1Sub").textContent = dict.chart1Sub;
      document.getElementById("chart2Title").textContent = dict.chart2Title;
      document.getElementById("chart2Sub").textContent = dict.chart2Sub;
      document.getElementById("chart3Title").textContent = dict.chart3Title;
      document.getElementById("chart3Sub").textContent = dict.chart3Sub;
      document.getElementById("t1").textContent = dict.t1;
      document.getElementById("t2").textContent = dict.t2;
      document.getElementById("t3").textContent = dict.t3;
      document.getElementById("quickHiBtn").textContent = dict.quickHi;
      document.getElementById("quickSynthBtn").textContent = dict.quickSynth;
      document.getElementById("quickSumBtn").textContent = dict.quickSum;
      document.getElementById("quickClearBtn").textContent = dict.quickClear;

      const welcomeEl = document.getElementById("welcomeMsg");
      if (welcomeEl && history.length === 0) welcomeEl.textContent = dict.welcome(ownerName);
      document.querySelectorAll(".speak-btn").forEach(function (btn) {
        btn.textContent = dict.readAloud;
      });
      document.querySelectorAll(".dl-link").forEach(function (lnk) {
        lnk.textContent = dict.downloadImg;
      });
      refreshProfileHeader();
      refreshFiles();
    }

    function toggleAutoSpeak() {
      autoSpeak = !autoSpeak;
      document.getElementById("autoSpeakBtn").textContent = autoSpeak
        ? t().autoSpeakOn
        : t().autoSpeakOff;
      if (!autoSpeak && window.speechSynthesis) window.speechSynthesis.cancel();
    }

    function speakText(text) {
      if (!window.speechSynthesis || !text) return;
      window.speechSynthesis.cancel();
      const lang = document.getElementById("langSelect").value;
      const clean = String(text)
        .replace(/[#*_~>|]/g, " ")
        .replace(/\\s+/g, " ")
        .trim()
        .slice(0, 1400);
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = lang === "am" ? "am-ET" : "en-US";
      utter.rate = 1.08;
      // Pick an installed voice for the language and the chosen gender.
      const gender = document.getElementById("personaGender").value;
      const names = gender === "female" ? ["mekdes", "female", "aria", "jenny", "zira", "samantha"]
        : ["ameha", " male", "guy", "david", "mark", "daniel"];
      const voices = window.speechSynthesis.getVoices().filter(function (v) {
        return v.lang.toLowerCase().indexOf(lang === "am" ? "am" : "en") === 0;
      });
      const match = voices.find(function (v) {
        const n = " " + v.name.toLowerCase();
        return names.some(function (k) { return n.indexOf(k) !== -1; });
      });
      if (match) utter.voice = match;
      else {
        if (voices[0]) utter.voice = voices[0];
        utter.pitch = gender === "female" ? 1.25 : 0.8;
      }
      window.speechSynthesis.speak(utter);
    }

    function exportTextAsPdfPrint(text) {
      const win = window.open("", "_blank", "width=850,height=700");
      if (!win) {
        alert("Please allow popups to generate the PDF.");
        return;
      }
      const doc = win.document;
      doc.open();
      doc.write(
        '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Albert\\'s Assistant</title><style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:36px;line-height:1.65;color:#0f172a;white-space:pre-wrap;}</style></head><body><div id="content"></div></body></html>'
      );
      doc.close();
      doc.getElementById("content").textContent = text;
      win.focus();
      setTimeout(function () {
        win.print();
      }, 250);
    }

    async function parseJsonSafe(res) {
      const raw = await res.text();
      try {
        return JSON.parse(raw);
      } catch (_) {
        return { error: raw || "HTTP " + res.status };
      }
    }

    async function exportContent(format, text) {
      const content = String(text || lastBotText || "").trim();
      if (!content) {
        alert(t().noTextExport);
        return;
      }
      if (format === "md") {
        const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "alberts-assistant-output.md";
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      if (format === "pdf") {
        exportTextAsPdfPrint(content);
        return;
      }
      try {
        const res = await fetch("/api/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            format: format,
            text: content,
            title: getOwnerName() + "'s Assistant Output",
          }),
        });
        if (!res.ok) {
          const errData = await parseJsonSafe(res);
          alert("Export error: " + (errData.error || "Failed"));
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "alberts-assistant." + format;
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) {
        alert("Export error: " + err.message);
      }
    }

    function appendMessage(role, text, imageUrl, opts) {
      const options = opts || {};
      const chat = document.getElementById("chat");
      const row = document.createElement("div");
      row.className = "msg-row " + role;
      const avatar = document.createElement("div");
      avatar.className = "msg-avatar " + (role === "user" ? "user-msg-avatar" : "bot-msg-avatar");
      if (role === "user") {
        setAvatarContent(
          avatar,
          getSavedProfilePic(),
          getOwnerName().slice(0, 2).toUpperCase(),
          "User"
        );
      } else {
        avatar.textContent = "AS";
      }
      const div = document.createElement("div");
      div.className = "msg " + role;
      if (text) div.appendChild(document.createTextNode(text));
      if (imageUrl) {
        const img = document.createElement("img");
        img.src = imageUrl;
        img.alt = "Image";
        div.appendChild(img);
      }
      if (role === "bot" && (text || imageUrl)) {
        if (text) lastBotText = text;
        const actions = document.createElement("div");
        actions.className = "msg-actions";

        if (text) {
          const speakBtn = document.createElement("button");
          speakBtn.type = "button";
          speakBtn.className = "secondary speak-btn";
          speakBtn.textContent = t().readAloud;
          speakBtn.onclick = function () {
            speakText(text);
          };
          actions.appendChild(speakBtn);

          [
            { label: "📄 PDF", fmt: "pdf" },
            { label: "📝 Word", fmt: "docx" },
            { label: "📊 Excel", fmt: "xlsx" },
            { label: "📑 CSV", fmt: "csv" },
            { label: "📋 MD", fmt: "md" },
          ].forEach(function (item) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "secondary";
            btn.textContent = item.label;
            btn.onclick = function () {
              exportContent(item.fmt, text);
            };
            actions.appendChild(btn);
          });
        }

        if (options.downloadableImage && imageUrl) {
          const dlLink = document.createElement("a");
          dlLink.className = "dl-link";
          dlLink.href = imageUrl;
          dlLink.download = "albert-ai-image-" + Date.now() + ".png";
          dlLink.textContent = t().downloadImg;
          actions.appendChild(dlLink);
        }

        if (actions.childNodes.length) div.appendChild(actions);
      }
      row.appendChild(avatar);
      row.appendChild(div);
      chat.appendChild(row);
      chat.scrollTop = chat.scrollHeight;
    }

    function clearChatHistory() {
      history.length = 0;
      const chat = document.getElementById("chat");
      chat.innerHTML =
        '<div class="msg-row bot"><div class="msg-avatar">AS</div><div class="msg bot" id="welcomeMsg"></div></div>';
      document.getElementById("welcomeMsg").textContent = t().welcome(getOwnerName());
    }

    async function sendQuickPrompt(text) {
      document.getElementById("promptInput").value = text;
      await sendMessage();
    }

    async function triggerSignatureFeature() {
      document.getElementById("modeSelect").value = "synthesis";
      document.getElementById("promptInput").value = t().synthesisPrompt;
      await sendMessage();
    }

    async function ensureWorkspaceConversation() {
      if (workspaceAuthEnabled === null) {
        const healthResponse = await fetch("/api/health", { credentials: "same-origin", cache: "no-store" });
        const healthData = await parseJsonSafe(healthResponse);
        if (!healthResponse.ok || healthData.ok === false) {
          throw new Error("The server or database is unavailable. Check the server window and try again.");
        }
        workspaceAuthEnabled = healthData.authEnabled === true;
      }
      if (!workspaceAuthEnabled) return false;

      if (!workspaceCsrfToken) {
        const tokenResponse = await fetch("/api/auth/csrf", { credentials: "same-origin", cache: "no-store" });
        const tokenData = await parseJsonSafe(tokenResponse);
        if (!tokenResponse.ok || !tokenData.csrfToken) {
          if (tokenResponse.status === 401) {
            throw new Error("Your sign-in session has expired. Refresh the page and sign in again.");
          }
          throw new Error(tokenData.error || "Could not verify your sign-in session. Refresh the page and try again.");
        }
        workspaceCsrfToken = tokenData.csrfToken;
      }

      if (!workspaceConversationId) {
        const createdResponse = await fetch("/api/workspace/conversations", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": workspaceCsrfToken },
          body: JSON.stringify({ title: "New conversation" })
        });
        const createdData = await parseJsonSafe(createdResponse);
        if (!createdResponse.ok || !createdData.conversation || !createdData.conversation.id) {
          throw new Error(createdData.error || "Could not create a chat conversation. Refresh the page and try again.");
        }
        workspaceConversationId = createdData.conversation.id;
        const url = new URL(location.href);
        url.searchParams.set("conversation", workspaceConversationId);
        window.history.replaceState({}, "", url.toString());
      }
      return true;
    }

    async function loadWorkspaceConversation() {
      const id = new URLSearchParams(location.search).get("conversation");
      if (!id) return;
      try {
        const response = await fetch("/api/workspace/conversations/" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        workspaceConversationId = data.conversation.id;
        history.length = 0;
        const chat = document.getElementById("chat");
        chat.innerHTML = "";
        const messages = Array.isArray(data.conversation.messages) ? data.conversation.messages : [];
        for (const item of messages) {
          if (!item || !["user", "model"].includes(item.role) || typeof item.text !== "string") continue;
          appendMessage(item.role === "model" ? "bot" : "user", item.text);
          history.push({ role: item.role, text: item.text });
        }
        if (!messages.length) {
          chat.innerHTML = '<div class="msg-row bot"><div class="msg-avatar">AS</div><div class="msg bot" id="welcomeMsg"></div></div>';
          document.getElementById("welcomeMsg").textContent = t().welcome(getOwnerName());
        }
      } catch (_) {}
    }

    ["personaRole","personaGender","personaAge","personaField"].forEach(function(id){var e=document.getElementById(id);try{e.value=localStorage.getItem(id)||e.value}catch(x){}e.onchange=function(){try{localStorage.setItem(id,e.value)}catch(x){}}});

    // Shows the reply while it is being written and returns the final result.
    async function readReply(res, bubble) {
      if (String(res.headers.get("content-type")).indexOf("ndjson") === -1) return parseJsonSafe(res);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const newline = String.fromCharCode(10);
      let buffer = "", shown = "", result = { error: "The reply was interrupted." };
      for (;;) {
        const part = await reader.read();
        if (part.done) return result;
        buffer += decoder.decode(part.value, { stream: true });
        const lines = buffer.split(newline);
        buffer = lines.pop();
        for (const line of lines) {
          const item = JSON.parse(line);
          if (typeof item.t === "string") {
            shown += item.t;
            bubble.style.whiteSpace = "pre-wrap";
            bubble.textContent = shown;
            const chat = document.getElementById("chat");
            chat.scrollTop = chat.scrollHeight;
          } else result = item;
        }
      }
    }

    async function sendMessage() {
      if (isSending) return;
      const input = document.getElementById("promptInput");
      const message = input.value.trim();
      const photoToSend = attachedPhotoDataUrl;
      if (!message && !photoToSend) return;

      input.value = "";
      clearAttachedPhoto();
      isSending = true;
      document.getElementById("sendBtn").disabled = true;

      appendMessage(
        "user",
        message ||
          (document.getElementById("langSelect").value === "am"
            ? "ይህን ፎቶ ተንትነህ አብራራልኝ"
            : "Analyze and explain this photo"),
        photoToSend
      );
      promptCount++;
      syncChartsAndStats();

      const thinkingRow = document.createElement("div");
      thinkingRow.className = "msg-row bot";
      thinkingRow.innerHTML = '<div class="msg-avatar">AS</div><div class="msg bot"></div>';
      thinkingRow.querySelector(".msg.bot").textContent = t().thinking;
      document.getElementById("chat").appendChild(thinkingRow);
      document.getElementById("chat").scrollTop = document.getElementById("chat").scrollHeight;

      try {
        const requestBody = {
          message: message, imageDataUrl: photoToSend, history: history,
          lang: document.getElementById("langSelect").value,
          mode: document.getElementById("modeSelect").value,
          customStyle: document.getElementById("styleInput").value.trim(),
          ownerName: getOwnerName(), ownerBio: getOwnerBio(),
          stream: true,
          ...(window.chatExtras ? window.chatExtras() : {}),
          persona: { role: document.getElementById("personaRole").value,
            gender: document.getElementById("personaGender").value,
            age: document.getElementById("personaAge").value,
            field: document.getElementById("personaField").value },
        };
        let res;
        if (await ensureWorkspaceConversation()) {
          res = await fetch("/api/workspace/assistant/ask", {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json", "X-CSRF-Token": workspaceCsrfToken },
            body: JSON.stringify({ ...requestBody, conversationId: workspaceConversationId }),
          });
        } else {
          res = await fetch("/api/ask", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(requestBody),
          });
        }
        const data = await readReply(res, thinkingRow.querySelector(".msg.bot"));
        thinkingRow.remove();
        if (!res.ok || data.error) {
          appendMessage("bot", "Error: " + (data.error || "Failed to get response."));
          return;
        }
        appendMessage("bot", data.reply);
        history.push(
          { role: "user", text: message || "[Camera Photo]" },
          { role: "model", text: data.reply }
        );
        if (autoSpeak) speakText(data.reply);
      } catch (err) {
        thinkingRow.remove();
        appendMessage("bot", "Network error: " + err.message);
      } finally {
        isSending = false;
        document.getElementById("sendBtn").disabled = false;
        input.focus();
      }
    }

    // Cloudflare needs reference photos smaller than 512x512.
    function shrinkForAi(src) {
      return new Promise(function (resolve, reject) {
        const img = new Image();
        img.onload = function () {
          const scale = Math.min(1, 511 / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(img.width * scale));
          canvas.height = Math.max(1, Math.floor(img.height * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.9));
        };
        img.onerror = function () { reject(new Error("Invalid image data.")); };
        img.src = src;
      });
    }

    async function generateImage() {
      const promptEl = document.getElementById("imgPrompt");
      const statusEl = document.getElementById("imgStatus");
      const srcType = document.getElementById("imgSourceSelect").value;
      const prompt = promptEl.value.trim();

      let sourceImg = null;
      let srcLabel = "text";

      if (srcType === "camera") {
        sourceImg = capturedPhotoDataUrl;
        srcLabel = "camera photo";
        if (!sourceImg && !prompt) {
          statusEl.textContent = "⚠ " + t().missingCameraRef;
          return;
        }
      } else if (srcType === "gallery") {
        sourceImg = galleryImageDataUrl;
        srcLabel = "gallery photo";
        if (!sourceImg && !prompt) {
          statusEl.textContent = "⚠ " + t().missingGalleryRef;
          return;
        }
      } else if (srcType === "profile") {
        sourceImg = getSavedProfilePic();
        srcLabel = "profile picture";
        if (!sourceImg && !prompt) {
          statusEl.textContent = "⚠ " + t().missingProfileRef;
          return;
        }
      } else if (!prompt) {
        return;
      }

      const displayPrompt =
        prompt ||
        (srcType === "camera"
          ? "Reimagine captured camera photo"
          : srcType === "gallery"
          ? "Reimagine gallery photo"
          : "Reimagine profile photo");

      appendMessage("user", "🎨 [" + srcLabel + "] " + displayPrompt, sourceImg);
      promptEl.value = "";
      statusEl.textContent = t().creatingImg;

      const loadingRow = document.createElement("div");
      loadingRow.className = "msg-row bot";
      loadingRow.innerHTML = '<div class="msg-avatar">AS</div><div class="msg bot"></div>';
      loadingRow.querySelector(".msg.bot").textContent = t().creatingImg;
      document.getElementById("chat").appendChild(loadingRow);

      try {
        const useWorkspace = await ensureWorkspaceConversation();
        const res = await fetch(useWorkspace ? "/api/workspace/assistant/image" : "/api/image", {
          method: "POST",
          credentials: "same-origin",
          headers: useWorkspace
            ? { "Content-Type": "application/json", "X-CSRF-Token": workspaceCsrfToken }
            : { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: prompt,
            sourceImageDataUrl: sourceImg ? await shrinkForAi(sourceImg) : null,
            sourceLabel: srcLabel,
            lang: document.getElementById("langSelect").value === "am" ? "am" : "en",
          }),
        });
        const data = await parseJsonSafe(res);
        loadingRow.remove();
        if (!res.ok) {
          statusEl.textContent = "⚠ " + (data.error || t().imgFailed);
          appendMessage("bot", t().imgErrorPrefix + (data.error || ""));
          return;
        }
        statusEl.textContent = "✔ " + t().imgCreated + " (" + (data.modelUsed || "AI") + ")";
        appendMessage(
          "bot",
          t().imgReady + getOwnerName() + ":",
          data.imageUrl,
          { downloadableImage: true }
        );
      } catch (err) {
        loadingRow.remove();
        statusEl.textContent = "⚠ " + err.message;
        appendMessage("bot", "Error: " + err.message);
      }
    }

    async function uploadFile(inputId, target, category) {
      const fileInput = document.getElementById(inputId);
      const statusEl = document.getElementById(
        target === "analysis" ? "analysisStatus" : "kbStatus"
      );
      if (!fileInput || !fileInput.files || !fileInput.files[0]) {
        alert(t().selectFileFirst);
        return;
      }
      statusEl.textContent = t().uploadingMsg;
      const fd = new FormData();
      fd.append("file", fileInput.files[0]);
      fd.append("target", target);
      fd.append("category", category || "General");

      try {
        const res = await fetch("/api/upload", { method: "POST", body: fd });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          statusEl.textContent = "⚠ " + (data.error || "Upload failed");
          alert("Upload failed: " + (data.error || ""));
          return;
        }
        fileInput.value = "";
        statusEl.textContent = "✔ Saved: " + data.file.name;
        await refreshFiles();
        appendMessage(
          "bot",
          "✅ Saved to vault for you, " + getOwnerName() + ": " + data.file.name
        );
      } catch (err) {
        statusEl.textContent = "⚠ " + err.message;
        alert("Upload error: " + err.message);
      }
    }

    async function deleteFile(target, id) {
      try {
        const res = await fetch(
          "/api/files/" + encodeURIComponent(target) + "/" + encodeURIComponent(id),
          { method: "DELETE" }
        );
        if (res.ok) await refreshFiles();
      } catch (_) {}
    }

    function renderFileList(containerEl, items, target, includeCategory) {
      containerEl.textContent = "";
      if (!items || !items.length) {
        const emptyDiv = document.createElement("div");
        emptyDiv.textContent = t().noFiles;
        containerEl.appendChild(emptyDiv);
        return;
      }
      items.forEach(function (f) {
        const row = document.createElement("div");
        row.className = "file-row-item";
        const span = document.createElement("span");
        span.className = "file-row-name";
        span.title = f.name || "file";
        span.textContent = includeCategory
          ? "• [" + (f.category || "General") + "] " + (f.name || "file")
          : "• " + (f.name || "file");
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "danger-mini";
        delBtn.textContent = "✕";
        delBtn.onclick = function () {
          deleteFile(target, f.id);
        };
        row.appendChild(span);
        row.appendChild(delBtn);
        containerEl.appendChild(row);
      });
    }

    async function refreshFiles() {
      try {
        const res = await fetch("/api/files");
        const data = await parseJsonSafe(res);
        if (!res.ok) return;
        kbCount = (data.knowledge || []).length;
        analysisCount = (data.analysis || []).length;
        renderFileList(document.getElementById("kbList"), data.knowledge, "knowledge", false);
        renderFileList(document.getElementById("analysisList"), data.analysis, "analysis", true);
        syncChartsAndStats();
      } catch (_) {}
    }

    async function checkHealth() {
      const chip = document.getElementById("apiChip");
      try {
        const res = await fetch("/api/health");
        const data = await parseJsonSafe(res);
        if (res.ok && data.ok !== false) workspaceAuthEnabled = data.authEnabled === true;
        if (!res.ok || data.ok === false || data.databaseReady === false) {
          chip.textContent = "⚠ Database unavailable";
          chip.style.color = "#fda4af";
          chip.style.borderColor = "rgba(251,113,133,0.35)";
        } else if (data.aiConfigured === false || data.hasApiKey === false) {
          chip.textContent = "⚠ Check .env API Key";
          chip.style.color = "#fda4af";
          chip.style.borderColor = "rgba(251,113,133,0.35)";
        } else {
          chip.textContent = "● API Ready";
          chip.style.color = "#6ee7b7";
          chip.style.borderColor = "rgba(16,185,129,0.35)";
        }
      } catch (_) {
        chip.textContent = "⚠ Server Offline";
        chip.style.color = "#fda4af";
      }
    }

    function startListening() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        alert(t().speechUnsupported);
        return;
      }
      const micBtn = document.getElementById("micBtn");
      const rec = new SR();
      rec.lang = document.getElementById("langSelect").value === "am" ? "am-ET" : "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = function () {
        isListening = true;
        micBtn.textContent = t().micListening;
      };
      rec.onresult = function (event) {
        const transcript =
          event &&
          event.results &&
          event.results[0] &&
          event.results[0][0] &&
          event.results[0][0].transcript;
        if (transcript) {
          document.getElementById("promptInput").value = transcript;
          sendMessage();
        }
      };
      rec.onerror = function () {
        isListening = false;
        micBtn.textContent = t().micBtn;
      };
      rec.onend = function () {
        isListening = false;
        micBtn.textContent = t().micBtn;
      };
      rec.start();
    }

    document.getElementById("clearPicBtn").addEventListener("click", clearProfilePic);
    document.getElementById("toggleProfileEditBtn").addEventListener("click", toggleProfileEdit);
    document.getElementById("saveProfileBtn").addEventListener("click", saveProfileDetails);
    document.getElementById("openCamBtn").addEventListener("click", openCamera);
    document.getElementById("stopCamBtn").addEventListener("click", stopCamera);
    document.getElementById("snapPhotoBtn").addEventListener("click", takeCameraPhoto);
    document.getElementById("explainPhotoBtn").addEventListener("click", attachCapturedPhotoToChat);
    document
      .getElementById("usePhotoForGenBtn")
      .addEventListener("click", useCapturedPhotoForImageGen);
    document.getElementById("savePhotoKbBtn").addEventListener("click", function () {
      saveCapturedPhotoToVault("knowledge");
    });
    document.getElementById("savePhotoAnalysisBtn").addEventListener("click", function () {
      saveCapturedPhotoToVault("analysis");
    });
    document.getElementById("imgSourceSelect").addEventListener("change", updateImageSourcePreview);
    document.getElementById("runSynthesisBtn").addEventListener("click", triggerSignatureFeature);
    document.getElementById("kbBtn").addEventListener("click", function () {
      uploadFile("kbFile", "knowledge", "Reference Book");
    });
    document.getElementById("analysisBtn").addEventListener("click", function () {
      uploadFile(
        "analysisFile",
        "analysis",
        document.getElementById("analysisCat").value
      );
    });
    document.getElementById("imgBtn").addEventListener("click", generateImage);
    try {
      const savedLanguage = localStorage.getItem("albert_ai_pro_language");
      if (savedLanguage === "am" || savedLanguage === "en") document.getElementById("langSelect").value = savedLanguage;
    } catch (_) {}
    document.getElementById("langSelect").addEventListener("change", function () {
      try { localStorage.setItem("albert_ai_pro_language", document.getElementById("langSelect").value); } catch (_) {}
      applyUiLanguage();
    });
    document.getElementById("autoSpeakBtn").addEventListener("click", toggleAutoSpeak);
    document.getElementById("toggleAnalyticsBtn").addEventListener("click", toggleAnalytics);
    document.getElementById("quickHiBtn").addEventListener("click", function () {
      sendQuickPrompt(
        document.getElementById("langSelect").value === "am"
          ? "ሰላም! ዛሬ ምን መርዳት ትችላለህ?"
          : "Hi! How can you help me today?"
      );
    });
    document.getElementById("quickSynthBtn").addEventListener("click", triggerSignatureFeature);
    document.getElementById("quickSumBtn").addEventListener("click", function () {
      sendQuickPrompt(t().summaryPrompt);
    });
    document.getElementById("quickClearBtn").addEventListener("click", clearChatHistory);
    document.getElementById("clearAttachedPhotoBtn").addEventListener("click", clearAttachedPhoto);
    document.getElementById("micBtn").addEventListener("click", startListening);
    document.getElementById("exportBtn").addEventListener("click", function () {
      exportContent(document.getElementById("exportFormatSelect").value, lastBotText);
    });
    document.getElementById("sendBtn").addEventListener("click", sendMessage);
    document.getElementById("promptInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    document.querySelectorAll(".milestone-chk").forEach(function (chk) {
      chk.addEventListener("change", updateTaskProgress);
    });

    try {
      const savedLanguage = localStorage.getItem("albert_ai_pro_language");
      if (savedLanguage === "am" || savedLanguage === "en") document.getElementById("langSelect").value = savedLanguage;
    } catch (_) {}
    document.getElementById("ownerNameInput").value = getOwnerName();
    document.getElementById("ownerBioInput").value = getOwnerBio();
    wireProfilePhotoInput();
    wireGalleryImageInput();
    updateImageSourcePreview();
    initCharts();
    updateTaskProgress();
    applyUiLanguage();
    loadWorkspaceConversation();
    checkHealth();
    if (new URLSearchParams(location.search).get("focus") === "files") { setTimeout(function(){ var panel=document.getElementById("knowledgeBasePanel"); if(panel) panel.scrollIntoView({behavior:"smooth",block:"start"}); }, 350); }
      document.body.appendChild(Object.assign(document.createElement("script"), { src: "/extras.js" }));
  </script>
</body>
</html>`;

app.get("/", function (req, res) {
  if (process.env.DATABASE_URL && !req.session?.user) return res.redirect("/portal");
  res.type("html").send(HTML_PAGE);
});
app.get("/albert-ai-pro-logo.jpg", function (req, res) {
  res.type("image/jpeg").set("Cache-Control", "public, max-age=86400").sendFile(path.join(__dirname, "public", "albert-ai-pro-logo.jpg"));
});
// Serve only the explicitly approved public assets; do not expose the project directory.
app.get([
  "/theme.css", "/preferences.js", "/notify.js", "/extras.js",
  "/bg.svg", "/manifest.json", "/icon.svg", "/albert-ai-pro-logo.svg"
], function (req, res, next) {
  const assetName = path.basename(req.path);
  res.set("Cache-Control", "public, max-age=300").set("X-Content-Type-Options", "nosniff");
  res.sendFile(path.join(__dirname, "public", assetName), function (err) {
    if (err) next(err);
  });
});
app.get("/portal", function (req, res) {
  res.sendFile(path.join(__dirname, "public", "portal.html"));
});

// Return useful JSON errors to the chat UI instead of Express's default HTML page.
app.use(function (err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = Number(err && (err.status || err.statusCode));
  const httpStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  const rawMessage = String(err && err.message ? err.message : "Unknown server error");
  console.error("Request failed:", req.method, req.path, rawMessage);
  if (req.path.startsWith("/api/")) {
    const message = process.env.NODE_ENV === "production"
      ? "The request could not be completed. Check the server logs and service configuration. (code: " + String(err.code || httpStatus).slice(0, 40) + ")"
      : rawMessage.slice(0, 600);
    return res.status(httpStatus).set("Cache-Control", "no-store").json({ error: message });
  }
  return res.status(httpStatus).send(process.env.NODE_ENV === "production"
    ? "The request could not be completed."
    : rawMessage);
});
if (process.env.VERCEL !== "1") {
  app.listen(PORT, function () {
    console.log(OWNER_DEFAULT + "'s Assistant server running on port " + PORT);
    if (!process.env.DATABASE_URL) console.warn("SaaS authentication is disabled: configure DATABASE_URL and SESSION_SECRET.");
  });
}
module.exports = app;



