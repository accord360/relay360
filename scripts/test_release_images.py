"""Check release selection and fail-closed immutable image handoff without hosted publication."""

import json
from pathlib import Path
import tempfile
import unittest

from release_images import components, pin, release


class ReleaseBoundaryTests(unittest.TestCase):
    def test_default_matches_infra_and_excludes_dependency_images(self):
        self.assertEqual([r["name"] for r in components()], ["sending_api"])
        self.assertEqual(components()[0]["image"], "ghcr.io/accord360/relay360-sending-api")
        self.assertEqual(components()[0]["target"], "sending")
        self.assertEqual({r["name"] for r in components(True)}, {"sending_api", "api", "web"})
        self.assertEqual(components(True)[1]["target"], "runtime")

    def test_rejects_tags_placeholders_and_foreign_repositories(self):
        for digest in ("latest", "sha256:" + "0" * 64, "sha256:" + "a" * 63):
            with self.assertRaises(ValueError): pin("sending_api", components()[0]["image"], digest)
        with self.assertRaises(ValueError): pin("sending_api", "ghcr.io/other/relay360-sending-api", "sha256:" + "a" * 64)
        with self.assertRaises(ValueError): pin("postgres", "ghcr.io/accord360/relay360-postgres", "sha256:" + "a" * 64)

    def test_complete_release_exports_exact_pins_and_source(self):
        for dashboard in (False, True):
            with self.subTest(dashboard=dashboard), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                for index, row in enumerate(components(dashboard), start=1):
                    folder = root / "pins" / row["name"]
                    folder.mkdir(parents=True)
                    (folder / "pin.json").write_text(json.dumps(pin(row["name"], row["image"], "sha256:" + str(index) * 64)))
                result = release("a" * 40, root / "pins", root / "output", dashboard)
                self.assertEqual(json.loads((root / "output/release.json").read_text()), result)
                self.assertEqual(json.loads((root / "output/source.json").read_text())["platform"], "linux/amd64")
                self.assertIn(result["sending_api"], (root / "output/summary.md").read_text())

    def test_partial_duplicate_and_extra_artifacts_cannot_be_released(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with self.assertRaises(ValueError): release("a" * 40, root, root / "output")
            entry = pin("sending_api", components()[0]["image"], "sha256:" + "a" * 64)
            for folder in ("one", "two"):
                (root / folder).mkdir()
                (root / folder / "pin.json").write_text(json.dumps(entry))
            with self.assertRaises(ValueError): release("a" * 40, root, root / "output")
            (root / "two/pin.json").write_text(json.dumps(pin("web", components(True)[2]["image"], "sha256:" + "b" * 64)))
            with self.assertRaises(ValueError): release("a" * 40, root, root / "output")
            with self.assertRaises(ValueError): release("main", root, root / "output", True)
            self.assertFalse((root / "output").exists())


if __name__ == "__main__":
    unittest.main()
