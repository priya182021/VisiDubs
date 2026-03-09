import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Languages,
  LogOut,
  Mic2,
  Scissors,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/sonner";
import {
  downloadTranslatedSrt,
  fetchProject,
  fetchVoices,
  generateVoice,
  resolveMediaUrl,
  submitLipSync,
  translateProject,
  updateSegment,
} from "@/lib/api";

const LANGUAGE_OPTIONS = ["Hindi", "English", "Spanish", "French", "Arabic", "German", "Japanese"];

const StatusPill = ({ label, value, testId }) => (
  <div className="rounded-full border border-border bg-secondary/30 px-3 py-1 text-xs text-muted-foreground" data-testid={testId}>
    {label}: <span className="text-foreground">{value}</span>
  </div>
);

const ProviderBadge = ({ label, active, testId }) => (
  <div
    className={`rounded-2xl border px-3 py-2 text-xs ${active ? "border-primary/60 bg-primary/15 text-primary" : "border-border bg-secondary/30 text-muted-foreground"}`}
    data-testid={testId}
  >
    {label} {active ? "ready" : "pending keys"}
  </div>
);

export default function StudioPage({ user, onLogout }) {
  const navigate = useNavigate();
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [voices, setVoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [targetLanguage, setTargetLanguage] = useState("Hindi");
  const [selectedVoiceId, setSelectedVoiceId] = useState("studio-neutral");
  const [selectedSegmentId, setSelectedSegmentId] = useState("");
  const [draftSourceText, setDraftSourceText] = useState("");
  const [draftTargetText, setDraftTargetText] = useState("");
  const [translating, setTranslating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [lipsyncLoading, setLipsyncLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("SRT export ready.");

  const loadStudioData = async () => {
    setLoading(true);
    try {
      const [projectResponse, voicesResponse] = await Promise.all([fetchProject(projectId), fetchVoices()]);
      setProject(projectResponse.project);
      setTargetLanguage(projectResponse.project.target_language || "Hindi");
      setVoices(voicesResponse.voices || []);
      setSelectedVoiceId((current) =>
        current && current !== "studio-neutral"
          ? current
          : voicesResponse.voices?.[0]?.voice_id || "studio-neutral",
      );
      setSelectedSegmentId((current) => current || projectResponse.project.segments[0]?.id || "");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Unable to load studio.");
      navigate("/dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudioData();
  }, [projectId]);

  const selectedSegment = useMemo(() => {
    if (!project?.segments?.length) return null;
    return project.segments.find((segment) => segment.id === selectedSegmentId) || project.segments[0];
  }, [project, selectedSegmentId]);

  const latestLipSyncJob = project?.lipsync_jobs?.[project.lipsync_jobs.length - 1];
  const selectedForLipSyncIds = project?.segments?.filter((segment) => segment.selected_for_lipsync).map((segment) => segment.id) || [];

  useEffect(() => {
    if (selectedSegment) {
      setDraftSourceText(selectedSegment.source_text || "");
      setDraftTargetText(selectedSegment.target_text || "");
      setSelectedSegmentId(selectedSegment.id);
    }
  }, [selectedSegment]);

  const replaceProject = (nextProject) => {
    setProject(nextProject);
    if (!selectedSegmentId && nextProject.segments[0]?.id) {
      setSelectedSegmentId(nextProject.segments[0].id);
    }
  };

  const handleTranslateAll = async () => {
    setTranslating(true);
    try {
      const response = await translateProject(project.id, { target_language: targetLanguage });
      replaceProject(response.project);
      toast.success(response.project.providers.azure_openai ? "Translation completed." : "Translation batch prepared. Review target lines before voice generation.");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Translation failed.");
    } finally {
      setTranslating(false);
    }
  };

  const handleSaveSegment = async () => {
    if (!selectedSegment) return;
    setSaving(true);
    try {
      const response = await updateSegment(project.id, selectedSegment.id, {
        source_text: draftSourceText,
        target_text: draftTargetText,
        selected_for_lipsync: selectedSegment.selected_for_lipsync,
      });
      replaceProject(response.project);
      toast.success("Segment saved.");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Unable to save segment.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLipSync = async (segmentId, checked) => {
    try {
      const response = await updateSegment(project.id, segmentId, { selected_for_lipsync: checked });
      replaceProject(response.project);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Unable to update lip-sync selection.");
    }
  };

  const handleGenerateVoice = async (segmentIds, message) => {
    if (!segmentIds.length) {
      toast.error(message);
      return;
    }

    setVoiceLoading(true);
    try {
      const response = await generateVoice(project.id, { segment_ids: segmentIds, voice_id: selectedVoiceId });
      replaceProject(response.project);
      toast.success(`Voice assets generated for ${response.voice_job.segment_ids.length} segment(s).`);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Voice generation failed.");
    } finally {
      setVoiceLoading(false);
    }
  };

  const handleSubmitLipSync = async () => {
    if (!selectedForLipSyncIds.length) {
      toast.error("Select at least one segment for lip-sync.");
      return;
    }

    setLipsyncLoading(true);
    try {
      const response = await submitLipSync(project.id, { segment_ids: selectedForLipSyncIds });
      replaceProject(response.project);
      toast.success("Lip-sync queue updated.");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Unable to submit lip-sync queue.");
    } finally {
      setLipsyncLoading(false);
    }
  };

  const handleExportSrt = async () => {
    setExporting(true);
    setExportStatus("Preparing export...");
    try {
      console.info("CineGlot export: requesting SRT", project.id);
      const blob = await downloadTranslatedSrt(project.id);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${project.title || "translated"}.srt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setExportStatus("SRT downloaded.");
      toast.success("Translated SRT downloaded.");
    } catch (error) {
      console.error("CineGlot export failed", error);
      setExportStatus("Export failed.");
      toast.error(error.response?.data?.detail || "Unable to export SRT.");
    } finally {
      setExporting(false);
    }
  };

  if (loading || !project) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground" data-testid="studio-loading-state">
        <div className="studio-surface w-full max-w-md rounded-[28px] p-8 text-center">
          <p className="text-xs uppercase tracking-[0.28em] text-muted-foreground" data-testid="studio-loading-kicker">Opening studio</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight" data-testid="studio-loading-title">Preparing project workspace</h1>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground studio-noise" data-testid="studio-page">
      <aside className="hidden w-72 flex-shrink-0 border-r border-border bg-card/90 xl:flex xl:flex-col" data-testid="studio-sidebar">
        <div className="border-b border-border px-5 py-5">
          <p className="text-xs uppercase tracking-[0.32em] text-muted-foreground" data-testid="studio-sidebar-kicker">CineGlot</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight" data-testid="studio-sidebar-title">{project.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground" data-testid="studio-sidebar-description">
            {project.source_language} → {project.target_language}
          </p>
        </div>

        <div className="panel-scroll flex-1 space-y-5 overflow-y-auto px-5 py-5">
          <div className="space-y-3" data-testid="studio-sidebar-actions">
            <Button variant="ghost" className="w-full justify-start rounded-2xl" onClick={() => navigate("/dashboard")} data-testid="studio-sidebar-back-button">
              <ArrowLeft className="h-4 w-4" />
              Back to library
            </Button>
            <Button variant="ghost" className="w-full justify-start rounded-2xl" onClick={onLogout} data-testid="studio-sidebar-logout-button">
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </div>

          <Card className="border-border/80 bg-secondary/20" data-testid="studio-sidebar-overview-card">
            <CardContent className="space-y-4 p-4">
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-overview-owner-label">Owner</p>
                <p className="mt-1 text-sm" data-testid="studio-overview-owner-value">{user.email}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-overview-transcript-source-label">Transcript source</p>
                <p className="mt-1 text-sm capitalize" data-testid="studio-overview-transcript-source-value">{project.transcript_source.replace(/_/g, " ")}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-border bg-card px-3 py-3" data-testid="studio-overview-segment-count-card">
                  <p className="text-lg font-semibold">{project.segment_count}</p>
                  <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Segments</p>
                </div>
                <div className="rounded-2xl border border-border bg-card px-3 py-3" data-testid="studio-overview-audio-count-card">
                  <p className="text-lg font-semibold">{project.audio_ready_count}</p>
                  <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Voices</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3" data-testid="studio-sidebar-provider-list">
            <ProviderBadge label="Azure translation" active={project.providers.azure_openai} testId="studio-provider-azure" />
            <ProviderBadge label="ElevenLabs voice" active={project.providers.elevenlabs} testId="studio-provider-elevenlabs" />
            <ProviderBadge label="Wav2Lip" active={project.providers.wav2lip} testId="studio-provider-wav2lip" />
          </div>

          <Card className="border-border/80 bg-secondary/20" data-testid="studio-sidebar-lipsync-card">
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center gap-2">
                <Scissors className="h-4 w-4 text-primary" />
                <p className="text-sm font-medium" data-testid="studio-sidebar-lipsync-title">Latest Wav2Lip queue</p>
              </div>
              <p className="text-sm text-muted-foreground" data-testid="studio-sidebar-lipsync-status">
                {latestLipSyncJob ? `${latestLipSyncJob.status} · ${latestLipSyncJob.note}` : "No lip-sync queue yet."}
              </p>
            </CardContent>
          </Card>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden" data-testid="studio-main-area">
        <header className="studio-glass grid min-h-[76px] grid-cols-1 gap-3 border-b border-border px-4 py-3 sm:px-5 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center" data-testid="studio-toolbar">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground" data-testid="studio-toolbar-kicker">Localization studio</p>
            <h2 className="truncate text-2xl font-semibold tracking-tight" data-testid="studio-toolbar-title">{project.title}</h2>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 xl:justify-end">
            <StatusPill label="Source" value={project.source_language} testId="studio-toolbar-source-pill" />
            <StatusPill label="Target" value={targetLanguage} testId="studio-toolbar-target-pill" />
            <Button variant="ghost" className="rounded-full xl:hidden" onClick={() => navigate("/dashboard")} data-testid="studio-toolbar-back-button-mobile">
              <ArrowLeft className="h-4 w-4" />
              Library
            </Button>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[1.15fr_0.85fr]" data-testid="studio-content-grid">
          <section className="min-h-0 border-b border-border xl:border-b-0 xl:border-r" data-testid="studio-preview-panel">
            <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto]">
              <div className="panel-scroll overflow-y-auto p-4 sm:p-5">
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
                  <Card className="studio-surface overflow-hidden border-border/80" data-testid="studio-video-card">
                    <CardContent className="space-y-4 p-4">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-video-kicker">Video preview</p>
                          <h3 className="text-xl font-semibold tracking-tight" data-testid="studio-video-title">Aligned with current segment review</h3>
                        </div>
                        <div className="rounded-full border border-border bg-secondary/30 px-3 py-1 text-xs text-muted-foreground" data-testid="studio-video-status">{project.status}</div>
                      </div>
                      <div className="overflow-hidden rounded-[24px] border border-border bg-black/60" data-testid="studio-video-player-wrapper">
                        <video
                          key={project.video_url}
                          controls
                          className="aspect-video w-full bg-black object-contain"
                          src={resolveMediaUrl(project.video_url)}
                          data-testid="studio-video-player"
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl border border-border bg-secondary/30 p-4" data-testid="studio-video-metric-segments">
                          <p className="text-2xl font-semibold">{project.segment_count}</p>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Segments</p>
                        </div>
                        <div className="rounded-2xl border border-border bg-secondary/30 p-4" data-testid="studio-video-metric-translated">
                          <p className="text-2xl font-semibold">{project.translated_count}</p>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Translated</p>
                        </div>
                        <div className="rounded-2xl border border-border bg-secondary/30 p-4" data-testid="studio-video-metric-lipsync">
                          <p className="text-2xl font-semibold">{project.lipsync_selected_count}</p>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Queued for lip-sync</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <div className="space-y-4">
                    <Card className="studio-surface border-border/80" data-testid="studio-translation-controls-card">
                      <CardContent className="space-y-4 p-4">
                        <div>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-translation-kicker">Translation</p>
                          <h3 className="text-lg font-semibold tracking-tight" data-testid="studio-translation-title">Meaning-preserving subtitle pass</h3>
                        </div>

                        <div className="space-y-2">
                          <label className="text-sm text-muted-foreground" data-testid="studio-target-language-label">Target language</label>
                          <Select value={targetLanguage} onValueChange={setTargetLanguage}>
                            <SelectTrigger className="rounded-2xl" data-testid="studio-target-language-select-trigger">
                              <SelectValue placeholder="Select target language" data-testid="studio-target-language-select-value" />
                            </SelectTrigger>
                            <SelectContent>
                              {LANGUAGE_OPTIONS.map((language) => (
                                <SelectItem key={language} value={language} data-testid={`studio-target-language-option-${language.toLowerCase()}`}>
                                  {language}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <Button className="w-full rounded-2xl" onClick={handleTranslateAll} disabled={translating} data-testid="studio-translate-all-button">
                          <Languages className="h-4 w-4" />
                          {translating ? "Translating..." : "Translate all segments"}
                        </Button>

                        <div className="rounded-2xl border border-border bg-secondary/30 px-4 py-3 text-sm text-muted-foreground" data-testid="studio-export-status-pill">
                          {exportStatus}
                        </div>

                        <Button variant="outline" className="w-full rounded-2xl" onClick={handleExportSrt} disabled={exporting} data-testid="studio-export-srt-button">
                          <Download className="h-4 w-4" />
                          {exporting ? "Exporting..." : "Export translated SRT"}
                        </Button>
                      </CardContent>
                    </Card>

                    <Card className="studio-surface border-border/80" data-testid="studio-voice-controls-card">
                      <CardContent className="space-y-4 p-4">
                        <div>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-voice-kicker">Voice generation</p>
                          <h3 className="text-lg font-semibold tracking-tight" data-testid="studio-voice-title">Prepare dub-ready segment audio</h3>
                        </div>

                        <div className="space-y-2">
                          <label className="text-sm text-muted-foreground" data-testid="studio-voice-select-label">Voice profile</label>
                          <Select value={selectedVoiceId} onValueChange={setSelectedVoiceId}>
                            <SelectTrigger className="rounded-2xl" data-testid="studio-voice-select-trigger">
                              <SelectValue placeholder="Select voice" data-testid="studio-voice-select-value" />
                            </SelectTrigger>
                            <SelectContent>
                              {voices.map((voice) => (
                                <SelectItem key={voice.voice_id} value={voice.voice_id} data-testid={`studio-voice-option-${voice.voice_id}`}>
                                  {voice.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="grid gap-2">
                          <Button
                            variant="outline"
                            className="rounded-2xl"
                            onClick={() => handleGenerateVoice(selectedSegment ? [selectedSegment.id] : [], "Select a segment first.")}
                            disabled={voiceLoading}
                            data-testid="studio-generate-selected-voice-button"
                          >
                            <Mic2 className="h-4 w-4" />
                            {voiceLoading ? "Generating..." : "Generate current segment voice"}
                          </Button>
                          <Button
                            variant="ghost"
                            className="rounded-2xl border border-border"
                            onClick={() => handleGenerateVoice(selectedForLipSyncIds, "Choose lip-sync segments first.")}
                            disabled={voiceLoading}
                            data-testid="studio-generate-queue-voice-button"
                          >
                            <Sparkles className="h-4 w-4" />
                            Generate voice for lip-sync queue
                          </Button>
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="studio-surface border-border/80" data-testid="studio-lipsync-controls-card">
                      <CardContent className="space-y-4 p-4">
                        <div>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-lipsync-kicker">Wav2Lip queue</p>
                          <h3 className="text-lg font-semibold tracking-tight" data-testid="studio-lipsync-title">Send reviewed segments to lip-sync</h3>
                        </div>
                        <p className="text-sm text-muted-foreground" data-testid="studio-lipsync-description">
                          Select segments in the editor table, generate their voice assets, then submit the queue.
                        </p>
                        <Button className="w-full rounded-2xl" onClick={handleSubmitLipSync} disabled={lipsyncLoading} data-testid="studio-submit-lipsync-button">
                          <Wand2 className="h-4 w-4" />
                          {lipsyncLoading ? "Submitting..." : "Send selected segments to Wav2Lip"}
                        </Button>
                        <div className="rounded-2xl border border-border bg-secondary/30 p-3 text-sm text-muted-foreground" data-testid="studio-lipsync-latest-job">
                          {latestLipSyncJob ? `${latestLipSyncJob.status} · ${latestLipSyncJob.note}` : "No Wav2Lip queue has been created yet."}
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </div>
              </div>

              <div className="border-t border-border bg-card/50 px-4 py-4 sm:px-5" data-testid="studio-timeline-panel">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-timeline-kicker">Timeline</p>
                    <h3 className="text-lg font-semibold tracking-tight" data-testid="studio-timeline-title">Segment focus map</h3>
                  </div>
                  <div className="rounded-full border border-border bg-secondary/30 px-3 py-1 text-xs text-muted-foreground" data-testid="studio-timeline-selection-count">
                    {selectedForLipSyncIds.length} selected for Wav2Lip
                  </div>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-2" data-testid="studio-timeline-strip">
                  {project.segments.map((segment) => (
                    <button
                      key={segment.id}
                      type="button"
                      className={`timeline-chip min-w-[150px] rounded-2xl border px-3 py-3 text-left ${selectedSegment?.id === segment.id ? "border-primary bg-primary/15 text-foreground" : "border-border bg-secondary/25 text-muted-foreground"} ${segment.selected_for_lipsync ? "shadow-[inset_0_0_0_1px_rgba(59,130,246,0.4)]" : ""}`}
                      onClick={() => setSelectedSegmentId(segment.id)}
                      data-testid={`studio-timeline-segment-button-${segment.id}`}
                    >
                      <p className="font-mono text-xs">{segment.start_time}</p>
                      <p className="mt-2 line-clamp-2 text-sm">{segment.target_text || segment.source_text}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="flex min-h-0 flex-col bg-background" data-testid="studio-editor-panel">
            <div className="border-b border-border p-4 sm:p-5">
              <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-editor-kicker">Compare + edit</p>
              <h3 className="text-2xl font-semibold tracking-tight" data-testid="studio-editor-title">Subtitle segment workspace</h3>
            </div>

            <div className="panel-scroll flex-1 overflow-y-auto p-4 sm:p-5">
              {selectedSegment && (
                <div className="space-y-5">
                  <Card className="studio-surface border-border/80" data-testid="studio-selected-segment-card">
                    <CardContent className="space-y-4 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs uppercase tracking-[0.24em] text-muted-foreground" data-testid="studio-selected-segment-time">
                            Segment {selectedSegment.index} · {selectedSegment.start_time} → {selectedSegment.end_time}
                          </p>
                          <h4 className="mt-2 text-lg font-semibold tracking-tight" data-testid="studio-selected-segment-title">Active compare view</h4>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {selectedSegment.needs_review ? (
                            <div className="rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-xs text-amber-300" data-testid="studio-selected-segment-review-pill">Needs review</div>
                          ) : (
                            <div className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300" data-testid="studio-selected-segment-ready-pill">Approved</div>
                          )}
                          <label className="flex items-center gap-2 rounded-full border border-border bg-secondary/30 px-3 py-1 text-xs text-muted-foreground" data-testid="studio-selected-lipsync-toggle-label">
                            <input
                              type="checkbox"
                              checked={selectedSegment.selected_for_lipsync}
                              onChange={(event) => handleToggleLipSync(selectedSegment.id, event.target.checked)}
                              data-testid="studio-selected-lipsync-toggle-input"
                            />
                            Queue for lip-sync
                          </label>
                        </div>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-2" data-testid="studio-compare-grid">
                        <div className="space-y-2">
                          <label className="text-sm text-muted-foreground" data-testid="studio-source-text-label">Source text</label>
                          <Textarea
                            value={draftSourceText}
                            onChange={(event) => setDraftSourceText(event.target.value)}
                            className="min-h-[176px] rounded-2xl font-medium"
                            data-testid="studio-source-textarea"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm text-muted-foreground" data-testid="studio-target-text-label">Target text</label>
                          <Textarea
                            value={draftTargetText}
                            onChange={(event) => setDraftTargetText(event.target.value)}
                            className="min-h-[176px] rounded-2xl"
                            data-testid="studio-target-textarea"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="rounded-2xl border border-border bg-secondary/30 px-4 py-3 text-sm text-muted-foreground" data-testid="studio-selected-segment-audio-status">
                          {selectedSegment.audio_url ? "Voice asset ready for this segment." : "No voice asset generated yet for this segment."}
                        </div>
                        <Button className="rounded-2xl" onClick={handleSaveSegment} disabled={saving} data-testid="studio-save-segment-button">
                          <CheckCircle2 className="h-4 w-4" />
                          {saving ? "Saving..." : "Save segment edits"}
                        </Button>
                      </div>

                      {selectedSegment.audio_url && (
                        <div className="rounded-3xl border border-border bg-card p-4" data-testid="studio-selected-segment-audio-player-card">
                          <p className="mb-2 text-sm text-muted-foreground" data-testid="studio-selected-segment-audio-player-label">Voice preview</p>
                          <audio controls className="w-full" src={resolveMediaUrl(selectedSegment.audio_url)} data-testid="studio-selected-segment-audio-player" />
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="studio-surface border-border/80" data-testid="studio-segments-table-card">
                    <CardContent className="p-0">
                      <div className="border-b border-border px-4 py-4">
                        <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="studio-segments-table-kicker">Segment list</p>
                        <h4 className="text-lg font-semibold tracking-tight" data-testid="studio-segments-table-title">Browse, compare, and mark lip-sync lines</h4>
                      </div>
                      <div className="max-h-[420px] overflow-auto" data-testid="studio-segments-table-wrapper">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead data-testid="studio-table-head-segment">Segment</TableHead>
                              <TableHead data-testid="studio-table-head-source">Source</TableHead>
                              <TableHead data-testid="studio-table-head-target">Target</TableHead>
                              <TableHead data-testid="studio-table-head-status">Status</TableHead>
                              <TableHead data-testid="studio-table-head-lipsync">Lip-sync</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {project.segments.map((segment) => (
                              <TableRow
                                key={segment.id}
                                data-state={selectedSegment?.id === segment.id ? "selected" : "idle"}
                                className="cursor-pointer"
                                onClick={() => setSelectedSegmentId(segment.id)}
                                data-testid={`studio-segment-row-${segment.id}`}
                              >
                                <TableCell data-testid={`studio-segment-index-${segment.id}`}>
                                  <div>
                                    <p className="font-medium">#{segment.index}</p>
                                    <p className="font-mono text-xs text-muted-foreground">{segment.start_time}</p>
                                  </div>
                                </TableCell>
                                <TableCell className="max-w-[180px]" data-testid={`studio-segment-source-${segment.id}`}>
                                  <p className="line-clamp-3">{segment.source_text}</p>
                                </TableCell>
                                <TableCell className="max-w-[180px]" data-testid={`studio-segment-target-${segment.id}`}>
                                  <p className="line-clamp-3">{segment.target_text || "No target text yet"}</p>
                                </TableCell>
                                <TableCell data-testid={`studio-segment-status-${segment.id}`}>
                                  <div className="space-y-1 text-xs">
                                    <p className={segment.needs_review ? "text-amber-300" : "text-emerald-300"}>{segment.needs_review ? "Needs review" : "Ready"}</p>
                                    <p className="text-muted-foreground">{segment.audio_url ? "Voice ready" : "No voice"}</p>
                                  </div>
                                </TableCell>
                                <TableCell onClick={(event) => event.stopPropagation()} data-testid={`studio-segment-lipsync-cell-${segment.id}`}>
                                  <label className="inline-flex items-center gap-2 text-xs text-muted-foreground" data-testid={`studio-segment-lipsync-label-${segment.id}`}>
                                    <input
                                      type="checkbox"
                                      checked={segment.selected_for_lipsync}
                                      onChange={(event) => handleToggleLipSync(segment.id, event.target.checked)}
                                      data-testid={`studio-segment-lipsync-input-${segment.id}`}
                                    />
                                    Queue
                                  </label>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}