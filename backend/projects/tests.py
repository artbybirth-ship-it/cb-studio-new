import json
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Asset, Project


class ProjectApiTests(APITestCase):
    def test_create_project_also_creates_first_scene(self):
        response = self.client.post("/api/projects", {"title": "Demo"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        project = Project.objects.get(id=response.data["id"])
        self.assertEqual(project.scenes.count(), 1)
        self.assertEqual(project.scenes.first().name, "Scene 1")

    def test_add_scene_action(self):
        project = Project.objects.create(title="Demo")
        response = self.client.post(f"/api/projects/{project.id}/add_scene", {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(project.scenes.count(), 1)

    def test_upload_background_asset(self):
        project = Project.objects.create(title="Demo")
        image = SimpleUploadedFile("bg.png", b"fake-png", content_type="image/png")
        response = self.client.post(
            "/api/assets/upload",
            {"project": str(project.id), "kind": "background", "file": image},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Asset.objects.count(), 1)
        self.assertEqual(response.data["kind"], "background")
        self.assertTrue(response.data["url"].startswith("/media/assets/background/"))

    def test_reject_wrong_voice_mime_type(self):
        project = Project.objects.create(title="Demo")
        wrong = SimpleUploadedFile("voice.txt", b"hello", content_type="text/plain")
        response = self.client.post(
            "/api/assets/upload",
            {"project": str(project.id), "kind": "audio", "file": wrong},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_session_login_and_logout(self):
        initial = self.client.get("/api/admin/session")
        self.assertEqual(initial.status_code, status.HTTP_200_OK)
        self.assertFalse(initial.json()["authenticated"])

        bad = self.client.post(
            "/api/admin/session",
            {"loginId": "admin", "password": "wrong"},
            format="json",
        )
        self.assertEqual(bad.status_code, status.HTTP_401_UNAUTHORIZED)

        good = self.client.post(
            "/api/admin/session",
            {"loginId": "admin", "password": "CBStudio@2026"},
            format="json",
        )
        self.assertEqual(good.status_code, status.HTTP_200_OK)
        self.assertTrue(good.json()["authenticated"])

        session = self.client.get("/api/admin/session")
        self.assertTrue(session.json()["authenticated"])

        logout = self.client.delete("/api/admin/session")
        self.assertEqual(logout.status_code, status.HTTP_204_NO_CONTENT)
        after = self.client.get("/api/admin/session")
        self.assertFalse(after.json()["authenticated"])

    def test_character_library_mutation_requires_admin(self):
        fake_zip = SimpleUploadedFile("characters.zip", b"not-a-zip", content_type="application/zip")
        response = self.client.post(
            "/api/assets/character-library",
            {"file": fake_zip},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_admin_can_delete_registered_character_library_asset(self):
        login = self.client.post(
            "/api/admin/session",
            {"loginId": "admin", "password": "CBStudio@2026"},
            format="json",
        )
        self.assertEqual(login.status_code, status.HTTP_200_OK)
        asset = Asset.objects.create(
            project=None,
            kind="character",
            name="Demo Library",
            url="/media/character_libraries/00000000-0000-0000-0000-000000000001/",
            metadata={
                "characterLibraryPackage": True,
                "packageId": "00000000-0000-0000-0000-000000000001",
                "characters": [],
            },
        )
        response = self.client.delete(f"/api/assets/character-library?packageId={asset.id}")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Asset.objects.filter(id=asset.id).exists())


class CharacterRigTests(APITestCase):
    """Auto rig's name code: the real folders and every link to them are renamed, all or nothing."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        override = self.settings(MEDIA_ROOT=Path(self.dir.name))
        override.enable()
        self.addCleanup(override.disable)
        self.hex = "c0ddd556613149e6abdf27287d071cec"
        self.base = f"/media/character_libraries/{self.hex}"
        self.root = Path(self.dir.name) / "character_libraries" / self.hex
        for folder in ("Sardar (A)", "cb-isolated-symbols/sardar/001-a", "cb-isolated-symbols/sardar/002-b"):
            (self.root / folder).mkdir(parents=True)
        (self.root / "Sardar (A)/Sardar.fla").write_bytes(b"fla")
        for pose in ("001-a", "002-b"):
            (self.root / f"cb-isolated-symbols/sardar/{pose}/player.html").write_text(f'<script src="{self.base}/Sardar%20%28A%29/Sardar.js"></script>')
        self.url = lambda pose: f"{self.base}/cb-isolated-symbols/sardar/{pose}/player.html"
        catalog = [{"id": "c1", "name": "Sardar", "sourceFolder": "Sardar (A)", "actions": [
            {"id": "a1", "actionName": "A", "characterName": "Sardar", "sourceFolder": "Sardar (A)", "assetUrl": self.url("001-a"), "thumbUrl": self.url("001-a") + "?cbPreview=1"},
            {"id": "a2", "actionName": "B", "characterName": "Sardar", "sourceFolder": "Sardar (A)", "assetUrl": self.url("002-b")},
        ]}]
        self.asset = Asset.objects.create(kind="character", name="Sardar", url=f"{self.base}/", metadata={"characterLibraryPackage": True, "scope": "custom", "packageId": self.hex, "characters": catalog,
            "bridgeVersion": 999, "poseLengthVersion": 999, "flaTimelineVersion": 999, "fingerprint": "x"})
        project = Project.objects.create(title="P")
        self.scene = project.scenes.create(name="S", editor_data={"objects": [{"id": "o", "type": "character", "actionName": "A", "assetUrl": self.url("001-a"),
            "part": f"/x?js={self.base.replace('/', '%2F')}%2FSardar%2520(A)%2FSardar.js"}]})

    def send(self, code="SR", **more):
        body = {"packageId": str(self.asset.pk), "characterId": "c1", "rigCode": code, "name": f"Sardar {code}", "plainName": "Sardar",
            "poses": [{"id": "a1", "no": 1, "plain": "A", "name": f"A 01{code}"}, {"id": "a2", "no": 2, "plain": "B", "name": f"B 02{code}"}], **more}
        return self.client.patch("/api/assets/character-library?scope=custom", body, format="json")

    def test_code_renames_folders_and_links(self):
        response = self.send()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["scenesUpdated"], 1)
        self.assertTrue((self.root / "Sardar SR/Sardar.fla").is_file())
        player = self.root / "cb-isolated-symbols/Sardar SR/A 01SR/player.html"
        self.assertIn(f"{self.base}/Sardar%20SR/Sardar.js", player.read_text())
        self.assertFalse((self.root / "Sardar (A)").exists() or (self.root / "cb-isolated-symbols/sardar").exists())
        self.asset.refresh_from_db(); self.scene.refresh_from_db()
        character = self.asset.metadata["characters"][0]
        new = f"{self.base}/cb-isolated-symbols/Sardar%20SR/A%2001SR/player.html"
        self.assertEqual((character["name"], character["sourceFolder"], character["actions"][0]["assetUrl"], character["actions"][0]["thumbUrl"]), ("Sardar SR", "Sardar SR", new, new + "?cbPreview=1"))
        placed = self.scene.editor_data["objects"][0]
        self.assertEqual((placed["assetUrl"], placed["actionName"]), (new, "A 01SR"))
        self.assertIn("%2FSardar%2520SR%2FSardar.js", placed["part"])

    def test_old_addresses_still_found_and_code_can_change(self):
        from .character_rig import moved_path
        self.send(); response = self.send("SD")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(moved_path(self.root, "Sardar (A)/Sardar.fla"), "Sardar SD/Sardar.fla")
        self.assertEqual(moved_path(self.root, "cb-isolated-symbols/sardar/001-a/player.html"), "cb-isolated-symbols/Sardar SD/A 01SD/player.html")
        self.assertTrue((self.root / "cb-isolated-symbols/Sardar SD/A 01SD/player.html").is_file())

    def test_slash_stays_in_the_shown_name_not_in_the_folder(self):
        poses = [{"id": "a1", "no": 1, "plain": "3/4th", "name": "3/4th 01SR"}, {"id": "a2", "no": 2, "plain": "B", "name": "B 02SR"}]
        response = self.send(name="Sardar/Ji SR", poses=poses)
        self.assertEqual(response.status_code, 200, response.data)
        self.asset.refresh_from_db(); self.scene.refresh_from_db()
        character = self.asset.metadata["characters"][0]
        self.assertEqual((character["name"], character["actions"][0]["actionName"], self.asset.name), ("Sardar/Ji SR", "3/4th 01SR", "Sardar/Ji SR"))
        self.assertEqual(self.scene.editor_data["objects"][0]["actionName"], "3/4th 01SR")
        self.assertTrue((self.root / "cb-isolated-symbols/Sardar Ji SR/3 4th 01SR/player.html").is_file())
        self.assertEqual(self.send("SD", name="Sardar/Ji SD", poses=[{**pose, "name": pose["name"].replace("SR", "SD")} for pose in poses]).status_code, 200)
        self.asset.refresh_from_db()
        self.assertEqual(self.asset.metadata["characters"][0]["actions"][0]["actionName"], "3/4th 01SD")

    def test_nothing_changes_when_it_fails(self):
        from unittest.mock import patch
        before = self.asset.metadata
        with patch("projects.character_rig.Asset.save", side_effect=OSError("disk")):
            self.assertEqual(self.send().status_code, 400)
        self.assertTrue((self.root / "Sardar (A)/Sardar.fla").is_file() and (self.root / "cb-isolated-symbols/sardar/001-a").is_dir())
        self.asset.refresh_from_db(); self.scene.refresh_from_db()
        self.assertEqual(self.asset.metadata, before)
        self.assertEqual(self.scene.editor_data["objects"][0]["actionName"], "A")
        self.assertEqual(self.send(poses=[]).status_code, 400)
        self.assertEqual(self.send("S1").status_code, 400)

    def test_move_up_fixes_live_next_to_the_fla(self):
        fix = {"id": "f1", "kind": "moveUp", "symbol": "Symbol 9", "place": "Layer_2|0|0", "item": "Symbol 31", "name": "Neck", "where": "above", "parents": ["Symbol 1"]}
        send = lambda fixes, url=f"{self.base}/Sardar%20(A)/Sardar.fla": self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "rigFixes": {"flaUrl": url, "fixes": fixes}}, format="json")
        saved = send([fix])
        self.assertEqual(saved.status_code, 200, saved.data)
        written = json.loads((self.root / "Sardar (A)/cb-fixes.json").read_text())
        self.assertEqual(written["fixes"][0]["name"], "Neck")
        self.assertEqual(send([{**fix, "where": "sideways"}]).status_code, 400)
        self.assertEqual(send([fix], url="/media/character_libraries/0000/x.fla").status_code, 400, "another package's file")
        self.assertEqual(send([fix], url=f"{self.base}/../../x.fla").status_code, 400)
        # The folders renamed by a code: the old address still finds the file, and the fixes go with the folder.
        self.send()
        self.assertTrue((self.root / "Sardar SR/cb-fixes.json").exists())
        self.assertEqual(send([]).status_code, 200)
        self.assertFalse((self.root / "Sardar SR/cb-fixes.json").exists(), "no fixes: no file")

    def test_code_is_unique_and_names_are_kept(self):
        self.send()
        other = Asset.objects.create(kind="character", name="X", url="", metadata={"characterLibraryPackage": True, "scope": "custom", "characters": [{"id": "z", "name": "Zed", "rig": {"code": "ZZ"}}]})
        refused = self.send("ZZ")
        self.assertEqual(refused.status_code, 400); self.assertIn("Zed", refused.data["detail"])
        names = {"Symbol 1": {"Symbol_3|0|0": "Left Shoulder"}}
        saved = self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", "actionId": "a1", "rigNames": names}, format="json")
        self.assertEqual(saved.status_code, 200, saved.data)
        removed = self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", "actionId": "a1", "rigRemoved": ["Symbol 9 copy", "Symbol 9 copy", ""]}, format="json")
        self.assertEqual(removed.status_code, 200, removed.data)
        self.assertEqual(removed.data["rigRemoved"], ["Symbol 9 copy"]); self.assertEqual(removed.data["rigNames"], names)
        self.assertEqual(self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", "actionId": "a1", "rigRemoved": "x"}, format="json").status_code, 400)
        self.send("SD"); self.asset.refresh_from_db()
        pose = self.asset.metadata["characters"][0]["rig"]["poses"]["a1"]
        self.assertEqual(pose["names"], names)
        self.assertEqual(pose["removed"], ["Symbol 9 copy"], "a new code keeps what was taken out of the Library")
        other.delete()


class PoseLibraryTests(CharacterRigTests):
    """Character Pose editor: a pose's saved library picture, and Delete pose from Library (projects/pose_library.py)."""
    PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

    def patch(self, **body):
        return self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "characterId": "c1", **body}, format="json")

    def action(self, index=0):
        self.asset.refresh_from_db()
        return self.asset.metadata["characters"][0]["actions"][index]

    def test_picture_saved_replaced_and_kept_over_drawings(self):
        first = self.patch(actionId="a1", poseThumb={"image": self.PNG, "kind": "auto", "colors": "2."})
        self.assertEqual(first.status_code, 200, first.data)
        url = self.action()["poseThumb"]["url"]
        old = self.root / "cb-thumbs" / url.rsplit("/", 1)[1]
        self.assertTrue(old.is_file())
        chosen = self.patch(actionId="a1", poseThumb={"image": self.PNG, "kind": "frame", "frame": 12.4, "colors": "2."})
        self.assertEqual(chosen.status_code, 200, chosen.data)
        self.assertEqual((self.action()["poseThumb"]["kind"], self.action()["poseThumb"]["frame"]), ("frame", 12))
        self.assertFalse(old.exists(), "the replaced picture's file goes")
        self.assertEqual(self.patch(actionId="a1", poseThumb={"image": self.PNG, "kind": "auto"}).status_code, 400, "a drawing never replaces a chosen picture")
        self.assertEqual(self.patch(actionId="a1", replaces=url, poseThumb={"image": self.PNG, "kind": "frame", "frame": 3}).status_code, 400, "a redraw of a picture that changed meanwhile")
        now = self.action()["poseThumb"]["url"]
        self.assertEqual(self.patch(actionId="a1", replaces=now, poseThumb={"image": self.PNG, "kind": "frame", "frame": 12}).status_code, 200, "a redraw of the picture still there")
        self.assertEqual(self.patch(actionId="a1", poseThumb={"image": "data:text/html;base64,PGI+", "kind": "custom"}).status_code, 400)
        self.assertEqual(self.patch(actionId="nope", poseThumb={"image": self.PNG, "kind": "custom"}).status_code, 400)
        # Move up changes the drawing: the drawn pictures go, a custom one stays.
        self.patch(actionId="a2", poseThumb={"image": self.PNG, "kind": "custom"})
        fix = {"id": "f1", "kind": "moveUp", "symbol": "S", "place": "L|0|0", "item": "I", "name": "Neck", "where": "above", "parents": []}
        self.assertEqual(self.client.patch("/api/assets/character-library?scope=custom", {"packageId": str(self.asset.pk), "rigFixes": {"flaUrl": f"{self.base}/Sardar%20(A)/Sardar.fla", "fixes": [fix]}}, format="json").status_code, 200)
        self.assertNotIn("poseThumb", self.action(0))
        self.assertEqual(self.action(1)["poseThumb"]["kind"], "custom")

    def test_shared_library_takes_only_drawings(self):
        meta = self.asset.metadata; meta["scope"] = "admin"; self.asset.metadata = meta; self.asset.save()
        self.assertEqual(self.patch(actionId="a1", poseThumb={"image": self.PNG, "kind": "auto"}).status_code, 200)
        self.assertEqual(self.patch(actionId="a1", poseThumb={"image": self.PNG, "kind": "custom"}).status_code, 400)
        self.assertEqual(self.patch(removePose="a2").status_code, 403)

    def test_master_thumbnail(self):
        def master():
            self.asset.refresh_from_db()
            return self.asset.metadata["characters"][0].get("masterThumb")
        self.assertEqual(self.patch(masterThumb={"actionId": "a2"}).status_code, 200)
        self.assertEqual(master(), {"actionId": "a2"})
        self.assertEqual(self.patch(masterThumb={"actionId": "nope"}).status_code, 400)
        self.assertEqual(self.patch(masterThumb="a1").status_code, 400)
        self.assertEqual(self.patch(masterThumb={"image": self.PNG}).status_code, 200)
        file = self.root / "cb-thumbs" / master()["url"].rsplit("/", 1)[1]
        self.assertTrue(file.is_file())
        self.assertEqual(self.patch(masterThumb={"actionId": "a2"}).status_code, 200)
        self.assertFalse(file.exists(), "the replaced picture's file goes")
        self.assertNotIn("poseThumb", self.action(1), "the pose's own picture is not touched")
        # The master pose deleted: chosen automatically again.
        self.assertEqual(self.patch(removePose="a2").status_code, 200)
        self.assertIsNone(master())
        self.patch(masterThumb={"actionId": "a1"})
        self.assertEqual(self.patch(masterThumb=None).status_code, 200)
        self.assertIsNone(master())
        meta = self.asset.metadata; meta["scope"] = "admin"; self.asset.metadata = meta; self.asset.save()
        self.assertEqual(self.patch(masterThumb={"actionId": "a1"}).status_code, 403)

    def test_delete_pose(self):
        self.patch(actionId="a1", poseThumb={"image": self.PNG, "kind": "custom"})
        dry = self.patch(removePose="a1", dryRun=True)
        self.assertEqual((dry.status_code, dry.data["scenes"], dry.data["removed"]), (200, 1, False))
        self.assertEqual(self.action(1)["id"], "a2", "a dry run changes nothing")
        unused = self.patch(removePose="a2", dryRun=True)
        self.assertEqual(unused.data["scenes"], 0)
        gone = self.patch(removePose="a1")
        self.assertEqual((gone.status_code, gone.data["removed"]), (200, True), gone.data)
        self.asset.refresh_from_db()
        self.assertEqual([a["id"] for a in self.asset.metadata["characters"][0]["actions"]], ["a2"])
        self.assertFalse((self.root / "cb-isolated-symbols/sardar/001-a").exists())
        self.assertTrue((self.root / "cb-isolated-symbols/sardar/002-b/player.html").is_file())
        self.assertFalse(any((self.root / "cb-thumbs").iterdir()), "its picture went too")
        from pathlib import Path
        from django.conf import settings
        backup = sorted((Path(settings.MEDIA_ROOT) / ".rig-backups").glob(f"{self.hex}-pose-*"))[-1]
        self.assertTrue((backup / "files/cb-isolated-symbols/sardar/001-a/player.html").is_file())
        self.assertEqual(self.patch(removePose="a2").status_code, 400, "the only pose stays")


class MemoryTests(APITestCase):
    """The spelling dictionary's added words and the names given to parts (projects/memory.py)."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        override = self.settings(MEDIA_ROOT=Path(self.dir.name))
        override.enable()
        self.addCleanup(override.disable)

    EMPTY = {"words": [], "names": [], "mouths": {}, "mouthSounds": {}, "mouthSets": {}, "smart": {"backgrounds": {}, "characters": {}}}

    def record(self, key="c1|Symbol 4|Layer_1|0|0", name="Left Hand"):
        return {"key": key, "name": name, "shape": "AAAA//8=", "ratio": 0.5, "at": [0.3, -0.1], "size": 0.2, "kind": "body", "character": "Sardar", "time": 1}

    def test_words_and_names_are_kept(self):
        self.assertEqual(self.client.get("/api/assets/memory").json(), self.EMPTY)
        self.assertEqual(self.client.post("/api/assets/memory", {"word": "Bahubali"}, format="json").status_code, 200)
        self.client.post("/api/assets/memory", {"word": "bahubali"}, format="json")
        self.client.post("/api/assets/memory", {"names": [self.record(), self.record("other", "Head")]}, format="json")
        memory = self.client.post("/api/assets/memory", {"names": [self.record(name="Right Hand")]}, format="json").json()
        self.assertEqual(memory["words"], ["Bahubali"])
        self.assertEqual([r["name"] for r in memory["names"]], ["Head", "Right Hand"])
        self.assertEqual(self.client.get("/api/assets/memory").json(), memory)

    def test_matched_mouths_go_with_the_character(self):
        from pathlib import Path
        folder = Path(self.dir.name) / "character_libraries" / ("a" * 32)
        folder.mkdir(parents=True)
        key, sound = f"/media/character_libraries/{'a' * 32}/Titu/Titu.fla", {"id": "own1", "name": "Ch", "letters": "ch"}
        post = lambda **mouth: self.client.post("/api/assets/memory", {"mouth": {"key": key, "charts": {}, "own": [], **mouth}}, format="json")
        self.assertEqual(post(charts={"Symbol 1": {"Ah": 3, "Ee": "x"}}, sets={"k1": {"Ah": 3}}, own=[sound]).status_code, 200)
        memory = post(charts={"Symbol 1": {"Ah": 4}}, sets={"k2": {"Oh": 1}}, own=[sound]).json()
        self.assertEqual(memory["mouths"], {key: {"Symbol 1": {"Ah": 4}}})
        self.assertEqual(memory["mouthSets"], {"k1": {"Ah": 3}, "k2": {"Oh": 1}})
        self.assertEqual(json.loads((folder / "cb-lipsync.json").read_text()), {"version": 1, "sets": {"k1": {"Ah": 3}, "k2": {"Oh": 1}}, "own": {"Titu/Titu.fla": [sound]}})
        self.assertEqual(post(sets={"k1": {"Ah": 5}}).json()["mouthSets"], {"k2": {"Oh": 1}, "k1": {"Ah": 5}})
        self.assertEqual(json.loads((folder / "cb-lipsync.json").read_text())["own"], {})
        self.assertEqual([path.name for path in folder.iterdir()], ["cb-lipsync.json"], "nothing half-written is left")
        self.assertEqual(post(sets="x").status_code, 400)
        for elsewhere in (f"/media/character_libraries/{'b' * 32}/x.fla", "/media/character_libraries/../x.fla"):
            self.assertEqual(self.client.post("/api/assets/memory", {"mouth": {"key": elsewhere, "charts": {}, "sets": {"k": {"Ah": 1}}}}, format="json").status_code, 200)
        self.assertEqual([path.name for path in folder.parent.iterdir()], ["a" * 32], "no folder is made for a character that is not here")

    def test_bad_input_changes_nothing(self):
        for body in ({"word": "two words"}, {"word": "07BH"}, {"names": [{"key": "x"}]}, {"names": "x"}, {}):
            self.assertEqual(self.client.post("/api/assets/memory", body, format="json").status_code, 400, body)
        self.assertEqual(self.client.get("/api/assets/memory").json(), self.EMPTY)

    def test_scene_setups_are_kept(self):
        guide = {"x": 0.5, "y": 0.8, "h": 0.4}
        street = {"name": "Street", "back": guide, "front": {**guide, "h": 0.9}, "spots": [{"id": "s1", "name": "Door", "x": 0.2, "y": 0.9}]}
        titu = {"name": "Titu", "height": 100, "flip": True, "poses": {"p1": {"faces": "left", "kind": "walking", "size": 100}}}
        post = lambda **smart: self.client.post("/api/assets/memory", {"smart": smart}, format="json")
        self.assertEqual(post(background={"key": "/media/a.svg", "setup": street}).status_code, 200)
        self.assertEqual(post(character={"key": "c1", "setup": titu}).status_code, 200)
        kept = {"backgrounds": {"/media/a.svg": street}, "characters": {"c1": titu}}
        self.assertEqual(self.client.get("/api/assets/memory").json()["smart"], kept)
        for bad in ({"background": {"key": "x", "setup": {**street, "spots": "x"}}}, {"character": {"key": "x", "setup": {**titu, "height": "tall"}}}, {}):
            self.assertEqual(post(**bad).status_code, 400, bad)
        self.client.post("/api/assets/memory", {"word": "Bahubali"}, format="json")
        self.assertEqual(self.client.get("/api/assets/memory").json()["smart"], kept, "a new word leaves the setups as they are")

    def test_own_background_goes_to_the_library(self):
        from pathlib import Path
        svg = lambda name="My street.svg": SimpleUploadedFile(name, b"<svg xmlns='http://www.w3.org/2000/svg'/>", content_type="image/svg+xml")
        send = lambda **data: self.client.post("/api/assets/media-library", {"type": "backgrounds", **data}, format="multipart")
        self.assertEqual(send(file=svg()).status_code, 401, "a whole library still needs the admin")
        self.assertEqual(send(own="1", file=svg("x.txt")).status_code, 400)
        made = send(own="1", file=svg(), thumb=SimpleUploadedFile("t.png", b"\x89PNG small", content_type="image/png"))
        self.assertEqual(made.status_code, 201, made.content)
        items = self.client.get("/api/assets/media-library?type=backgrounds").json()["items"]
        self.assertEqual([(one["name"], one["category"], one["own"]) for one in items], [("My street", "My backgrounds", True)])
        picture = Path(self.dir.name) / items[0]["url"].removeprefix("/media/")
        self.assertTrue(picture.is_file() and (picture.parent / "thumb.png").is_file())
        self.assertEqual(self.client.delete(f"/api/assets/media-library?type=backgrounds&packageId={items[0]['packageId']}").status_code, 204)
        self.assertEqual(self.client.get("/api/assets/media-library?type=backgrounds").json()["items"], [])
        self.assertTrue(picture.is_file(), "scenes that use it keep their picture")


class ProjectFileBundleTests(APITestCase):
    """A .cb carries its characters and media (projects/project_files.py): it opens on a server that has neither."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from django.test import override_settings
        self.media = Path(tempfile.mkdtemp())
        self.settings_override = override_settings(MEDIA_ROOT=self.media)
        self.settings_override.enable()
        self.folder = "ab12cd34ef56ab12cd34ef56ab12cd34"
        root = self.media / "character_libraries" / self.folder
        (root / "Hero" / "poses").mkdir(parents=True)
        (root / "Hero" / "player.html").write_text("<html>hero</html>")
        (root / "Hero" / "poses" / "walk.js").write_text("var walk = 1;" * 200)
        (root / "cb-thumbs").mkdir()
        (root / "cb-thumbs" / "walk.png").write_bytes(b"\x89PNG fake")
        (self.media / "assets" / "background").mkdir(parents=True)
        (self.media / "assets" / "background" / "sky.png").write_bytes(b"\x89PNG sky")
        self.characters = [{"id": "upload-ab12cd34-hero", "name": "Hero", "packageId": self.folder, "actions": [{"id": "walk"}, {"id": "run"}]}]
        Asset.objects.create(project=None, kind="character", name="Hero", url=f"/media/character_libraries/{self.folder}/", metadata={
            "characterLibraryPackage": True, "packageId": self.folder, "scope": "custom", "fingerprint": "f1", "characters": self.characters,
        })
        self.project_file = {
            "format": "cb-studio-project", "version": 2, "savedAt": "2026-12-26T00:00:00Z",
            "project": {"title": "Demo", "width": 1920, "height": 1080, "fps": 30},
            "scenes": [{"name": "Scene 1", "order": 0, "duration_seconds": 5, "editor_data": {
                "background": "#fff", "backgroundImage": "/media/assets/background/sky.png",
                "objects": [{"id": "a", "type": "character", "name": "Hero", "assetUrl": f"/media/character_libraries/{self.folder}/Hero/player.html"}],
            }}],
        }

    def tearDown(self):
        import shutil
        self.settings_override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def _pack(self):
        upload = SimpleUploadedFile("project.json", json.dumps(self.project_file).encode(), content_type="application/json")
        response = self.client.post("/api/project-files/pack", {"project": upload}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.content, json.loads(__import__("urllib.parse").parse.unquote(response["X-CB-Missing"]))

    def _unpack(self, data: bytes):
        upload = SimpleUploadedFile("Demo.cb", data, content_type="application/octet-stream")
        response = self.client.post("/api/project-files/unpack", {"file": upload}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content[:300])
        return response.json()

    def test_pack_holds_every_pose_file_and_media(self):
        import io
        import zipfile
        data, missing = self._pack()
        self.assertEqual(missing, [])
        names = set(zipfile.ZipFile(io.BytesIO(data)).namelist())
        prefix = f"media/character_libraries/{self.folder}/"
        self.assertTrue({"project.json", prefix + "Hero/player.html", prefix + "Hero/poses/walk.js", prefix + "cb-thumbs/walk.png", "media/assets/background/sky.png"} <= names)
        project = json.loads(zipfile.ZipFile(io.BytesIO(data)).read("project.json"))
        self.assertEqual(project["version"], 2)
        self.assertEqual([item["folder"] for item in project["packages"]], [self.folder])

    def test_opens_on_a_server_without_the_character(self):
        import shutil
        data, _ = self._pack()
        # "Another server": no character, no background.
        Asset.objects.all().delete()
        shutil.rmtree(self.media / "character_libraries")
        shutil.rmtree(self.media / "assets")
        result = self._unpack(data)
        self.assertEqual(result["installed"], ["Hero"])
        self.assertEqual(result["missing"], [])
        self.assertEqual(result["file"]["project"]["title"], "Demo")
        self.assertNotIn("packages", result["file"])
        root = self.media / "character_libraries" / self.folder
        self.assertEqual((root / "Hero" / "poses" / "walk.js").read_text(), "var walk = 1;" * 200)
        self.assertTrue((self.media / "assets" / "background" / "sky.png").is_file())
        asset = Asset.objects.get(kind="character")
        self.assertEqual(asset.metadata["packageId"], self.folder)
        self.assertEqual(asset.metadata["characters"], self.characters)
        self.assertEqual(asset.metadata["scope"], "custom")
        library = self.client.get("/api/assets/character-library").json()
        self.assertEqual([item["name"] for item in library["characters"]], ["Hero"])

    def test_opening_again_adds_no_copy(self):
        data, _ = self._pack()
        result = self._unpack(data)
        self.assertEqual(result["installed"], [])
        self.assertEqual(Asset.objects.filter(kind="character").count(), 1)

    def test_old_json_file_reports_what_is_missing(self):
        import shutil
        shutil.rmtree(self.media / "character_libraries")
        result = self._unpack(json.dumps({**self.project_file, "version": 1}).encode())
        self.assertEqual(result["missing"], [{"name": "Hero", "what": "character", "path": f"character_libraries/{self.folder}"}])

    def test_unsafe_paths_are_refused(self):
        import io
        import zipfile
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("project.json", json.dumps(self.project_file))
            archive.writestr("media/../../evil.txt", "x")
        upload = SimpleUploadedFile("Demo.cb", buffer.getvalue())
        response = self.client.post("/api/project-files/unpack", {"file": upload}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse((self.media.parent / "evil.txt").exists())
