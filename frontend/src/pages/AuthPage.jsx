import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Languages, LockKeyhole, PlaySquare, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { loginUser, registerUser } from "@/lib/api";

const STUDIO_BACKGROUND =
  "https://images.unsplash.com/photo-1607425313763-9b59fce01668?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1ODh8MHwxfHNlYXJjaHw0fHxmaWxtJTIwc3R1ZGlvJTIwZGFyayUyMG1pbmltYWx8ZW58MHx8fHwxNzczMDM5Mjg5fDA&ixlib=rb-4.1.0&q=85";

export default function AuthPage({ onAuthSuccess }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [formState, setFormState] = useState({ name: "", email: "", password: "" });
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormState((current) => ({ ...current, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const payload =
        mode === "register"
          ? await registerUser(formState)
          : await loginUser({ email: formState.email, password: formState.password });

      onAuthSuccess(payload);
      toast.success(mode === "register" ? "Workspace created." : "Welcome back.");
      navigate("/dashboard");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[1.1fr_0.9fr]">
        <section
          className="relative hidden overflow-hidden border-r border-border lg:flex"
          data-testid="auth-visual-panel"
        >
          <img
            src={STUDIO_BACKGROUND}
            alt="Dark film studio setup"
            className="h-full w-full object-cover opacity-45"
            data-testid="auth-visual-image"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,11,0.25),rgba(9,9,11,0.92))]" />
          <div className="absolute inset-0 flex flex-col justify-between p-10">
            <div>
              <div className="inline-flex items-center gap-3 rounded-full border border-white/10 bg-black/30 px-4 py-2 backdrop-blur-md" data-testid="auth-brand-pill">
                <PlaySquare className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium tracking-[0.22em] text-zinc-200">CINEGLOT STUDIO</span>
              </div>
            </div>

            <div className="max-w-xl space-y-6">
              <p className="text-sm uppercase tracking-[0.34em] text-zinc-400" data-testid="auth-hero-kicker">Video dubbing workspace</p>
              <h1 className="text-4xl font-semibold tracking-tight text-white xl:text-6xl" data-testid="auth-hero-title">
                Translate, review, voice, and queue lip-sync from one studio surface.
              </h1>
              <p className="max-w-lg text-base leading-relaxed text-zinc-300" data-testid="auth-hero-description">
                Upload a video, inspect subtitle segments, compare source and target scripts side by side, then move approved lines into voice and Wav2Lip workflows.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { icon: Languages, label: "Meaning-safe translation" },
                  { icon: Sparkles, label: "Voice-ready segment review" },
                  { icon: LockKeyhole, label: "Private project library" },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="studio-glass rounded-2xl p-4"
                    data-testid={`auth-feature-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  >
                    <item.icon className="mb-3 h-5 w-5 text-primary" />
                    <p className="text-sm text-zinc-200">{item.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center px-4 py-10 sm:px-8" data-testid="auth-form-panel">
          <Card className="studio-surface w-full max-w-md border-border/80 bg-card/90 backdrop-blur-xl">
            <CardHeader className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-3xl font-semibold tracking-tight" data-testid="auth-card-title">
                    {mode === "login" ? "Enter your studio" : "Create your studio"}
                  </CardTitle>
                  <CardDescription data-testid="auth-card-description">
                    Save projects, localize scripts, generate voices, and prepare Wav2Lip queues.
                  </CardDescription>
                </div>
                <div className="rounded-2xl border border-border bg-secondary/40 px-3 py-2 text-xs uppercase tracking-[0.24em] text-muted-foreground" data-testid="auth-mode-badge">
                  {mode}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border/70 bg-secondary/30 p-1" data-testid="auth-mode-switcher">
                <button
                  type="button"
                  className={`rounded-xl px-4 py-2 text-sm transition-colors ${mode === "login" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/5 hover:text-foreground"}`}
                  onClick={() => setMode("login")}
                  data-testid="auth-login-tab-button"
                >
                  Login
                </button>
                <button
                  type="button"
                  className={`rounded-xl px-4 py-2 text-sm transition-colors ${mode === "register" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/5 hover:text-foreground"}`}
                  onClick={() => setMode("register")}
                  data-testid="auth-register-tab-button"
                >
                  Register
                </button>
              </div>
            </CardHeader>

            <CardContent>
              <form className="space-y-4" onSubmit={handleSubmit} data-testid="auth-form">
                {mode === "register" && (
                  <div className="space-y-2">
                    <label className="text-sm text-muted-foreground" htmlFor="name" data-testid="auth-name-label">Name</label>
                    <Input
                      id="name"
                      name="name"
                      value={formState.name}
                      onChange={handleChange}
                      placeholder="Creative producer"
                      required
                      data-testid="auth-name-input"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-sm text-muted-foreground" htmlFor="email" data-testid="auth-email-label">Email</label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    value={formState.email}
                    onChange={handleChange}
                    placeholder="studio@cineglot.ai"
                    required
                    data-testid="auth-email-input"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm text-muted-foreground" htmlFor="password" data-testid="auth-password-label">Password</label>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    value={formState.password}
                    onChange={handleChange}
                    placeholder="At least 6 characters"
                    required
                    data-testid="auth-password-input"
                  />
                </div>

                <Button type="submit" className="w-full rounded-2xl" disabled={submitting} data-testid="auth-submit-button">
                  {submitting ? "Processing..." : mode === "login" ? "Login to studio" : "Create account"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}