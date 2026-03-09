import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Film, Languages, LogOut, Mic2, Plus, Sparkles, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/sonner";
import { fetchProjects, uploadProject } from "@/lib/api";

const LANGUAGES = ["Hindi", "English", "Spanish", "French", "Arabic", "German", "Japanese"];
const DASHBOARD_IMAGE =
  "https://images.unsplash.com/photo-1727451139462-cd34008cd50b?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1ODh8MHwxfHNlYXJjaHwyfHxmaWxtJTIwc3R1ZGlvJTIwZGFyayUyMG1pbmltYWx8ZW58MHx8fHwxNzczMDM5Mjg5fDA&ixlib=rb-4.1.0&q=85";

const ProviderPill = ({ label, active, testId }) => (
  <div
    className={`rounded-full border px-3 py-1 text-xs font-medium ${active ? "border-primary/60 bg-primary/15 text-primary" : "border-border bg-secondary/40 text-muted-foreground"}`}
    data-testid={testId}
  >
    {label} {active ? "ready" : "pending keys"}
  </div>
);

export default function DashboardPage({ user, onLogout }) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [providers, setProviders] = useState({ azure_openai: false, elevenlabs: false, wav2lip: false });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [formState, setFormState] = useState({ title: "", targetLanguage: "Hindi", transcriptText: "" });
  const [videoFile, setVideoFile] = useState(null);
  const [srtFile, setSrtFile] = useState(null);

  const metrics = useMemo(
    () => [
      { label: "Projects", value: projects.length, icon: Film },
      { label: "Translated segments", value: projects.reduce((sum, project) => sum + project.translated_count, 0), icon: Languages },
      { label: "Voice-ready lines", value: projects.reduce((sum, project) => sum + project.audio_ready_count, 0), icon: Mic2 },
    ],
    [projects],
  );

  const loadProjects = async () => {
    setLoading(true);
    try {
      const response = await fetchProjects();
      setProjects(response.projects);
      setProviders(response.providers || providers);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Unable to load projects.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!videoFile) {
      toast.error("Please select a video file.");
      return;
    }

    setUploading(true);
    try {
      const payload = new FormData();
      payload.append("title", formState.title || videoFile.name.replace(/\.[^.]+$/, ""));
      payload.append("target_language", formState.targetLanguage);
      payload.append("transcript_text", formState.transcriptText);
      payload.append("video", videoFile);
      if (srtFile) {
        payload.append("srt_file", srtFile);
      }

      const response = await uploadProject(payload);
      toast.success("Project created. Opening studio.");
      setFormState({ title: "", targetLanguage: formState.targetLanguage, transcriptText: "" });
      setVideoFile(null);
      setSrtFile(null);
      await loadProjects();
      navigate(`/studio/${response.project.id}`);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="dashboard-page">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8">
        <header className="studio-glass flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-border/80 px-5 py-4" data-testid="dashboard-header">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-muted-foreground" data-testid="dashboard-header-kicker">CineGlot library</p>
            <h1 className="text-3xl font-semibold tracking-tight" data-testid="dashboard-header-title">Welcome, {user.name}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-full border border-border bg-secondary/40 px-4 py-2 text-sm text-muted-foreground" data-testid="dashboard-user-email">
              {user.email}
            </div>
            <Button variant="outline" className="rounded-full" onClick={onLogout} data-testid="dashboard-logout-button">
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </div>
        </header>

        <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]" data-testid="dashboard-hero-section">
          <Card className="studio-surface overflow-hidden border-border/80">
            <CardContent className="grid gap-0 p-0 lg:grid-cols-[1fr_0.72fr]">
              <div className="space-y-6 p-7 sm:p-8">
                <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-4 py-2 text-xs uppercase tracking-[0.24em] text-primary" data-testid="dashboard-hero-badge">
                  <Sparkles className="h-4 w-4" />
                  Studio workflow
                </div>
                <div className="space-y-3">
                  <h2 className="text-4xl font-semibold tracking-tight" data-testid="dashboard-hero-title">
                    Upload once. Translate with structure. Review with precision.
                  </h2>
                  <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground" data-testid="dashboard-hero-description">
                    Start with a video, optional SRT, or pasted transcript. The studio auto-detects source language, prepares segment cards, generates voice files, and builds a Wav2Lip queue from selected segments.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  {metrics.map((item) => (
                    <div key={item.label} className="rounded-3xl border border-border bg-secondary/30 p-4" data-testid={`dashboard-metric-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
                      <item.icon className="mb-4 h-5 w-5 text-primary" />
                      <p className="text-2xl font-semibold tracking-tight">{item.value}</p>
                      <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">{item.label}</p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2" data-testid="dashboard-provider-status-list">
                  <ProviderPill label="Azure translation" active={providers.azure_openai} testId="dashboard-provider-azure" />
                  <ProviderPill label="ElevenLabs voice" active={providers.elevenlabs} testId="dashboard-provider-elevenlabs" />
                  <ProviderPill label="Wav2Lip" active={providers.wav2lip} testId="dashboard-provider-wav2lip" />
                </div>
              </div>

              <div className="relative min-h-[260px] overflow-hidden border-t border-border lg:border-l lg:border-t-0" data-testid="dashboard-hero-image-panel">
                <img src={DASHBOARD_IMAGE} alt="Camera lens in a dark studio" className="h-full w-full object-cover opacity-70" data-testid="dashboard-hero-image" />
                <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,11,0.1),rgba(9,9,11,0.85))]" />
                <div className="absolute inset-x-0 bottom-0 space-y-3 p-5">
                  <div className="rounded-3xl border border-white/10 bg-black/30 p-4 backdrop-blur-xl" data-testid="dashboard-hero-callout">
                    <p className="text-xs uppercase tracking-[0.22em] text-zinc-400">Current workflow</p>
                    <p className="mt-2 text-base text-zinc-100">Upload → segment review → translate → voice → lip-sync queue</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="studio-surface border-border/80" data-testid="dashboard-upload-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-2xl" data-testid="dashboard-upload-title">
                <Plus className="h-5 w-5 text-primary" />
                New project
              </CardTitle>
              <CardDescription data-testid="dashboard-upload-description">
                Upload the video now. Add SRT or paste transcript text if you already have it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleUpload} data-testid="dashboard-upload-form">
                <div className="space-y-2">
                  <label className="text-sm text-muted-foreground" htmlFor="project-title" data-testid="dashboard-upload-title-label">Project title</label>
                  <Input
                    id="project-title"
                    value={formState.title}
                    onChange={(event) => setFormState((current) => ({ ...current, title: event.target.value }))}
                    placeholder="Campaign dub - Episode 01"
                    data-testid="dashboard-upload-title-input"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm text-muted-foreground" data-testid="dashboard-upload-target-language-label">Target language</label>
                  <Select value={formState.targetLanguage} onValueChange={(value) => setFormState((current) => ({ ...current, targetLanguage: value }))}>
                    <SelectTrigger className="rounded-2xl" data-testid="dashboard-upload-target-language-select-trigger">
                      <SelectValue placeholder="Select target language" data-testid="dashboard-upload-target-language-select-value" />
                    </SelectTrigger>
                    <SelectContent>
                      {LANGUAGES.map((language) => (
                        <SelectItem key={language} value={language} data-testid={`dashboard-upload-language-option-${language.toLowerCase()}`}>
                          {language}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm text-muted-foreground" htmlFor="video-file" data-testid="dashboard-upload-video-label">Video file</label>
                    <Input
                      id="video-file"
                      type="file"
                      accept="video/*"
                      onChange={(event) => setVideoFile(event.target.files?.[0] || null)}
                      required
                      data-testid="dashboard-upload-video-input"
                    />
                    <p className="text-xs text-muted-foreground" data-testid="dashboard-upload-video-name">{videoFile ? videoFile.name : "No video selected"}</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm text-muted-foreground" htmlFor="srt-file" data-testid="dashboard-upload-srt-label">Optional SRT file</label>
                    <Input
                      id="srt-file"
                      type="file"
                      accept=".srt"
                      onChange={(event) => setSrtFile(event.target.files?.[0] || null)}
                      data-testid="dashboard-upload-srt-input"
                    />
                    <p className="text-xs text-muted-foreground" data-testid="dashboard-upload-srt-name">{srtFile ? srtFile.name : "No SRT selected"}</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm text-muted-foreground" htmlFor="transcript-text" data-testid="dashboard-upload-transcript-label">Optional transcript text</label>
                  <Textarea
                    id="transcript-text"
                    value={formState.transcriptText}
                    onChange={(event) => setFormState((current) => ({ ...current, transcriptText: event.target.value }))}
                    className="min-h-[132px] rounded-2xl"
                    placeholder="Paste transcript or raw subtitle text here. If left empty, the project starts with editable starter segments."
                    data-testid="dashboard-upload-transcript-textarea"
                  />
                </div>

                <Button type="submit" className="w-full rounded-2xl" disabled={uploading} data-testid="dashboard-upload-submit-button">
                  {uploading ? "Creating project..." : "Create project and open studio"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </section>

        <section className="space-y-4" data-testid="dashboard-projects-section">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid="dashboard-projects-kicker">Project library</p>
              <h2 className="text-2xl font-semibold tracking-tight" data-testid="dashboard-projects-title">Recent projects</h2>
            </div>
            <Button variant="ghost" className="rounded-full" onClick={loadProjects} data-testid="dashboard-refresh-projects-button">
              <Waves className="h-4 w-4" />
              Refresh
            </Button>
          </div>

          {loading ? (
            <div className="grid gap-4 lg:grid-cols-3" data-testid="dashboard-projects-loading-grid">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="h-48 rounded-[28px] border border-border bg-secondary/30 animate-pulse" data-testid={`dashboard-projects-loading-card-${index}`} />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <Card className="studio-surface border-dashed border-border/80" data-testid="dashboard-empty-state">
              <CardContent className="flex flex-col items-start gap-3 p-8">
                <p className="text-sm uppercase tracking-[0.24em] text-muted-foreground" data-testid="dashboard-empty-kicker">No projects yet</p>
                <h3 className="text-2xl font-semibold tracking-tight" data-testid="dashboard-empty-title">Create your first localization workspace.</h3>
                <p className="max-w-xl text-sm text-muted-foreground" data-testid="dashboard-empty-description">
                  Use the project form to upload a video and optional transcript assets. The studio will open immediately after project creation.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3" data-testid="dashboard-projects-grid">
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  className="group text-left"
                  onClick={() => navigate(`/studio/${project.id}`)}
                  data-testid={`dashboard-project-card-button-${project.id}`}
                >
                  <Card className="studio-surface h-full border-border/80 transition-transform duration-200 group-hover:-translate-y-1 group-hover:border-primary/50">
                    <CardContent className="space-y-4 p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground" data-testid={`dashboard-project-source-${project.id}`}>{project.source_language} → {project.target_language}</p>
                          <h3 className="mt-2 text-xl font-semibold tracking-tight" data-testid={`dashboard-project-title-${project.id}`}>{project.title}</h3>
                        </div>
                        <div className="rounded-full border border-border bg-secondary/40 px-3 py-1 text-xs text-muted-foreground" data-testid={`dashboard-project-status-${project.id}`}>{project.status}</div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div className="rounded-2xl border border-border bg-secondary/30 p-3" data-testid={`dashboard-project-segments-${project.id}`}>
                          <p className="text-lg font-semibold">{project.segment_count}</p>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Segments</p>
                        </div>
                        <div className="rounded-2xl border border-border bg-secondary/30 p-3" data-testid={`dashboard-project-translated-${project.id}`}>
                          <p className="text-lg font-semibold">{project.translated_count}</p>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Translated</p>
                        </div>
                        <div className="rounded-2xl border border-border bg-secondary/30 p-3" data-testid={`dashboard-project-audio-${project.id}`}>
                          <p className="text-lg font-semibold">{project.audio_ready_count}</p>
                          <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Voice-ready</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-black/20 px-4 py-3" data-testid={`dashboard-project-footer-${project.id}`}>
                        <p className="text-sm text-muted-foreground">Transcript source: {project.transcript_source.replace(/_/g, " ")}</p>
                        <span className="text-sm font-medium text-primary">Open studio</span>
                      </div>
                    </CardContent>
                  </Card>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}