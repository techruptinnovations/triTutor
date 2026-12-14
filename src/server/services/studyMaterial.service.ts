import { prisma } from "@/lib/db";
import { AuthPrincipal } from "@/server/auth";
import { getPrivateStorage } from "@/server/storage";
import { classifyFrameKind, frameAccessService } from "./frameAccess.service";
import { topicService } from "./topic.service";

export type StudyMaterialFormat = "notes" | "handout" | "slides";

interface MaterialKnowledgeItem {
  id: string;
  knowledgeType: string;
  title: string;
  explanation: string;
  content: string;
  softwareName: string | null;
  toolName: string | null;
  menuPath: string | null;
  keyboardShortcut: string | null;
  parameterValues: Array<{ name: string; value: string; unit?: string | null }>;
  warnings: string[];
  examples: string[];
  steps: Array<{ stepNumber: number; instruction: string; shortcut: string | null }>;
}

interface EmbeddedFrame {
  id: string;
  kind: string;
  timestampMs: number;
  detectedSoftware: string | null;
  visionSummary: string;
  dataUri: string;
}

interface StudyMaterialBundle {
  slug: string;
  title: string;
  subject: string;
  difficulty: string;
  estimatedDurationMin: number;
  description: string;
  objectives: string[];
  prerequisites: string[];
  knowledge: MaterialKnowledgeItem[];
  frames: EmbeddedFrame[];
  sessionNotes: Array<{ role: string; content: string }>;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "lighthouse-lesson"
  );
}

function formatTimestamp(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mm = Math.floor(totalSec / 60);
  const ss = String(totalSec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === "string" ? v.trim() : JSON.stringify(v))).filter(Boolean);
}

function toParamList(
  value: unknown
): Array<{ name: string; value: string; unit?: string | null }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object")
    .map((v) => ({
      name: String(v.name ?? ""),
      value: String(v.value ?? ""),
      unit: v.unit ? String(v.unit) : null
    }))
    .filter((v) => v.name);
}

export function renderMarkdownNotes(bundle: StudyMaterialBundle): string {
  const lines: string[] = [];
  lines.push(`# ${bundle.title} — Study Notes`);
  lines.push("");
  lines.push(
    `**Subject:** ${bundle.subject} | **Level:** ${bundle.difficulty} | **Est. Duration:** ~${bundle.estimatedDurationMin} min`
  );
  if (bundle.description) {
    lines.push("", bundle.description);
  }

  if (bundle.objectives.length > 0) {
    lines.push("", "## Learning Objectives");
    for (const obj of bundle.objectives) {
      lines.push(`- ${obj}`);
    }
  }

  if (bundle.prerequisites.length > 0) {
    lines.push("", "## Prerequisites");
    for (const pre of bundle.prerequisites) {
      lines.push(`- ${pre}`);
    }
  }

  lines.push("", "## Key Concepts & Procedures");
  if (bundle.knowledge.length === 0) {
    lines.push("_No approved study records available yet for this topic._");
  } else {
    for (let i = 0; i < bundle.knowledge.length; i++) {
      const k = bundle.knowledge[i];
      lines.push("", `### ${i + 1}. ${k.title} (${k.knowledgeType})`);
      lines.push("", k.explanation);
      if (k.content && k.content !== k.explanation) {
        lines.push("", `> **Core Detail:** ${k.content}`);
      }
      const meta: string[] = [];
      if (k.softwareName) meta.push(`Software: \`${k.softwareName}\``);
      if (k.toolName) meta.push(`Tool: \`${k.toolName}\``);
      if (k.menuPath) meta.push(`Menu: \`${k.menuPath}\``);
      if (k.keyboardShortcut) meta.push(`Shortcut: \`${k.keyboardShortcut}\``);
      if (meta.length > 0) {
        lines.push("", meta.join(" · "));
      }
      if (k.steps.length > 0) {
        lines.push("", "**Step-by-Step:**");
        for (const s of k.steps) {
          lines.push(`${s.stepNumber}. ${s.instruction}${s.shortcut ? ` (\`${s.shortcut}\`)` : ""}`);
        }
      }
      if (k.parameterValues.length > 0) {
        lines.push("", "| Parameter | Value |", "| --- | --- |");
        for (const p of k.parameterValues) {
          lines.push(`| ${p.name} | ${p.value}${p.unit ? ` ${p.unit}` : ""} |`);
        }
      }
      if (k.examples.length > 0) {
        lines.push("", "**Examples:**");
        for (const ex of k.examples) {
          lines.push(`- ${ex}`);
        }
      }
      if (k.warnings.length > 0) {
        lines.push("", "**Important Warnings:**");
        for (const w of k.warnings) {
          lines.push(`- ⚠️ ${w}`);
        }
      }
    }
  }

  if (bundle.sessionNotes.length > 0) {
    lines.push("", "## Classroom Discussion Takeaways");
    for (const msg of bundle.sessionNotes.slice(-12)) {
      const who = msg.role === "student" ? "You" : "Lighthouse Tutor";
      lines.push(`- **${who}:** ${msg.content}`);
    }
  }

  lines.push("", "---", "_Generated by Lighthouse Tutor from instructor-approved material._");
  return lines.join("\n");
}

export function renderHtmlHandout(bundle: StudyMaterialBundle): string {
  const sectionsHtml = bundle.knowledge
    .map((k, idx) => {
      const stepsHtml =
        k.steps.length > 0
          ? `<ol class="steps">${k.steps
              .map(
                (s) =>
                  `<li>${escapeHtml(s.instruction)}${
                    s.shortcut ? ` <kbd>${escapeHtml(s.shortcut)}</kbd>` : ""
                  }</li>`
              )
              .join("")}</ol>`
          : "";
      const paramsHtml =
        k.parameterValues.length > 0
          ? `<table><thead><tr><th>Parameter</th><th>Value</th></tr></thead><tbody>${k.parameterValues
              .map(
                (p) =>
                  `<tr><td>${escapeHtml(p.name)}</td><td><code>${escapeHtml(p.value)}${
                    p.unit ? ` ${escapeHtml(p.unit)}` : ""
                  }</code></td></tr>`
              )
              .join("")}</tbody></table>`
          : "";
      const warningsHtml =
        k.warnings.length > 0
          ? `<div class="warn">${k.warnings.map((w) => `<div>⚠ ${escapeHtml(w)}</div>`).join("")}</div>`
          : "";
      const metaBits = [
        k.softwareName ? `Software: ${escapeHtml(k.softwareName)}` : "",
        k.toolName ? `Tool: ${escapeHtml(k.toolName)}` : "",
        k.menuPath ? `Menu: ${escapeHtml(k.menuPath)}` : "",
        k.keyboardShortcut ? `Shortcut: <kbd>${escapeHtml(k.keyboardShortcut)}</kbd>` : ""
      ].filter(Boolean);
      return `<section class="card">
        <div class="badge">${escapeHtml(k.knowledgeType)}</div>
        <h3>${idx + 1}. ${escapeHtml(k.title)}</h3>
        <p>${escapeHtml(k.explanation)}</p>
        ${metaBits.length > 0 ? `<div class="meta">${metaBits.join(" &middot; ")}</div>` : ""}
        ${stepsHtml}
        ${paramsHtml}
        ${warningsHtml}
      </section>`;
    })
    .join("\n");

  const framesHtml =
    bundle.frames.length > 0
      ? `<h2>Reference Visuals &amp; Software Frames</h2>
         <div class="frame-grid">
           ${bundle.frames
             .map(
               (f) => `<figure class="frame-card">
                 <img src="${f.dataUri}" alt="${escapeHtml(f.visionSummary || "Reference frame")}" />
                 <figcaption>
                   <strong>${f.kind === "software_ui" ? "Software UI" : "Slide"} · ${formatTimestamp(f.timestampMs)}</strong>
                   <span>${escapeHtml(f.visionSummary)}</span>
                 </figcaption>
               </figure>`
             )
             .join("")}
         </div>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(bundle.title)} — Study Handout</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px 20px; line-height: 1.55; }
    .container { max-width: 900px; margin: 0 auto; }
    .hero { background: #0f172a; color: #f8fafc; padding: 28px 32px; border-radius: 18px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .hero h1 { margin: 8px 0 6px; font-size: 26px; }
    .pill { display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; background: #2563eb; color: #fff; padding: 4px 10px; border-radius: 999px; }
    .print-btn { background: #fff; color: #0f172a; border: none; border-radius: 10px; padding: 10px 16px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px 24px; margin-bottom: 16px; break-inside: avoid; }
    .card h3 { margin: 6px 0 8px; font-size: 17px; }
    .badge { display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #1d4ed8; background: #eff6ff; padding: 2px 8px; border-radius: 6px; }
    .meta { margin: 10px 0; font-size: 12px; color: #475569; background: #f1f5f9; padding: 8px 12px; border-radius: 8px; }
    kbd { background: #e2e8f0; border-radius: 4px; padding: 1px 6px; font-size: 12px; font-family: monospace; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
    th, td { border: 1px solid #e2e8f0; padding: 7px 10px; text-align: left; }
    th { background: #f8fafc; }
    .warn { margin-top: 10px; background: #fef3c7; border: 1px solid #fcd34d; color: #78350f; padding: 10px 12px; border-radius: 10px; font-size: 13px; }
    .frame-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; margin-top: 12px; }
    .frame-card { margin: 0; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; break-inside: avoid; }
    .frame-card img { width: 100%; height: 200px; object-fit: contain; background: #020617; display: block; }
    .frame-card figcaption { padding: 10px 12px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; color: #334155; }
    @media print { body { background: #fff; padding: 0; } .print-btn { display: none; } }
  </style>
</head>
<body>
  <div class="container">
    <div class="hero">
      <div>
        <span class="pill">Lighthouse Tutor Handout &middot; ${escapeHtml(bundle.subject)}</span>
        <h1>${escapeHtml(bundle.title)}</h1>
        <div style="font-size:13px;color:#cbd5e1;">Difficulty: ${escapeHtml(bundle.difficulty)} &middot; ~${bundle.estimatedDurationMin} min</div>
        ${bundle.description ? `<p style="margin:10px 0 0;font-size:14px;color:#e2e8f0;">${escapeHtml(bundle.description)}</p>` : ""}
      </div>
      <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </div>

    ${
      bundle.objectives.length > 0
        ? `<div class="card"><h3>Learning Objectives</h3><ul>${bundle.objectives
            .map((o) => `<li>${escapeHtml(o)}</li>`)
            .join("")}</ul></div>`
        : ""
    }

    ${sectionsHtml}
    ${framesHtml}
  </div>
</body>
</html>`;
}

export function renderHtmlSlides(bundle: StudyMaterialBundle): string {
  const slides: string[] = [];

  // Slide 1: Title
  slides.push(`<section class="slide active">
    <div class="eyebrow">Lighthouse Tutor &middot; ${escapeHtml(bundle.subject)}</div>
    <h1>${escapeHtml(bundle.title)}</h1>
    <p class="lead">${escapeHtml(
      bundle.description || "Interactive lesson slides built from instructor-approved knowledge."
    )}</p>
    <div class="chips">
      <span>Level: ${escapeHtml(bundle.difficulty)}</span>
      <span>Duration: ~${bundle.estimatedDurationMin} min</span>
      <span>${bundle.knowledge.length} Key Concepts</span>
    </div>
  </section>`);

  // Slide 2: Objectives
  if (bundle.objectives.length > 0) {
    slides.push(`<section class="slide">
      <div class="eyebrow">Lesson Roadmap</div>
      <h2>What You Will Learn</h2>
      <ul class="big-list">
        ${bundle.objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join("")}
      </ul>
    </section>`);
  }

  // Concept slides
  for (const k of bundle.knowledge) {
    const bullets =
      k.steps.length > 0
        ? `<ol class="big-list">${k.steps
            .slice(0, 6)
            .map((s) => `<li>${escapeHtml(s.instruction)}</li>`)
            .join("")}</ol>`
        : k.examples.length > 0
          ? `<ul class="big-list">${k.examples
              .slice(0, 4)
              .map((ex) => `<li>${escapeHtml(ex)}</li>`)
              .join("")}</ul>`
          : "";
    slides.push(`<section class="slide">
      <div class="eyebrow">${escapeHtml(k.knowledgeType)}${
        k.softwareName ? ` &middot; ${escapeHtml(k.softwareName)}` : ""
      }</div>
      <h2>${escapeHtml(k.title)}</h2>
      <p class="lead">${escapeHtml(k.explanation)}</p>
      ${bullets}
      ${
        k.menuPath || k.keyboardShortcut
          ? `<div class="chips">${
              k.menuPath ? `<span>Menu: ${escapeHtml(k.menuPath)}</span>` : ""
            }${k.keyboardShortcut ? `<span>Shortcut: ${escapeHtml(k.keyboardShortcut)}</span>` : ""}</div>`
          : ""
      }
    </section>`);
  }

  // Visual frame slides
  for (const f of bundle.frames) {
    slides.push(`<section class="slide">
      <div class="eyebrow">${f.kind === "software_ui" ? "Software Walkthrough Frame" : "Course Slide"} &middot; ${formatTimestamp(f.timestampMs)}</div>
      <div class="media-wrap"><img src="${f.dataUri}" alt="${escapeHtml(f.visionSummary || "Course frame")}" /></div>
      <p class="caption">${escapeHtml(f.visionSummary)}</p>
    </section>`);
  }

  // Recap slide
  slides.push(`<section class="slide">
    <div class="eyebrow">Summary</div>
    <h2>Key Takeaways</h2>
    <ul class="big-list">
      ${(bundle.knowledge.length > 0
        ? bundle.knowledge.slice(0, 6).map((k) => `<li><strong>${escapeHtml(k.title)}:</strong> ${escapeHtml(k.explanation)}</li>`)
        : ["<li>Review your notes and practice inside the Lighthouse Tutor classroom.</li>"]
      ).join("")}
    </ul>
  </section>`);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(bundle.title)} — Slides</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #020617; color: #f8fafc; min-height: 100vh; display: flex; flex-direction: column; }
    .deck { flex: 1; display: flex; align-items: center; justify-content: center; padding: 28px; }
    .slide { display: none; width: 100%; max-width: 980px; min-height: 540px; background: #0f172a; border: 1px solid #1e293b; border-radius: 22px; padding: 48px; flex-direction: column; justify-content: center; box-shadow: 0 24px 60px rgba(0,0,0,.45); }
    .slide.active { display: flex; }
    .eyebrow { font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #60a5fa; margin-bottom: 12px; }
    h1 { font-size: 40px; margin: 0 0 14px; line-height: 1.15; }
    h2 { font-size: 30px; margin: 0 0 14px; line-height: 1.2; }
    .lead { font-size: 18px; color: #cbd5e1; line-height: 1.6; margin: 0 0 20px; }
    .big-list { font-size: 16px; color: #e2e8f0; line-height: 1.7; padding-left: 22px; margin: 0; }
    .chips { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
    .chips span { background: #1e293b; border: 1px solid #334155; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; color: #e2e8f0; }
    .media-wrap { flex: 1; display: flex; align-items: center; justify-content: center; background: #020617; border-radius: 14px; padding: 10px; border: 1px solid #1e293b; max-height: 410px; }
    .media-wrap img { max-width: 100%; max-height: 390px; object-fit: contain; }
    .caption { margin: 12px 0 0; font-size: 14px; color: #94a3b8; }
    .controls { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 14px 20px; border-top: 1px solid #1e293b; background: #0b1120; }
    button { background: #1e293b; color: #f8fafc; border: 1px solid #334155; padding: 8px 16px; border-radius: 10px; font-weight: 700; cursor: pointer; font-size: 13px; }
    button:hover { background: #2563eb; border-color: #2563eb; }
    .counter { font-size: 13px; color: #94a3b8; font-family: monospace; min-width: 72px; text-align: center; }
    @media print { body { background: #fff; color: #0f172a; } .controls { display: none; } .deck { display: block; padding: 0; } .slide { display: flex !important; page-break-after: always; background: #fff; color: #0f172a; border: 1px solid #cbd5e1; margin-bottom: 20px; box-shadow: none; } .lead, .big-list, .caption { color: #334155; } }
  </style>
</head>
<body>
  <main class="deck">${slides.join("\n")}</main>
  <footer class="controls">
    <button onclick="go(-1)">&larr; Prev</button>
    <span class="counter" id="counter">1 / ${slides.length}</span>
    <button onclick="go(1)">Next &rarr;</button>
    <button onclick="window.print()">Print / PDF</button>
  </footer>
  <script>
    const slides = Array.from(document.querySelectorAll('.slide'));
    let idx = 0;
    function show(n) {
      idx = (n + slides.length) % slides.length;
      slides.forEach((s, i) => s.classList.toggle('active', i === idx));
      document.getElementById('counter').textContent = (idx + 1) + ' / ' + slides.length;
    }
    function go(d) { show(idx + d); }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    });
  </script>
</body>
</html>`;
}

export const studyMaterialService = {
  async buildTopicBundle(
    principal: AuthPrincipal,
    topicId: string,
    includeFrames: boolean,
    sessionNotes: Array<{ role: string; content: string }> = []
  ): Promise<StudyMaterialBundle> {
    const topic = await topicService.getStudentTopicDetail(principal, topicId);
    const records = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        reviewStatus: "approved",
        OR: [{ topicId: topic.id }, { lessonLinks: { some: { lesson: { topicId: topic.id } } } }]
      },
      orderBy: [{ sourceStartMs: "asc" }, { createdAt: "asc" }],
      include: { steps: { orderBy: { stepNumber: "asc" } } }
    });

    const embeddedFrames: EmbeddedFrame[] = [];
    if (includeFrames) {
      const rawFrames = await frameAccessService.listApprovedFramesForTopic(
        principal.organizationId,
        topic.id
      );
      const preferred = frameAccessService.filterPreferredFrames(rawFrames);
      const sorted = [...preferred].sort((a, b) => {
        const ka = classifyFrameKind(a) === "software_ui" ? 0 : 1;
        const kb = classifyFrameKind(b) === "software_ui" ? 0 : 1;
        return ka - kb || a.timestampMs - b.timestampMs;
      });
      const storage = getPrivateStorage();
      for (const f of sorted.slice(0, 10)) {
        const head = await storage.headObject(f.storageKey).catch(() => ({ exists: false }));
        if (!head.exists) continue;
        const buf = await storage.getBuffer(f.storageKey);
        const mime = f.storageKey.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
        embeddedFrames.push({
          id: f.id,
          kind: classifyFrameKind(f),
          timestampMs: f.timestampMs,
          detectedSoftware: f.detectedSoftware,
          visionSummary: f.visionSummary,
          dataUri: `data:${mime};base64,${buf.toString("base64")}`
        });
      }
    }

    return {
      slug: sanitizeSlug(topic.title),
      title: topic.title,
      subject: topic.subject,
      difficulty: topic.difficulty,
      estimatedDurationMin: topic.estimatedDurationMin,
      description: topic.description || "",
      objectives: toStringList(topic.learningObjectives),
      prerequisites: toStringList(topic.prerequisites),
      knowledge: records.map((r) => ({
        id: r.id,
        knowledgeType: r.knowledgeType,
        title: r.title,
        explanation: r.explanation,
        content: r.content,
        softwareName: r.softwareName,
        toolName: r.toolName,
        menuPath: r.menuPath,
        keyboardShortcut: r.keyboardShortcut,
        parameterValues: toParamList(r.parameterValues),
        warnings: toStringList(r.warnings),
        examples: toStringList(r.examples),
        steps: r.steps.map((s) => ({
          stepNumber: s.stepNumber,
          instruction: s.instruction,
          shortcut: s.shortcut
        }))
      })),
      frames: embeddedFrames,
      sessionNotes
    };
  },

  formatMaterial(
    bundle: StudyMaterialBundle,
    format: StudyMaterialFormat
  ): { filename: string; contentType: string; body: string } {
    if (format === "slides") {
      return {
        filename: `${bundle.slug}-slides.html`,
        contentType: "text/html; charset=utf-8",
        body: renderHtmlSlides(bundle)
      };
    }
    if (format === "handout") {
      return {
        filename: `${bundle.slug}-handout.html`,
        contentType: "text/html; charset=utf-8",
        body: renderHtmlHandout(bundle)
      };
    }
    return {
      filename: `${bundle.slug}-notes.md`,
      contentType: "text/markdown; charset=utf-8",
      body: renderMarkdownNotes(bundle)
    };
  }
};
