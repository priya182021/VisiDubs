import pathlib
import uuid


class TestVideoStudioApiWorkflow:
    """Critical auth + project studio workflow endpoints for MVP regression."""

    def test_auth_me_and_login(self, api_client, base_url, auth_context):
        me_response = api_client.get(f"{base_url}/api/auth/me", timeout=40)
        assert me_response.status_code == 200
        me_data = me_response.json()
        assert me_data["user"]["email"] == auth_context["email"]
        assert me_data["user"]["name"] == "TEST_API_User"

        login_response = api_client.post(
            f"{base_url}/api/auth/login",
            json={"email": auth_context["email"], "password": auth_context["password"]},
            timeout=40,
        )
        assert login_response.status_code == 200
        login_data = login_response.json()
        assert isinstance(login_data.get("token"), str) and login_data["token"]
        assert login_data["user"]["email"] == auth_context["email"]

    def test_project_upload_translate_edit_voice_lipsync_export(self, api_client, base_url, auth_context):
        sample_video = pathlib.Path("/tmp/sample_video.mp4")
        assert sample_video.exists(), "Sample video is required at /tmp/sample_video.mp4"

        upload_payload = {
            "title": f"TEST_Project_{uuid.uuid4().hex[:8]}",
            "target_language": "Hindi",
            "transcript_text": "Hello world. This is a translation test segment.",
        }

        with sample_video.open("rb") as video_file:
            files = {
                "video": ("sample_video.mp4", video_file, "video/mp4"),
            }
            upload_response = api_client.post(
                f"{base_url}/api/projects/upload",
                data=upload_payload,
                files=files,
                timeout=120,
            )

        assert upload_response.status_code == 200
        upload_data = upload_response.json()
        assert "project" in upload_data
        project = upload_data["project"]
        project_id = project["id"]
        assert project["title"] == upload_payload["title"]
        assert project["target_language"] == "Hindi"
        assert project["segment_count"] >= 1
        assert isinstance(project.get("segments"), list) and project["segments"]

        project_get_response = api_client.get(f"{base_url}/api/projects/{project_id}", timeout=40)
        assert project_get_response.status_code == 200
        persisted_project = project_get_response.json()["project"]
        assert persisted_project["id"] == project_id
        assert persisted_project["title"] == upload_payload["title"]

        translate_response = api_client.post(
            f"{base_url}/api/projects/{project_id}/translate",
            json={"target_language": "Spanish"},
            timeout=120,
        )
        assert translate_response.status_code == 200
        translated_project = translate_response.json()["project"]
        assert translated_project["target_language"] == "Spanish"
        assert translated_project["translated_count"] >= 1

        first_segment = translated_project["segments"][0]
        patch_response = api_client.patch(
            f"{base_url}/api/projects/{project_id}/segments/{first_segment['id']}",
            json={"target_text": "TEST edited translated line", "selected_for_lipsync": True},
            timeout=40,
        )
        assert patch_response.status_code == 200
        patched_project = patch_response.json()["project"]
        patched_segment = next(segment for segment in patched_project["segments"] if segment["id"] == first_segment["id"])
        assert patched_segment["target_text"] == "TEST edited translated line"
        assert patched_segment["selected_for_lipsync"] is True

        voices_response = api_client.get(f"{base_url}/api/voices", timeout=40)
        assert voices_response.status_code == 200
        voices_data = voices_response.json()
        assert isinstance(voices_data.get("voices"), list)
        assert len(voices_data["voices"]) >= 1

        voice_response = api_client.post(
            f"{base_url}/api/projects/{project_id}/voice",
            json={"segment_ids": [first_segment["id"]], "voice_id": voices_data["voices"][0]["voice_id"]},
            timeout=120,
        )
        assert voice_response.status_code == 200
        voiced_project = voice_response.json()["project"]
        voiced_segment = next(segment for segment in voiced_project["segments"] if segment["id"] == first_segment["id"])
        assert voiced_segment["audio_status"] == "ready"
        assert voiced_segment["audio_url"].startswith("/api/media/audio/")

        lipsync_response = api_client.post(
            f"{base_url}/api/projects/{project_id}/lipsync",
            json={"segment_ids": [first_segment["id"]]},
            timeout=120,
        )
        assert lipsync_response.status_code == 200
        lipsync_data = lipsync_response.json()
        assert lipsync_data["lipsync_job"]["status"] in ["queued", "submitted", "completed"]
        assert first_segment["id"] in lipsync_data["lipsync_job"]["segment_ids"]

        export_response = api_client.get(f"{base_url}/api/projects/{project_id}/export/srt", timeout=40)
        assert export_response.status_code == 200
        assert "text/plain" in export_response.headers.get("content-type", "")
        assert "TEST edited translated line" in export_response.text

    def test_project_list_contains_created_project(self, api_client, base_url, auth_context):
        projects_response = api_client.get(f"{base_url}/api/projects", timeout=40)
        assert projects_response.status_code == 200
        projects_data = projects_response.json()
        assert isinstance(projects_data.get("projects"), list)
        assert isinstance(projects_data.get("providers"), dict)
        assert len(projects_data["projects"]) >= 1
