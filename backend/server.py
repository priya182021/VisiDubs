import io
import logging
import os
import re
import uuid
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from motor.motor_asyncio import AsyncIOMotorClient
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field
from starlette.middleware.cors import CORSMiddleware


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MEDIA_DIR = ROOT_DIR / "storage"
VIDEO_DIR = MEDIA_DIR / "videos"
AUDIO_DIR = MEDIA_DIR / "audio"
for directory in [MEDIA_DIR, VIDEO_DIR, AUDIO_DIR]:
    directory.mkdir(parents=True, exist_ok=True)

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

JWT_SECRET = os.environ["JWT_SECRET"]
AZURE_OPENAI_ENDPOINT = os.environ.get("AZURE_OPENAI_ENDPOINT", "").strip()
AZURE_OPENAI_API_KEY = os.environ.get("AZURE_OPENAI_API_KEY", "").strip()
AZURE_OPENAI_DEPLOYMENT_NAME = os.environ.get("AZURE_OPENAI_DEPLOYMENT_NAME", "").strip()
AZURE_OPENAI_API_VERSION = os.environ.get("AZURE_OPENAI_API_VERSION", "2024-02-15-preview").strip()
ELEVENLABS_API_KEY = os.environ.get("ELEVENLABS_API_KEY", "").strip()
ELEVENLABS_VOICE_ID = os.environ.get("ELEVENLABS_VOICE_ID", "").strip()
WAV2LIP_ENDPOINT = os.environ.get("WAV2LIP_ENDPOINT", "").strip()
WAV2LIP_API_KEY = os.environ.get("WAV2LIP_API_KEY", "").strip()

ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi", ".mkv", ".webm"}
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer_scheme = HTTPBearer(auto_error=False)

app = FastAPI(title="CineGlot Studio API")
api_router = APIRouter(prefix="/api")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class TranslationRequest(BaseModel):
    target_language: str = Field(min_length=2, max_length=64)


class SegmentPatchRequest(BaseModel):
    source_text: Optional[str] = Field(default=None, max_length=3000)
    target_text: Optional[str] = Field(default=None, max_length=3000)
    selected_for_lipsync: Optional[bool] = None


class VoiceGenerationRequest(BaseModel):
    segment_ids: List[str]
    voice_id: Optional[str] = None


class LipSyncRequest(BaseModel):
    segment_ids: List[str]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def create_access_token(user_id: str) -> str:
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    payload = {"sub": user_id, "exp": expires_at}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def verify_password(plain_password: str, password_hash: str) -> bool:
    return pwd_context.verify(plain_password, password_hash)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> Dict[str, Any]:
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=["HS256"])
        user_id = payload.get("sub")
    except JWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


def parse_srt_timestamp(value: str) -> float:
    hours, minutes, seconds_ms = value.split(":")
    seconds, milliseconds = seconds_ms.split(",")
    return (
        int(hours) * 3600
        + int(minutes) * 60
        + int(seconds)
        + int(milliseconds) / 1000
    )


def seconds_to_srt(value: float) -> str:
    total_milliseconds = int(round(value * 1000))
    hours = total_milliseconds // 3_600_000
    total_milliseconds %= 3_600_000
    minutes = total_milliseconds // 60_000
    total_milliseconds %= 60_000
    seconds = total_milliseconds // 1000
    milliseconds = total_milliseconds % 1000
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{milliseconds:03d}"


def parse_srt(content: str) -> List[Dict[str, Any]]:
    blocks = re.split(r"\n\s*\n", content.strip())
    segments: List[Dict[str, Any]] = []

    for index, block in enumerate(blocks, start=1):
        lines = [line.strip("\ufeff") for line in block.splitlines() if line.strip()]
        if len(lines) < 2:
            continue

        if "-->" in lines[0]:
            time_line = lines[0]
            text_lines = lines[1:]
        else:
            if len(lines) < 3 or "-->" not in lines[1]:
                continue
            time_line = lines[1]
            text_lines = lines[2:]

        start_time, end_time = [part.strip() for part in time_line.split("-->")]
        text = " ".join(text_lines).strip()
        if not text:
            continue

        segments.append(
            {
                "id": str(uuid.uuid4()),
                "index": len(segments) + 1,
                "start_time": start_time,
                "end_time": end_time,
                "source_text": text,
                "target_text": "",
                "needs_review": False,
                "selected_for_lipsync": False,
                "audio_url": "",
                "audio_status": "idle",
            }
        )

    return segments


def create_segments_from_plain_text(content: str) -> List[Dict[str, Any]]:
    parts = [piece.strip() for piece in re.split(r"(?<=[.!?।])\s+", content.strip()) if piece.strip()]
    if not parts:
        return []

    segments: List[Dict[str, Any]] = []
    cursor = 0.0
    for position, part in enumerate(parts[:24], start=1):
        duration = max(2.4, min(6.5, len(part.split()) * 0.55))
        segments.append(
            {
                "id": str(uuid.uuid4()),
                "index": position,
                "start_time": seconds_to_srt(cursor),
                "end_time": seconds_to_srt(cursor + duration),
                "source_text": part,
                "target_text": "",
                "needs_review": False,
                "selected_for_lipsync": False,
                "audio_url": "",
                "audio_status": "idle",
            }
        )
        cursor += duration + 0.2
    return segments


def create_starter_segments(title: str) -> List[Dict[str, Any]]:
    starter_copy = [
        f"Welcome to {title}. This starter transcript appears when no SRT or transcript text is uploaded.",
        "Replace each line with your real subtitle text, then run translation to prepare your localized script.",
        "Use the compare editor to preserve meaning, shorten subtitle lines, and fix cultural nuances before voice generation.",
        "Mark only the segments you want to send to Wav2Lip so the lip-sync queue stays intentional and efficient.",
        "Generate voice for reviewed lines, preview the result, and export the translated SRT when you are ready.",
    ]
    return create_segments_from_plain_text(" ".join(starter_copy))


def detect_language(sample_text: str) -> str:
    lowered = sample_text.lower()
    if re.search(r"[\u0900-\u097f]", sample_text):
        return "Hindi"
    if re.search(r"[\u0600-\u06ff]", sample_text):
        return "Arabic"
    if any(token in lowered for token in ["hola", "gracias", "mañana", "usted"]):
        return "Spanish"
    if any(token in lowered for token in ["bonjour", "merci", "avec", "voulez"]):
        return "French"
    return "English"


def provider_status() -> Dict[str, bool]:
    return {
        "azure_openai": bool(AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY and AZURE_OPENAI_DEPLOYMENT_NAME),
        "elevenlabs": bool(ELEVENLABS_API_KEY),
        "wav2lip": bool(WAV2LIP_ENDPOINT),
    }


def build_media_path(kind: str, filename: str) -> str:
    return f"/api/media/{kind}/{filename}"


def serialize_project(project: Dict[str, Any]) -> Dict[str, Any]:
    segments = project.get("segments", [])
    return {
        **project,
        "segment_count": len(segments),
        "translated_count": sum(1 for segment in segments if segment.get("target_text")),
        "audio_ready_count": sum(1 for segment in segments if segment.get("audio_url")),
        "lipsync_selected_count": sum(1 for segment in segments if segment.get("selected_for_lipsync")),
        "providers": provider_status(),
    }


def project_summary(project: Dict[str, Any]) -> Dict[str, Any]:
    full_project = serialize_project(project)
    return {
        key: full_project[key]
        for key in [
            "id",
            "title",
            "source_language",
            "target_language",
            "status",
            "created_at",
            "updated_at",
            "segment_count",
            "translated_count",
            "audio_ready_count",
            "lipsync_selected_count",
            "transcript_source",
            "video_url",
            "providers",
        ]
    }


def translate_with_azure(text: str, source_language: str, target_language: str) -> str:
    endpoint = (
        f"{AZURE_OPENAI_ENDPOINT.rstrip('/')}/openai/deployments/"
        f"{AZURE_OPENAI_DEPLOYMENT_NAME}/chat/completions?api-version={AZURE_OPENAI_API_VERSION}"
    )
    payload = {
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are a subtitle localization expert. Translate while preserving meaning, tone, and intent. "
                    "Keep subtitle lines concise enough for on-screen readability and return only the translated text."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Translate this subtitle from {source_language} to {target_language}. "
                    f"Preserve meaning and emotional context. Subtitle: {text}"
                ),
            },
        ],
        "temperature": 0.2,
        "max_tokens": 400,
    }
    response = requests.post(
        endpoint,
        headers={
            "Content-Type": "application/json",
            "api-key": AZURE_OPENAI_API_KEY,
        },
        json=payload,
        timeout=40,
    )
    response.raise_for_status()
    data = response.json()
    return data["choices"][0]["message"]["content"].strip()


def translate_segment_text(text: str, source_language: str, target_language: str) -> Dict[str, Any]:
    if provider_status()["azure_openai"]:
        try:
            return {"text": translate_with_azure(text, source_language, target_language), "needs_review": False}
        except Exception as exc:  # pragma: no cover - external provider safety
            logger.warning("Azure translation failed: %s", exc)
    return {"text": text, "needs_review": True}


def list_elevenlabs_voices() -> List[Dict[str, str]]:
    if not provider_status()["elevenlabs"]:
        return [
            {"voice_id": "studio-neutral", "name": "Studio Neutral"},
            {"voice_id": "warm-narrator", "name": "Warm Narrator"},
            {"voice_id": "energetic-dub", "name": "Energetic Dub"},
        ]

    response = requests.get(
        "https://api.elevenlabs.io/v1/voices",
        headers={"xi-api-key": ELEVENLABS_API_KEY},
        timeout=30,
    )
    response.raise_for_status()
    voices = response.json().get("voices", [])
    return [{"voice_id": voice["voice_id"], "name": voice["name"]} for voice in voices[:12]]


def generate_silent_wav(duration_seconds: float) -> bytes:
    frame_rate = 22050
    frames = max(1, int(frame_rate * max(duration_seconds, 1.2)))
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(frame_rate)
        wav_file.writeframes(b"\x00\x00" * frames)
    return buffer.getvalue()


def generate_voice_bytes(text: str, voice_id: str) -> Dict[str, Any]:
    if not provider_status()["elevenlabs"]:
        duration = max(1.4, min(8.0, len(text.split()) * 0.42))
        return {"bytes": generate_silent_wav(duration), "extension": "wav", "voice_id": voice_id or "studio-neutral"}

    response = requests.post(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id or ELEVENLABS_VOICE_ID}",
        headers={
            "xi-api-key": ELEVENLABS_API_KEY,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        json={
            "text": text,
            "model_id": "eleven_multilingual_v2",
            "voice_settings": {"stability": 0.4, "similarity_boost": 0.75},
        },
        timeout=60,
    )
    response.raise_for_status()
    return {"bytes": response.content, "extension": "mp3", "voice_id": voice_id or ELEVENLABS_VOICE_ID}


def submit_lipsync_job(project: Dict[str, Any], selected_segments: List[Dict[str, Any]]) -> Dict[str, Any]:
    local_job_id = str(uuid.uuid4())
    if not provider_status()["wav2lip"]:
        return {
            "id": local_job_id,
            "remote_job_id": "",
            "status": "queued",
            "submitted_at": now_iso(),
            "segment_ids": [segment["id"] for segment in selected_segments],
            "provider": "wav2lip",
            "note": "Wav2Lip endpoint not configured yet. Queue saved for later submission.",
        }

    payload = {
        "project_id": project["id"],
        "video_path": str(VIDEO_DIR / project["video_filename"]),
        "segments": [
            {
                "segment_id": segment["id"],
                "audio_path": str(AUDIO_DIR / Path(segment["audio_url"]).name),
                "start_time": segment["start_time"],
                "end_time": segment["end_time"],
            }
            for segment in selected_segments
        ],
    }
    headers = {"Content-Type": "application/json"}
    if WAV2LIP_API_KEY:
        headers["Authorization"] = f"Bearer {WAV2LIP_API_KEY}"

    response = requests.post(WAV2LIP_ENDPOINT, json=payload, headers=headers, timeout=40)
    response.raise_for_status()
    data = response.json()
    return {
        "id": local_job_id,
        "remote_job_id": data.get("job_id", ""),
        "status": data.get("status", "submitted"),
        "submitted_at": now_iso(),
        "segment_ids": [segment["id"] for segment in selected_segments],
        "provider": "wav2lip",
        "note": data.get("message", "Submitted to Wav2Lip."),
    }


async def fetch_project(project_id: str, owner_id: str) -> Dict[str, Any]:
    project = await db.projects.find_one({"id": project_id, "owner_id": owner_id}, {"_id": 0})
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@api_router.get("/")
async def root() -> Dict[str, str]:
    return {"message": "CineGlot Studio API"}


@api_router.get("/health")
async def health() -> Dict[str, Any]:
    return {"status": "ok", "providers": provider_status()}


@api_router.post("/auth/register")
async def register(input_data: RegisterRequest) -> Dict[str, Any]:
    existing_user = await db.users.find_one({"email": input_data.email.lower()}, {"_id": 0})
    if existing_user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email already registered")

    user_doc = {
        "id": str(uuid.uuid4()),
        "name": input_data.name.strip(),
        "email": input_data.email.lower(),
        "password_hash": hash_password(input_data.password),
        "created_at": now_iso(),
    }
    await db.users.insert_one(user_doc.copy())

    token = create_access_token(user_doc["id"])
    user = {key: value for key, value in user_doc.items() if key != "password_hash"}
    return {"token": token, "user": user}


@api_router.post("/auth/login")
async def login(input_data: LoginRequest) -> Dict[str, Any]:
    user_doc = await db.users.find_one({"email": input_data.email.lower()}, {"_id": 0})
    if not user_doc or not verify_password(input_data.password, user_doc["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    token = create_access_token(user_doc["id"])
    user = {key: value for key, value in user_doc.items() if key != "password_hash"}
    return {"token": token, "user": user}


@api_router.get("/auth/me")
async def me(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"user": {key: value for key, value in current_user.items() if key != "password_hash"}}


@api_router.get("/voices")
async def get_voices(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"voices": list_elevenlabs_voices(), "providers": provider_status()}


@api_router.get("/projects")
async def list_projects(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    projects = await db.projects.find(
        {"owner_id": current_user["id"]},
        {"_id": 0},
    ).sort("updated_at", -1).to_list(100)
    return {"projects": [project_summary(project) for project in projects], "providers": provider_status()}


@api_router.post("/projects/upload")
async def upload_project(
    title: str = Form(...),
    target_language: str = Form(...),
    transcript_text: str = Form(""),
    video: UploadFile = File(...),
    srt_file: Optional[UploadFile] = File(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    extension = Path(video.filename or "").suffix.lower() or ".mp4"
    if extension not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported video format")

    project_id = str(uuid.uuid4())
    stored_video_name = f"{project_id}{extension}"
    video_path = VIDEO_DIR / stored_video_name
    with video_path.open("wb") as output_file:
        output_file.write(await video.read())

    segments: List[Dict[str, Any]] = []
    transcript_source = "starter"

    if srt_file and srt_file.filename:
        srt_content = (await srt_file.read()).decode("utf-8", errors="ignore")
        segments = parse_srt(srt_content)
        transcript_source = "uploaded_srt"
    elif transcript_text.strip():
        if "-->" in transcript_text:
            segments = parse_srt(transcript_text)
            transcript_source = "pasted_srt"
        else:
            segments = create_segments_from_plain_text(transcript_text)
            transcript_source = "pasted_transcript"

    if not segments:
        segments = create_starter_segments(title.strip())

    source_language = detect_language(" ".join(segment["source_text"] for segment in segments[:4]))
    now_value = now_iso()
    project_doc = {
        "id": project_id,
        "owner_id": current_user["id"],
        "title": title.strip(),
        "source_language": source_language,
        "target_language": target_language.strip(),
        "status": "uploaded",
        "video_filename": stored_video_name,
        "video_original_name": video.filename,
        "video_url": build_media_path("videos", stored_video_name),
        "transcript_source": transcript_source,
        "segments": segments,
        "voice_jobs": [],
        "lipsync_jobs": [],
        "created_at": now_value,
        "updated_at": now_value,
    }

    await db.projects.insert_one(project_doc.copy())
    return {"project": serialize_project(project_doc)}


@api_router.get("/projects/{project_id}")
async def get_project(project_id: str, current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    project = await fetch_project(project_id, current_user["id"])
    return {"project": serialize_project(project)}


@api_router.post("/projects/{project_id}/translate")
async def translate_project(
    project_id: str,
    input_data: TranslationRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    project = await fetch_project(project_id, current_user["id"])

    translated_segments: List[Dict[str, Any]] = []
    for segment in project["segments"]:
        result = translate_segment_text(
            segment["source_text"],
            project["source_language"],
            input_data.target_language.strip(),
        )
        translated_segments.append(
            {
                **segment,
                "target_text": result["text"],
                "needs_review": result["needs_review"],
            }
        )

    updated_at = now_iso()
    await db.projects.update_one(
        {"id": project_id, "owner_id": current_user["id"]},
        {
            "$set": {
                "segments": translated_segments,
                "target_language": input_data.target_language.strip(),
                "status": "translated",
                "updated_at": updated_at,
            }
        },
    )

    refreshed_project = await fetch_project(project_id, current_user["id"])
    return {"project": serialize_project(refreshed_project), "providers": provider_status()}


@api_router.patch("/projects/{project_id}/segments/{segment_id}")
async def update_segment(
    project_id: str,
    segment_id: str,
    input_data: SegmentPatchRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    project = await fetch_project(project_id, current_user["id"])
    updated_segments: List[Dict[str, Any]] = []
    found = False

    for segment in project["segments"]:
        if segment["id"] != segment_id:
            updated_segments.append(segment)
            continue

        found = True
        updated_segment = {**segment}
        if input_data.source_text is not None:
            updated_segment["source_text"] = input_data.source_text.strip()
        if input_data.target_text is not None:
            updated_segment["target_text"] = input_data.target_text.strip()
            updated_segment["needs_review"] = False
        if input_data.selected_for_lipsync is not None:
            updated_segment["selected_for_lipsync"] = input_data.selected_for_lipsync
        updated_segments.append(updated_segment)

    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Segment not found")

    await db.projects.update_one(
        {"id": project_id, "owner_id": current_user["id"]},
        {"$set": {"segments": updated_segments, "updated_at": now_iso()}},
    )
    refreshed_project = await fetch_project(project_id, current_user["id"])
    return {"project": serialize_project(refreshed_project)}


@api_router.post("/projects/{project_id}/voice")
async def generate_voice(
    project_id: str,
    input_data: VoiceGenerationRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    project = await fetch_project(project_id, current_user["id"])
    segment_ids = set(input_data.segment_ids)
    if not segment_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one segment")

    voice_job_id = str(uuid.uuid4())
    updated_segments: List[Dict[str, Any]] = []
    generated_segments: List[str] = []

    for segment in project["segments"]:
        if segment["id"] not in segment_ids:
            updated_segments.append(segment)
            continue

        voice_payload = generate_voice_bytes(segment.get("target_text") or segment["source_text"], input_data.voice_id or ELEVENLABS_VOICE_ID)
        filename = f"{voice_job_id}_{segment['id']}.{voice_payload['extension']}"
        file_path = AUDIO_DIR / filename
        with file_path.open("wb") as output_file:
            output_file.write(voice_payload["bytes"])

        updated_segments.append(
            {
                **segment,
                "audio_url": build_media_path("audio", filename),
                "audio_status": "ready",
            }
        )
        generated_segments.append(segment["id"])

    voice_job = {
        "id": voice_job_id,
        "segment_ids": generated_segments,
        "voice_id": input_data.voice_id or ELEVENLABS_VOICE_ID or "studio-neutral",
        "provider": "elevenlabs",
        "status": "completed",
        "created_at": now_iso(),
    }

    voice_jobs = [*project.get("voice_jobs", []), voice_job]
    await db.projects.update_one(
        {"id": project_id, "owner_id": current_user["id"]},
        {
            "$set": {
                "segments": updated_segments,
                "voice_jobs": voice_jobs,
                "status": "voice_ready",
                "updated_at": now_iso(),
            }
        },
    )

    refreshed_project = await fetch_project(project_id, current_user["id"])
    return {"project": serialize_project(refreshed_project), "voice_job": voice_job}


@api_router.post("/projects/{project_id}/lipsync")
async def create_lipsync_job(
    project_id: str,
    input_data: LipSyncRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    project = await fetch_project(project_id, current_user["id"])
    selected_segments = [segment for segment in project["segments"] if segment["id"] in set(input_data.segment_ids)]
    if not selected_segments:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one segment for lip-sync")
    if any(not segment.get("audio_url") for segment in selected_segments):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Generate voice for each selected segment first")

    updated_segments = [
        {**segment, "selected_for_lipsync": segment["id"] in set(input_data.segment_ids)}
        for segment in project["segments"]
    ]
    lipsync_job = submit_lipsync_job(project, selected_segments)
    lipsync_jobs = [*project.get("lipsync_jobs", []), lipsync_job]

    await db.projects.update_one(
        {"id": project_id, "owner_id": current_user["id"]},
        {
            "$set": {
                "segments": updated_segments,
                "lipsync_jobs": lipsync_jobs,
                "status": "lipsync_queued",
                "updated_at": now_iso(),
            }
        },
    )

    refreshed_project = await fetch_project(project_id, current_user["id"])
    return {"project": serialize_project(refreshed_project), "lipsync_job": lipsync_job}


@api_router.get("/projects/{project_id}/export/srt")
async def export_srt(project_id: str, current_user: Dict[str, Any] = Depends(get_current_user)) -> PlainTextResponse:
    project = await fetch_project(project_id, current_user["id"])
    lines: List[str] = []
    for segment in project["segments"]:
        lines.extend(
            [
                str(segment["index"]),
                f"{segment['start_time']} --> {segment['end_time']}",
                segment.get("target_text") or segment["source_text"],
                "",
            ]
        )

    safe_title = re.sub(r"[^a-zA-Z0-9_-]+", "-", project["title"].strip().lower()).strip("-") or "project"
    headers = {"Content-Disposition": f'attachment; filename="{safe_title}-translated.srt"'}
    return PlainTextResponse("\n".join(lines), headers=headers)


@api_router.get("/media/{kind}/{filename}")
async def media_file(kind: str, filename: str) -> FileResponse:
    safe_filename = Path(filename).name
    if kind == "videos":
        file_path = VIDEO_DIR / safe_filename
    elif kind == "audio":
        file_path = AUDIO_DIR / safe_filename
    else:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid media type")

    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    return FileResponse(file_path)


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ["CORS_ORIGINS"].split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client() -> None:
    client.close()