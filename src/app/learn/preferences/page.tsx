"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Volume2 } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/apiClient";

const VOICES = [
  { id: "alloy", label: "Alloy (Neutral, Warm)" },
  { id: "nova", label: "Nova (Friendly, Expressive)" },
  { id: "shimmer", label: "Shimmer (Clear, Calm)" },
  { id: "echo", label: "Echo (Crisp, Analytical)" }
];

function PreferencesFormInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const topicId = sp.get("topicId") || "";
  const initialLang = sp.get("lang") || "en";

  const [pace, setPace] = useState<"slow" | "normal" | "fast">("normal");
  const [voiceName, setVoiceName] = useState("alloy");
  const [language, setLanguage] = useState(initialLang);
  const [teachingStyle, setTeachingStyle] = useState<"beginner_friendly" | "balanced" | "detailed" | "practical">("balanced");
  const [interactionMode, setInteractionMode] = useState<"voice" | "text" | "voice_and_text">("voice_and_text");
  const [explanationFocus, setExplanationFocus] = useState<"more_examples" | "more_diagrams" | "step_by_step" | "more_practice">("more_examples");
  const [selectedTopicId, setSelectedTopicId] = useState(topicId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const { data: prefsData } = useQuery({
    queryKey: ["student", "preferences"],
    queryFn: () =>
      apiFetch<{
        preferences: {
          pace: "slow" | "normal" | "fast";
          voiceName: string;
          language: string;
          teachingStyle: "beginner_friendly" | "balanced" | "detailed" | "practical";
          interactionMode: "voice" | "text" | "voice_and_text";
          explanationFocus: "more_examples" | "more_diagrams" | "step_by_step" | "more_practice";
        };
      }>("/api/student/preferences")
  });

  const { data: topicsData } = useQuery({
    queryKey: ["student", "topics"],
    queryFn: () => apiFetch<{ topics: Array<{ id: string; title: string }> }>("/api/student/topics")
  });

  useEffect(() => {
    if (prefsData?.preferences) {
      setPace(prefsData.preferences.pace);
      setVoiceName(prefsData.preferences.voiceName);
      if (!sp.get("lang")) setLanguage(prefsData.preferences.language);
      setTeachingStyle(prefsData.preferences.teachingStyle);
      setInteractionMode(prefsData.preferences.interactionMode);
      setExplanationFocus(prefsData.preferences.explanationFocus);
    }
  }, [prefsData, sp]);

  useEffect(() => {
    if (!selectedTopicId && topicsData?.topics.length) {
      setSelectedTopicId(topicsData.topics[0].id);
    }
  }, [selectedTopicId, topicsData]);

  const previewVoice = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(
      `Hi! I'm Lighthouse Tutor using the ${voiceName} profile at ${pace} pace.`
    );
    u.rate = pace === "slow" ? 0.85 : pace === "fast" ? 1.15 : 1.0;
    window.speechSynthesis.speak(u);
  };

  const handleSaveAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await apiFetch("/api/student/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          pace,
          voiceName,
          language,
          teachingStyle,
          interactionMode,
          explanationFocus
        })
      });

      if (!selectedTopicId) {
        router.push("/learn/topics");
        return;
      }

      const res = await apiFetch<{ session: { id: string } }>("/api/tutor/sessions", {
        method: "POST",
        body: JSON.stringify({
          topicId: selectedTopicId,
          mode: interactionMode,
          language,
          pace,
          teachingStyle
        })
      });
      router.push(`/learn/classroom/${res.session.id}`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save preferences");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSaveAndStart} className="fw-card mx-auto max-w-2xl space-y-5 p-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Configure Your AI Tutor</h1>
        <p className="text-sm text-slate-500">
          Customize how Lighthouse Tutor speaks, paces concepts, and draws examples on the whiteboard.
        </p>
      </div>

      {!topicId ? (
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Selected Topic</label>
          <select value={selectedTopicId} onChange={(e) => setSelectedTopicId(e.target.value)} className="fw-input">
            {(topicsData?.topics ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Teaching Pace</label>
          <select value={pace} onChange={(e) => setPace(e.target.value as any)} className="fw-input">
            <option value="slow">Slow &amp; Deliberate</option>
            <option value="normal">Normal</option>
            <option value="fast">Fast &amp; Concise</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Teaching Language</label>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className="fw-input">
            <option value="en">English</option>
            <option value="es">Spanish</option>
            <option value="fr">French</option>
            <option value="hi">Hindi</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Tutor Voice</label>
          <div className="flex gap-2">
            <select value={voiceName} onChange={(e) => setVoiceName(e.target.value)} className="fw-input">
              {VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <button type="button" onClick={previewVoice} className="fw-btn-secondary px-3" title="Preview voice">
              <Volume2 size={16} />
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Interaction Mode</label>
          <select value={interactionMode} onChange={(e) => setInteractionMode(e.target.value as any)} className="fw-input">
            <option value="voice_and_text">Voice &amp; Text (Recommended)</option>
            <option value="voice">Voice-First</option>
            <option value="text">Text Only</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Teaching Style</label>
          <select value={teachingStyle} onChange={(e) => setTeachingStyle(e.target.value as any)} className="fw-input">
            <option value="beginner_friendly">Beginner Friendly</option>
            <option value="balanced">Balanced</option>
            <option value="detailed">Detailed Deep-Dive</option>
            <option value="practical">Practical &amp; Example-Driven</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Explanation Focus</label>
          <select value={explanationFocus} onChange={(e) => setExplanationFocus(e.target.value as any)} className="fw-input">
            <option value="more_examples">More Examples</option>
            <option value="more_diagrams">More Diagrams</option>
            <option value="step_by_step">Step-by-Step Guidance</option>
            <option value="more_practice">More Practice Questions</option>
          </select>
        </div>
      </div>

      {err ? <div className="text-xs text-red-600">{err}</div> : null}

      <button type="submit" disabled={busy} className="fw-btn-primary w-full py-3">
        {busy ? "Entering Classroom..." : selectedTopicId ? "Enter Virtual AI Classroom" : "Save Preferences"}
        <ArrowRight size={16} />
      </button>
    </form>
  );
}

export default function StudentPreferencesPage() {
  return (
    <StudentShell>
      <Suspense fallback={<div className="text-sm text-slate-500">Loading preferences...</div>}>
        <PreferencesFormInner />
      </Suspense>
    </StudentShell>
  );
}
