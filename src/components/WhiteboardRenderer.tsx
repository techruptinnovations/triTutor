"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Cpu, Download, FileText, Layers, Presentation, Sparkles } from "lucide-react";
import { apiUrl } from "@/lib/apiClient";
import { BoardBlockSnapshot } from "@/server/services/whiteboard.service";
import { sanitizeSvgMarkup } from "@/shared/svgSanitizer";

function formatMathExpression(raw: string): string {
  return raw
    .replace(/^\$\$|\$\$$/g, "")
    .replace(/^\$|\$$/g, "")
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1) / ($2)")
    .replace(/\\sqrt\{([^}]+)\}/g, "√($1)")
    .replace(/\\angle\s*/g, "∠")
    .replace(/\^\\circ/g, "°")
    .replace(/\\circ/g, "°")
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\cdot/g, "·")
    .replace(/\\pi/g, "π")
    .replace(/\\theta/g, "θ")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\Delta/g, "Δ")
    .replace(/\\le/g, "≤")
    .replace(/\\ge/g, "≥")
    .replace(/\\ne/g, "≠")
    .replace(/\\approx/g, "≈")
    .replace(/\\(?:to|rightarrow)/g, "→")
    .replace(/\^2\b/g, "²")
    .replace(/\^3\b/g, "³")
    .trim();
}

export function WhiteboardRenderer({
  blocks,
  highlightedTarget,
  sessionId
}: {
  blocks: BoardBlockSnapshot[];
  highlightedTarget: string | null;
  sessionId?: string;
}) {
  if (blocks.length === 0) {
    return (
      <div className="flex h-full min-h-[340px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/80 bg-white/80 p-8 text-center">
        <Sparkles size={30} className="mb-3 text-blue-500" />
        <h3 className="text-base font-bold text-slate-800">Live Interactive Whiteboard</h3>
        <p className="mt-1 max-w-md text-sm text-slate-500">
          As your AI teacher explains, custom diagrams, flowcharts, software UI illustrations, and
          worked examples will be sketched here live.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {blocks.map((block) => {
        const p = block.payload;
        const isHi =
          Boolean(block.highlighted) ||
          (highlightedTarget !== null &&
            (block.blockId === highlightedTarget ||
              JSON.stringify(p).toLowerCase().includes(highlightedTarget.toLowerCase())));

        const ring = isHi ? "ring-2 ring-blue-500 bg-blue-50/40" : "bg-white";

        switch (block.eventType) {
          case "heading":
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 p-5 ${ring}`}>
                <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
                  {String(p.text ?? "")}
                </h2>
                {p.subtitle ? (
                  <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-blue-600">
                    {String(p.subtitle)}
                  </p>
                ) : null}
              </div>
            );

          case "paragraph":
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 p-4 text-sm leading-relaxed text-slate-700 ${ring}`}>
                {String(p.text ?? "")}
              </div>
            );

          case "bullet_list":
          case "recap": {
            const items = Array.isArray(p.items)
              ? (p.items as string[])
              : Array.isArray(p.takeaways)
                ? (p.takeaways as string[])
                : [];
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 p-5 ${ring}`}>
                {p.title ? (
                  <div className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900">
                    <CheckCircle2 size={16} className="text-emerald-600" />
                    {String(p.title)}
                  </div>
                ) : null}
                <ul className="space-y-2 text-sm text-slate-700">
                  {items.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          }

          case "instruction":
            return (
              <div key={block.blockId} className={`rounded-2xl border border-blue-200 bg-blue-50/50 p-4 ${ring}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {p.stepNumber ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                        {String(p.stepNumber)}
                      </span>
                    ) : null}
                    <p className="text-sm font-medium text-slate-800">{String(p.text ?? "")}</p>
                  </div>
                  {p.shortcut ? (
                    <kbd className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {String(p.shortcut)}
                    </kbd>
                  ) : null}
                </div>
              </div>
            );

          case "equation":
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm ${ring}`}>
                {p.explanation ? (
                  <p className="mb-2 text-xs font-semibold text-slate-500">{String(p.explanation)}</p>
                ) : null}
                <div className="font-serif text-xl font-semibold tracking-wide text-slate-900">
                  {formatMathExpression(String(p.expression ?? ""))}
                </div>
              </div>
            );

          case "svg_diagram": {
            const safeSvg = sanitizeSvgMarkup(String(p.svgMarkup ?? ""));
            if (!safeSvg) return null;
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${ring}`}>
                {p.title ? (
                  <div className="mb-3 text-center text-sm font-bold text-slate-800">
                    {String(p.title)}
                  </div>
                ) : null}
                <div
                  className="mx-auto max-w-2xl overflow-hidden rounded-xl bg-white"
                  dangerouslySetInnerHTML={{ __html: safeSvg }}
                />
                {p.caption ? (
                  <p className="mt-2.5 text-center text-xs text-slate-500">{String(p.caption)}</p>
                ) : null}
              </div>
            );
          }

          case "table": {
            const headers = (p.headers as string[]) || [];
            const rows = (p.rows as string[][]) || [];
            return (
              <div key={block.blockId} className={`overflow-hidden rounded-2xl border border-slate-200 ${ring}`}>
                {p.caption ? (
                  <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700">
                    {String(p.caption)}
                  </div>
                ) : null}
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i} className="px-4 py-2.5 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-4 py-2.5 text-slate-700">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          case "diagram":
          case "flowchart": {
            const nodes =
              (p.nodes as Array<{ id: string; label: string; sublabel?: string; highlighted?: boolean }>) || [];
            const rawEdges = (p.edges as Array<{ from: string; to: string; label?: string }>) || [];
            const edges =
              rawEdges.length > 0
                ? rawEdges
                : nodes.slice(0, -1).map((n, i) => ({ from: n.id, to: nodes[i + 1].id, label: undefined }));

            const cols = Math.min(4, Math.max(1, nodes.length));
            const rows = Math.max(1, Math.ceil(nodes.length / cols));
            const nodeW = 200;
            const nodeH = 78;
            const gapX = 112;
            const gapY = 68;
            const padX = 24;
            const padY = 22;
            const svgW = padX * 2 + cols * nodeW + Math.max(0, cols - 1) * gapX;
            const svgH = padY * 2 + rows * nodeH + Math.max(0, rows - 1) * gapY;
            const markerId = `arrow-${block.blockId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

            const posById = new Map<string, { x: number; y: number; cx: number; cy: number }>();
            nodes.forEach((n, idx) => {
              const row = Math.floor(idx / cols);
              const col = idx % cols;
              const x = padX + col * (nodeW + gapX);
              const y = padY + row * (nodeH + gapY);
              posById.set(n.id, { x, y, cx: x + nodeW / 2, cy: y + nodeH / 2 });
            });

            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm ${ring}`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <Layers size={14} className="text-blue-600" />
                    {String(p.title ?? "Concept Visual Diagram")}
                  </div>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold text-blue-700">
                    {block.eventType === "flowchart" ? "Flowchart" : "Diagram"}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="h-auto w-full min-w-[360px]"
                    role="img"
                    aria-label={String(p.title ?? "Concept Diagram")}
                  >
                    <defs>
                      <marker
                        id={markerId}
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="7"
                        markerHeight="7"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#3b82f6" />
                      </marker>
                    </defs>

                    {edges.map((edge, idx) => {
                      const src = posById.get(edge.from);
                      const dst = posById.get(edge.to);
                      if (!src || !dst) return null;

                      const sameRow = Math.abs(src.cy - dst.cy) < 10;
                      const x1 = sameRow ? (src.cx < dst.cx ? src.x + nodeW : src.x) : src.cx;
                      const y1 = sameRow ? src.cy : src.y + nodeH;
                      const x2 = sameRow ? (src.cx < dst.cx ? dst.x - 4 : dst.x + nodeW + 4) : dst.cx;
                      const y2 = sameRow ? dst.cy : dst.y - 4;
                      const mx = (x1 + x2) / 2;
                      const my = (y1 + y2) / 2;
                      const pathD = sameRow
                        ? `M ${x1} ${y1} L ${x2} ${y2}`
                        : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;

                      return (
                        <g key={`${edge.from}-${edge.to}-${idx}`}>
                          <path
                            d={pathD}
                            fill="none"
                            stroke="#3b82f6"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            markerEnd={`url(#${markerId})`}
                          />
                          {edge.label ? (
                            <g transform={`translate(${mx}, ${my - 10})`}>
                              <rect
                                x={-Math.min(72, Math.max(28, edge.label.length * 3.8))}
                                y={-10}
                                width={Math.min(144, Math.max(56, edge.label.length * 7.6))}
                                height={20}
                                rx={8}
                                fill="#eff6ff"
                                stroke="#bfdbfe"
                              />
                              <text
                                textAnchor="middle"
                                dominantBaseline="central"
                                fontSize="10"
                                fontWeight="600"
                                fill="#1d4ed8"
                              >
                                {edge.label.slice(0, 22)}
                              </text>
                            </g>
                          ) : null}
                        </g>
                      );
                    })}

                    {nodes.map((n) => {
                      const pos = posById.get(n.id);
                      if (!pos) return null;
                      return (
                        <g key={n.id} transform={`translate(${pos.x}, ${pos.y})`}>
                          <rect
                            width={nodeW}
                            height={nodeH}
                            rx={14}
                            fill={n.highlighted ? "#eff6ff" : "#f8fafc"}
                            stroke={n.highlighted ? "#2563eb" : "#94a3b8"}
                            strokeWidth={n.highlighted ? "2.4" : "1.6"}
                          />
                          <foreignObject x={10} y={8} width={nodeW - 20} height={nodeH - 16}>
                            <div className="flex h-full flex-col items-center justify-center text-center leading-tight">
                              <div
                                className={`text-xs font-bold ${
                                  n.highlighted ? "text-blue-900" : "text-slate-900"
                                }`}
                              >
                                {n.label}
                              </div>
                              {n.sublabel ? (
                                <div className="mt-0.5 line-clamp-2 text-[10px] text-slate-500">
                                  {n.sublabel}
                                </div>
                              ) : null}
                            </div>
                          </foreignObject>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            );
          }

          case "timeline": {
            const events = (p.events as Array<{ label: string; detail: string; active?: boolean }>) || [];
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 p-5 ${ring}`}>
                {p.title ? <div className="mb-3 text-sm font-bold text-slate-900">{String(p.title)}</div> : null}
                <div className="space-y-3 border-l-2 border-blue-200 pl-4">
                  {events.map((ev, i) => (
                    <div key={i} className="relative">
                      <span
                        className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ${
                          ev.active ? "bg-blue-600 ring-4 ring-blue-100" : "bg-slate-300"
                        }`}
                      />
                      <div className="text-xs font-bold text-slate-900">{ev.label}</div>
                      <div className="text-xs text-slate-600">{ev.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          case "software_illustration": {
            const params =
              (p.parameters as Array<{ name: string; value: string; highlighted?: boolean }>) || [];
            const steps = (p.steps as string[]) || [];
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 bg-slate-950 p-5 text-slate-100 ${ring}`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-sky-400">
                    <Cpu size={14} />
                    {String(p.softwareName ?? "Software Workflow Illustration")}
                    {p.panelName ? ` · ${String(p.panelName)}` : ""}
                  </div>
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
                    Generated Teaching Illustration
                  </span>
                </div>
                {p.menuPath ? (
                  <div className="mb-3 rounded-lg bg-slate-900 px-3 py-1.5 font-mono text-xs text-emerald-300">
                    Path: {String(p.menuPath)} {p.shortcut ? ` (${String(p.shortcut)})` : ""}
                  </div>
                ) : null}
                {params.length > 0 ? (
                  <div className="mb-3 grid gap-2 sm:grid-cols-2">
                    {params.map((pm, idx) => (
                      <div
                        key={idx}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                          pm.highlighted
                            ? "border-sky-400 bg-sky-950/60 text-sky-100"
                            : "border-slate-800 bg-slate-900 text-slate-300"
                        }`}
                      >
                        <span>{pm.name}</span>
                        <span className="font-mono font-bold">{pm.value}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {steps.length > 0 ? (
                  <ol className="space-y-1 text-xs text-slate-300">
                    {steps.map((st, idx) => (
                      <li key={idx}>
                        {idx + 1}. {st}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </div>
            );
          }

          case "example":
            return (
              <div key={block.blockId} className={`rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 ${ring}`}>
                <div className="text-sm font-bold text-emerald-950">{String(p.title ?? "Example")}</div>
                <p className="mt-1 text-sm text-emerald-900">{String(p.summary ?? "")}</p>
                {p.beforeState || p.afterState ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                      <div className="font-bold text-slate-500">BEFORE</div>
                      <div className="mt-1 text-slate-800">{String(p.beforeState ?? "—")}</div>
                    </div>
                    <div className="rounded-xl border border-emerald-300 bg-white p-3 text-xs">
                      <div className="font-bold text-emerald-700">AFTER</div>
                      <div className="mt-1 text-slate-800">{String(p.afterState ?? "—")}</div>
                    </div>
                  </div>
                ) : null}
              </div>
            );

          case "image_reference": {
            const totalSec = Math.max(0, Math.floor(Number(p.timestampMs ?? 0) / 1000));
            const mm = Math.floor(totalSec / 60);
            const ss = String(totalSec % 60).padStart(2, "0");
            const annotations = Array.isArray(p.annotations)
              ? (p.annotations as Array<{ label: string; xPct: number; yPct: number }>)
              : [];
            return (
              <div key={block.blockId} className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${ring}`}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      Video Software Frame
                    </span>
                    {p.detectedSoftware ? (
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                        {String(p.detectedSoftware)}
                      </span>
                    ) : null}
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    {mm}:{ss}
                  </span>
                </div>
                {p.signedUrl ? (
                  <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={apiUrl(String(p.signedUrl))}
                      alt={String(p.caption ?? "Video software frame")}
                      className="max-h-[70vh] w-full object-contain"
                    />
                    {annotations.map((ann, idx) => (
                      <div
                        key={idx}
                        style={{ left: `${ann.xPct}%`, top: `${ann.yPct}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-blue-600/95 px-2 py-0.5 text-[10px] font-bold text-white shadow"
                      >
                        {ann.label}
                      </div>
                    ))}
                  </div>
                ) : null}
                {p.caption ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>{String(p.caption)}</span>
                    <span className="shrink-0 text-[11px] font-medium text-blue-600">
                      Voice-guided walkthrough
                    </span>
                  </div>
                ) : null}
              </div>
            );
          }

          case "practice_question":
            return (
              <div key={block.blockId} className={`rounded-2xl border border-amber-300 bg-amber-50/50 p-5 ${ring}`}>
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                  <AlertCircle size={14} />
                  Quick Check
                </div>
                <p className="mt-1.5 text-sm font-semibold text-slate-900">{String(p.prompt ?? "")}</p>
                {Array.isArray(p.options) && p.options.length > 0 ? (
                  <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                    {(p.options as string[]).map((opt, idx) => (
                      <li key={idx} className="rounded-lg border border-amber-200 bg-white px-3 py-1.5">
                        {opt}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );

          case "study_material": {
            const targetSessionId = typeof p.sessionId === "string" ? p.sessionId : sessionId;
            const targetTopicId = typeof p.topicId === "string" ? p.topicId : undefined;
            const baseHref = targetSessionId
              ? apiUrl(`/api/tutor/sessions/${targetSessionId}/materials`)
              : targetTopicId
                ? apiUrl(`/api/student/topics/${targetTopicId}/materials`)
                : null;
            const mt = String(p.materialType ?? "all");
            return (
              <div key={block.blockId} className={`rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/80 to-indigo-50/50 p-5 shadow-sm ${ring}`}>
                <div className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-700">
                  <Download size={14} />
                  Downloadable Study Materials
                </div>
                <div className="text-base font-extrabold text-slate-900">
                  {String(p.title ?? "Lesson Study Pack")}
                </div>
                {p.summary ? (
                  <p className="mt-1 text-xs text-slate-600">{String(p.summary)}</p>
                ) : null}
                {baseHref ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href={`${baseHref}?format=slides`}
                      download
                      className={mt === "slides" ? "fw-btn-primary text-xs" : "fw-btn-secondary text-xs"}
                    >
                      <Presentation size={14} /> Slides (.html)
                    </a>
                    <a
                      href={`${baseHref}?format=handout`}
                      download
                      className={mt === "handout" ? "fw-btn-primary text-xs" : "fw-btn-secondary text-xs"}
                    >
                      <FileText size={14} /> Handout (.html)
                    </a>
                    <a
                      href={`${baseHref}?format=notes`}
                      download
                      className={mt === "notes" ? "fw-btn-primary text-xs" : "fw-btn-secondary text-xs"}
                    >
                      <Download size={14} /> Study Notes (.md)
                    </a>
                  </div>
                ) : null}
              </div>
            );
          }

          default:
            return null;
        }
      })}
    </div>
  );
}
