# PRD — CineGlot Studio

## Original Problem Statement
I want an tool of video editing tool, where users can login, upload video then a studio will be open where i will see srt of my video with segments, an option would be there for translation, then i will translate it. after translation we can compare both simultaneously and edit wherever required. that translated script will generate voice. select segment for lipsync, etc...

## User Choices
- Build full end-to-end MVP
- Use Azure OpenAI for meaning-preserving SRT translation, but keep integration-ready with env placeholders first
- Use ElevenLabs for voice generation
- Send selected segments to a Wav2Lip model/service for lip-sync
- Auto-detect source language and let user choose target language

## Architecture Decisions
- FastAPI backend with MongoDB for users, projects, segments, voice jobs, and lip-sync jobs
- JWT email/password auth for login and protected project APIs
- Local file storage for uploaded videos and generated audio, served through authenticated app flow under /api media routes
- Provider adapters implemented directly in backend/server.py with graceful fallback mode when Azure / ElevenLabs / Wav2Lip credentials are missing
- React app with route-based flows: /auth, /dashboard, /studio/:projectId
- Dark studio UI based on design guidelines with sidebar + preview/controls + compare/editor layout

## What’s Implemented
- User registration, login, session restore, and logout
- Dashboard with provider readiness indicators, project library, and new-project upload form
- Video upload flow with optional SRT file or pasted transcript text; starter segments generated if transcript assets are missing
- Source language auto-detection heuristic and target language selection
- Studio page with video preview, segment timeline, side-by-side source/target editing, save flow, lip-sync segment selection, and translated SRT export
- Translation API flow wired for Azure OpenAI; fallback copies source text into target text and flags segments for review when credentials are absent
- Voice generation API flow wired for ElevenLabs; fallback creates silent preview audio files when credentials are absent
- Wav2Lip submission flow wired for remote endpoint; fallback stores queued lip-sync job plans when endpoint is absent
- Self-testing via curl + Playwright screenshot runs, plus testing-agent validation with export-flow fix and retest

## Prioritized Backlog
### P0
- Add real Azure OpenAI credentials and switch translation from fallback to live meaning-preserving translation
- Add real ElevenLabs credentials and expose richer voice/model controls
- Connect a real Wav2Lip endpoint and surface live job polling / result video downloads

### P1
- Add speech-to-text / subtitle extraction from uploaded video when no SRT is provided
- Move provider HTTP calls to async client for better backend scalability under load
- Add delete/archive project actions and cleanup tools for uploaded media
- Add better per-segment validation, bulk approve/review workflows, and keyboard shortcuts

### P2
- Multi-speaker voice casting and segment grouping
- Timeline waveform visualization and scene markers
- Collaborative review comments and version history
- Final dubbed video assembly pipeline after lip-sync completion

## Next Tasks
- Connect live provider credentials
- Add transcript extraction from raw video
- Add final output rendering pipeline for dubbed/lip-synced video export
