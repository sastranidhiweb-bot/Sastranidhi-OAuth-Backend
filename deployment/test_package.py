import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import package


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "package.json").write_text(json.dumps({"name": "vedic-ebook-library-backend"}))
        (self.root / "package-lock.json").write_text("{}")
        (self.root / "src").mkdir()
        (self.root / "src" / "server.js").write_text("current source")
        (self.root / "src" / ".env.production").write_text("fake secret")
        (self.root / "utils").mkdir()
        (self.root / "utils" / "optimizedContentCache.js").write_text("cache")
        self.output = self.root / "deployment.zip"

    def npm_install(self, args, cwd, **kwargs):
        modules = Path(cwd) / "node_modules" / "example"
        modules.mkdir(parents=True)
        (modules / "index.js").write_text("dependency")
        (modules / ".env").write_text("fake secret")

    def build(self):
        with mock.patch.object(package, "ROOT", self.root), \
             mock.patch.object(package.shutil, "which", return_value="npm"), \
             mock.patch.object(package.subprocess, "run", side_effect=self.npm_install):
            package.build(self.output)

    def test_packages_current_source_without_environment_files(self):
        self.build()
        with zipfile.ZipFile(self.output) as archive:
            self.assertEqual(archive.read("src/server.js"), b"current source")
            self.assertIn("node_modules/example/index.js", archive.namelist())
            self.assertFalse(any(part.startswith(".env") for name in archive.namelist() for part in name.split("/")))

    def test_existing_output_is_not_overwritten(self):
        self.output.write_bytes(b"existing")
        with self.assertRaises(FileExistsError):
            self.build()
        self.assertEqual(self.output.read_bytes(), b"existing")

    def test_rejects_non_linux_native_binary_without_creating_output(self):
        def install_bad_binary(args, cwd, **kwargs):
            self.npm_install(args, cwd, **kwargs)
            (Path(cwd) / "node_modules" / "example" / "bad.node").write_bytes(b"not an ELF binary")

        with mock.patch.object(package, "ROOT", self.root), \
             mock.patch.object(package.shutil, "which", return_value="npm"), \
             mock.patch.object(package.subprocess, "run", side_effect=install_bad_binary):
            with self.assertRaisesRegex(ValueError, "Not a Linux x64 ELF binary"):
                package.build(self.output)
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
